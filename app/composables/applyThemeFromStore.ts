import type { useStore } from "@/stores/store";
import { hexToRgbString, toHexColor } from "~/utils/color";

/** Writes the prompter appearance of the open project to the CSS variables on <html> */
export function applyThemeFromStore(store: ReturnType<typeof useStore>) {
	if (!import.meta.client) return;

	const s = store.settings;
	const { style } = document.documentElement;
	style.setProperty("--fontSize", `${s.fontScale}`);
	style.setProperty("--sidePadding", `${s.sidePadding}rem`);
	style.setProperty("--h1Scale", `${s.h1Scale}rem`);
	style.setProperty("--h2Scale", `${s.h2Scale}rem`);
	style.setProperty("--h3Scale", `${s.h3Scale}rem`);
	style.setProperty("--pScale", `${s.pSize}rem`);
	style.setProperty("--pLineHeight", `${s.pLineHeight}`);
	style.setProperty("--pSpacing", `${s.pSpacing}`);
	style.setProperty("--text_color", s.colorText);
	style.setProperty("--prompt_bg", hexToRgbString(toHexColor(s.colorBackground)));
	style.setProperty("--color_p", s.colorTheme);
	style.setProperty("--highlight_color", s.colorHighlight);
}
