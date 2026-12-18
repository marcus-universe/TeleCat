import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import type { PlaybackState, ScrollAnchor } from "@/composables/project/projectDoc";
import { effectScope } from "vue";
import { pagesMap, playbackMap, setPlayback, START_ANCHOR } from "@/composables/project/projectDoc";
import { onBeforeProjectClose, useProjectSession } from "@/composables/project/useProjectSession";
import { useStore } from "@/stores/store";

/**
 * Scroll engine, one per window (module singleton).
 *
 * The scroll position of every page is a layout-independent anchor
 * (top visible block + fraction inside it), so windows with different sizes,
 * fonts, mirroring or rotation show the same spot.
 *  - While a page plays, exactly one window scrolls it (the "driver": the window
 *    that pressed play, else the one with the lowest awareness id). It publishes
 *    its anchor ~20×/s via Yjs awareness; all other windows on that page follow.
 *  - Manual scrolling is published the same way and moves the other windows.
 *  - The anchor is stored in the doc (playback map) when stopping, after manual
 *    scrolling and every 2 s while playing, so it survives restarts and is the
 *    start position when a window switches to the page.
 */

const PUBLISH_INTERVAL = 50;
const PERSIST_INTERVAL = 2000;
const MANUAL_PERSIST_DELAY = 400;
const USER_INPUT_WINDOW = 350;

interface ViewState {
	pageId: string | null
	anchor: ScrollAnchor | null
	seq: number
	preview: boolean
	manual: boolean
	/** Hidden windows (background tabs) are only chosen as driver if nothing else shows the page */
	visible?: boolean
}

let installed = false;
let rafId: number | null = null;
let timerId: ReturnType<typeof setTimeout> | null = null;
let lastTs = 0;
let pos = 0;
let expectedY = -1;
let seq = 0;
let lastPublish = 0;
let lastPersist = 0;
let userInputUntil = 0;
let manualPersistTimer: ReturnType<typeof setTimeout> | null = null;
let followTarget: ScrollAnchor | null = null;
/** Anchor of what this window currently shows (restored after layout changes) */
let currentAnchor: ScrollAnchor | null = null;
let contentReady = false;
/** Last remote jump request applied on the current page (see PlaybackState.jumpSeq) */
let seenJumpSeq = 0;
const appliedSeq = new Map<number, number>();
let resizeObserver: ResizeObserver | null = null;
/** Editor element currently watched for size changes (released on page switch, else the old DOM leaks) */
let observedEl: HTMLElement | null = null;

function observeContent(el: HTMLElement | null) {
	if (observedEl === el) return;
	if (observedEl) resizeObserver?.unobserve(observedEl);
	observedEl = el;
	if (el) resizeObserver?.observe(el);
}

function contentEl(): HTMLElement | null {
	return document.querySelector(".markdown-editor .ProseMirror");
}

/**
 * Scroll port. Normally the window scrolls. A rotated prompter view is its own
 * scroll container (`.markdown-editor.is-rotated`), measured in its local,
 * unrotated coordinates, so anchors and speeds stay the same at any rotation.
 */
function port(): HTMLElement | null {
	return document.querySelector<HTMLElement>(".markdown-editor.is-rotated");
}

function scrollPos() {
	const p = port();
	return p ? p.scrollTop : window.scrollY;
}

function viewExtent() {
	const p = port();
	return p ? p.clientHeight : window.innerHeight;
}

/** Offset of an element inside the port, ignoring transforms */
function offsetWithin(el: HTMLElement, container: HTMLElement) {
	let top = 0;
	let node: HTMLElement | null = el;
	while (node && node !== container) {
		top += node.offsetTop;
		node = node.offsetParent as HTMLElement | null;
	}
	return top;
}

function blockTop(el: Element) {
	const p = port();
	if (p) return offsetWithin(el as HTMLElement, p);
	return el.getBoundingClientRect().top + window.scrollY;
}

function blockHeight(el: Element) {
	return port() ? (el as HTMLElement).offsetHeight : el.getBoundingClientRect().height;
}

function maxScroll() {
	const p = port();
	if (p) return Math.max(0, p.scrollHeight - p.clientHeight);
	return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

/**
 * Document y of the top edge of a box given in viewport coordinates
 * (e.g. from ProseMirror's coordsAtPos), also inside a rotated port.
 */
function docYFromRect(rect: { left: number, right: number, top: number, bottom: number }) {
	const p = port();
	if (!p) return rect.top + window.scrollY;
	const box = p.getBoundingClientRect();
	const rotation = Number(p.dataset.rotation);
	// Where the port's local "up" points on screen: 90° → right, 180° → down, 270° → left
	const local = rotation === 90
		? box.right - rect.right
		: rotation === 180
			? box.bottom - rect.bottom
			: rotation === 270 ? rect.left - box.left : rect.top - box.top;
	return local + p.scrollTop;
}

function blockExtent(blocks: HTMLCollection, i: number) {
	const top = blockTop(blocks[i]!);
	const next = blocks[i + 1];
	const height = next ? blockTop(next) - top : blockHeight(blocks[i]!);
	return { top, height: Math.max(1, height) };
}

function anchorFromY(y: number): ScrollAnchor | null {
	const el = contentEl();
	if (!el) return null;
	const blocks = el.children;
	if (blocks.length === 0) return { block: 0, offset: 0 };
	let lo = 0;
	let hi = blocks.length - 1;
	let found = 0;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (blockTop(blocks[mid]!) <= y) {
			found = mid;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	const { top, height } = blockExtent(blocks, found);
	// Above the first line the offset counts in gaps, not in block heights: -1 is the very top in every window
	if (y < top && top > 0) return { block: found, offset: Math.round(((y - top) / top) * 10000) / 10000 };
	return { block: found, offset: Math.round(((y - top) / height) * 10000) / 10000 };
}

function yFromAnchor(anchor: ScrollAnchor): number {
	const el = contentEl();
	if (!el || el.children.length === 0) return 0;
	const index = Math.min(Math.max(0, anchor.block), el.children.length - 1);
	const { top, height } = blockExtent(el.children, index);
	return Math.min(maxScroll(), Math.max(0, top + anchor.offset * (anchor.offset < 0 ? top : height)));
}

function scrollToY(y: number) {
	const clamped = Math.min(maxScroll(), Math.max(0, y));
	pos = clamped;
	expectedY = clamped;
	const p = port();
	if (p) p.scrollTop = clamped;
	else window.scrollTo({ top: clamped, behavior: "instant" as ScrollBehavior });
}

/** px per second; matches the former "1px every (100 − speed) ms" timer */
function pixelsPerSecond(speed: number) {
	return 1000 / Math.max(4, 100 - speed);
}

function session() {
	return useProjectSession();
}

function awareness(): Awareness | null {
	return session().awareness.value;
}

function myView(): ViewState | null {
	return (awareness()?.getLocalState()?.view as ViewState | undefined) ?? null;
}

function windowsOnPage(pageId: string) {
	const a = awareness();
	if (!a) return [];
	const result: { id: number, view: ViewState }[] = [];
	for (const [id, s] of a.getStates()) {
		const view = s?.view as ViewState | undefined;
		if (view?.pageId === pageId) result.push({ id, view });
	}
	return result;
}

function electedDriver(pageId: string): number | null {
	const doc = session().doc.value;
	const all = windowsOnPage(pageId);
	const rank = (w: { view: ViewState }) => (w.view.preview ? 2 : 0) + (w.view.visible !== false ? 1 : 0);
	const best = Math.max(-1, ...all.map(rank));
	const candidates = all.filter((w) => rank(w) === best);
	if (candidates.length === 0) return null;
	const wanted = doc ? playbackMap(doc).get(pageId)?.driver : null;
	if (wanted != null && candidates.some((w) => w.id === wanted)) return wanted;
	return Math.min(...candidates.map((w) => w.id));
}

function isDriver() {
	const { state } = session();
	const a = awareness();
	return !!a && !!state.pageId && electedDriver(state.pageId) === a.clientID;
}

function publish(anchor: ScrollAnchor | null, manual: boolean) {
	const a = awareness();
	const { state } = session();
	if (!a || !anchor) return;
	const store = useStore();
	seq++;
	lastPublish = performance.now();
	a.setLocalStateField("view", {
		pageId: state.pageId,
		anchor,
		seq,
		preview: store.previewState,
		manual,
		visible: !document.hidden
	} satisfies ViewState);
}

function persist(anchor: ScrollAnchor | null) {
	const doc = session().doc.value;
	const { state } = session();
	if (!doc || !state.pageId || !anchor) return;
	lastPersist = performance.now();
	setPlayback(doc, state.pageId, { anchor });
}

function schedulePersistAfterManual() {
	if (manualPersistTimer) clearTimeout(manualPersistTimer);
	manualPersistTimer = setTimeout(() => {
		manualPersistTimer = null;
		persist(currentAnchor);
	}, MANUAL_PERSIST_DELAY);
}

function onEndReached() {
	const doc = session().doc.value;
	const { state } = session();
	if (!doc || !state.pageId) return;
	const page = pagesMap(doc).get(state.pageId);
	doc.transact(() => {
		page?.set("direction", !page.get("direction"));
		setPlayback(doc, state.pageId!, { playing: false, anchor: currentAnchor ?? START_ANCHOR });
	});
	publish(currentAnchor, true);
}

function tick(ts: number) {
	rafId = null;
	timerId = null;
	const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0;
	lastTs = ts;
	const store = useStore();
	const { state } = session();
	const ready = contentReady && !!state.pageId;
	const userActive = Date.now() < userInputUntil;
	let keepRunning = false;

	if (ready && store.playState && store.previewState && isDriver()) {
		keepRunning = true;
		if (userActive) {
			pos = scrollPos();
		} else {
			const direction = store.settings.direction ? 1 : -1;
			scrollToY(pos + direction * pixelsPerSecond(store.speed) * dt);
			currentAnchor = anchorFromY(scrollPos());
			const max = maxScroll();
			if ((direction > 0 && pos >= max - 0.5) || (direction < 0 && pos <= 0.5)) {
				onEndReached();
			}
		}
		if (ts - lastPublish >= PUBLISH_INTERVAL) publish(currentAnchor, false);
		if (ts - lastPersist >= PERSIST_INTERVAL) persist(currentAnchor);
	} else if (ready && followTarget && !userActive) {
		const target = yFromAnchor(followTarget);
		// Scroll offsets snap to whole pixels: ease on the fractional position, or small steps never arrive
		const actual = scrollPos();
		const from = Math.abs(pos - actual) < 1 ? pos : actual;
		const diff = target - from;
		if (Math.abs(diff) < 0.75) {
			currentAnchor = followTarget;
			if (!store.playState) followTarget = null;
		} else if (Math.abs(diff) > viewExtent()) {
			scrollToY(target);
			currentAnchor = followTarget;
		} else {
			scrollToY(from + diff * Math.min(1, dt * 12));
			currentAnchor = anchorFromY(scrollPos());
		}
		keepRunning = true;
	} else if (ready && store.playState) {
		// Playing, but another window drives: wait for its anchors
		keepRunning = true;
	}

	if (keepRunning) ensureLoop();
	else lastTs = 0;
}

function ensureLoop() {
	if (rafId !== null || timerId !== null || !import.meta.client) return;
	// Background tabs get no animation frames: keep driving with a timer there
	if (document.hidden) timerId = setTimeout(() => tick(performance.now()), 40);
	else rafId = requestAnimationFrame(tick);
}

/** Runs after the DOM of a freshly created editor has settled (also in hidden tabs) */
function afterRender(fn: () => void) {
	nextTick(() => setTimeout(fn, 30));
}

/** A remote window published its view */
function onAwarenessChange({ added, updated, removed }: { added: number[], updated: number[], removed: number[] }) {
	for (const id of removed) appliedSeq.delete(id);
	const a = awareness();
	const { state } = session();
	if (!a || !state.pageId) return;
	const store = useStore();
	const playing = store.playState;
	const driver = playing ? electedDriver(state.pageId) : null;
	for (const id of [...added, ...updated]) {
		if (id === a.clientID) continue;
		const view = a.getStates().get(id)?.view as ViewState | undefined;
		if (!view || view.pageId !== state.pageId || !view.anchor) continue;
		if (appliedSeq.get(id) === view.seq) continue;
		appliedSeq.set(id, view.seq);
		if (playing ? id === driver : view.manual) {
			followTarget = view.anchor;
			ensureLoop();
		}
	}
	// The driver may have changed (window closed / switched page)
	if (playing) ensureLoop();
}

function userScrolled() {
	const doc = session().doc.value;
	const { state } = session();
	const store = useStore();
	followTarget = null;
	pos = scrollPos();
	currentAnchor = anchorFromY(scrollPos());
	// Scrolling by hand during playback takes over driving this page
	const me = awareness()?.clientID ?? null;
	if (doc && state.pageId && store.playState && !isDriver() && playbackMap(doc).get(state.pageId)?.driver !== me) {
		setPlayback(doc, state.pageId, { driver: me });
	}
	if (performance.now() - lastPublish >= PUBLISH_INTERVAL / 2) publish(currentAnchor, true);
	schedulePersistAfterManual();
}

function onScroll(event: Event) {
	// Capturing listener: only the document or the rotated port count, not menus or panels
	if (event.target !== document && event.target !== port()) return;
	if (Math.abs(scrollPos() - expectedY) <= 1.5) return;
	expectedY = -1;
	if (Date.now() < userInputUntil) {
		userScrolled();
	} else {
		pos = scrollPos();
		currentAnchor = anchorFromY(scrollPos()) ?? currentAnchor;
	}
}

function markUserInput() {
	userInputUntil = Date.now() + USER_INPUT_WINDOW;
}

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
function onKeydown(event: KeyboardEvent) {
	const target = event.target as HTMLElement | null;
	if (target?.isContentEditable || target?.closest("input, textarea, select")) return;
	if (SCROLL_KEYS.has(event.key)) markUserInput();
}

function onPointerDown(event: PointerEvent) {
	// Scrollbar drag: pointer outside the client area
	if (event.clientX >= document.documentElement.clientWidth) markUserInput();
}

function onPointerMove(event: PointerEvent) {
	if (event.buttons && event.clientX >= document.documentElement.clientWidth - 24) markUserInput();
}

/** Restores the position after the content of a page was (re)rendered */
function restorePosition() {
	const { state } = session();
	const doc = session().doc.value;
	const a = awareness();
	if (!state.pageId || !doc) return;
	const store = useStore();
	let anchor: ScrollAnchor | null = null;
	// Live position of another window on this page wins (driver while playing)
	const others = windowsOnPage(state.pageId).filter((w) => w.id !== a?.clientID && w.view.anchor);
	if (others.length) {
		const driver = store.playState ? electedDriver(state.pageId) : null;
		anchor = (others.find((w) => w.id === driver) ?? others[0]!).view.anchor;
	}
	const stored = playbackMap(doc).get(state.pageId);
	seenJumpSeq = stored?.jumpSeq ?? 0;
	anchor ??= stored?.anchor ?? START_ANCHOR;
	scrollToY(yFromAnchor(anchor));
	currentAnchor = anchor;
	followTarget = null;
	publish(anchor, false);
	ensureLoop();
}

/**
 * A remote moved a page this window shows but does not control from its own UI
 * (e.g. a projector): every window on the page jumps to the stored anchor.
 */
function onPlaybackChange(event: Y.YMapEvent<PlaybackState>) {
	const { state } = session();
	const doc = session().doc.value;
	if (event.transaction.local || !doc || !state.pageId || !event.keysChanged.has(state.pageId)) return;
	const playback = playbackMap(doc).get(state.pageId);
	if (!playback?.jumpSeq || playback.jumpSeq === seenJumpSeq) return;
	seenJumpSeq = playback.jumpSeq;
	if (!contentReady) return;
	followTarget = null;
	scrollToY(yFromAnchor(playback.anchor));
	currentAnchor = playback.anchor;
}

/** Leaving a page: persist where it stands; stop it when nobody else shows it */
function leavePage(pageId: string) {
	const doc = session().doc.value;
	const a = awareness();
	if (!doc || !a) return;
	const playback = playbackMap(doc).get(pageId);
	const others = windowsOnPage(pageId).filter((w) => w.id !== a.clientID);
	if (playback?.playing && others.length > 0) return;
	if (!currentAnchor) return;
	setPlayback(doc, pageId, { anchor: currentAnchor, ...(playback?.playing ? { playing: false } : {}) });
}

function install() {
	if (installed || !import.meta.client) return;
	installed = true;
	const store = useStore();
	const { state, awareness: awarenessRef, doc: docRef } = session();

	window.addEventListener("scroll", onScroll, { passive: true, capture: true });
	window.addEventListener("wheel", markUserInput, { passive: true });
	window.addEventListener("touchmove", markUserInput, { passive: true });
	window.addEventListener("keydown", onKeydown);
	window.addEventListener("pointerdown", onPointerDown);
	window.addEventListener("pointermove", onPointerMove, { passive: true });
	resizeObserver = new ResizeObserver(() => {
		// Layout changed (window size, fonts, images): keep showing the same spot
		if (!contentReady || !currentAnchor || (store.playState && isDriver())) return;
		scrollToY(yFromAnchor(currentAnchor));
	});
	resizeObserver.observe(document.documentElement);
	document.addEventListener("visibilitychange", () => {
		const view = myView();
		if (view) awareness()?.setLocalStateField("view", { ...view, visible: !document.hidden });
		if (rafId !== null) {
			cancelAnimationFrame(rafId);
			rafId = null;
		}
		if (timerId !== null) {
			clearTimeout(timerId);
			timerId = null;
		}
		lastTs = 0;
		ensureLoop();
	});

	onBeforeProjectClose(() => {
		if (state.pageId) leavePage(state.pageId);
		observeContent(null);
	});

	effectScope(true).run(() => {
		watch(docRef, (doc, old) => {
			if (old) playbackMap(old).unobserve(onPlaybackChange);
			if (doc) playbackMap(doc).observe(onPlaybackChange);
		}, { immediate: true });

		watch(awarenessRef, (a, old) => {
			old?.off("change", onAwarenessChange);
			a?.on("change", onAwarenessChange);
			appliedSeq.clear();
		}, { immediate: true });

		watch(() => state.pageId, (pageId, oldPageId) => {
			if (oldPageId) leavePage(oldPageId);
			observeContent(null);
			contentReady = false;
			currentAnchor = null;
			followTarget = null;
			if (pageId) {
				// The editor of the new page renders on the next ticks
				afterRender(() => {
					if (state.pageId !== pageId) return;
					contentReady = !!contentEl();
					if (contentReady) restorePosition();
				});
			}
		});

		watch(() => [store.playState, store.previewState] as const, ([playing], [wasPlaying]) => {
			if (playing) {
				pos = scrollPos();
				lastPersist = performance.now();
				ensureLoop();
			} else if (wasPlaying && isDriver()) {
				currentAnchor = anchorFromY(scrollPos()) ?? currentAnchor;
				persist(currentAnchor);
				publish(currentAnchor, true);
			}
			const view = myView();
			if (view) awareness()?.setLocalStateField("view", { ...view, preview: store.previewState });
		});
	});
}

/** The scroll port changed (rotation switched): show the same spot in the new one */
export function notifyViewportChanged() {
	afterRender(() => {
		if (!contentReady || !currentAnchor) return;
		scrollToY(yFromAnchor(currentAnchor));
	});
}

const readyWaiters = new Set<{ pageId: string, resolve: () => void }>();

/** Called by the editor once the content of the current page is in the DOM */
export function notifyContentReady() {
	afterRender(() => {
		const el = contentEl();
		if (!el) return;
		contentReady = true;
		observeContent(el);
		restorePosition();
		const pageId = session().state.pageId;
		for (const waiter of readyWaiters) {
			if (waiter.pageId === pageId) waiter.resolve();
		}
	});
}

/** Resolves once the page is rendered and its saved position restored (or after a timeout) */
export function whenContentReady(pageId: string, timeoutMs = 4000): Promise<void> {
	if (contentReady && session().state.pageId === pageId) return Promise.resolve();
	return new Promise((resolve) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const waiter = {
			pageId,
			resolve: () => {
				clearTimeout(timer);
				readyWaiters.delete(waiter);
				resolve();
			}
		};
		timer = setTimeout(waiter.resolve, timeoutMs);
		readyWaiters.add(waiter);
	});
}

export function useScrollEngine() {
	const store = useStore();
	install();

	function manualJump(y: number) {
		markUserInput();
		scrollToY(y);
		userScrolled();
	}

	function scrollStep(direction: "up" | "down", amount = 50) {
		manualJump(scrollPos() + (direction === "down" ? amount : -amount));
	}

	function jumpToStart() {
		store.playState = false;
		manualJump(0);
	}

	function jumpToEnd() {
		store.playState = false;
		manualJump(maxScroll());
	}

	function handleControlCommand(command: string) {
		switch (command) {
			case "play":
				if (!store.previewState) store.switchPreviewState();
				store.playState = true;
				break;
			case "stop":
				store.playState = false;
				break;
			case "scrollUp":
				scrollStep("up");
				break;
			case "scrollDown":
				scrollStep("down");
				break;
			case "jumpStart":
				jumpToStart();
				break;
			case "jumpEnd":
				jumpToEnd();
				break;
			case "toggleDirection":
				store.toggleDirection();
				break;
		}
	}

	/** Layout-independent position at a document y (default: the current scroll position) */
	function anchorAt(y = scrollPos()) {
		return anchorFromY(y);
	}

	/** Document y of a viewport rect (from coordsAtPos), minus a share of the visible height */
	function docYAt(rect: { left: number, right: number, top: number, bottom: number }, viewShare = 0) {
		return docYFromRect(rect) - viewExtent() * viewShare;
	}

	/** Jump like a manual scroll: persisted for the page and followed by the other windows */
	function jumpToY(y: number) {
		manualJump(y);
	}

	function jumpToAnchor(anchor: ScrollAnchor) {
		manualJump(yFromAnchor(anchor));
	}

	return {
		anchorAt,
		docYAt,
		jumpToY,
		jumpToAnchor,
		scrollStep,
		jumpToStart,
		jumpToEnd,

		handleControlCommand
	};
}
