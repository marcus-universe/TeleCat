import { useStore } from "@/stores/store";
import { stepPage } from "~/composables/project/useProjectSession";
import { useNavCollapse } from "~/composables/useNavCollapse";
import { useProjector } from "~/composables/useProjector";
import { useScrollEngine } from "~/composables/useScrollEngine";

/**
 * Registry of everything a keyboard, MIDI device or game controller can do.
 * Bindings reference these stable ids (never list positions).
 */

export type ControlActionId
	= | "togglePlay"
		| "toggleDirection"
		| "speedUp"
		| "speedDown"
		| "speed"
		| "scrollUp"
		| "scrollDown"
		| "jumpStart"
		| "jumpEnd"
		| "nextPage"
		| "prevPage"
		| "togglePreview"
		| "toggleFullscreen"
		| "toggleMirrorX"
		| "toggleMirrorY"
		| "toggleProjector"
		| "toggleSettings"
		| "toggleNav";

export interface ControlActionDef {
	id: ControlActionId
	/** trigger = button press; continuous = absolute value 0…1 (fader, knob, trigger) */
	kind: "trigger" | "continuous"
	group: "playback" | "navigation" | "view"
	/** Repeats while a controller button is held */
	repeat?: boolean
}

export const CONTROL_ACTIONS: ControlActionDef[] = [
	{ id: "togglePlay", kind: "trigger", group: "playback" },
	{ id: "toggleDirection", kind: "trigger", group: "playback" },
	{ id: "speedUp", kind: "trigger", group: "playback", repeat: true },
	{ id: "speedDown", kind: "trigger", group: "playback", repeat: true },
	{ id: "speed", kind: "continuous", group: "playback" },
	{ id: "scrollUp", kind: "trigger", group: "navigation", repeat: true },
	{ id: "scrollDown", kind: "trigger", group: "navigation", repeat: true },
	{ id: "jumpStart", kind: "trigger", group: "navigation" },
	{ id: "jumpEnd", kind: "trigger", group: "navigation" },
	{ id: "nextPage", kind: "trigger", group: "navigation" },
	{ id: "prevPage", kind: "trigger", group: "navigation" },
	{ id: "togglePreview", kind: "trigger", group: "view" },
	{ id: "toggleFullscreen", kind: "trigger", group: "view" },
	{ id: "toggleMirrorX", kind: "trigger", group: "view" },
	{ id: "toggleMirrorY", kind: "trigger", group: "view" },
	{ id: "toggleProjector", kind: "trigger", group: "view" },
	{ id: "toggleSettings", kind: "trigger", group: "view" },
	{ id: "toggleNav", kind: "trigger", group: "view" }
];

export function getActionDef(id: ControlActionId) {
	return CONTROL_ACTIONS.find((action) => action.id === id);
}

export type ActionRunner = (id: ControlActionId, value?: number) => void;

const SPEED_STEP = 10;
const SCROLL_STEP = 80;

/** Creates the function that executes actions. Call inside a component setup. */
export function createActionRunner(speedRange: () => { min: number, max: number }): ActionRunner {
	const store = useStore();
	const engine = useScrollEngine();
	const projector = useProjector();
	const { toggleNav } = useNavCollapse();

	return (id, value) => {
		switch (id) {
			case "togglePlay":
				store.togglePlayback();
				break;
			case "toggleDirection":
				store.toggleDirection();
				break;
			case "speedUp":
				store.setSpeed(store.speed + SPEED_STEP);
				break;
			case "speedDown":
				store.setSpeed(store.speed - SPEED_STEP);
				break;
			case "speed": {
				const { min, max } = speedRange();
				store.setSpeed(min + (value ?? 0) * (max - min));
				break;
			}
			case "scrollUp":
				engine.scrollStep("up", SCROLL_STEP);
				break;
			case "scrollDown":
				engine.scrollStep("down", SCROLL_STEP);
				break;
			case "jumpStart":
				engine.jumpToStart();
				break;
			case "jumpEnd":
				engine.jumpToEnd();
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
			case "toggleFullscreen":
				store.toggleFullscreen();
				break;
			case "toggleMirrorX":
				store.toggleMirroredX();
				break;
			case "toggleMirrorY":
				store.toggleMirroredY();
				break;
			case "toggleProjector":
				projector.toggleAll().catch((e) => console.error("Projector toggle failed:", e));
				break;
			case "toggleSettings":
				if (store.settings.open) store.setSettingsClosed();
				else store.setSettingsOpen();
				break;
			case "toggleNav":
				toggleNav();
				break;
		}
	};
}
