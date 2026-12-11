import { effectScope } from "vue";
import { useStore } from "@/stores/store";

/**
 * Auto-scroll engine. Module-level singleton: the timer and the playState
 * watcher exist exactly once, no matter how many components call
 * useScrollEngine() (otherwise every extra caller would double the speed).
 */

let scrollDelay: ReturnType<typeof setTimeout> | null = null;
let watcherInstalled = false;

function clearScroll() {
	if (scrollDelay) {
		clearTimeout(scrollDelay);
		scrollDelay = null;
	}
}

function scrollStep(direction: "up" | "down", amount = 50) {
	window.scrollBy(0, direction === "down" ? amount : -amount);
}

function installWatcher(store: ReturnType<typeof useStore>) {
	if (watcherInstalled) return;
	watcherInstalled = true;
	// Detached scope: lives for the whole app session, not tied to a component
	effectScope(true).run(() => {
		watch(() => [store.playState, store.previewState] as const, ([playing, preview]) => {
			if (playing && preview) startScrolling(store);
			else clearScroll();
		});
	});
}

function startScrolling(store: ReturnType<typeof useStore>) {
	clearScroll();
	nextTick(() => {
		const offset = 1;
		const scroll = () => {
			if (!store.playState || !store.previewState) return;

			scrollDelay = setTimeout(scroll, Math.max(0, Math.floor(100 - store.speed)));

			if (store.settings.direction) {
				window.scrollBy(0, offset);
				if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight) {
					store.playState = false;
					store.toggleDirection();
				}
			} else {
				window.scrollBy(0, -offset);
				if (window.scrollY === 0) {
					store.playState = false;
					store.toggleDirection();
				}
			}
		};
		scroll();
	});
}

export function useScrollEngine() {
	const store = useStore();
	installWatcher(store);

	function jumpToStart() {
		clearScroll();
		store.playState = false;
		window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
	}

	function jumpToEnd() {
		clearScroll();
		store.playState = false;
		window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" as ScrollBehavior });
	}

	function setPlayState(playing: boolean) {
		store.playState = playing;
	}

	function handleControlCommand(command: string) {
		switch (command) {
			case "play":
				if (!store.previewState) store.switchPreviewState();
				setPlayState(true);
				break;
			case "stop":
				setPlayState(false);
				clearScroll();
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

	return {
		startScrolling: () => startScrolling(store),
		clearScroll,
		scrollStep,
		jumpToStart,
		jumpToEnd,
		setPlayState,
		handleControlCommand
	};
}
