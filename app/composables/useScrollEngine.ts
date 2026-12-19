import type { Awareness } from "y-protocols/awareness";
import type { ScrollAnchor } from "@/composables/project/projectDoc";
import { effectScope } from "vue";
import { dropScrollGroups, playbackChannel, readPlayback, setPlayback, START_ANCHOR } from "@/composables/project/projectDoc";
import { onBeforeProjectClose, useProjectSession } from "@/composables/project/useProjectSession";
import { useNetworkStore } from "@/stores/network";
import { useStore } from "@/stores/store";

/**
 * Scroll engine, one per window (module singleton).
 *
 * The scroll position of every page is a layout-independent anchor
 * (top visible block + fraction inside it), so windows with different sizes,
 * fonts, mirroring or rotation show the same spot.
 *  - Windows on the same page in the same scroll group (see scrollGroups.ts) move
 *    together. While they play, exactly one of them scrolls (the "driver": the one
 *    whose end is the farthest away, or the one somebody scrolled by hand). It
 *    publishes its anchor ~20×/s via Yjs awareness; the others follow.
 *  - Windows with larger text reach the end later. Playback stops and turns around
 *    when the last one is there, the others wait at their end.
 *  - Manual scrolling is published the same way and moves the other windows.
 *  - The anchor is stored in the doc (playback map) when stopping, after manual
 *    scrolling and every 2 s while playing, so it survives restarts and is the
 *    start position when a window switches to the page.
 *  - The speed counts in lines of running text per second (100 = one line), measured
 *    in the window that scrolls. So a speed is the same reading pace with any text
 *    size, window size, screen resolution and length of the text.
 *  - Browsers scroll by whole screen pixels only. While the text moves, the rest is
 *    made up by shifting it (`translate`), so it also moves evenly when it is slow.
 */

const PUBLISH_INTERVAL = 50;
const PERSIST_INTERVAL = 2000;
const MANUAL_PERSIST_DELAY = 400;
const USER_INPUT_WINDOW = 350;
/** Ends closer together than this (share of a block) count as the same */
const SAME_END = 0.01;
/** A follower that is ahead by less than this waits instead of scrolling back (px) */
const WAIT_AHEAD = 40;
/** Lines of running text per second for each step of speed */
const LINES_PER_SPEED = 0.01;
/** Line height until the window has measured its own (px) */
const DEFAULT_LINE = 67.5;
/** A window that follows closes its gap to the one that scrolls within about this time (s) */
const CATCH_UP = 0.6;
/** No position for this long: the window that scrolls has stopped or cannot be reached (ms) */
const NEWS_TIMEOUT = 300;

interface ViewState {
	pageId: string | null
	/** Scroll group */
	group?: string | null
	anchor: ScrollAnchor | null
	/** Where this window stands when it is scrolled to the end */
	end?: ScrollAnchor | null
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
/** What is missing between `pos` and where the browser really scrolled to; the text is shifted by it (px) */
let nudge = 0;
let nudgedEl: HTMLElement | null = null;
/** Measures one line of running text */
let lineProbe: HTMLElement | null = null;
let lineHeight = 0;
/** When the last position of the window that scrolls arrived, and whether the pace was trimmed with it already */
let newsAt = 0;
let trimmedAt = 0;
/** How much faster this window has to scroll than its own speed says, to keep up with the one that scrolls */
let glideRatio = 1;
/** Extra pace that closes the current gap (px/s) */
let glideCatchUp = 0;
let seq = 0;
let lastPublish = 0;
let lastPersist = 0;
let userInputUntil = 0;
let manualPersistTimer: ReturnType<typeof setTimeout> | null = null;
let followTarget: ScrollAnchor | null = null;
/** Anchor of what this window currently shows (restored after layout changes) */
let currentAnchor: ScrollAnchor | null = null;
let contentReady = false;
/** Own value of ViewState.end */
let endAnchor: ScrollAnchor | null = null;
/** Play was pressed and this window has not scrolled yet */
let justStarted = false;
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

/** Where the browser has scrolled to: whole screen pixels */
function scrolledTo() {
	const p = port();
	return p ? p.scrollTop : window.scrollY;
}

/** Where the text stands */
function scrollPos() {
	return scrolledTo() + nudge;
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
	return el.getBoundingClientRect().top + scrollPos();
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
	if (!p) return rect.top + scrollPos();
	const box = p.getBoundingClientRect();
	const rotation = Number(p.dataset.rotation);
	// Where the port's local "up" points on screen: 90° → right, 180° → down, 270° → left
	const local = rotation === 90
		? box.right - rect.right
		: rotation === 180
			? box.bottom - rect.bottom
			: rotation === 270 ? rect.left - box.left : rect.top - box.top;
	return local + scrollPos();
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

/** `fine`: the text is moving and has to stand exactly at `y`, not at the next whole screen pixel */
function scrollToY(y: number, fine = false) {
	const clamped = Math.min(maxScroll(), Math.max(0, y));
	pos = clamped;
	expectedY = clamped;
	const p = port();
	if (p) p.scrollTop = clamped;
	else window.scrollTo({ top: clamped, behavior: "instant" as ScrollBehavior });
	setNudge(fine ? clamped - scrolledTo() : 0);
}

/**
 * Shifts the text by what the browser did not scroll. The box around the editor is
 * shifted, not the editor: mirroring flips that box, and the shift must not flip with it.
 */
function setNudge(value: number) {
	const el = contentEl()?.parentElement ?? null;
	if (nudgedEl && nudgedEl !== el) nudgedEl.style.translate = "";
	nudgedEl = el;
	// More than a pixel is not rounding: something else moved the page
	nudge = el && Math.abs(value) <= 1 ? Math.round(value * 1000) / 1000 : 0;
	const shift = nudge ? `0 ${-nudge}px` : "";
	if (el && el.style.translate !== shift) el.style.translate = shift;
}

/** The text stands still: back on whole pixels, where it is sharpest */
function settle() {
	if (!nudge) return;
	setNudge(0);
	pos = scrolledTo();
}

function lineHeightPx() {
	if (!lineHeight && lineProbe) lineHeight = lineProbe.getBoundingClientRect().height;
	return lineHeight || DEFAULT_LINE;
}

/** px per second in this window */
function pixelsPerSecond(speed: number) {
	return speed * LINES_PER_SPEED * lineHeightPx();
}

function resetGlide() {
	trimmedAt = 0;
	glideRatio = 1;
	glideCatchUp = 0;
}

/**
 * Pace of a window that follows another one while it plays (px/s in scroll direction).
 * Positions arrive 20 times a second and not evenly; chasing each of them stutters.
 * So this window scrolls at an even pace of its own and trims it with every position:
 * by the gap (px it is behind), and over time by how much more or less way the same
 * text is here, where the lines break differently.
 */
function glidePace(gap: number, own: number) {
	if (trimmedAt !== newsAt) {
		const elapsed = trimmedAt ? Math.min(0.25, (newsAt - trimmedAt) / 1000) : 0;
		trimmedAt = newsAt;
		// A large gap is a jump of the other window, not a difference in pace
		if (own > 0 && Math.abs(gap) < 2 * lineHeightPx()) {
			glideRatio = Math.min(4, Math.max(0.25, glideRatio + (gap * elapsed) / (4 * CATCH_UP ** 2 * own)));
		}
		glideCatchUp = gap / CATCH_UP;
	}
	return Math.max(0, own * glideRatio + glideCatchUp);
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

/** Where the playback state of this window is (needs an open page) */
function channel() {
	const { state } = session();
	return playbackChannel(state.pageId!, state.group);
}

/** Windows that scroll together with this one, itself included */
function windowsOnPage(pageId: string) {
	const a = awareness();
	const { group } = session().state;
	if (!a) return [];
	const result: { id: number, view: ViewState }[] = [];
	for (const [id, s] of a.getStates()) {
		const view = s?.view as ViewState | undefined;
		if (view?.pageId === pageId && (view.group ?? null) === group) result.push({ id, view });
	}
	return result;
}

function isAfter(a: ScrollAnchor, b: ScrollAnchor) {
	return a.block > b.block || (a.block === b.block && a.offset > b.offset + SAME_END);
}

/** The window that has the longest way to the end; of several the one with the lowest id */
function farthest(windows: { id: number, view: ViewState }[]) {
	return windows.toSorted((a, b) => a.id - b.id)
		.reduce((best, w) => (w.view.end && (!best.view.end || isAfter(w.view.end, best.view.end)) ? w : best));
}

function electedDriver(pageId: string): number | null {
	const doc = session().doc.value;
	const all = windowsOnPage(pageId);
	const rank = (w: { view: ViewState }) => (w.view.preview ? 2 : 0) + (w.view.visible !== false ? 1 : 0);
	const best = Math.max(-1, ...all.map(rank));
	const candidates = all.filter((w) => rank(w) === best);
	if (candidates.length === 0) return null;
	const wanted = doc ? readPlayback(doc, channel())?.driver : null;
	if (wanted != null && candidates.some((w) => w.id === wanted)) return wanted;
	return farthest(candidates).id;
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
		group: state.group,
		anchor,
		end: endAnchor,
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
	setPlayback(doc, channel(), { anchor });
}

function schedulePersistAfterManual() {
	if (manualPersistTimer) clearTimeout(manualPersistTimer);
	manualPersistTimer = setTimeout(() => {
		manualPersistTimer = null;
		persist(currentAnchor);
	}, MANUAL_PERSIST_DELAY);
}

/** Another window of the group still has a way to go: it scrolls on alone */
function handOver(pageId: string) {
	const doc = session().doc.value;
	const me = awareness()?.clientID;
	const waiting = windowsOnPage(pageId).filter((w) => w.id === me || (w.view.preview && w.view.visible !== false));
	if (!doc || waiting.length < 2) return false;
	const last = farthest(waiting);
	const mine = waiting.find((w) => w.id === me)?.view.end;
	if (last.id === me || !last.view.end || (mine && !isAfter(last.view.end, mine))) return false;
	setPlayback(doc, channel(), { driver: last.id });
	return true;
}

function onEndReached() {
	const doc = session().doc.value;
	const { state } = session();
	if (!doc || !state.pageId) return;
	const forwards = useStore().settings.direction;
	if (forwards && handOver(state.pageId)) return;
	doc.transact(() => {
		setPlayback(doc, channel(), { playing: false, anchor: currentAnchor ?? START_ANCHOR });
		session().setScrolling({ direction: !forwards });
	});
	publish(currentAnchor, true);
}

/** Play at the very end (or backwards at the start): there is only one way to go, so turn around */
function turnAtEdge() {
	const forwards = useStore().settings.direction;
	const max = maxScroll();
	if (max <= 1) return;
	if (forwards ? pos >= max - 0.5 : pos <= 0.5) session().setScrolling({ direction: !forwards });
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
		if (justStarted) turnAtEdge();
		justStarted = false;
		if (userActive) {
			pos = scrollPos();
		} else {
			const direction = store.settings.direction ? 1 : -1;
			scrollToY(pos + direction * pixelsPerSecond(store.speed) * dt, true);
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
		const direction = store.settings.direction ? 1 : -1;
		const gap = diff * direction;
		const hasNews = store.playState && ts - newsAt < NEWS_TIMEOUT;
		if (hasNews && gap > -WAIT_AHEAD && Math.abs(diff) <= viewExtent()) {
			// The other window is scrolling: glide along; a little ahead only slows this one down
			scrollToY(from + direction * glidePace(gap, pixelsPerSecond(store.speed)) * dt, true);
			currentAnchor = anchorFromY(scrollPos());
		} else if (store.playState && gap < 0 && gap > -WAIT_AHEAD) {
			// The window that scrolls gets here in a moment
		} else if (Math.abs(diff) < 0.75) {
			currentAnchor = followTarget;
			settle();
			if (!store.playState) followTarget = null;
		} else if (Math.abs(diff) > viewExtent()) {
			scrollToY(target);
			currentAnchor = followTarget;
		} else {
			scrollToY(from + diff * Math.min(1, dt * 12), true);
			currentAnchor = anchorFromY(scrollPos());
		}
		keepRunning = true;
	} else if (ready && store.playState) {
		// Playing, but another window drives: wait for its anchors
		keepRunning = true;
	}

	if (keepRunning) {
		ensureLoop();
	} else {
		lastTs = 0;
		settle();
	}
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
		if (!view || view.pageId !== state.pageId || (view.group ?? null) !== state.group || !view.anchor) continue;
		if (appliedSeq.get(id) === view.seq) continue;
		appliedSeq.set(id, view.seq);
		if (playing ? id === driver : view.manual) {
			followTarget = view.anchor;
			if (playing) newsAt = performance.now();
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
	if (doc && state.pageId && store.playState && !isDriver() && readPlayback(doc, channel())?.driver !== me) {
		setPlayback(doc, channel(), { driver: me });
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

/** The layout changed: the others have to know where the end of this window is now */
function measureEnd() {
	const end = anchorFromY(maxScroll());
	if (JSON.stringify(end) === JSON.stringify(endAnchor)) return;
	endAnchor = end;
	const view = myView();
	if (view?.anchor) awareness()?.setLocalStateField("view", { ...view, end });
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
	anchor ??= readPlayback(doc, channel())?.anchor ?? START_ANCHOR;
	scrollToY(yFromAnchor(anchor));
	currentAnchor = anchor;
	followTarget = null;
	measureEnd();
	publish(anchor, false);
	ensureLoop();
}

/** Leaving a page: persist where it stands; stop it when nobody else shows it */
function leavePage(pageId: string) {
	const doc = session().doc.value;
	const a = awareness();
	if (!doc || !a) return;
	const from = playbackChannel(pageId, session().state.group);
	const playback = readPlayback(doc, from);
	const others = windowsOnPage(pageId).filter((w) => w.id !== a.clientID);
	if (playback?.playing && others.length > 0) return;
	if (!currentAnchor) return;
	setPlayback(doc, from, { anchor: currentAnchor, ...(playback?.playing ? { playing: false } : {}) });
}

/**
 * Scrolls together with the windows of a group from now on (`lead`: instance id
 * of the one that keeps its position; this window goes there if it is another).
 */
function joinScrollGroup(group: string | null, lead: string) {
	const { state, setScrollGroup, setScrolling } = session();
	const doc = session().doc.value;
	const a = awareness();
	if (state.group === group) return;
	if (!doc || !a || !state.pageId) {
		setScrollGroup(group);
		return;
	}
	const { pageId } = state;
	const store = useStore();
	const scrolling = { direction: store.settings.direction, speed: store.speed };
	const playing = store.playState;
	const anchor = anchorFromY(scrollPos()) ?? currentAnchor ?? START_ANCHOR;
	const isLead = lead === useNetworkStore().instanceId;
	doc.transact(() => {
		// The last one that leaves a group stops it
		if (playing && !windowsOnPage(pageId).some((w) => w.id !== a.clientID)) setPlayback(doc, channel(), { playing: false });
		if (isLead) {
			const used = new Set([...a.getStates().values()].map((s) => (s?.view as ViewState | undefined)?.group).filter((g) => !!g) as string[]);
			dropScrollGroups(doc, pageId, used);
			setPlayback(doc, playbackChannel(pageId, group), { anchor, playing, driver: null, ...(group ? scrolling : {}) });
		}
		setScrollGroup(group);
		if (isLead && !group) setScrolling(scrolling);
	});
	appliedSeq.clear();
	followTarget = null;
	resetGlide();
	if (isLead) {
		currentAnchor = anchor;
		publish(anchor, true);
	} else {
		const view = [...a.getStates().values()].find((s) => s?.instanceId === lead)?.view as ViewState | undefined;
		if (view?.pageId === pageId && view.anchor) followTarget = view.anchor;
	}
	ensureLoop();
}

function install() {
	if (installed || !import.meta.client) return;
	installed = true;
	const store = useStore();
	const { state, awareness: awarenessRef } = session();

	window.addEventListener("scroll", onScroll, { passive: true, capture: true });
	window.addEventListener("wheel", markUserInput, { passive: true });
	window.addEventListener("touchmove", markUserInput, { passive: true });
	window.addEventListener("keydown", onKeydown);
	window.addEventListener("pointerdown", onPointerDown);
	window.addEventListener("pointermove", onPointerMove, { passive: true });
	resizeObserver = new ResizeObserver(() => {
		// Layout changed (window size, fonts, images): keep showing the same spot
		if (!contentReady || !currentAnchor) return;
		if (!store.playState || !isDriver()) scrollToY(yFromAnchor(currentAnchor));
		measureEnd();
	});
	resizeObserver.observe(document.documentElement);
	// One line of running text as this window shows it (text size, line height, small screens)
	lineProbe = document.createElement("div");
	lineProbe.className = "prompter-line-probe";
	lineProbe.setAttribute("aria-hidden", "true");
	document.body.append(lineProbe);
	new ResizeObserver(([entry]) => {
		lineHeight = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect.height ?? 0;
	}).observe(lineProbe);
	// Only the height of the window changed: the content keeps its size, but ends somewhere else
	window.addEventListener("resize", () => {
		if (contentReady) measureEnd();
	});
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
		watch(awarenessRef, (a, old) => {
			old?.off("change", onAwarenessChange);
			a?.on("change", onAwarenessChange);
			appliedSeq.clear();
		}, { immediate: true });

		watch(() => state.pageId, (pageId, oldPageId) => {
			if (oldPageId) leavePage(oldPageId);
			observeContent(null);
			contentReady = false;
			endAnchor = null;
			currentAnchor = null;
			followTarget = null;
			// The editor of the old page is gone, and with it the box that was shifted
			nudge = 0;
			nudgedEl = null;
			resetGlide();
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
			justStarted = playing && !wasPlaying;
			if (justStarted) resetGlide();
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
		measureEnd();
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
		joinScrollGroup,

		handleControlCommand
	};
}
