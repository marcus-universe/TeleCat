import type { Ref } from "vue";
import type { RemoteCommand, SessionStatus } from "@/composables/project/remoteProtocol";
import { pagesMap, playbackMap, setPlayback, START_ANCHOR } from "@/composables/project/projectDoc";
import { PAGE_LEVEL_COMMANDS } from "@/composables/project/remoteProtocol";
import { useBookmarks } from "@/composables/project/useBookmarks";
import { stepPage, useProjectSession } from "@/composables/project/useProjectSession";
import { useProjector } from "@/composables/useProjector";
import { normalizeRotation } from "@/composables/useRotation";
import { useScrollEngine } from "@/composables/useScrollEngine";
import { useTelecatServer } from "@/composables/useTelecatServer";
import { useStore } from "@/stores/store";

const SPEED_STEP = 10;
const STATUS_DELAY = 120;
/** Past the last block: resolves to the end of the page in any layout */
const END_ANCHOR = { block: Number.MAX_SAFE_INTEGER, offset: 1 };

function clampSpeed(value: number) {
	return Math.min(150, Math.max(1, value));
}

/**
 * Instance side of the remote control, used by the project page:
 * executes commands from remotes and reports the live state they display.
 */
export function useRemoteHost(projectId: Ref<string>) {
	const { t } = useI18n();
	const store = useStore();
	const session = useProjectSession();
	const engine = useScrollEngine();
	const bookmarks = useBookmarks();
	const { projectors, isOpen } = useProjector();
	const { onWsMessage, sendSessionStatus } = useTelecatServer();

	function isForThisProject(data: Record<string, unknown>) {
		return !data.projectId || data.projectId === projectId.value;
	}

	/** Command for the page the main window shows */
	function mainCommand(command: RemoteCommand, value: unknown) {
		switch (command) {
			case "togglePlay":
				engine.handleControlCommand(store.playState ? "stop" : "play");
				break;
			case "speedUp":
				store.setSpeed(store.speed + SPEED_STEP);
				break;
			case "speedDown":
				store.setSpeed(store.speed - SPEED_STEP);
				break;
			case "setSpeed":
				if (Number.isFinite(Number(value))) store.setSpeed(Number(value));
				break;
			case "nextPage":
				stepPage(1);
				break;
			case "prevPage":
				stepPage(-1);
				break;
			case "togglePreview":
				store.switchPreviewState();
				break;
			case "toggleMirrorX":
				store.toggleMirroredX();
				break;
			case "toggleMirrorY":
				store.toggleMirroredY();
				break;
			case "setRotation":
				store.settings.rotation = normalizeRotation(value);
				break;
			case "gotoBookmark": {
				const bookmark = bookmarks.all.value.find((b) => b.id === value);
				if (bookmark) bookmarks.jump(bookmark);
				break;
			}
			default:
				engine.handleControlCommand(command);
		}
	}

	/**
	 * Command for a page this window does not show (a projector's page): it is
	 * written to the document, the windows showing the page react to that.
	 */
	function pageCommand(pageId: string, command: RemoteCommand, value: unknown) {
		const doc = session.doc.value;
		const page = doc ? pagesMap(doc).get(pageId) : null;
		if (!doc || !page || !PAGE_LEVEL_COMMANDS.includes(command)) return;
		const playing = !!playbackMap(doc).get(pageId)?.playing;
		const speed = Number(page.get("speed") ?? store.speed);
		const jumpSeq = Date.now();
		switch (command) {
			case "play":
				setPlayback(doc, pageId, { playing: true });
				break;
			case "stop":
				setPlayback(doc, pageId, { playing: false });
				break;
			case "togglePlay":
				setPlayback(doc, pageId, { playing: !playing });
				break;
			case "jumpStart":
				setPlayback(doc, pageId, { playing: false, anchor: START_ANCHOR, jumpSeq });
				break;
			case "jumpEnd":
				setPlayback(doc, pageId, { playing: false, anchor: END_ANCHOR, jumpSeq });
				break;
			case "toggleDirection":
				page.set("direction", !page.get("direction"));
				break;
			case "speedUp":
				page.set("speed", clampSpeed(speed + SPEED_STEP));
				break;
			case "speedDown":
				page.set("speed", clampSpeed(speed - SPEED_STEP));
				break;
			case "setSpeed":
				if (Number.isFinite(Number(value))) page.set("speed", clampSpeed(Number(value)));
				break;
			case "gotoBookmark": {
				const bookmark = bookmarks.all.value.find((b) => b.id === value && b.pageId === pageId);
				if (bookmark) setPlayback(doc, pageId, { anchor: bookmark.anchor, jumpSeq });
				break;
			}
		}
	}

	/** Page a projector shows: its own, or the main window's when it follows */
	function projectorPage(projectorId: unknown) {
		const projector = projectors.find((p) => p.id === projectorId);
		if (!projector) return undefined;
		const own = projector.pageId && session.state.pages.some((p) => p.id === projector.pageId) ? projector.pageId : null;
		return own ?? session.state.pageId;
	}

	onWsMessage("control:command", async (data) => {
		if (!isForThisProject(data) || typeof data.command !== "string") return;
		const command = data.command as RemoteCommand;
		if (data.projectorId !== undefined) {
			const pageId = projectorPage(data.projectorId);
			if (!pageId) return;
			if (pageId !== session.state.pageId) {
				pageCommand(pageId, command, data.value);
				return;
			}
		} else if (typeof data.pageId === "string" && data.pageId !== session.state.pageId) {
			if (!session.state.pages.some((p) => p.id === data.pageId)) return;
			session.setPage(data.pageId);
			await nextTick();
		}
		mainCommand(command, data.value);
	});

	onWsMessage("control:page", (data) => {
		if (!isForThisProject(data)) return;
		const known = typeof data.pageId === "string" && session.state.pages.some((p) => p.id === data.pageId);
		if (data.projectorId !== undefined) {
			const projector = projectors.find((p) => p.id === data.projectorId);
			// null = follow the main window again
			if (projector && (known || data.pageId === null)) projector.pageId = (data.pageId as string | null);
			return;
		}
		if (known) session.setPage(data.pageId as string);
	});

	// ---------- live status for remotes ----------

	const docTick = ref(0);
	let observed: ReturnType<typeof playbackMap> | null = null;
	let observedPages: ReturnType<typeof pagesMap> | null = null;
	const bump = () => docTick.value++;

	watch(session.doc, (doc) => {
		observed?.unobserve(bump);
		observedPages?.unobserveDeep(bump);
		observed = doc ? playbackMap(doc) : null;
		observedPages = doc ? pagesMap(doc) : null;
		observed?.observe(bump);
		observedPages?.observeDeep(bump);
		bump();
	}, { immediate: true });

	function buildStatus(): SessionStatus {
		void docTick.value;
		const doc = session.doc.value;
		const pages = session.state.pages.map((page) => {
			const settings = doc ? pagesMap(doc).get(page.id) : null;
			return {
				id: page.id,
				name: page.name,
				playing: !!(doc && playbackMap(doc).get(page.id)?.playing),
				speed: Number(settings?.get("speed") ?? store.speed),
				direction: settings?.get("direction") !== false
			};
		});
		return {
			pageId: session.state.pageId,
			playing: store.playState,
			speed: store.speed,
			direction: store.settings.direction,
			preview: store.previewState,
			rotation: store.settings.rotation,
			mirroredX: store.settings.mirroredX,
			mirroredY: store.settings.mirroredY,
			pages,
			bookmarks: bookmarks.all.value.map((b) => ({ id: b.id, name: b.name, pageId: b.pageId })),
			projectors: projectors.map((p, index) => ({
				id: p.id,
				name: t("projector.numbered", { n: index + 1 }),
				pageId: projectorPage(p.id) ?? null,
				followsMain: !p.pageId,
				open: isOpen(p.id)
			}))
		};
	}

	let timer: ReturnType<typeof setTimeout> | null = null;
	let lastSent = "";

	watch(buildStatus, (status) => {
		if (!session.state.synced) return;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			const json = JSON.stringify(status);
			if (json === lastSent) return;
			lastSent = json;
			sendSessionStatus(status);
		}, STATUS_DELAY);
	}, { deep: true, immediate: true });

	onUnmounted(() => {
		if (timer) clearTimeout(timer);
		observed?.unobserve(bump);
		observedPages?.unobserveDeep(bump);
	});
}
