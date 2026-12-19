import type { OwnStyle } from "./ownStyle";
import type { PageInfo, PageKey } from "./projectDoc";
import type { ProjectLook } from "./projectLook";
import { effectScope } from "vue";
import { IndexeddbPersistence } from "y-indexeddb";
import { Awareness } from "y-protocols/awareness";
import { WebsocketProvider } from "y-websocket";
import * as Y from "yjs";
import { applyThemeFromStore } from "@/composables/applyThemeFromStore";
import { useLocalProjects } from "@/composables/useLocalProjects";
import { apiFetch, METADATA_TIMEOUT } from "@/composables/useTelecatServer";
import { leaveProjectTheme, parseProjectTheme, setProjectTheme, useProjectTheme } from "@/composables/useThemes";
import { useNetworkStore } from "@/stores/network";
import { useStore } from "@/stores/store";
import { newProjectData, PROJECT_DEFAULTS_KEY } from "./projectDefaults";
import {
	addPage as addPageToDoc,
	deletePage as deletePageFromDoc,
	duplicatePage as duplicatePageInDoc,
	GLOBAL_KEYS,
	initDocFromLegacy,
	isDocEmpty,
	listPages,
	movePage as movePageInDoc,
	PAGE_KEYS,
	pagesMap,
	playbackChanged,
	playbackChannel,
	playbackMap,
	projectMap,
	readGlobals,
	readPageSettings,
	readPlayback,
	readTheme,
	renamePage as renamePageInDoc,
	setPlayback,
	writeTheme
} from "./projectDoc";
import { deviceLook, saveDeviceLook } from "./projectLook";
import { AuthRequiredError, getServerToken, initServerTarget, resolveServerUrl, toWsUrl } from "./serverTarget";

/**
 * The project open in this window: one Y.Doc synced with the selected server
 * (or IndexedDB when there is no server), the page this window shows, and the
 * binding between the doc and the Pinia store. Every window (main window,
 * each projector, every browser tab) has its own session and awareness id.
 */

type SessionStatus = "idle" | "connecting" | "connected" | "disconnected" | "offline" | "unauthorized" | "notFound" | "error";
type WindowRole = "main" | "projector";

/** The server answers a sync request every 20 s, so a longer silence means the connection is gone */
const STALE_CONNECTION = 25_000;
const LAST_PAGE_KEY = "telecat-last-page:";
const USER_COLORS = ["#6038ff", "#ff5c8a", "#00b894", "#fdcb6e", "#0984e3", "#e17055", "#a29bfe", "#00cec9"];

const state = reactive({
	projectId: null as string | null,
	/** Server as selected ("" = this computer / same origin) */
	serverUrl: "",
	status: "idle" as SessionStatus,
	synced: false,
	pageId: null as string | null,
	pages: [] as PageInfo[],
	role: "main" as WindowRole,
	/** Whose look, speed and sizes this window uses */
	look: "project" as ProjectLook,
	/** Look only this window has, on top of that (see ownStyle.ts) */
	ownStyle: null as OwnStyle | null,
	/** Windows on the same page with the same group scroll together (see scrollGroups.ts) */
	group: null as string | null,
	/** Bumped on every awareness change (for UI that lists other windows) */
	awarenessTick: 0
});

const docRef = shallowRef<Y.Doc | null>(null);
const awarenessRef = shallowRef<Awareness | null>(null);
let provider: WebsocketProvider | null = null;
let idb: IndexeddbPersistence | null = null;
let ownAwareness: Awareness | null = null;
let cleanup: (() => void)[] = [];
let applying = false;
let bindingInstalled = false;
/** Project this window wants open; set before openProject() has finished */
let wantedProjectId: string | null = null;
/** Counts openProject()/closeProject() calls, so an open that is still waiting notices it is outdated */
let openRun = 0;
/** Look of another device, for a browser projector that belongs to one of its windows */
let foreignLook: Record<string, unknown> | null = null;
const beforeCloseHooks = new Set<() => void>();

function pick(source: Record<string, unknown>, keys: readonly string[]) {
	return Object.fromEntries(keys.map((key) => [key, source[key]]));
}

function storeValues(store: ReturnType<typeof useStore>) {
	const settings = store.settings as unknown as Record<string, unknown>;
	return {
		...pick(settings, PAGE_KEYS.filter((k) => k !== "speed")),
		...pick(settings, GLOBAL_KEYS),
		speed: store.speed
	} as Record<string, unknown>;
}

function canWriteSettings(store: ReturnType<typeof useStore>) {
	return !!docRef.value && !!state.pageId && state.role === "main" && !store.isClientMode;
}

/** Where the playback state of this window is (needs an open page) */
function channel() {
	return playbackChannel(state.pageId!, state.group);
}

/** Doc → store (current page + globals) */
function applyDocToStore() {
	const doc = docRef.value;
	if (!doc || !state.pageId) return;
	const store = useStore();
	applying = true;
	try {
		const own = state.look === "device" ? foreignLook ?? deviceLook() : {};
		const { theme, ...ownStyle } = state.ownStyle ?? {};
		const playback = readPlayback(doc, channel());
		const scrolling = state.group
			? Object.fromEntries(Object.entries({ direction: playback?.direction, speed: playback?.speed }).filter(([, value]) => value !== undefined))
			: {};
		store.importSettings({ ...readGlobals(doc), ...readPageSettings(doc, state.pageId), ...own, ...ownStyle, ...scrolling });
		store.playState = !!playback?.playing;
		if (theme) setProjectTheme(theme);
		// Without a project theme the default one of this device is used and edited
		else if (state.look === "device") leaveProjectTheme();
		else setProjectTheme(parseProjectTheme(readTheme(doc)));
	} finally {
		applying = false;
	}
}

/** Switches between the look of the project and the one of this (or the given) device */
function setLook(look: ProjectLook, foreign: Record<string, unknown> | null = null) {
	state.look = look;
	foreignLook = foreign;
	applyDocToStore();
}

/** Gives this window a look of its own; null = back to the one of the project (or device) */
function setOwnStyle(style: OwnStyle | null) {
	state.ownStyle = style;
	applyDocToStore();
}

/** Changes the scroll group; what else belongs to that is in useScrollEngine (joinScrollGroup) */
function setScrollGroup(group: string | null) {
	state.group = group;
	const awareness = awarenessRef.value;
	const view = awareness?.getLocalState()?.view as Record<string, unknown> | undefined;
	if (view) awareness!.setLocalStateField("view", { ...view, group });
	applyDocToStore();
}

/** Direction or speed for everything that scrolls with this window */
function setScrolling(values: { direction?: boolean, speed?: number }) {
	const doc = docRef.value;
	if (!doc || !state.pageId) return;
	if (state.group) {
		setPlayback(doc, channel(), values);
		return;
	}
	const page = pagesMap(doc).get(state.pageId);
	for (const [key, value] of Object.entries(values)) {
		if (key === "speed" && state.look === "device") {
			// The look of another device is changed there
			if (!foreignLook) saveDeviceLook({ ...deviceLook(), speed: value });
		} else if (page?.get(key) !== value) {
			page?.set(key, value);
		}
	}
	applyDocToStore();
}

/** An edit in this window is meant for the project: it replaces what a remote gave the window */
function dropEditedStyle(values: Record<string, unknown>, theme: object | null) {
	if (!state.ownStyle) return;
	const kept = Object.entries(state.ownStyle).filter(([key, value]) => (key === "theme"
		? JSON.stringify(value) === JSON.stringify(theme)
		: value === values[key]));
	if (kept.length < Object.keys(state.ownStyle).length) state.ownStyle = kept.length ? Object.fromEntries(kept) as OwnStyle : null;
}

/** Store → doc, installed once per window */
function installBinding() {
	if (bindingInstalled) return;
	bindingInstalled = true;
	const store = useStore();
	effectScope(true).run(() => {
		// One transaction for all of it: every change of the doc is read back into the store, so a theme
		// saved without its colours would bring the old colours back
		watch([() => storeValues(store), useProjectTheme()] as const, ([values, theme]) => {
			const doc = docRef.value;
			if (applying || !doc || !canWriteSettings(store)) return;
			const page = pagesMap(doc).get(state.pageId!);
			if (!page) return;
			dropEditedStyle(values, theme);
			const { theme: ownTheme, ...own } = state.ownStyle ?? {};
			if (state.group) {
				const { direction, speed } = values as { direction: boolean, speed: number };
				const current = { direction: page.get("direction"), speed: page.get("speed"), ...readPlayback(doc, channel()) };
				if (current.direction !== direction || current.speed !== speed) setPlayback(doc, channel(), { direction, speed });
			}
			/** Belongs to this window or its scroll group */
			const isOwn = (key: string) => key in own || (!!state.group && (key === "direction" || key === "speed"));
			if (state.look === "device") {
				if (!isOwn("direction") && page.get("direction") !== values.direction) page.set("direction", values.direction);
				saveDeviceLook({ ...deviceLook(), ...Object.fromEntries(Object.entries(values).filter(([key]) => !isOwn(key))) });
				return;
			}
			const globals = projectMap(doc);
			doc.transact(() => {
				for (const key of PAGE_KEYS) {
					if (!isOwn(key) && values[key] !== undefined && page.get(key) !== values[key]) page.set(key, values[key]);
				}
				for (const key of GLOBAL_KEYS) {
					if (!isOwn(key) && values[key] !== undefined && globals.get(key) !== values[key]) globals.set(key, values[key]);
				}
				if (theme && !ownTheme && JSON.stringify(theme) !== JSON.stringify(readTheme(doc))) writeTheme(doc, theme);
			});
		});

		// Another window of this device changed its look (key null: storage cleared)
		useEventListener(window, "storage", ({ key }) => {
			if (state.look === "device" && !foreignLook && (key === PROJECT_DEFAULTS_KEY || key === null)) applyDocToStore();
		});

		// A phone that was locked keeps dead connections: without this it would miss everything for up to 30 s
		useEventListener(document, "visibilitychange", () => {
			if (document.hidden || !provider?.wsconnected || Date.now() - provider.wsLastMessageReceived < STALE_CONNECTION) return;
			provider.disconnect();
			provider.connect();
		});

		watch(() => store.playState, (playing) => {
			const doc = docRef.value;
			if (applying || !doc || !state.pageId || !!readPlayback(doc, channel())?.playing === playing) return;
			setPlayback(doc, channel(), { playing, driver: null });
		});
	});
}

function refreshPages() {
	const doc = docRef.value;
	if (!doc) return;
	state.pages = listPages(doc);
	if (state.pageId && !state.pages.some((p) => p.id === state.pageId)) {
		setPage(state.pages[0]?.id ?? null);
	}
}

function randomColor() {
	return USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
}

function waitForSync(p: WebsocketProvider) {
	return new Promise<void>((resolve) => {
		if (p.synced) return resolve();
		const handler = (synced: boolean) => {
			if (!synced) return;
			p.off("sync", handler);
			resolve();
		};
		p.on("sync", handler);
	});
}

function defaultPageName(index: number) {
	return useNuxtApp().$i18n.t("pages.defaultName", { n: index });
}

function setPage(pageId: string | null) {
	state.pageId = pageId;
	if (pageId && state.projectId && state.role === "main" && import.meta.client) {
		try {
			localStorage.setItem(LAST_PAGE_KEY + state.projectId, pageId);
		} catch {
			// Remembering the page is optional (storage full or blocked)
		}
	}
	applyDocToStore();
	const awareness = awarenessRef.value;
	if (awareness) {
		const view = awareness.getLocalState()?.view as Record<string, unknown> | undefined;
		awareness.setLocalStateField("view", { ...(view ?? {}), pageId, group: state.group, anchor: null });
	}
}

/** Releases the open document with its connection */
function teardown() {
	for (const hook of beforeCloseHooks) {
		try {
			hook();
		} catch (e) {
			console.error(e);
		}
	}
	for (const fn of cleanup) fn();
	cleanup = [];
	provider?.destroy();
	provider = null;
	idb?.destroy();
	idb = null;
	ownAwareness?.destroy();
	ownAwareness = null;
	docRef.value?.destroy();
	docRef.value = null;
	awarenessRef.value = null;
	state.projectId = null;
	state.pageId = null;
	state.pages = [];
	state.synced = false;
	state.status = "idle";
	state.look = "project";
	state.ownStyle = null;
	state.group = null;
	foreignLook = null;
	leaveProjectTheme();
}

/**
 * Closes the open project. With `projectId` only if that project is still the
 * wanted one: with page transitions the next project page is already mounted
 * when the previous one unmounts. Returns whether it was closed.
 */
function closeProject(projectId?: string) {
	if (projectId !== undefined && wantedProjectId !== projectId) return false;
	openRun++;
	wantedProjectId = null;
	teardown();
	return true;
}

interface OpenOptions {
	serverUrl?: string
	pageId?: string | null
	role?: WindowRole
	look?: ProjectLook
	ownStyle?: OwnStyle | null
	group?: string | null
}

/** Opens a project; false if it was closed or replaced by another one while opening */
async function openProject(projectId: string, options: OpenOptions = {}): Promise<boolean> {
	const run = ++openRun;
	const outdated = () => run !== openRun;
	wantedProjectId = projectId;
	await initServerTarget();
	if (outdated()) return false;
	teardown();
	installBinding();

	const network = useNetworkStore();
	const base = resolveServerUrl(options.serverUrl);
	state.projectId = projectId;
	state.serverUrl = options.serverUrl ?? "";
	state.role = options.role ?? "main";
	state.look = options.look ?? "project";
	state.ownStyle = options.ownStyle ?? null;
	state.group = options.group ?? null;
	state.status = base ? "connecting" : "offline";

	if (base) {
		// REST check first: tells "password required" and "not found" apart from network problems
		try {
			await apiFetch(`/api/projects/${encodeURIComponent(projectId)}`, { timeoutMs: METADATA_TIMEOUT }, base);
		} catch (e) {
			if (outdated()) return false;
			state.status = e instanceof AuthRequiredError
				? "unauthorized"
				: (e as Error).message === "Project not found" ? "notFound" : "error";
			if (state.status !== "error") throw e;
		}
		if (outdated()) return false;
	}

	const doc = new Y.Doc();
	docRef.value = doc;

	if (base) {
		const token = getServerToken(base);
		const p = new WebsocketProvider(toWsUrl(base, "/sync"), projectId, doc, {
			params: token ? { token } : {},
			disableBc: true,
			maxBackoffTime: 4000,
			// The server does not echo awareness to its sender, so a window that is alone in a project receives
			// nothing and y-websocket would reconnect after 30 s of silence. Sync requests are always answered.
			resyncInterval: 20_000
		});
		provider = p;
		awarenessRef.value = p.awareness;
		p.on("status", ({ status }) => {
			state.status = status === "connected" ? "connected" : status === "connecting" ? "connecting" : "disconnected";
		});
	} else {
		ownAwareness = new Awareness(doc);
		awarenessRef.value = ownAwareness;
		idb = new IndexeddbPersistence(`telecat-${projectId}`, doc);
	}

	const awareness = awarenessRef.value!;
	awareness.setLocalState({
		user: { name: network.instanceName, color: randomColor() },
		instanceId: network.instanceId,
		role: state.role,
		view: { pageId: null, group: state.group, anchor: null, seq: 0, preview: true }
	});
	// Awareness changes 20×/s while a page plays (scroll anchors). The UI only
	// cares about who is where, so only re-render when that actually changed.
	let awarenessSignature = "";
	const onAwareness = () => {
		const parts: string[] = [];
		for (const [id, s] of awareness.getStates()) {
			const view = s?.view as { pageId?: string, visible?: boolean } | undefined;
			const user = s?.user as { name?: string, color?: string } | undefined;
			parts.push(`${id}:${view?.pageId ?? ""}:${view?.visible ?? ""}:${s?.role ?? ""}:${user?.name ?? ""}:${user?.color ?? ""}`);
		}
		const signature = parts.sort().join("|");
		if (signature === awarenessSignature) return;
		awarenessSignature = signature;
		state.awarenessTick++;
	};
	awareness.on("change", onAwareness);
	cleanup.push(() => awareness.off("change", onAwareness));

	if (provider) await waitForSync(provider);
	else await idb!.whenSynced;
	if (outdated()) return false;
	state.synced = true;

	if (isDocEmpty(doc) && state.role === "main") {
		let legacy: Record<string, unknown> | null = null;
		if (!base) {
			legacy = (await useLocalProjects().getLocalProject(projectId))?.data ?? null;
			if (outdated()) return false;
		}
		initDocFromLegacy(doc, legacy ?? newProjectData(), defaultPageName(1));
	}

	const onPages = () => refreshPages();
	const onPageSettings = () => applyDocToStore();
	pagesMap(doc).observeDeep(onPages);
	pagesMap(doc).observeDeep(onPageSettings);
	projectMap(doc).observe(onPageSettings);
	const order = doc.getArray<string>("pageOrder");
	order.observe(onPages);
	const onPlayback = (event: Y.YMapEvent<unknown>) => {
		state.awarenessTick++;
		if (state.pageId && playbackChanged(event.keysChanged, channel(), ["playing", "direction", "speed"])) applyDocToStore();
	};
	playbackMap(doc).observe(onPlayback);
	cleanup.push(() => {
		pagesMap(doc).unobserveDeep(onPages);
		pagesMap(doc).unobserveDeep(onPageSettings);
		projectMap(doc).unobserve(onPageSettings);
		order.unobserve(onPages);
		playbackMap(doc).unobserve(onPlayback);
	});

	state.pages = listPages(doc);
	const remembered = import.meta.client ? localStorage.getItem(LAST_PAGE_KEY + projectId) : null;
	const wanted = [options.pageId, state.role === "main" ? remembered : null]
		.find((id) => id && state.pages.some((p) => p.id === id));
	setPage(wanted ?? state.pages[0]?.id ?? null);
	applyThemeFromStore(useStore());
	return true;
}

// ---------- page operations (main window) ----------

function addPage(name?: string) {
	const doc = docRef.value;
	if (!doc) return null;
	const settings = state.pageId ? readPageSettings(doc, state.pageId) : undefined;
	const id = addPageToDoc(doc, {
		name: name?.trim() || defaultPageName(state.pages.length + 1),
		settings: settings as Partial<Record<PageKey, unknown>> | undefined,
		html: "",
		after: state.pageId
	});
	refreshPages();
	setPage(id);
	return id;
}

function renamePage(pageId: string, name: string) {
	if (docRef.value && name.trim()) renamePageInDoc(docRef.value, pageId, name.trim());
}

function duplicatePage(pageId: string) {
	const doc = docRef.value;
	if (!doc) return null;
	const source = state.pages.find((p) => p.id === pageId);
	const id = duplicatePageInDoc(doc, pageId, `${source?.name ?? ""} (2)`.trim());
	if (id) {
		refreshPages();
		setPage(id);
	}
	return id;
}

function deletePage(pageId: string) {
	const doc = docRef.value;
	if (!doc || state.pages.length <= 1) return;
	const index = state.pages.findIndex((p) => p.id === pageId);
	deletePageFromDoc(doc, pageId);
	refreshPages();
	if (state.pageId === pageId || !state.pageId) {
		setPage(state.pages[Math.max(0, index - 1)]?.id ?? null);
	}
}

function movePage(pageId: string, delta: number) {
	if (docRef.value) movePageInDoc(docRef.value, pageId, delta);
}

export function stepPage(delta: number) {
	const index = state.pages.findIndex((p) => p.id === state.pageId);
	const next = state.pages[index + delta];
	if (next) setPage(next.id);
}

/** Runs before the doc is closed (e.g. to persist the scroll position) */
export function onBeforeProjectClose(hook: () => void) {
	beforeCloseHooks.add(hook);
	return () => beforeCloseHooks.delete(hook);
}

export function useProjectSession() {
	return {
		state,
		doc: docRef,
		awareness: awarenessRef,
		openProject,
		closeProject,
		setLook,
		setOwnStyle,
		setScrollGroup,
		setScrolling,
		setPage,
		addPage,
		renamePage,
		duplicatePage,
		deletePage,
		movePage,
		stepPage
	};
}
