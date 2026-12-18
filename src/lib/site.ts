export const langs = ["en", "de"] as const;
export type Lang = (typeof langs)[number];

export const REPO = "https://github.com/marcus-universe/TeleCat";
export const RELEASES = `${REPO}/releases`;
export const SITE = "https://marcus-universe.github.io";

/** "/TeleCat/" – always with a slash at both ends */
export const base = `${import.meta.env.BASE_URL.replace(/\/+$/, "")}/`;
/** The web app, built from the main branch and published next to this site */
export const APP_URL = `${base}app/`;
export const INSTALL_URL = `${SITE}${base}install`;

export const asLang = (value: string | undefined): Lang => (value === "de" ? "de" : "en");

/** Link to a page in the given language. `path` has no leading slash: "", "download/", "docs/docker/#ports" */
export function href(path: string, lang: Lang) {
	return `${base}${lang === "de" ? "de/" : ""}${path}`;
}

/** The same page in the other language */
export function switchLang(pathname: string, to: Lang) {
	const rest = pathname.slice(base.length).replace(/^de(\/|$)/, "");
	return href(rest, to);
}
