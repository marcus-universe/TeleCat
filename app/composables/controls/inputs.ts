import type { ActionRunner } from "./actions";
import type { GamepadInput, KeyInput, MidiInput } from "./bindings";
import { effectScope } from "vue";
import { getActionDef } from "./actions";
import { cancelCapture, capture, controlConfig, deliverCapture, findBindings } from "./bindings";

/**
 * Input engines: keyboard, Web MIDI and Gamepad API.
 * Installed once per window (initControlInputs). Actions only run while a
 * page has registered a runner (the teleprompter project page); learn mode
 * works everywhere.
 */

let runner: ActionRunner | null = null;
let initialized = false;

export function setActionRunner(fn: ActionRunner) {
	runner = fn;
}

/** Removes a page's runner, unless the next page has already registered its own */
export function clearActionRunner(fn: ActionRunner) {
	if (runner === fn) runner = null;
}

/* ---------- Shared status (for the settings UI) ---------- */

export const inputStatus = reactive({
	lastInput: { keyboard: "", midi: "", gamepad: "" } as Record<"keyboard" | "midi" | "gamepad", string>,
	activity: { keyboard: 0, midi: 0, gamepad: 0 } as Record<"keyboard" | "midi" | "gamepad", number>,
	midiSupported: false,
	midiState: "off" as "off" | "requesting" | "ready" | "denied" | "unsupported",
	midiError: "",
	midiDevices: [] as Array<{ id: string, name: string }>,
	gamepads: [] as Array<{ index: number, id: string, standard: boolean }>
});

function markActivity(source: "keyboard" | "midi" | "gamepad", label: string) {
	inputStatus.activity[source] = Date.now();
	inputStatus.lastInput[source] = label;
}

function runTrigger(actionId: Parameters<ActionRunner>[0]) {
	runner?.(actionId);
}

/* ---------- Keyboard ---------- */

const MODIFIER_CODES = new Set(["ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight"]);

function toKeyInput(event: KeyboardEvent): KeyInput {
	return {
		code: event.code,
		key: event.key,
		ctrl: event.ctrlKey,
		alt: event.altKey,
		shift: event.shiftKey,
		meta: event.metaKey
	};
}

function isFunctionKey(code: string) {
	return /^F\d{1,2}$/.test(code);
}

/** Interactive elements keep their native keyboard behaviour */
function targetHandlesKeys(target: EventTarget | null) {
	if (!(target instanceof HTMLElement)) return false;
	if (target.isContentEditable) return "editable" as const;
	return target.closest("input, textarea, select, button, summary, a[href], [role=tab], [role=switch], [role=menuitem], dialog") ? "interactive" as const : false;
}

function onKeydown(event: KeyboardEvent) {
	// Esc cancels learn mode for any source without closing an enclosing dialog
	if (capture.active && capture.source !== "keyboard" && event.key === "Escape") {
		event.preventDefault();
		event.stopPropagation();
		cancelCapture();
		return;
	}
	// Learn mode: swallow the key (incl. Esc, so an enclosing dialog stays open)
	if (capture.active && capture.source === "keyboard") {
		event.preventDefault();
		event.stopPropagation();
		if (event.key === "Escape") {
			cancelCapture();
			return;
		}
		if (MODIFIER_CODES.has(event.code)) return;
		deliverCapture("keyboard", toKeyInput(event));
		return;
	}

	if (!runner || !controlConfig.keyboardEnabled || event.isComposing) return;

	const input = toKeyInput(event);
	const matches = findBindings("keyboard", input);
	if (matches.length === 0) return;

	const hasModifier = input.ctrl || input.alt || input.meta;
	const targetKind = targetHandlesKeys(event.target);
	const allowed = matches.filter((binding) => {
		if (!targetKind || hasModifier || isFunctionKey(input.code)) return true;
		// Tab in the editor switches to the preview (previous behaviour)
		return targetKind === "editable" && binding.action === "togglePreview";
	});
	if (allowed.length === 0) return;

	// Navigation keys only act on the teleprompter while previewing
	event.preventDefault();
	for (const binding of allowed) {
		const def = getActionDef(binding.action);
		if (event.repeat && !def?.repeat) continue;
		runTrigger(binding.action);
	}
	markActivity("keyboard", input.code);
}

/* ---------- MIDI ---------- */

let midiAccess: MIDIAccess | null = null;
const ccLastValue = new Map<string, number>();

function refreshMidiDevices() {
	if (!midiAccess) {
		inputStatus.midiDevices = [];
		return;
	}
	const devices: Array<{ id: string, name: string }> = [];
	midiAccess.inputs.forEach((port) => {
		devices.push({ id: port.id, name: port.name ?? port.id });
		port.onmidimessage = onMidiMessage;
	});
	inputStatus.midiDevices = devices;
}

function onMidiMessage(event: MIDIMessageEvent) {
	if (!controlConfig.midiEnabled || !event.data || event.data.length < 2) return;
	const port = event.target as MIDIInput | null;
	if (controlConfig.midiDevice !== "all" && port?.id !== controlConfig.midiDevice) return;
	handleMidiData(event.data);
}

/** Exported for tests: feeds raw MIDI bytes into the router */
export function handleMidiData(data: Uint8Array | number[]) {
	const status = data[0]! & 0xF0;
	const channel = (data[0]! & 0x0F) + 1;
	const number = data[1]!;
	const raw = data[2] ?? 0;

	let input: MidiInput | null = null;
	let pressed = false;
	if (status === 0x90 && raw > 0) {
		input = { type: "note", channel, number };
		pressed = true;
	} else if (status === 0x80 || (status === 0x90 && raw === 0)) {
		input = { type: "note", channel, number };
	} else if (status === 0xB0) {
		input = { type: "cc", channel, number };
	}
	if (!input) return;

	const value = raw / 127;
	markActivity("midi", input.type === "cc" ? `CC ${number} = ${raw} · Ch ${channel}` : `Note ${number} ${pressed ? "on" : "off"} · Ch ${channel}`);

	if (capture.active && capture.source === "midi") {
		if (input.type === "cc" || pressed) deliverCapture("midi", input);
		return;
	}
	if (!runner) return;

	const ccKey = `${channel}:${number}`;
	const previous = ccLastValue.get(ccKey) ?? 0;
	if (input.type === "cc") ccLastValue.set(ccKey, value);

	for (const binding of findBindings("midi", input)) {
		const def = getActionDef(binding.action);
		if (def?.kind === "continuous") {
			if (input.type === "cc" || pressed) runner(binding.action, value);
		} else if (input.type === "note" ? pressed : previous < 0.5 && value >= 0.5) {
			runTrigger(binding.action);
		}
	}
}

export async function enableMidi() {
	if (!import.meta.client) return;
	if (!("requestMIDIAccess" in navigator)) {
		inputStatus.midiState = "unsupported";
		return;
	}
	if (midiAccess) {
		refreshMidiDevices();
		inputStatus.midiState = "ready";
		return;
	}
	inputStatus.midiState = "requesting";
	inputStatus.midiError = "";
	try {
		midiAccess = await navigator.requestMIDIAccess({ sysex: false });
		midiAccess.onstatechange = () => refreshMidiDevices();
		refreshMidiDevices();
		inputStatus.midiState = "ready";
	} catch (e) {
		inputStatus.midiState = "denied";
		inputStatus.midiError = String(e);
	}
}

/* ---------- Gamepad ---------- */

const DEADZONE = 0.15;
const PRESS_THRESHOLD = 0.5;
const REPEAT_DELAY = 350;
const REPEAT_INTERVAL = 90;

interface PadState {
	buttons: number[]
	axes: number[]
	heldSince: Map<string, number>
	lastRepeat: Map<string, number>
}

const padStates = new Map<number, PadState>();
let pollHandle: number | null = null;

function refreshGamepads() {
	const pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p);
	inputStatus.gamepads = pads.map((p) => ({ index: p.index, id: p.id, standard: p.mapping === "standard" }));
	if (pads.length > 0 && controlConfig.gamepadEnabled) startPolling();
	else stopPolling();
}

function startPolling() {
	if (pollHandle !== null) return;
	const loop = () => {
		pollHandle = requestAnimationFrame(loop);
		if (document.visibilityState !== "visible") return;
		pollGamepads();
	};
	pollHandle = requestAnimationFrame(loop);
}

function stopPolling() {
	if (pollHandle !== null) cancelAnimationFrame(pollHandle);
	pollHandle = null;
}

function axisValue(raw: number, dir: 1 | -1) {
	const v = raw * dir;
	return v <= DEADZONE ? 0 : Math.min(1, (v - DEADZONE) / (1 - DEADZONE));
}

function handleGamepadInput(input: GamepadInput, value: number, previous: number, state: PadState, now: number) {
	const key = `${input.type}${input.index}${input.dir ?? ""}`;
	const isPressed = value >= PRESS_THRESHOLD;
	const wasPressed = previous >= PRESS_THRESHOLD;

	if (isPressed && !wasPressed) {
		state.heldSince.set(key, now);
		state.lastRepeat.set(key, now);
	}
	if (!isPressed) state.heldSince.delete(key);

	if (capture.active && capture.source === "gamepad") {
		if (isPressed && !wasPressed) deliverCapture("gamepad", input);
		return;
	}
	if (!runner) return;

	for (const binding of findBindings("gamepad", input)) {
		const def = getActionDef(binding.action);
		if (def?.kind === "continuous") {
			if (Math.abs(value - previous) > 0.005) runner(binding.action, value);
			continue;
		}
		if (isPressed && !wasPressed) {
			runTrigger(binding.action);
		} else if (isPressed && def?.repeat) {
			const since = state.heldSince.get(key) ?? now;
			const last = state.lastRepeat.get(key) ?? now;
			if (now - since > REPEAT_DELAY && now - last > REPEAT_INTERVAL) {
				state.lastRepeat.set(key, now);
				runTrigger(binding.action);
			}
		}
	}
}

function pollGamepads() {
	const now = performance.now();
	for (const pad of navigator.getGamepads()) {
		if (!pad) continue;
		let state = padStates.get(pad.index);
		if (!state) {
			state = { buttons: pad.buttons.map((b) => b.value), axes: [...pad.axes], heldSince: new Map(), lastRepeat: new Map() };
			padStates.set(pad.index, state);
			continue;
		}
		pad.buttons.forEach((button, index) => {
			const value = button.value;
			const previous = state!.buttons[index] ?? 0;
			if (value !== previous || value >= PRESS_THRESHOLD) {
				if (value !== previous) markActivity("gamepad", `Button ${index} = ${value.toFixed(2)}`);
				handleGamepadInput({ type: "button", index }, value, previous, state!, now);
			}
			state!.buttons[index] = value;
		});
		pad.axes.forEach((raw, index) => {
			const previousRaw = state!.axes[index] ?? 0;
			for (const dir of [1, -1] as const) {
				const value = axisValue(raw, dir);
				const previous = axisValue(previousRaw, dir);
				if (value !== previous || value >= PRESS_THRESHOLD) {
					if (value !== previous && value > 0) markActivity("gamepad", `Axis ${index} = ${raw.toFixed(2)}`);
					handleGamepadInput({ type: "axis", index, dir }, value, previous, state!, now);
				}
			}
			state!.axes[index] = raw;
		});
	}
}

/* ---------- Init ---------- */

export function initControlInputs() {
	if (!import.meta.client || initialized) return;
	initialized = true;

	inputStatus.midiSupported = "requestMIDIAccess" in navigator;
	window.addEventListener("keydown", onKeydown, { capture: true });

	window.addEventListener("gamepadconnected", refreshGamepads);
	window.addEventListener("gamepaddisconnected", (event) => {
		padStates.delete(event.gamepad.index);
		refreshGamepads();
	});
	refreshGamepads();

	// Detached: this runs inside a component hook, but the watchers must outlive that component
	effectScope(true).run(() => {
		watch(() => controlConfig.gamepadEnabled, refreshGamepads);
		watch(() => controlConfig.midiEnabled, (enabled) => {
			if (enabled) enableMidi();
			else inputStatus.midiState = "off";
		}, { immediate: true });
	});
}
