// Reads GitHub release data. Shared by the build and the browser.
import type { Lang } from "./site";

export const API_LATEST = "https://api.github.com/repos/marcus-universe/TeleCat/releases/latest";

export const kinds = {
	exe: /-setup\.exe$/i,
	msi: /\.msi$/i,
	dmg: /\.dmg$/i,
	deb: /\.deb$/i,
	rpm: /\.rpm$/i,
	appimage: /\.AppImage$/i,
	apk: /\.apk$/i,
	ipa: /\.ipa$/i,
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

const notes = {
	en: { arm: "For Macs with Apple silicon (M1 and newer)", intel: "For Macs with an Intel processor", universal: "For Apple silicon and Intel Macs", testSigned: "Signed with a test key. If you change to a later release with the final key, uninstall this one first.", unsigned: "Not signed. Install it with AltStore or Sideloadly." },
	de: { arm: "Für Macs mit Apple-Chip (M1 und neuer)", intel: "Für Macs mit Intel-Prozessor", universal: "Für Macs mit Apple-Chip und Intel", testSigned: "Mit einem Test-Schlüssel signiert. Deinstalliere sie, bevor du auf ein späteres Release mit endgültigem Schlüssel wechselst.", unsigned: "Nicht signiert. Installiere sie mit AltStore oder Sideloadly." }
};

/** What the file name tells about the file */
export function noteOf(kind: Kind, name: string, lang: Lang) {
	const t = notes[lang];
	if (kind === "dmg") return /universal/i.test(name) ? t.universal : /aarch64|arm64/i.test(name) ? t.arm : t.intel;
	if (kind === "apk" && /test-signed/i.test(name)) return t.testSigned;
	if (kind === "ipa" && /unsigned/i.test(name)) return t.unsigned;
	return "";
}

export const sizeOf = (bytes: number, lang: Lang) =>
	`${(bytes / 1e6).toLocaleString(lang, { maximumFractionDigits: 1 })} MB`;

export const dateOf = (iso: string, lang: Lang) =>
	new Date(iso).toLocaleDateString(lang === "de" ? "de-DE" : "en-GB", { dateStyle: "long", timeZone: "UTC" });
