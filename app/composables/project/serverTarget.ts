import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * Where projects live:
 *  - "embedded": desktop app → sync server built into this app (127.0.0.1)
 *  - "origin":   browser opened from a TeleCat server/Docker → that server (same origin)
 *  - "offline":  plain browser build (e.g. GitHub Pages) → IndexedDB only
 * A remote sync server can be selected in the dashboard on top of that.
 */

export interface ServerInfo {
	name: "TeleCat"
	version: string
	serverId: string
	serverName: string
	auth: boolean
	shared: boolean
	lanPort: number | null
	addresses: string[]
}

export interface EmbeddedInfo extends ServerInfo {
	localUrl: string
}

export type LocalKind = "embedded" | "origin" | "offline";

const TOKENS_KEY = "telecat-server-tokens";

const target = reactive({
	ready: false,
	kind: "offline" as LocalKind,
	/** Base URL of the local server ("" for offline) */
	localUrl: "",
	info: null as ServerInfo | EmbeddedInfo | null
});

let initPromise: Promise<void> | null = null;

async function fetchJson<T>(url: string, timeoutMs = 1500): Promise<T | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetch(url, { signal: controller.signal });
		if (!res.ok) return null;
		return await res.json() as T;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

async function detect() {
	if (!import.meta.client) return;
	if (isTauri()) {
		for (let attempt = 0; attempt < 20; attempt++) {
			try {
				const info = await invoke<EmbeddedInfo>("server_info");
				target.kind = "embedded";
				target.localUrl = info.localUrl.replace(/\/$/, "");
				target.info = info;
				return;
			} catch {
				await new Promise((resolve) => setTimeout(resolve, 250));
			}
		}
		console.error("Embedded sync server not available");
		return;
	}
	const info = await fetchJson<ServerInfo>(`${window.location.origin}/api/discover`);
	if (info?.name === "TeleCat") {
		target.kind = "origin";
		target.localUrl = window.location.origin;
		target.info = info;
	}
}

/** Resolves the local server once per window (safe to call repeatedly) */
export function initServerTarget() {
	initPromise ??= detect().finally(() => {
		target.ready = true;
	});
	return initPromise;
}

export async function refreshLocalInfo() {
	if (target.kind === "embedded") {
		const info = await invoke<EmbeddedInfo>("server_info");
		target.info = info;
	} else if (target.kind === "origin") {
		const info = await fetchJson<ServerInfo>(`${target.localUrl}/api/discover`);
		if (info) target.info = info;
	}
	return target.info;
}

export function useServerTarget() {
	return target;
}

/** Base URL for a selected server ("" = this computer / this origin); null when offline */
export function resolveServerUrl(serverUrl?: string | null): string | null {
	const url = (serverUrl ?? "").replace(/\/$/, "");
	if (url) return url;
	return target.localUrl || null;
}

export function toWsUrl(httpUrl: string, path: string) {
	const url = new URL(httpUrl);
	url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
	url.pathname = path;
	url.search = "";
	return url.toString().replace(/\/$/, "");
}

function readTokens(): Record<string, string> {
	if (!import.meta.client) return {};
	try {
		return JSON.parse(localStorage.getItem(TOKENS_KEY) ?? "{}") as Record<string, string>;
	} catch {
		return {};
	}
}

export function getServerToken(url: string | null): string | null {
	if (!url) return null;
	return readTokens()[url] ?? null;
}

export function setServerToken(url: string, token: string | null) {
	const tokens = readTokens();
	if (token) tokens[url] = token;
	else delete tokens[url];
	localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
}

export class AuthRequiredError extends Error {
	constructor(public serverUrl: string) {
		super("Password required");
	}
}

export async function loginToServer(url: string, password: string): Promise<boolean> {
	const res = await fetch(`${url}/api/auth`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ password })
	});
	if (!res.ok) return false;
	const { token } = await res.json() as { token: string };
	setServerToken(url, token);
	return true;
}
