import type { ProjectTheme } from "@/composables/useThemes";
import { TYPOGRAPHY_KEYS } from "@/composables/themes/builtinThemes";
import { parseProjectTheme } from "@/composables/useThemes";
import { useStore } from "@/stores/store";

/**
 * Look a remote gave to one window only: it lies on top of the values of the
 * project and is never written to it.
 */
export const STYLE_KEYS = ["colorText", "colorTheme", "colorBackground", "colorHighlight", ...TYPOGRAPHY_KEYS] as const;
/** Projectors have their own mirroring (see mirroring.ts), other windows keep it here */
const MIRROR_KEYS = ["mirroredX", "mirroredY", "rotation"] as const;

export type StyleValues = Record<typeof STYLE_KEYS[number], string | number>;
export type OwnStyle = Partial<StyleValues> & {
	mirroredX?: boolean
	mirroredY?: boolean
	rotation?: number
	theme?: ProjectTheme
};

const OWN_KEYS: readonly string[] = [...STYLE_KEYS, ...MIRROR_KEYS];

/** Only known values of the right type: they come from the network and end up in the styles */
export function cleanStyle(value: unknown): OwnStyle | null {
	if (!value || typeof value !== "object") return null;
	const known = useStore().exportSettings() as Record<string, unknown>;
	const entries = Object.entries(value).filter(([key, entry]) => OWN_KEYS.includes(key)
		&& typeof entry === typeof known[key]
		&& (typeof entry !== "number" || Number.isFinite(entry)));
	const theme = parseProjectTheme((value as OwnStyle).theme);
	if (theme) entries.push(["theme", theme]);
	return entries.length ? Object.fromEntries(entries) as OwnStyle : null;
}

const STORAGE_PREFIX = "telecat-own-style";

function storageKey(projectId: string, instanceId: string) {
	return `${STORAGE_PREFIX}:${projectId}:${instanceId}`;
}

// It belongs to the instance id, which lives in sessionStorage too: both end with the tab
export function loadOwnStyle(projectId: string, instanceId: string): OwnStyle | null {
	try {
		return cleanStyle(JSON.parse(sessionStorage.getItem(storageKey(projectId, instanceId)) ?? "null"));
	} catch {
		return null;
	}
}

export function saveOwnStyle(projectId: string, instanceId: string, style: OwnStyle | null) {
	if (style) sessionStorage.setItem(storageKey(projectId, instanceId), JSON.stringify(style));
	else sessionStorage.removeItem(storageKey(projectId, instanceId));
}
