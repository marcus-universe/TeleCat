import { getDefaultProjectData } from "#shared/defaultProjectData";
import { defaultProjectTheme, defaultThemeSettings, resetDefaultTheme } from "@/composables/useThemes";
import { GLOBAL_KEYS, PAGE_KEYS } from "./projectDoc";

/**
 * Look and behaviour of newly created projects (dashboard → Settings), per machine.
 * The theme that goes with them is the default theme in useThemes.
 */
export const PROJECT_DEFAULTS_KEY = "telecat-project-defaults";
const KEYS = [...PAGE_KEYS, ...GLOBAL_KEYS];

type ProjectSettings = Record<string, unknown>;

function pick(source: ProjectSettings): ProjectSettings {
	return Object.fromEntries(KEYS.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
}

function loadSaved(): ProjectSettings {
	try {
		const saved = JSON.parse(localStorage.getItem(PROJECT_DEFAULTS_KEY) ?? "{}") as ProjectSettings | null;
		return saved && typeof saved === "object" ? pick(saved) : {};
	} catch {
		return {};
	}
}

/** TeleCat's own values, then the default theme, then what was set in the dashboard */
export function projectDefaults(): ProjectSettings {
	return { ...pick(getDefaultProjectData()), ...defaultThemeSettings(), ...loadSaved() };
}

export function saveProjectDefaults(settings: ProjectSettings) {
	localStorage.setItem(PROJECT_DEFAULTS_KEY, JSON.stringify(pick(settings)));
}

export function resetProjectDefaults() {
	localStorage.removeItem(PROJECT_DEFAULTS_KEY);
	resetDefaultTheme();
}

/** Flat data of a new project; values in `data` (e.g. of an imported file) win */
export function newProjectData(data?: ProjectSettings | null): ProjectSettings {
	return {
		...projectDefaults(),
		// Files of older versions bring their own colours, which a theme would contradict
		theme: data?.colorText === undefined ? defaultProjectTheme() : undefined,
		...(data ?? {})
	};
}
