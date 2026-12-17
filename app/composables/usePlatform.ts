import { isTauri } from "@tauri-apps/api/core";

/**
 * True inside the Android or iOS app. iPadOS reports itself as a Mac, so touch
 * points decide there. Used to hide features that need desktop windows.
 */
export function isMobileApp() {
	if (!import.meta.client || !isTauri()) return false;
	const ua = navigator.userAgent;
	if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
	return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}
