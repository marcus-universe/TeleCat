import { isTauri } from "@tauri-apps/api/core";

/** True inside the Android app. Used to hide features that need desktop windows. */
export function isMobileApp() {
	return import.meta.client && isTauri() && /Android/i.test(navigator.userAgent);
}
