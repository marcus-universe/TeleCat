import type { RemoteCommand } from "@/composables/project/remoteProtocol";
import type { ScrollTarget } from "@/composables/project/scrollGroups";
import { useBookmarks } from "@/composables/project/useBookmarks";
import { useProjectSession } from "@/composables/project/useProjectSession";
import { useScrollEngine } from "@/composables/useScrollEngine";
import { useNetworkStore } from "@/stores/network";
import { SPEED_MAX, SPEED_MIN, useStore } from "@/stores/store";

export const SPEED_STEP = 10;

export function clampSpeed(value: number) {
	return Math.min(SPEED_MAX, Math.max(SPEED_MIN, value));
}

/** Where a command wants the windows to scroll together (it comes from the network) */
function scrollTarget(value: unknown): ScrollTarget | null {
	const { id, lead } = (value ?? {}) as Partial<ScrollTarget>;
	return typeof lead === "string" && (id === null || typeof id === "string") ? { id, lead } : null;
}

/** Runs the commands of a remote that scroll, the same way in every kind of window */
export function useScrollCommand(options: {
	/** Shows another page for a bookmark */
	openPage?: (pageId: string) => void
	/** Own place for the speed; false = not responsible */
	setSpeed?: (speed: number) => boolean
} = {}) {
	const store = useStore();
	const network = useNetworkStore();
	const session = useProjectSession();
	const engine = useScrollEngine();
	const bookmarks = useBookmarks();

	function setSpeed(value: number) {
		if (!Number.isFinite(value)) return;
		const speed = clampSpeed(value);
		if (session.state.group || !options.setSpeed?.(speed)) session.setScrolling({ speed });
	}

	return (command: RemoteCommand, value: unknown, scroll: unknown) => {
		const target = scrollTarget(scroll);
		// Only a window in preview scrolls; also one that does not run the command itself
		if (command === "play" || (command === "togglePlay" && !store.playState)) store.previewState = true;
		if (target) {
			engine.joinScrollGroup(target.id, target.lead);
			if (target.lead !== network.instanceId) return;
		}
		switch (command) {
			case "togglePlay":
				store.playState = !store.playState;
				break;
			case "toggleDirection":
				session.setScrolling({ direction: !store.settings.direction });
				break;
			case "setDirection":
				session.setScrolling({ direction: value !== false });
				break;
			case "speedUp":
				setSpeed(store.speed + SPEED_STEP);
				break;
			case "speedDown":
				setSpeed(store.speed - SPEED_STEP);
				break;
			case "setSpeed":
				setSpeed(Number(value));
				break;
			case "gotoBookmark": {
				const bookmark = bookmarks.all.value.find((b) => b.id === value);
				if (!bookmark) return;
				if (bookmark.pageId !== session.state.pageId) options.openPage?.(bookmark.pageId);
				bookmarks.jump(bookmark);
				break;
			}
			default:
				engine.handleControlCommand(command);
		}
	};
}
