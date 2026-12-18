/**
 * Helper for popover-based menus/panels (ui-components/menu):
 * - trigger uses `commandfor` + `command="toggle-popover"` (fallback: click → togglePopover)
 * - opening via keyboard moves focus to the first item
 * - closing from an item returns focus to the trigger
 */
export function usePopoverMenu() {
	const triggerId = useId();
	const popoverId = useId();
	const popoverEl = ref<HTMLElement | null>(null);
	const isOpen = ref(false);
	let openedByKeyboard = false;

	const supportsCommands = import.meta.client && "command" in HTMLButtonElement.prototype;

	function onTriggerClick(event: MouseEvent) {
		// detail === 0 → activated with Enter/Space
		openedByKeyboard = event.detail === 0;
		if (!supportsCommands) popoverEl.value?.togglePopover();
	}

	function onToggle(event: Event) {
		const state = (event as ToggleEvent).newState;
		isOpen.value = state === "open";
		if (isOpen.value && openedByKeyboard) {
			popoverEl.value?.querySelector<HTMLElement>("button:not(:disabled), select, input")?.focus();
		}
	}

	function close(returnFocus = true) {
		if (popoverEl.value?.matches(":popover-open")) popoverEl.value.hidePopover();
		if (returnFocus) document.getElementById(triggerId)?.focus();
	}

	const triggerAttrs = computed(() => ({
		id: triggerId,
		commandfor: popoverId,
		command: "toggle-popover",
		"aria-haspopup": "true" as const,
		"aria-expanded": isOpen.value
	}));

	return { triggerId, popoverId, popoverEl, isOpen, triggerAttrs, onTriggerClick, onToggle, close };
}
