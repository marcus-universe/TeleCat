/**
 * The languages of the app, in the order of its language menu. English has no prefix in the address.
 * A new language needs a line here, src/i18n/locales/<code>.json and src/content/docs/<code>/.
 */
export const languages = {
	en: { name: "English", locale: "en-GB", og: "en_US" },
	de: { name: "Deutsch", locale: "de-DE", og: "de_DE" },
	fr: { name: "Français", locale: "fr-FR", og: "fr_FR" },
	es: { name: "Español", locale: "es-ES", og: "es_ES" },
	it: { name: "Italiano", locale: "it-IT", og: "it_IT" },
	pl: { name: "Polski", locale: "pl-PL", og: "pl_PL" },
	ru: { name: "Русский", locale: "ru-RU", og: "ru_RU" },
	ja: { name: "日本語", locale: "ja-JP", og: "ja_JP" },
	zh: { name: "中文（简体）", locale: "zh-CN", og: "zh_CN" }
} as const;
export type Lang = keyof typeof languages;
export const langs = Object.keys(languages) as Lang[];
export const DEFAULT_LANG: Lang = "en";
/** The languages that have their own folder in the address */
export const prefixed = langs.filter(lang => lang !== DEFAULT_LANG);

export const REPO = "https://github.com/marcus-universe/TeleCat";
export const RELEASES = `${REPO}/releases`;
export const SITE = "https://marcus-universe.github.io";

/** "/TeleCat/" – always with a slash at both ends */
export const base = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/`;
/** The web app, built from the main branch and published next to this site */
export const APP_URL = `${base}app/`;
export const INSTALL_URL = `${SITE}${base}install`;

export const asLang = (value: string | undefined): Lang => (value !== undefined && value in languages ? value as Lang : DEFAULT_LANG);

/** Link to a page in the given language. `path` has no leading slash: "", "download/", "docs/docker/#ports" */
export function href(path: string, lang: Lang) {
	return `${base}${lang === DEFAULT_LANG ? "" : `${lang}/`}${path}`;
}

/** The language a path below the base belongs to: "de/docs/" is German, "docs/" English */
export const langOfPath = (rest: string) => asLang(/^([a-z]{2})(?:\/|$)/.exec(rest)?.[1]);

/** The same page in another language */
export function switchLang(pathname: string, to: Lang) {
	let rest = pathname.slice(base.length);
	const from = langOfPath(rest);
	if (from !== DEFAULT_LANG) rest = rest.slice(from.length + 1);
	return href(rest, to);
}
