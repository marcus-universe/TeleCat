import type { ImageMetadata } from "astro";
import type { Lang } from "./site";

const files = import.meta.glob<{ default: ImageMetadata }>("../assets/screenshots/*/*.png", { eager: true });

export function shotOf(name: string, lang: Lang): ImageMetadata {
	const file = files[`../assets/screenshots/${lang}/${name}.png`];
	if (!file) throw new Error(`Screenshot missing: ${lang}/${name}.png`);
	return file.default;
}
