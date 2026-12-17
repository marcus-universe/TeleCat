import { useStore } from "@/stores/store";

/** Pointer within this distance of the inline-end edge brings the control back */
const EDGE_ZONE = 120;
/** After the page stops scrolling (and nothing is playing) the control returns */
const IDLE_MS = 1500;
/** A tap shows the control for this long even while the page keeps scrolling */
const TOUCH_HOLD_MS = 3000;

/**
 * Visibility of a floating control at the inline-end edge: hidden while the
 * page scrolls (playback or by hand), shown again when the mouse moves to that
 * edge, on a tap (touch), or when scrolling has stopped. `hold()` keeps it
 * visible while it is in use (menu open, keyboard focus inside).
 */
export function useEdgeReveal(hold: () => boolean) {
	const store = useStore();
	const visible = ref(true);
	let pointerInZone = false;
	let holdUntil = 0;
	let idleTimer: ReturnType<typeof setTimeout> | null = null;

	function atEdge(clientX: number) {
		const rtl = document.documentElement.dir === "rtl";
		return rtl ? clientX <= EDGE_ZONE : clientX >= window.innerWidth - EDGE_ZONE;
	}

	function onScroll() {
		if (idleTimer) clearTimeout(idleTimer);
		idleTimer = setTimeout(() => {
			if (!store.playState) visible.value = true;
		}, IDLE_MS);
		if (hold() || pointerInZone || performance.now() < holdUntil) return;
		visible.value = false;
	}

	function onPointerMove(event: PointerEvent) {
		if (event.pointerType !== "mouse") return;
		pointerInZone = atEdge(event.clientX);
		if (pointerInZone) visible.value = true;
	}

	function onPointerDown(event: PointerEvent) {
		if (event.pointerType === "mouse") return;
		holdUntil = performance.now() + TOUCH_HOLD_MS;
		visible.value = true;
	}

	function onPointerLeave() {
		pointerInZone = false;
	}

	watch(hold, (held) => {
		if (held) visible.value = true;
	});

	onMounted(() => {
		// Capture: also sees scrolling inside a rotated prompter viewport
		window.addEventListener("scroll", onScroll, { passive: true, capture: true });
		window.addEventListener("pointermove", onPointerMove, { passive: true });
		window.addEventListener("pointerdown", onPointerDown, { passive: true });
		document.documentElement.addEventListener("pointerleave", onPointerLeave);
	});

	onBeforeUnmount(() => {
		window.removeEventListener("scroll", onScroll, { capture: true });
		window.removeEventListener("pointermove", onPointerMove);
		window.removeEventListener("pointerdown", onPointerDown);
		document.documentElement.removeEventListener("pointerleave", onPointerLeave);
		if (idleTimer) clearTimeout(idleTimer);
	});

	return { visible };
}
