import type { ImageMetadata } from "astro";
import { DEFAULT_LANG, type Lang } from "./site";

const files = import.meta.glob<{ default: ImageMetadata }>("../assets/screenshots/*/*.png", { eager: true });

/** The screenshot in the given language. Languages without their own pictures show the English ones. */
export function shotOf(name: string, lang: Lang): ImageMetadata {
	const file = files[`../assets/screenshots/${lang}/${name}.png`] ?? files[`../assets/screenshots/${DEFAULT_LANG}/${name}.png`];
	if (!file) throw new Error(`Screenshot missing: ${DEFAULT_LANG}/${name}.png`);
	return file.default;
}
