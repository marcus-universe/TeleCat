import type { PageInfo, PageKey, PlaybackState } from "./projectDoc";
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
import { newProjectData } from "./projectDefaults";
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
	playbackMap,
	projectMap,
	readGlobals,
	readPageSettings,
	readTheme,
	renamePage as renamePageInDoc,
	setPlayback,
	writeTheme
} from "./projectDoc";
import { AuthRequiredError, getServerToken, initServerTarget, resolveServerUrl, toWsUrl } from "./serverTarget";

/**
 * The project open in this window: one Y.Doc synced with the selected server
 * (or IndexedDB when there is no server), the page this window shows, and the
 * binding between the doc and the Pinia store. Every window (main window,
 * each projector, every browser tab) has its own session and awareness id.
 */

export type SessionStatus = "idle" | "connecting" | "connected" | "disconnected" | "offline" | "unauthorized" | "notFound" | "error";
export type WindowRole = "main" | "projector";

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

/** Doc → store (current page + globals) */
function applyDocToStore() {
	const doc = docRef.value;
	if (!doc || !state.pageId) return;
	const store = useStore();
	applying = true;
	try {
		store.importSettings({ ...readGlobals(doc), ...readPageSettings(doc, state.pageId) });
		store.playState = !!playbackMap(doc).get(state.pageId)?.playing;
		setProjectTheme(parseProjectTheme(readTheme(doc)));
	} finally {
		applying = false;
	}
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
			const globals = projectMap(doc);
			doc.transact(() => {
				for (const key of PAGE_KEYS) {
					if (values[key] !== undefined && page.get(key) !== values[key]) page.set(key, values[key]);
				}
				for (const key of GLOBAL_KEYS) {
					if (values[key] !== undefined && globals.get(key) !== values[key]) globals.set(key, values[key]);
				}
				if (theme && JSON.stringify(theme) !== JSON.stringify(readTheme(doc))) writeTheme(doc, theme);
			});
		});

		watch(() => store.playState, (playing) => {
			const doc = docRef.value;
			if (applying || !doc || !state.pageId || state.role !== "main") return;
			const current = playbackMap(doc).get(state.pageId);
			if (!!current?.playing === playing) return;
			const awareness = awarenessRef.value;
			setPlayback(doc, state.pageId, playing
				? { playing, driver: awareness?.clientID ?? null }
				: { playing });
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

export function setPage(pageId: string | null) {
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
		awareness.setLocalStateField("view", { ...(view ?? {}), pageId, anchor: null });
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
	leaveProjectTheme();
}

/**
 * Closes the open project. With `projectId` only if that project is still the
 * wanted one: with page transitions the next project page is already mounted
 * when the previous one unmounts. Returns whether it was closed.
 */
export function closeProject(projectId?: string) {
	if (projectId !== undefined && wantedProjectId !== projectId) return false;
	openRun++;
	wantedProjectId = null;
	teardown();
	return true;
}

/** Opens a project; false if it was closed or replaced by another one while opening */
export async function openProject(projectId: string, options: { serverUrl?: string, pageId?: string | null, role?: WindowRole } = {}): Promise<boolean> {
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
		view: { pageId: null, anchor: null, seq: 0, preview: true }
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
	const onPlayback = (event: Y.YMapEvent<PlaybackState>) => {
		state.awarenessTick++;
		if (state.pageId && event.keysChanged.has(state.pageId)) applyDocToStore();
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

export function addPage(name?: string) {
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

export function renamePage(pageId: string, name: string) {
	if (docRef.value && name.trim()) renamePageInDoc(docRef.value, pageId, name.trim());
}

export function duplicatePage(pageId: string) {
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

export function deletePage(pageId: string) {
	const doc = docRef.value;
	if (!doc || state.pages.length <= 1) return;
	const index = state.pages.findIndex((p) => p.id === pageId);
	deletePageFromDoc(doc, pageId);
	refreshPages();
	if (state.pageId === pageId || !state.pageId) {
		setPage(state.pages[Math.max(0, index - 1)]?.id ?? null);
	}
}

export function movePage(pageId: string, delta: number) {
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
		setPage,
		addPage,
		renamePage,
		duplicatePage,
		deletePage,
		movePage,
		stepPage
	};
}
