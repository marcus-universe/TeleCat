// Every text of the site, one file per language. English is the model: the others must have the same keys.
import type { Lang } from "../lib/site";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import it from "./locales/it.json";
import ja from "./locales/ja.json";
import pl from "./locales/pl.json";
import ru from "./locales/ru.json";
import zh from "./locales/zh.json";

export type Messages = typeof en;
export const messages: Record<Lang, Messages> = { en, de, fr, es, it, pl, ru, ja, zh };

const part = <K extends keyof Messages>(key: K) =>
	Object.fromEntries(Object.entries(messages).map(([lang, all]) => [lang, all[key]])) as Record<Lang, Messages[K]>;

export const ui = part("ui");
export const landing = part("landing");
export const downloadText = part("download");
export const docsText = part("docs");
export const diagrams = part("diagrams");
