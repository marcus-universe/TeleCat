/**
 * Browser support for the info buttons (UiInfo.vue): `interestfor` and `popover="hint"`.
 * Both fallbacks only load where the browser lacks the feature.
 */
let ready = false;

export function setupToggletips() {
	if (ready || !import.meta.client) return;
	ready = true;

	if (!("interestForElement" in HTMLButtonElement.prototype)) {
		import("interestfor").catch(() => { /* click and Enter still open the hint */ });
	}

	// Without `hint` support the popover would be "manual" and never close after a click.
	// The type can only change in `beforetoggle`, which does not bubble.
	const probe = document.createElement("div");
	probe.setAttribute("popover", "hint");
	if (probe.popover !== "hint") {
		document.addEventListener("beforetoggle", (event) => {
			const el = event.target as HTMLElement;
			if ((event as ToggleEvent).newState === "open" && el.classList.contains("ui-info__tip")) el.popover = "auto";
		}, true);
	}
}
