/**
 * Built-in TeleCat themes. One theme styles both the operating UI (--ui-* tokens)
 * and the teleprompter (text, background, accent/arrow, highlight).
 *
 * "telecat" (black/white) is the default. The others are the RP-Agent palette set
 * (RP-Agent hub/public/themes.css) mapped onto TeleCat's tokens; muted/border/status
 * colours were nudged where TeleCat's UI would drop below 4.5:1 (text) or 3:1 (borders).
 * Prompter highlight = theme accent mixed into the background until the prompter
 * text on it reaches at least 4.5:1.
 */

export const UI_COLOR_KEYS = [
	"bg",
	"surface",
	"surfaceRaised",
	"border",
	"borderSubtle",
	"text",
	"textMuted",
	"accent",
	"accentText",
	"focus",
	"danger",
	"success",
	"warning"
] as const;

export type UiColorKey = typeof UI_COLOR_KEYS[number];
export type UiColors = Record<UiColorKey, string>;

export interface PrompterColors {
	text: string
	background: string
	accent: string
	highlight: string
}

/** Prompter sizes that can optionally be stored in a custom theme */
export const TYPOGRAPHY_KEYS = ["fontScale", "sidePadding", "h1Scale", "h2Scale", "h3Scale", "pSize", "pSpacing", "pLineHeight"] as const;
export type TypographyKey = typeof TYPOGRAPHY_KEYS[number];
export type ThemeTypography = Record<TypographyKey, number>;

export interface TelecatTheme {
	id: string
	/** Display name; built-in "telecat" is localised via i18n instead */
	name: string
	/** Built-in theme whose extra CSS rules (themes.css) apply, e.g. Apple Glass blur */
	base: string
	light: boolean
	ui: UiColors
	/** Apple Glass only: colours when the system is in light mode */
	uiLight?: UiColors
	prompter: PrompterColors
	typography?: ThemeTypography
	custom?: boolean
	/** Named after a brand, service or program: listed after all other themes */
	brand?: boolean
}

export const DEFAULT_THEME_ID = "telecat";

type BuiltIn = Omit<TelecatTheme, "base">;

const BUILT_IN: BuiltIn[] = [
	{ id: "telecat", name: "Schwarz/Weiß", light: false, ui: { bg: "#000000", surface: "#0a0a0a", surfaceRaised: "#161616", border: "#8c8c8c", borderSubtle: "#2e2e2e", text: "#eeeeee", textMuted: "#a6a6a6", accent: "#eeeeee", accentText: "#000000", focus: "#eeeeee", danger: "#ff6b6b", success: "#4fd18b", warning: "#ffc53d" }, prompter: { text: "#eeeeee", background: "#000000", accent: "#eeeeee", highlight: "#6038ff" } },
	{ id: "discord", name: "Discord", brand: true, light: false, ui: { bg: "#2a2c30", surface: "#232428", surfaceRaised: "#313338", border: "#868a94", borderSubtle: "#3f4147", text: "#dbdee1", textMuted: "#a7acb4", accent: "#5865f2", accentText: "#ffffff", danger: "#ff8a8d", success: "#57d48a", warning: "#f0b232", focus: "#5865f2" }, prompter: { text: "#dbdee1", background: "#2a2c30", accent: "#5865f2", highlight: "#3f4687" } },
	{ id: "github-dark", name: "GitHub Dark", brand: true, light: false, ui: { bg: "#0d1117", surface: "#151b23", surfaceRaised: "#1c232c", border: "#757d88", borderSubtle: "#3d444d", text: "#f0f6fc", textMuted: "#9198a1", accent: "#1f6feb", accentText: "#ffffff", danger: "#f85149", success: "#3fb950", warning: "#d29922", focus: "#1f6feb" }, prompter: { text: "#f0f6fc", background: "#0d1117", accent: "#1f6feb", highlight: "#153b76" } },
	{ id: "github-light", name: "GitHub Light", brand: true, light: true, ui: { bg: "#ffffff", surface: "#f6f8fa", surfaceRaised: "#eef1f4", border: "#818b95", borderSubtle: "#d0d7de", text: "#1f2328", textMuted: "#59636e", accent: "#0969da", accentText: "#ffffff", danger: "#cf222e", success: "#1a7f37", warning: "#9a6700", focus: "#0969da" }, prompter: { text: "#1f2328", background: "#ffffff", accent: "#0969da", highlight: "#90bcee" } },
	{ id: "monochromator", name: "Monochromator", light: false, ui: { bg: "#0e0e0e", surface: "#151515", surfaceRaised: "#1d1d1d", border: "#757575", borderSubtle: "#303030", text: "#e4e4e4", textMuted: "#919191", accent: "#f2f2f2", accentText: "#0e0e0e", danger: "#d39a9a", success: "#a9bfae", warning: "#cfc7ae", focus: "#f2f2f2" }, prompter: { text: "#e4e4e4", background: "#0e0e0e", accent: "#f2f2f2", highlight: "#5e5e5e" } },
	{ id: "rose-pine", name: "Rosé Pine", light: false, ui: { bg: "#191724", surface: "#1f1d2e", surfaceRaised: "#26233a", border: "#77738f", borderSubtle: "#2f2c45", text: "#e0def4", textMuted: "#9c98b7", accent: "#ebbcba", accentText: "#191724", danger: "#eb6f92", success: "#8fc9a8", warning: "#f6c177", focus: "#ebbcba" }, prompter: { text: "#e0def4", background: "#191724", accent: "#ebbcba", highlight: "#6d5960" } },
	{ id: "matrix", name: "Matrix", light: false, ui: { bg: "#020602", surface: "#061006", surfaceRaised: "#0a180a", border: "#3f8f3f", borderSubtle: "#163516", text: "#b4f5b4", textMuted: "#62ab62", accent: "#00e03c", accentText: "#010501", danger: "#ff7b6b", success: "#22e65a", warning: "#d5f25a", focus: "#00e03c" }, prompter: { text: "#b4f5b4", background: "#020602", accent: "#00e03c", highlight: "#01681c" } },
	{ id: "nightcall", name: "Nightcall", light: false, ui: { bg: "#202133", surface: "#1c1d2d", surfaceRaised: "#27283f", border: "#7777a7", borderSubtle: "#333352", text: "#e6dafb", textMuted: "#9c9cc0", accent: "#c4a7f8", accentText: "#1c1d2d", danger: "#f56c9a", success: "#40e88d", warning: "#ffc618", focus: "#c4a7f8" }, prompter: { text: "#e6dafb", background: "#202133", accent: "#c4a7f8", highlight: "#625782" } },
	{ id: "synthwave", name: "Synthwave", light: false, ui: { bg: "#262335", surface: "#211a2d", surfaceRaised: "#2f2a44", border: "#8678b4", borderSubtle: "#443b62", text: "#f4eefc", textMuted: "#a89cc8", accent: "#ff7edb", accentText: "#241b2f", danger: "#ff6b75", success: "#72f1b8", warning: "#fede5d", focus: "#ff7edb" }, prompter: { text: "#f4eefc", background: "#262335", accent: "#ff7edb", highlight: "#884c80" } },
	{ id: "hello-kitty", name: "Hello Kitty", brand: true, light: true, ui: { bg: "#fffafc", surface: "#fff0f6", surfaceRaised: "#ffe4ee", border: "#b05c84", borderSubtle: "#f5bcd2", text: "#3a1727", textMuted: "#7d4862", accent: "#d81b60", accentText: "#ffffff", danger: "#c8102e", success: "#156b3f", warning: "#8a6100", focus: "#d81b60" }, prompter: { text: "#3a1727", background: "#fffafc", accent: "#d81b60", highlight: "#ed96b6" } },
	{ id: "hello-kitty-dark", name: "Hello Kitty Dark", brand: true, light: false, ui: { bg: "#1f0f18", surface: "#28141f", surfaceRaised: "#341b29", border: "#a5688a", borderSubtle: "#512c41", text: "#ffeaf3", textMuted: "#cb9ab3", accent: "#ff6fa8", accentText: "#2b0818", danger: "#ff7a7a", success: "#74e0a4", warning: "#ffd84d", focus: "#ff6fa8" }, prompter: { text: "#ffeaf3", background: "#1f0f18", accent: "#ff6fa8", highlight: "#843a59" } },
	{ id: "spotify", name: "Spotify", brand: true, light: false, ui: { bg: "#121212", surface: "#181818", surfaceRaised: "#212121", border: "#7c7c7c", borderSubtle: "#333333", text: "#f2f2f2", textMuted: "#b3b3b3", accent: "#1ed760", accentText: "#000000", danger: "#f3727f", success: "#1ed760", warning: "#ffc862", focus: "#1ed760" }, prompter: { text: "#f2f2f2", background: "#121212", accent: "#1ed760", highlight: "#176b35" } },
	{ id: "soundcloud", name: "SoundCloud", brand: true, light: false, ui: { bg: "#121212", surface: "#1a1a1a", surfaceRaised: "#232323", border: "#7a7a7a", borderSubtle: "#383838", text: "#f4f4f4", textMuted: "#a0a0a0", accent: "#ff5500", accentText: "#140600", danger: "#ff7070", success: "#4fd18b", warning: "#ffc53d", focus: "#ff5500" }, prompter: { text: "#f4f4f4", background: "#121212", accent: "#ff5500", highlight: "#7d300a" } },
	{ id: "apple-glass", name: "Apple Glass", brand: true, light: false, ui: { bg: "#1c2350", surface: "rgb(255 255 255 / 0.07)", surfaceRaised: "rgb(255 255 255 / 0.1)", border: "rgb(255 255 255 / 0.52)", borderSubtle: "rgb(255 255 255 / 0.17)", text: "#f5f5f7", textMuted: "#cacad6", accent: "#1473e6", accentText: "#ffffff", danger: "#ff9d96", success: "#32d74b", warning: "#ffd60a", focus: "#6cb6ff" }, uiLight: { bg: "#e6ebff", surface: "rgb(255 255 255 / 0.5)", surfaceRaised: "rgb(255 255 255 / 0.62)", border: "rgb(0 0 0 / 0.5)", borderSubtle: "rgb(0 0 0 / 0.14)", text: "#1d1d1f", textMuted: "#44444d", accent: "#0066cc", accentText: "#ffffff", danger: "#a3101c", success: "#146c32", warning: "#7a5200", focus: "#0059b8" }, prompter: { text: "#f5f5f7", background: "#1c2350", accent: "#6cb6ff", highlight: "#3a4fa0" } },
	{ id: "catppuccin-mocha", name: "Catppuccin Mocha", light: false, ui: { bg: "#1e1e2e", surface: "#181825", surfaceRaised: "#24243a", border: "#7f849c", borderSubtle: "#34354a", text: "#cdd6f4", textMuted: "#9399b2", accent: "#cba6f7", accentText: "#11111b", danger: "#f38ba8", success: "#a6e3a1", warning: "#f9e2af", focus: "#cba6f7" }, prompter: { text: "#cdd6f4", background: "#1e1e2e", accent: "#cba6f7", highlight: "#63547e" } },
	{ id: "catppuccin-macchiato", name: "Catppuccin Macchiato", light: false, ui: { bg: "#24273a", surface: "#1e2030", surfaceRaised: "#2b2e44", border: "#8087a2", borderSubtle: "#3a3e55", text: "#cad3f5", textMuted: "#939ab7", accent: "#c6a0f6", accentText: "#181926", danger: "#ed8796", success: "#a6da95", warning: "#eed49f", focus: "#c6a0f6" }, prompter: { text: "#cad3f5", background: "#24273a", accent: "#c6a0f6", highlight: "#5d517c" } },
	{ id: "catppuccin-frappe", name: "Catppuccin Frappé", light: false, ui: { bg: "#303446", surface: "#292c3c", surfaceRaised: "#363a4f", border: "#8b93ae", borderSubtle: "#454a5f", text: "#c6d0f5", textMuted: "#a0a8c8", accent: "#ca9ee6", accentText: "#232634", danger: "#e78284", success: "#a6d189", warning: "#e5c890", focus: "#ca9ee6" }, prompter: { text: "#c6d0f5", background: "#303446", accent: "#ca9ee6", highlight: "#5e5476" } },
	{ id: "catppuccin-latte", name: "Catppuccin Latte", light: true, ui: { bg: "#eff1f5", surface: "#e6e9ef", surfaceRaised: "#dce0e8", border: "#6c6f85", borderSubtle: "#c4c8d3", text: "#4c4f69", textMuted: "#5c5f77", accent: "#8839ef", accentText: "#ffffff", danger: "#c00a33", success: "#256b18", warning: "#df8e1d", focus: "#8839ef" }, prompter: { text: "#4c4f69", background: "#eff1f5", accent: "#8839ef", highlight: "#d0baf3" } },
	{ id: "abyss", name: "Abyss", light: false, ui: { bg: "#000c18", surface: "#060621", surfaceRaised: "#0b1430", border: "#596f99", borderSubtle: "#142446", text: "#c0cff0", textMuted: "#7890c8", accent: "#ddbb88", accentText: "#000c18", danger: "#ff5577", success: "#22aa44", warning: "#ddbb88", focus: "#ddbb88" }, prompter: { text: "#c0cff0", background: "#000c18", accent: "#ddbb88", highlight: "#585245" } },
	{ id: "monokai", name: "Monokai", light: false, ui: { bg: "#272822", surface: "#1e1f1c", surfaceRaised: "#2f302a", border: "#807c69", borderSubtle: "#3b3c35", text: "#f8f8f2", textMuted: "#a09f93", accent: "#f92672", accentText: "#ffffff", danger: "#ff6188", success: "#a6e22e", warning: "#e6db74", focus: "#f92672" }, prompter: { text: "#f8f8f2", background: "#272822", accent: "#f92672", highlight: "#862746" } },
	{ id: "vscode-dark", name: "VS Code Dark", brand: true, light: false, ui: { bg: "#1f1f1f", surface: "#181818", surfaceRaised: "#252526", border: "#6e6e6e", borderSubtle: "#2b2b2b", text: "#cccccc", textMuted: "#9d9d9d", accent: "#0078d4", accentText: "#ffffff", danger: "#f85149", success: "#89d185", warning: "#cca700", focus: "#0078d4" }, prompter: { text: "#cccccc", background: "#1f1f1f", accent: "#0078d4", highlight: "#114770" } },
	{ id: "one-dark-pro", name: "One Dark Pro", light: false, ui: { bg: "#282c34", surface: "#21252b", surfaceRaised: "#2c313a", border: "#7d838e", borderSubtle: "#3a3f4b", text: "#abb2bf", textMuted: "#9da5b4", accent: "#61afef", accentText: "#1b1f24", danger: "#e06c75", success: "#98c379", warning: "#e5c07b", focus: "#61afef" }, prompter: { text: "#abb2bf", background: "#282c34", accent: "#61afef", highlight: "#334659" } },
	{ id: "dracula", name: "Dracula", light: false, ui: { bg: "#282a36", surface: "#21222c", surfaceRaised: "#2e303e", border: "#6e7db0", borderSubtle: "#3a3c4e", text: "#f8f8f2", textMuted: "#a2a9c9", accent: "#bd93f9", accentText: "#1e1f29", danger: "#ff5555", success: "#50fa7b", warning: "#f1fa8c", focus: "#bd93f9" }, prompter: { text: "#f8f8f2", background: "#282a36", accent: "#bd93f9", highlight: "#6b598e" } },
	{ id: "tokyo-night", name: "Tokyo Night", light: false, ui: { bg: "#1a1b26", surface: "#16161e", surfaceRaised: "#1f2335", border: "#626b98", borderSubtle: "#292e42", text: "#c0caf5", textMuted: "#8389aa", accent: "#7aa2f7", accentText: "#16161e", danger: "#f7768e", success: "#9ece6a", warning: "#e0af68", focus: "#7aa2f7" }, prompter: { text: "#c0caf5", background: "#1a1b26", accent: "#7aa2f7", highlight: "#40517a" } },
	{ id: "nord", name: "Nord", light: false, ui: { bg: "#2e3440", surface: "#272c36", surfaceRaised: "#353c4a", border: "#7b88a1", borderSubtle: "#3b4252", text: "#eceff4", textMuted: "#a3adbf", accent: "#88c0d0", accentText: "#2e3440", danger: "#d57780", success: "#a3be8c", warning: "#ebcb8b", focus: "#88c0d0" }, prompter: { text: "#eceff4", background: "#2e3440", accent: "#88c0d0", highlight: "#526c7a" } },
	{ id: "gruvbox-dark", name: "Gruvbox Dark", light: false, ui: { bg: "#282828", surface: "#1d2021", surfaceRaised: "#32302f", border: "#928374", borderSubtle: "#3c3836", text: "#ebdbb2", textMuted: "#a89984", accent: "#fe8019", accentText: "#1d2021", danger: "#fb4934", success: "#b8bb26", warning: "#fabd2f", focus: "#fe8019" }, prompter: { text: "#ebdbb2", background: "#282828", accent: "#fe8019", highlight: "#885021" } },
	{ id: "solarized-dark", name: "Solarized Dark", light: false, ui: { bg: "#002b36", surface: "#00212b", surfaceRaised: "#073642", border: "#7b9097", borderSubtle: "#0d4352", text: "#c3cfcf", textMuted: "#8b9c9e", accent: "#268bd2", accentText: "#ffffff", danger: "#e8615e", success: "#859900", warning: "#b58900", focus: "#268bd2" }, prompter: { text: "#c3cfcf", background: "#002b36", accent: "#268bd2", highlight: "#11567c" } }
];

export const BUILT_IN_THEMES: TelecatTheme[] = BUILT_IN.map((theme) => ({ ...theme, base: theme.id }));
