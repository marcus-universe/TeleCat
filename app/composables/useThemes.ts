/**
 * TeleCat themes: one theme styles the operating UI (--ui-* tokens on <html>)
 * AND the teleprompter (text, background, accent/arrow, highlight of the open project).
 *
 * Per machine (localStorage "telecat-themes"):
 *   - activeId: selected theme (built-in or custom)
 *   - custom: themes saved by the user (optionally incl. text sizes/spacing)
 *   - uiOverrides: unsaved edits of the UI colours (Appearance → Colours → Interface)
 * Prompter colours live in the project (store.settings) as before; selecting a theme
 * writes them there, so they sync to clients/projector like any other edit.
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
const systemLight = ref(false);

/** Order in the settings: TeleCat's own and classic palettes, the user's themes, brands last */
const allThemes = computed(() => [
	...BUILT_IN_THEMES.filter((theme) => !theme.brand),
	...state.custom,
	...BUILT_IN_THEMES.filter((theme) => theme.brand)
]);
const activeTheme = computed(() => allThemes.value.find((theme) => theme.id === state.activeId) ?? BUILT_IN_THEMES[0]!);
const baseUi = computed<UiColors>(() => (activeTheme.value.uiLight && systemLight.value ? activeTheme.value.uiLight : activeTheme.value.ui));
const effectiveUi = computed<UiColors>(() => ({ ...baseUi.value, ...state.uiOverrides }));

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
		if (Object.keys(state.uiOverrides).length > 0) return true;
		const theme = activeTheme.value;
		const prompter = currentPrompter();
		if ((Object.keys(prompter) as Array<keyof PrompterColors>).some((key) => prompter[key] !== toHexColor(theme.prompter[key]))) return true;
		if (theme.typography) {
			const typo = currentTypography();
			if (TYPOGRAPHY_KEYS.some((key) => typo[key] !== theme.typography![key])) return true;
		}
		return false;
	});

	function applyToProject(theme: TelecatTheme) {
		store.importSettings({
			colorText: theme.prompter.text,
			colorTheme: theme.prompter.accent,
			colorBackground: hexToRgbString(toHexColor(theme.prompter.background)),
			colorHighlight: theme.prompter.highlight,
			...(theme.typography ?? {})
		});
	}

	function selectTheme(id: string) {
		const theme = allThemes.value.find((item) => item.id === id);
		if (!theme) return;
		state.activeId = id;
		state.uiOverrides = {};
		applyToProject(theme);
	}

	function setUiColor(key: UiColorKey, color: string) {
		state.uiOverrides = { ...state.uiOverrides, [key]: color };
	}

	function resetUiColors() {
		state.uiOverrides = {};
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
		state.activeId = theme.id;
		state.uiOverrides = {};
		return theme;
	}

	/** Overwrite the selected custom theme with the current style */
	function updateActive(includeTypography: boolean) {
		const current = activeTheme.value;
		if (!current.custom) return;
		const theme = snapshot(current.name, includeTypography, current.id);
		state.custom = state.custom.map((item) => (item.id === current.id ? theme : item));
		state.uiOverrides = {};
	}

	function deleteTheme(id: string) {
		state.custom = state.custom.filter((theme) => theme.id !== id);
		if (state.activeId === id) {
			state.activeId = DEFAULT_THEME_ID;
			state.uiOverrides = {};
		}
	}

	return {
		themes: allThemes,
		activeTheme,
		activeId: computed(() => state.activeId),
		effectiveUi,
		uiOverrides: computed(() => state.uiOverrides),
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
