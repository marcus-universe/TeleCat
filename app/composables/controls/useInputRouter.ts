import { createActionRunner } from "./actions";
import { controlConfig } from "./bindings";
import { clearActionRunner, initControlInputs, setActionRunner } from "./inputs";

/**
 * Activates keyboard / MIDI / gamepad actions for the current page.
 * Use once in the teleprompter project page.
 */
export function useInputRouter() {
	const runner = createActionRunner(() => ({ min: controlConfig.speedMin, max: controlConfig.speedMax }));

	onMounted(() => {
		initControlInputs();
		setActionRunner(runner);
	});

	onUnmounted(() => clearActionRunner(runner));
}
