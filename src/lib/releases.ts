// Reads GitHub release data. Shared by the build and the browser.
import type { Messages } from "../i18n";
import { languages, type Lang } from "./site";

export const API_LATEST = "https://api.github.com/repos/marcus-universe/TeleCat/releases/latest";

export const kinds = {
	exe: /-setup\.exe$/i,
	msi: /\.msi$/i,
	dmg: /\.dmg$/i,
	deb: /\.deb$/i,
	rpm: /\.rpm$/i,
	appimage: /\.AppImage$/i,
	apk: /\.apk$/i,
	companion: /^companion-module-telecat-.*\.tgz$/i
} as const;
export type Kind = keyof typeof kinds;

export interface Asset { name: string; size: number; browser_download_url: string }
export interface Release { tag_name: string; published_at: string; html_url: string; assets: Asset[] }

/** The file for a platform. If there are several, the one for common 64-bit computers wins. */
export function assetOf(release: Release, kind: Kind): Asset | undefined {
	const found = release.assets.filter(a => kinds[kind].test(a.name));
	return found.find(a => /universal|x64|x86_64|amd64/i.test(a.name)) ?? found[0];
}

/** What the file name tells about the file. The texts come from the caller, so the browser only loads its own language. */
export function noteOf(kind: Kind, name: string, t: Messages["releases"]) {
	if (kind === "dmg") return /universal/i.test(name) ? t.universal : /aarch64|arm64/i.test(name) ? t.arm : t.intel;
	if (kind === "apk" && /test-signed/i.test(name)) return t.testSigned;
	return "";
}

/** Small files (the Companion module) in kB, so they do not show as 0 MB */
export const sizeOf = (bytes: number, lang: Lang) => {
	const { locale } = languages[lang];
	if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3)).toLocaleString(locale)} kB`;
	return `${(bytes / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
};

export const dateOf = (iso: string, lang: Lang) =>
	new Date(iso).toLocaleDateString(languages[lang].locale, { dateStyle: "long", timeZone: "UTC" });
