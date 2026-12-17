import type { UnlistenFn } from "@tauri-apps/api/event";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/**
 * Update check for every platform.
 *  - "auto":   desktop builds that can replace themselves (Windows, macOS, Linux AppImage):
 *              signed package via the Tauri updater, installed from inside the app.
 *  - "manual": everything else (Android, iOS, deb/rpm, browser): the newest GitHub release
 *              is looked up and the matching file offered as a download.
 */

const REPO = "marcus-universe/TeleCat";
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const LAST_CHECK_KEY = "telecat-update-last-check";
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type UpdatePlatform = "windows" | "macos" | "linux" | "android" | "ios" | "web";
export type UpdateStatus = "idle" | "checking" | "current" | "available" | "downloading" | "installing" | "error";

interface GithubRelease {
	tag_name: string
	html_url: string
	body: string | null
	assets: { name: string, browser_download_url: string }[]
}

interface NativeUpdate {
	version: string
	currentVersion: string
	notes: string | null
}

const state = reactive({
	status: "idle" as UpdateStatus,
	/** Whether the found update installs from inside the app */
	mode: "manual" as "auto" | "manual",
	latest: "",
	notes: "",
	/** Download link for manual updates (file for this platform, else the release page) */
	url: RELEASES_URL,
	/** True when `url` is a file for this platform, false when it is the release page */
	direct: false,
	/** 0..1 while downloading, null when the size is unknown */
	progress: null as number | null,
	error: ""
});

export function updatePlatform(): UpdatePlatform {
	if (!import.meta.client || !isTauri()) return "web";
	const ua = navigator.userAgent;
	if (/Android/i.test(ua)) return "android";
	if (isMobileApp()) return "ios";
	if (/Windows/i.test(ua)) return "windows";
	if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
	return "linux";
}

/** Compares "1.2.3" style versions; a leading "v" and suffixes like "-build.4" are ignored */
export function isNewerVersion(candidate: string, current: string) {
	const parse = (v: string) => v.replace(/^v/i, "").split(/[-+]/)[0]!.split(".").map((n) => Number.parseInt(n, 10) || 0);
	const a = parse(candidate);
	const b = parse(current);
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		const diff = (a[i] ?? 0) - (b[i] ?? 0);
		if (diff !== 0) return diff > 0;
	}
	return false;
}

function pickAsset(release: GithubRelease, platform: UpdatePlatform) {
	const find = (test: RegExp) => release.assets.find((asset) => test.test(asset.name))?.browser_download_url;
	switch (platform) {
		case "windows": return find(/-setup\.exe$/i) ?? find(/\.msi$/i);
		case "macos": return find(/\.dmg$/i);
		case "android": return find(/\.apk$/i);
		// iOS cannot install a downloaded file, Linux has several package formats, the browser
		// version comes from the server: all three get the release page
		default: return undefined;
	}
}

async function checkGithub(current: string) {
	const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
		headers: { Accept: "application/vnd.github+json" }
	});
	if (!res.ok) throw new Error(`GitHub ${res.status}`);
	const release = await res.json() as GithubRelease;
	if (!isNewerVersion(release.tag_name, current)) return false;
	const asset = pickAsset(release, updatePlatform());
	state.mode = "manual";
	state.latest = release.tag_name.replace(/^v/i, "");
	state.notes = release.body?.trim() ?? "";
	state.url = asset ?? release.html_url;
	state.direct = !!asset;
	return true;
}

async function checkNative() {
	const update = await invoke<NativeUpdate | null>("update_check");
	if (!update) return false;
	state.mode = "auto";
	state.latest = update.version;
	state.notes = update.notes?.trim() ?? "";
	return true;
}

export function useUpdater() {
	const current = useRuntimeConfig().public.appVersion as string;

	async function check() {
		if (state.status === "checking" || state.status === "downloading" || state.status === "installing") return;
		state.status = "checking";
		state.error = "";
		try {
			let found: boolean;
			const canSelfUpdate = isTauri() && await invoke<string>("update_mode") === "auto";
			if (canSelfUpdate) {
				try {
					found = await checkNative();
				} catch (err) {
					// e.g. a release without signed update packages: still offer the download
					console.warn("Updater check failed, falling back to the release list", err);
					found = await checkGithub(current);
				}
			} else {
				found = await checkGithub(current);
			}
			state.status = found ? "available" : "current";
			localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
		} catch (err) {
			state.status = "error";
			state.error = err instanceof Error ? err.message : String(err);
		}
	}

	/** Quiet check once a day, only inside the app (a browser never calls GitHub on its own) */
	async function checkIfDue() {
		if (!import.meta.client || !isTauri() || state.status !== "idle") return;
		const last = Number(localStorage.getItem(LAST_CHECK_KEY) ?? 0);
		if (Date.now() - last < CHECK_INTERVAL_MS) return;
		await check();
		// A failed background check is not worth an error message
		if (state.status === "error") state.status = "idle";
	}

	/** Downloads and installs (auto mode only); the app restarts when it is done */
	async function install() {
		if (state.status !== "available" || state.mode !== "auto") return;
		state.status = "downloading";
		state.progress = null;
		let unlisten: UnlistenFn | undefined;
		try {
			unlisten = await listen<{ downloaded: number, total: number | null }>("update-progress", ({ payload }) => {
				state.progress = payload.total ? Math.min(1, payload.downloaded / payload.total) : null;
				if (payload.total && payload.downloaded >= payload.total) state.status = "installing";
			});
			await invoke("update_install");
		} catch (err) {
			state.status = "error";
			state.error = err instanceof Error ? err.message : String(err);
		} finally {
			unlisten?.();
		}
	}

	return { state: readonly(state), current, platform: updatePlatform(), releasesUrl: RELEASES_URL, check, checkIfDue, install };
}
