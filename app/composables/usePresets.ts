import { resolveServerUrl, useServerTarget } from "@/composables/project/serverTarget";
import { useProjectSession } from "@/composables/project/useProjectSession";
import { TYPOGRAPHY_KEYS } from "@/composables/themes/builtinThemes";
import { apiFetch } from "@/composables/useTelecatServer";
import { useNetworkStore } from "@/stores/network";
import { useStore } from "@/stores/store";
import { randomUUID } from "~/utils/uuid";

/**
 * Settings presets: the appearance of the prompter (colours, typography,
 * speed, direction, mirroring, rotation), saved under a name.
 * They live on the sync server in use (the embedded one on a desktop without a
 * remote server), so every computer on that server sees them. Without any
 * server (plain browser) they are kept in localStorage.
 */
export const PRESET_KEYS = [
	"colorText",
	"colorTheme",
	"colorBackground",
	"colorHighlight",
	...TYPOGRAPHY_KEYS,
	"speed",
	"direction",
	"mirroredX",
	"mirroredY",
	"rotation"
] as const;

export type PresetData = Partial<Record<typeof PRESET_KEYS[number], string | number | boolean>>;

export interface SettingsPreset {
	id: string
	name: string
	data: PresetData
	updatedAt: number
}

const LOCAL_KEY = "telecat-presets";

const presets = ref<SettingsPreset[]>([]);
const loading = ref(false);
const serverName = ref("");
let loadedFor: string | null | undefined;

function readLocal(): SettingsPreset[] {
	try {
		const list = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]") as SettingsPreset[];
		return Array.isArray(list) ? list : [];
	} catch {
		return [];
	}
}

function writeLocal(list: SettingsPreset[]) {
	localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
}

function sorted(list: SettingsPreset[]) {
	return list.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function usePresets() {
	const store = useStore();
	const network = useNetworkStore();
	const session = useProjectSession();
	const target = useServerTarget();

	/** Server of the open project, else the selected one; null = no server at all */
	const base = computed(() => resolveServerUrl(session.state.projectId ? session.state.serverUrl : network.serverUrl));
	/** "local" also covers the embedded desktop server: the data stays on this computer */
	const place = computed<"server" | "local">(() => (!base.value || (target.kind === "embedded" && base.value === target.localUrl) ? "local" : "server"));

	function currentData(): PresetData {
		const all = store.exportSettings() as Record<string, unknown>;
		return Object.fromEntries(PRESET_KEYS.map((key) => [key, all[key]]).filter(([, value]) => value !== undefined)) as PresetData;
	}

	function matchesCurrent(preset: SettingsPreset) {
		const now = currentData() as Record<string, unknown>;
		return PRESET_KEYS.every((key) => preset.data[key] === undefined || preset.data[key] === now[key]);
	}

	async function refresh() {
		const target = base.value;
		loading.value = true;
		try {
			let list: SettingsPreset[];
			let name = "";
			if (target) {
				list = await apiFetch<SettingsPreset[]>("/api/presets", {}, target);
				const info = await fetch(`${target}/api/discover`).then((r) => r.json()).catch(() => null) as { serverName?: string } | null;
				name = info?.serverName ?? "";
			} else {
				list = readLocal();
			}
			if (target !== base.value) return; // another server was selected meanwhile
			presets.value = sorted(list);
			serverName.value = name;
			loadedFor = target;
		} finally {
			if (target === base.value) loading.value = false;
		}
	}

	/** Loads the list once per server (again after switching servers) */
	async function ensureLoaded() {
		if (loadedFor !== base.value) await refresh();
	}

	async function saveAs(name: string) {
		const body = { name: name.trim(), data: currentData() };
		let saved: SettingsPreset;
		if (!base.value) {
			saved = { id: randomUUID(), ...body, updatedAt: Date.now() };
			writeLocal([...readLocal(), saved]);
		} else {
			saved = await apiFetch<SettingsPreset>("/api/presets", { method: "POST", body: JSON.stringify(body) }, base.value);
		}
		presets.value = sorted([...presets.value, saved]);
		return saved;
	}

	/** Replaces the preset's values with the current settings (keeps its name) */
	async function overwrite(preset: SettingsPreset) {
		const body = { name: preset.name, data: currentData() };
		let saved: SettingsPreset;
		if (!base.value) {
			saved = { ...preset, ...body, updatedAt: Date.now() };
			writeLocal(readLocal().map((p) => (p.id === preset.id ? saved : p)));
		} else {
			saved = await apiFetch<SettingsPreset>(`/api/presets/${encodeURIComponent(preset.id)}`, { method: "PUT", body: JSON.stringify(body) }, base.value);
		}
		presets.value = sorted(presets.value.map((p) => (p.id === preset.id ? saved : p)));
		return saved;
	}

	async function remove(preset: SettingsPreset) {
		if (!base.value) writeLocal(readLocal().filter((p) => p.id !== preset.id));
		else await apiFetch(`/api/presets/${encodeURIComponent(preset.id)}`, { method: "DELETE" }, base.value);
		presets.value = presets.value.filter((p) => p.id !== preset.id);
	}

	/** Writes the preset into the current page and the project values */
	function apply(preset: SettingsPreset) {
		const data = Object.fromEntries(PRESET_KEYS.map((key) => [key, preset.data[key]]).filter(([, value]) => value !== undefined));
		store.importSettings(data);
	}

	return { presets, loading, base, place, serverName, refresh, ensureLoaded, saveAs, overwrite, remove, apply, matchesCurrent };
}
