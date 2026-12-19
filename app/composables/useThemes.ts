/**
 * TeleCat themes: one theme styles the operating UI (--ui-* tokens on <html>)
 * AND the teleprompter (text, background, accent/arrow, highlight of the open project).
 *
 * Per machine (localStorage "telecat-themes"):
 *   - activeId: default theme (dashboard, new projects, projects without a theme)
 *   - custom: themes saved by the user (optionally incl. text sizes/spacing)
 *   - uiOverrides: unsaved edits of the default theme's UI colours (Appearance → Colours → Interface)
 * Per project (Yjs doc, see projectDoc.ts): the theme chosen while the project is open. It replaces
 * the default until the project is closed. Custom themes are stored there completely, so they
 * also show on machines that do not have them.
 * Prompter colours live in the project (store.settings); selecting a theme writes them there,
 * so they sync to clients/projector like any other edit.
 */
import type { PrompterColors, TelecatTheme, ThemeTypography, UiColorKey, UiColors } from "./themes/builtinThemes";
import { useStore } from "@/stores/store";
import { contrastRatio, hexToRgbString, toHexColor } from "~/utils/color";
import { randomUUID } from "~/utils/uuid";
import { BUILT_IN_THEMES, DEFAULT_THEME_ID, TYPOGRAPHY_KEYS, UI_COLOR_KEYS } from "./themes/builtinThemes";

export type { TelecatTheme, UiColorKey } from "./themes/builtinThemes";
export { DEFAULT_THEME_ID, UI_COLOR_KEYS } from "./themes/builtinThemes";

const STORAGE_KEY = "telecat-themes";
const LEGACY_KEY = "telecat-ui-theme";

interface StoredThemes {
	version: 1
	activeId: string
	custom: TelecatTheme[]
	uiOverrides: Partial<UiColors>
}

function isBuiltInId(id: unknown): id is string {
	return typeof id === "string" && BUILT_IN_THEMES.some((theme) => theme.id === id);
}

function loadState(): StoredThemes {
	const fallback: StoredThemes = { version: 1, activeId: DEFAULT_THEME_ID, custom: [], uiOverrides: {} };
	if (!import.meta.client) return fallback;
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as Partial<StoredThemes>;
			const custom = Array.isArray(parsed.custom) ? parsed.custom.filter((theme) => theme && typeof theme.id === "string" && theme.ui && theme.prompter) : [];
			const known = isBuiltInId(parsed.activeId) || custom.some((theme) => theme.id === parsed.activeId);
			return {
				version: 1,
				activeId: known ? parsed.activeId! : DEFAULT_THEME_ID,
				custom,
				uiOverrides: parsed.uiOverrides && typeof parsed.uiOverrides === "object" ? parsed.uiOverrides : {}
			};
		}
		// Earlier builds stored only the UI theme id; keep it if it still exists
		const legacy = localStorage.getItem(LEGACY_KEY);
		if (isBuiltInId(legacy)) fallback.activeId = legacy;
	} catch { /* storage blocked or corrupt: defaults */ }
	return fallback;
}

const state = reactive<StoredThemes>(loadState());

/** Theme choice as stored in a project */
export interface ProjectTheme {
	id: string
	/** Edits of the UI colours */
	ui?: Partial<UiColors>
	/** Full definition of a theme saved by the user */
	custom?: TelecatTheme
}

const projectOpen = ref(false);
const projectTheme = shallowRef<ProjectTheme | null>(null);

function isStringRecord(value: unknown): value is Record<string, string> {
	return !!value && typeof value === "object" && Object.values(value).every((entry) => typeof entry === "string");
}

/** Project files come from other people: drop anything that is not a usable theme */
export function parseProjectTheme(value: unknown): ProjectTheme | null {
	if (!value || typeof value !== "object") return null;
	const { id, ui, custom } = value as Partial<ProjectTheme>;
	if (typeof id !== "string") return null;
	const theme: ProjectTheme = { id };
	if (isStringRecord(ui)) theme.ui = ui;
	if (
		custom?.id === id && typeof custom.name === "string" && typeof custom.base === "string"
		&& isStringRecord(custom.ui) && UI_COLOR_KEYS.every((key) => key in custom.ui)
		&& isStringRecord(custom.prompter) && ["text", "background", "accent", "highlight"].every((key) => key in custom.prompter)
	) {
		theme.custom = custom;
	}
	return theme.custom || isBuiltInId(id) || state.custom.some((item) => item.id === id) ? theme : null;
}

/** The open project's theme replaces the default one; null = the project has none */
export function setProjectTheme(theme: ProjectTheme | null) {
	projectOpen.value = true;
	if (JSON.stringify(theme) !== JSON.stringify(projectTheme.value)) projectTheme.value = theme;
}

/** Back to the default theme */
export function leaveProjectTheme() {
	projectOpen.value = false;
	projectTheme.value = null;
}

/** The default theme in the form a new project stores it */
export function defaultProjectTheme(): ProjectTheme {
	const custom = state.custom.find((theme) => theme.id === state.activeId);
	// Plain copies: Yjs cannot store reactive proxies
	return JSON.parse(JSON.stringify({
		id: state.activeId,
		ui: Object.keys(state.uiOverrides).length ? state.uiOverrides : undefined,
		custom
	})) as ProjectTheme;
}

/** The theme this window shows, in the same form */
export function currentTheme(): ProjectTheme {
	return projectTheme.value ?? defaultProjectTheme();
}

/** A theme from the list in the form a project stores it */
export function toProjectTheme(theme: TelecatTheme): ProjectTheme {
	return JSON.parse(JSON.stringify({ id: theme.id, custom: theme.custom ? theme : undefined })) as ProjectTheme;
}

/** Prompter values that belong to a theme */
export function prompterSettings(theme: TelecatTheme) {
	return {
		colorText: theme.prompter.text,
		colorTheme: theme.prompter.accent,
		colorBackground: hexToRgbString(toHexColor(theme.prompter.background)),
		colorHighlight: theme.prompter.highlight,
		...(theme.typography ?? {})
	};
}

/** Prompter values of the default theme */
export function defaultThemeSettings(): Record<string, unknown> {
	return prompterSettings([...BUILT_IN_THEMES, ...state.custom].find((theme) => theme.id === state.activeId) ?? BUILT_IN_THEMES[0]!);
}

export function resetDefaultTheme() {
	state.activeId = DEFAULT_THEME_ID;
	state.uiOverrides = {};
}
const systemLight = ref(false);

/** Order in the settings: TeleCat's own and classic palettes, the user's themes, brands last */
const allThemes = computed(() => {
	const foreign = projectTheme.value?.custom;
	return [
		...BUILT_IN_THEMES.filter((theme) => !theme.brand),
		...state.custom,
		// A custom theme of the open project that this machine does not have
		...(foreign && !state.custom.some((theme) => theme.id === foreign.id) ? [foreign] : []),
		...BUILT_IN_THEMES.filter((theme) => theme.brand)
	];
});
const activeId = computed(() => projectTheme.value?.id ?? state.activeId);
const activeOverrides = computed<Partial<UiColors>>(() => (projectTheme.value ? projectTheme.value.ui ?? {} : state.uiOverrides));
const activeTheme = computed(() => projectTheme.value?.custom
	?? allThemes.value.find((theme) => theme.id === activeId.value)
	?? BUILT_IN_THEMES[0]!);
const baseUi = computed<UiColors>(() => (activeTheme.value.uiLight && systemLight.value ? activeTheme.value.uiLight : activeTheme.value.ui));
const effectiveUi = computed<UiColors>(() => ({ ...baseUi.value, ...activeOverrides.value }));

function cssName(key: UiColorKey) {
	return `--ui-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

function isLightBackground(color: string) {
	return contrastRatio(color, "#000000") > contrastRatio(color, "#ffffff");
}

function applyUi() {
	if (!import.meta.client) return;
	const root = document.documentElement;
	const ui = effectiveUi.value;
	root.dataset.uiTheme = activeTheme.value.base;
	for (const key of UI_COLOR_KEYS) root.style.setProperty(cssName(key), ui[key]);
	const light = isLightBackground(toHexColor(ui.bg));
	root.style.colorScheme = light ? "light" : "dark";
	if (light) root.style.setProperty("--ui-shadow", "0 0.8rem 2.4rem rgb(20 22 28 / 0.18)");
	else root.style.removeProperty("--ui-shadow");
}

if (import.meta.client) {
	const query = window.matchMedia("(prefers-color-scheme: light)");
	systemLight.value = query.matches;
	query.addEventListener("change", (event) => {
		systemLight.value = event.matches;
	});

	watch(effectiveUi, applyUi, { immediate: true });
	watch(() => activeTheme.value.base, applyUi);
	watch(state, () => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	}, { deep: true });

	// Keep several windows (main + projector) in sync
	window.addEventListener("storage", (event) => {
		if (event.key !== STORAGE_KEY || !event.newValue) return;
		Object.assign(state, loadState());
	});
}

/** Stores the choice where it belongs: in the open project, else as the default */
function choose(id: string, ui: Partial<UiColors>) {
	if (!projectOpen.value) {
		state.activeId = id;
		state.uiOverrides = ui;
		return;
	}
	const custom = allThemes.value.find((theme) => theme.id === id && theme.custom);
	projectTheme.value = JSON.parse(JSON.stringify({ id, ui: Object.keys(ui).length ? ui : undefined, custom })) as ProjectTheme;
}

export function useThemes() {
	const store = useStore();
	const { t } = useI18n();

	function themeName(theme: TelecatTheme) {
		return theme.id === DEFAULT_THEME_ID ? t("theme.names.telecat") : theme.name;
	}

	function currentPrompter(): PrompterColors {
		const s = store.settings;
		return {
			text: toHexColor(s.colorText),
			background: toHexColor(s.colorBackground),
			accent: toHexColor(s.colorTheme),
			highlight: toHexColor(s.colorHighlight)
		};
	}

	function currentTypography(): ThemeTypography {
		const settings = store.settings as unknown as Record<string, number>;
		return Object.fromEntries(TYPOGRAPHY_KEYS.map((key) => [key, settings[key]])) as ThemeTypography;
	}

	/** The project's prompter style or the UI colours differ from the selected theme */
	const isModified = computed(() => {
		if (Object.keys(activeOverrides.value).length > 0) return true;
		const theme = activeTheme.value;
		const prompter = currentPrompter();
		if ((Object.keys(prompter) as Array<keyof PrompterColors>).some((key) => prompter[key] !== toHexColor(theme.prompter[key]))) return true;
		if (theme.typography) {
			const typo = currentTypography();
			if (TYPOGRAPHY_KEYS.some((key) => typo[key] !== theme.typography![key])) return true;
		}
		return false;
	});

	function selectTheme(id: string) {
		const theme = allThemes.value.find((item) => item.id === id);
		if (!theme) return;
		choose(id, {});
		store.importSettings(prompterSettings(theme));
	}

	function setUiColor(key: UiColorKey, color: string) {
		choose(activeId.value, { ...activeOverrides.value, [key]: color });
	}

	function resetUiColors() {
		choose(activeId.value, {});
	}

	function snapshot(name: string, includeTypography: boolean, id: string): TelecatTheme {
		const ui = { ...effectiveUi.value };
		return {
			id,
			name: name.trim(),
			base: activeTheme.value.base,
			light: isLightBackground(toHexColor(ui.bg)),
			ui,
			prompter: currentPrompter(),
			typography: includeTypography ? currentTypography() : undefined,
			custom: true
		};
	}

	/** Save the current UI + prompter style (optionally sizes) as a new custom theme */
	function saveAsNew(name: string, includeTypography: boolean) {
		const theme = snapshot(name, includeTypography, `custom-${randomUUID()}`);
		state.custom = [...state.custom, theme];
		choose(theme.id, {});
		return theme;
	}

	/** Overwrite the selected custom theme with the current style */
	function updateActive(includeTypography: boolean) {
		const current = activeTheme.value;
		if (!current.custom) return;
		const theme = snapshot(current.name, includeTypography, current.id);
		state.custom = [...state.custom.filter((item) => item.id !== current.id), theme];
		choose(theme.id, {});
	}

	function deleteTheme(id: string) {
		state.custom = state.custom.filter((theme) => theme.id !== id);
		if (projectTheme.value?.id === id) projectTheme.value = { id: DEFAULT_THEME_ID };
		if (state.activeId === id) resetDefaultTheme();
	}

	return {
		themes: allThemes,
		activeTheme,
		activeId,
		projectOpen: readonly(projectOpen),
		effectiveUi,
		uiOverrides: activeOverrides,
		isModified,
		themeName,
		selectTheme,
		setUiColor,
		resetUiColors,
		saveAsNew,
		updateActive,
		deleteTheme
	};
}

/** Call once (app.vue) so the stored theme is applied before the first render */
export function initThemes() {
	applyUi();
}

export function useProjectTheme() {
	return projectTheme;
}
