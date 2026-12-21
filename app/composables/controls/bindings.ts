import type { ControlActionId } from "./actions";
import { SPEED_MAX, SPEED_MIN } from "~/stores/store";

/**
 * Per-machine control bindings (keyboard, MIDI, gamepad).
 * Stored in localStorage — deliberately NOT in the project data, because the
 * project settings are auto-saved and broadcast to network clients.
 */

export type InputSource = "keyboard" | "midi" | "gamepad";

export interface KeyInput {
	code: string
	key: string
	ctrl: boolean
	alt: boolean
	shift: boolean
	meta: boolean
}

export interface MidiInput {
	type: "note" | "cc"
	channel: number
	number: number
}

export interface GamepadInput {
	type: "button" | "axis"
	index: number
	/** Axis direction (1 = positive, -1 = negative) */
	dir?: 1 | -1
}

export type Binding
	= | { id: string, action: ControlActionId, source: "keyboard", input: KeyInput }
		| { id: string, action: ControlActionId, source: "midi", input: MidiInput }
		| { id: string, action: ControlActionId, source: "gamepad", input: GamepadInput };

export type InputFor<S extends InputSource> = Extract<Binding, { source: S }>["input"];

export interface ControlConfig {
	version: 1
	keyboardEnabled: boolean
	midiEnabled: boolean
	gamepadEnabled: boolean
	/** MIDI input port id, or "all" */
	midiDevice: string
	/** Speed range used by faders/knobs/analog triggers */
	speedMin: number
	speedMax: number
	bindings: Binding[]
}

const STORAGE_KEY = "telecat-control-bindings";

function key(code: string, keyName: string, mods: Partial<KeyInput> = {}): KeyInput {
	return { code, key: keyName, ctrl: false, alt: false, shift: false, meta: false, ...mods };
}

let idCounter = 0;
function newId() {
	idCounter += 1;
	return `b${Date.now().toString(36)}${idCounter}`;
}

function defaultBindings(source?: InputSource): Binding[] {
	const keyboard: Binding[] = [
		{ id: newId(), action: "togglePlay", source: "keyboard", input: key("Space", " ") },
		{ id: newId(), action: "toggleDirection", source: "keyboard", input: key("Enter", "Enter") },
		{ id: newId(), action: "togglePreview", source: "keyboard", input: key("Tab", "Tab") },
		{ id: newId(), action: "toggleFullscreen", source: "keyboard", input: key("F11", "F11") },
		{ id: newId(), action: "speedUp", source: "keyboard", input: key("PageUp", "PageUp") },
		{ id: newId(), action: "speedDown", source: "keyboard", input: key("PageDown", "PageDown") },
		{ id: newId(), action: "scrollUp", source: "keyboard", input: key("ArrowUp", "ArrowUp") },
		{ id: newId(), action: "scrollDown", source: "keyboard", input: key("ArrowDown", "ArrowDown") },
		{ id: newId(), action: "jumpStart", source: "keyboard", input: key("Home", "Home") },
		{ id: newId(), action: "jumpEnd", source: "keyboard", input: key("End", "End") },
		{ id: newId(), action: "prevPage", source: "keyboard", input: key("ArrowLeft", "ArrowLeft", { alt: true }) },
		{ id: newId(), action: "nextPage", source: "keyboard", input: key("ArrowRight", "ArrowRight", { alt: true }) }
	];
	// Standard gamepad mapping (Xbox layout names)
	const gamepad: Binding[] = [
		{ id: newId(), action: "togglePlay", source: "gamepad", input: { type: "button", index: 0 } },
		{ id: newId(), action: "toggleDirection", source: "gamepad", input: { type: "button", index: 1 } },
		{ id: newId(), action: "speedDown", source: "gamepad", input: { type: "button", index: 4 } },
		{ id: newId(), action: "speedUp", source: "gamepad", input: { type: "button", index: 5 } },
		{ id: newId(), action: "togglePreview", source: "gamepad", input: { type: "button", index: 9 } },
		{ id: newId(), action: "scrollUp", source: "gamepad", input: { type: "button", index: 12 } },
		{ id: newId(), action: "scrollDown", source: "gamepad", input: { type: "button", index: 13 } },
		{ id: newId(), action: "jumpStart", source: "gamepad", input: { type: "button", index: 14 } },
		{ id: newId(), action: "jumpEnd", source: "gamepad", input: { type: "button", index: 15 } }
	];
	const all = [...keyboard, ...gamepad];
	return source ? all.filter((b) => b.source === source) : all;
}

function defaultConfig(): ControlConfig {
	return {
		version: 1,
		keyboardEnabled: true,
		midiEnabled: false,
		gamepadEnabled: true,
		midiDevice: "all",
		speedMin: SPEED_MIN,
		speedMax: SPEED_MAX,
		bindings: defaultBindings()
	};
}

function loadConfig(): ControlConfig {
	if (!import.meta.client) return defaultConfig();
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return defaultConfig();
		const parsed = JSON.parse(raw) as Partial<ControlConfig>;
		if (parsed.version !== 1 || !Array.isArray(parsed.bindings)) return defaultConfig();
		const config = { ...defaultConfig(), ...parsed } as ControlConfig;
		// 150 was the highest speed in earlier versions: keep meaning "as fast as possible"
		if (config.speedMax === 150) config.speedMax = SPEED_MAX;
		return config;
	} catch {
		return defaultConfig();
	}
}

export const controlConfig = reactive<ControlConfig>(loadConfig());

if (import.meta.client) {
	watch(controlConfig, (value) => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
	}, { deep: true });
}

/* ---------- Matching & description ---------- */

function sameInput(source: InputSource, a: Binding["input"], b: Binding["input"]) {
	if (source === "keyboard") {
		const x = a as KeyInput;
		const y = b as KeyInput;
		return x.code === y.code && x.ctrl === y.ctrl && x.alt === y.alt && x.shift === y.shift && x.meta === y.meta;
	}
	if (source === "midi") {
		const x = a as MidiInput;
		const y = b as MidiInput;
		return x.type === y.type && x.channel === y.channel && x.number === y.number;
	}
	const x = a as GamepadInput;
	const y = b as GamepadInput;
	return x.type === y.type && x.index === y.index && (x.type === "button" || x.dir === y.dir);
}

export function findBindings(source: InputSource, input: Binding["input"]) {
	return controlConfig.bindings.filter((b) => b.source === source && sameInput(source, b.input, input));
}

const KEY_LABELS: Record<string, string> = {
	Space: "Space",
	ArrowUp: "↑",
	ArrowDown: "↓",
	ArrowLeft: "←",
	ArrowRight: "→",
	PageUp: "Page ↑",
	PageDown: "Page ↓",
	Escape: "Esc",
	Backspace: "⌫"
};

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const GAMEPAD_BUTTONS = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Back", "Start", "L3", "R3", "D-Pad ↑", "D-Pad ↓", "D-Pad ←", "D-Pad →", "Home"];

export function describeInput(binding: Pick<Binding, "source" | "input">): string {
	if (binding.source === "keyboard") {
		const k = binding.input as KeyInput;
		const mods = [k.ctrl && "Ctrl", k.alt && "Alt", k.shift && "Shift", k.meta && "Meta"].filter(Boolean);
		let name = KEY_LABELS[k.code] ?? k.key;
		if (k.code.startsWith("Key") || k.code.startsWith("Digit")) name = k.code.replace(/^Key|^Digit/, "");
		if (name.length === 1) name = name.toUpperCase();
		return [...mods, name].join(" + ");
	}
	if (binding.source === "midi") {
		const m = binding.input as MidiInput;
		if (m.type === "note") {
			const note = `${NOTE_NAMES[m.number % 12]}${Math.floor(m.number / 12) - 1}`;
			return `Note ${note} · Ch ${m.channel}`;
		}
		return `CC ${m.number} · Ch ${m.channel}`;
	}
	const g = binding.input as GamepadInput;
	if (g.type === "button") return GAMEPAD_BUTTONS[g.index] ?? `Button ${g.index}`;
	return `Axis ${g.index + 1} ${g.dir === -1 ? "−" : "+"}`;
}

/* ---------- Editing ---------- */

function addBinding<S extends InputSource>(source: S, action: ControlActionId, input: InputFor<S>) {
	// One input → one action: remove previous bindings of the same input
	controlConfig.bindings = controlConfig.bindings.filter((b) => !(b.source === source && sameInput(source, b.input, input)));
	controlConfig.bindings.push({ id: newId(), action, source, input } as Binding);
}

export function removeBinding(id: string) {
	controlConfig.bindings = controlConfig.bindings.filter((b) => b.id !== id);
}

export function resetBindings(source: InputSource) {
	controlConfig.bindings = [
		...controlConfig.bindings.filter((b) => b.source !== source),
		...defaultBindings(source)
	];
}

/* ---------- Learn mode ---------- */

export const capture = reactive<{
	active: boolean
	source: InputSource | null
	action: ControlActionId | null
	pending: { input: Binding["input"], conflict: ControlActionId | null } | null
}>({ active: false, source: null, action: null, pending: null });

export function startCapture(source: InputSource, action: ControlActionId) {
	capture.active = true;
	capture.source = source;
	capture.action = action;
	capture.pending = null;
}

export function cancelCapture() {
	capture.active = false;
	capture.source = null;
	capture.action = null;
	capture.pending = null;
}

/** Called by the input engines while learn mode is active */
export function deliverCapture(source: InputSource, input: Binding["input"]) {
	if (!capture.active || capture.source !== source || !capture.action) return false;
	const conflict = findBindings(source, input).find((b) => b.action !== capture.action);
	if (conflict) {
		capture.pending = { input, conflict: conflict.action };
		capture.active = false;
		return true;
	}
	addBinding(source, capture.action, input as InputFor<typeof source>);
	cancelCapture();
	return true;
}

/** Confirms a pending binding that replaces an existing one */
export function confirmPendingCapture() {
	if (!capture.pending || !capture.source || !capture.action) return;
	addBinding(capture.source, capture.action, capture.pending.input as InputFor<typeof capture.source>);
	cancelCapture();
}
