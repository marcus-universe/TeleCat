import { invoke, isTauri } from "@tauri-apps/api/core";
import { useServerTarget } from "@/composables/project/serverTarget";

export interface DiscoveredServer {
	url: string
	serverId: string
	serverName: string
	auth: boolean
	/** "mdns", "scan" or "manual" */
	source: string
	label: string
}

export const DEFAULT_SCAN_PORT = 4000;
export const CUSTOM_SERVER_OPTION = "__custom__";

const KNOWN_SERVERS_KEY = "telecat-known-servers";
const SCAN_PORT_KEY = "telecat-scan-port";

function getStoredServers(): string[] {
	if (!import.meta.client) return [];
	try {
		const raw = localStorage.getItem(KNOWN_SERVERS_KEY);
		return raw ? JSON.parse(raw) as string[] : [];
	} catch {
		return [];
	}
}

function storeServer(url: string) {
	if (!import.meta.client) return;
	const stored = getStoredServers().filter((u) => u !== url);
	stored.unshift(url);
	localStorage.setItem(KNOWN_SERVERS_KEY, JSON.stringify(stored.slice(0, 10)));
}

function loadScanPort(): number {
	if (!import.meta.client) return DEFAULT_SCAN_PORT;
	const stored = localStorage.getItem(SCAN_PORT_KEY);
	const port = stored ? Number(stored) : DEFAULT_SCAN_PORT;
	if (!Number.isInteger(port) || port < 1 || port > 65535) return DEFAULT_SCAN_PORT;
	return port;
}

function normalizeApiUrl(url: string, defaultPort = DEFAULT_SCAN_PORT): string {
	const trimmed = url.trim().replace(/\/$/, "");
	if (!trimmed) return "";

	try {
		const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
		const parsed = new URL(withProtocol);
		if (!parsed.port) {
			parsed.port = String(defaultPort);
		}
		return parsed.origin;
	} catch {
		return trimmed;
	}
}

function isTelecatDiscoverResponse(data: unknown): data is { name: string, serverId?: string, serverName?: string, auth?: boolean } {
	return typeof data === "object"
		&& data !== null
		&& "name" in data
		&& (data as { name: unknown }).name === "TeleCat";
}

export async function probeServer(baseUrl: string, timeoutMs = 800): Promise<DiscoveredServer | null> {
	const url = baseUrl.replace(/\/$/, "");
	if (!url) return null;

	try {
		const res = await fetch(`${url}/api/discover`, { signal: AbortSignal.timeout(timeoutMs) });
		if (!res.ok) return null;
		const data = await res.json();
		if (!isTelecatDiscoverResponse(data)) return null;

		const serverName = data.serverName || data.name;
		return {
			url,
			serverId: data.serverId ?? url,
			serverName,
			auth: !!data.auth,
			source: "scan",
			label: `${serverName} (${url})`
		};
	} catch {
		return null;
	}
}

/**
 * Whether a scan may start without a click. Chromium asks for permission before a public page
 * (GitHub Pages) reaches the local network; that question should follow the scan button.
 */
export async function canScanUnasked() {
	if (isTauri() || window.location.protocol !== "https:") return true;
	try {
		const states = await Promise.all(["local-network", "loopback-network"].map((name) =>
			navigator.permissions.query({ name: name as PermissionName })
		));
		return states.every(({ state }) => state === "granted");
	} catch {
		return true; // browser without this permission
	}
}

function parsePrivateIpv4(hostname: string): [number, number, number, number] | null {
	if (!/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return null;
	const parts = hostname.split(".").map(Number);
	if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return null;
	return parts as [number, number, number, number];
}

function isPrivateIpv4(parts: [number, number, number, number]): boolean {
	const [a, b] = parts;
	return a === 10
		|| (a === 172 && b >= 16 && b <= 31)
		|| (a === 192 && b === 168);
}

function buildHostRange(base: string, from: number, to: number): string[] {
	const hosts: string[] = [];
	for (let host = from; host <= to; host++) {
		hosts.push(`${base}.${host}`);
	}
	return hosts;
}

function getVlanSubnetBases(parts: [number, number, number, number]): string[] {
	const [a, b, c] = parts;
	const bases: string[] = [];
	for (let offset = -8; offset <= 8; offset++) {
		const third = c + offset;
		if (third < 0 || third > 255 || third === c) continue;
		bases.push(`${a}.${b}.${third}`);
	}
	return bases;
}

function getStaticCandidates(port: number): string[] {
	const candidates = new Set<string>([
		`http://localhost:${port}`,
		`http://127.0.0.1:${port}`
	]);

	for (const stored of getStoredServers()) {
		candidates.add(stored.replace(/\/$/, ""));
	}

	return [...candidates];
}

function getNetworkScanHosts(): { fullSubnet: string[], vlanSubnets: string[] } {
	if (!import.meta.client) return { fullSubnet: [], vlanSubnets: [] };

	const parts = parsePrivateIpv4(window.location.hostname);
	if (!parts || !isPrivateIpv4(parts)) return { fullSubnet: [], vlanSubnets: [] };

	const [a, b, c] = parts;
	const currentBase = `${a}.${b}.${c}`;
	const fullSubnet = buildHostRange(currentBase, 1, 254);
	const vlanSubnets: string[] = [];

	for (const base of getVlanSubnetBases(parts)) {
		vlanSubnets.push(...buildHostRange(base, 1, 50));
		vlanSubnets.push(...buildHostRange(base, 200, 254));
	}

	return { fullSubnet, vlanSubnets };
}

async function probeHosts(
	hosts: string[],
	port: number,
	found: Map<string, DiscoveredServer>,
	timeoutMs = 600,
	batchSize = 40
) {
	for (let i = 0; i < hosts.length; i += batchSize) {
		const batch = hosts.slice(i, i + batchSize);
		const results = await Promise.all(
			batch.map((host) => probeServer(`http://${host}:${port}`, timeoutMs))
		);
		for (const result of results) {
			if (result) found.set(result.url, result);
		}
	}
}

export function useServerDiscovery() {
	const servers = ref<DiscoveredServer[]>([]);
	const scanning = ref(false);
	const scanPort = ref(loadScanPort());

	/** Removes this computer's own server and duplicates (same server id) */
	function finish(found: Map<string, DiscoveredServer>) {
		const own = useServerTarget().info?.serverId;
		const byId = new Map<string, DiscoveredServer>();
		for (const server of found.values()) {
			if (own && server.serverId === own) continue;
			const existing = byId.get(server.serverId);
			// Prefer IP addresses over localhost / mDNS duplicates
			if (!existing || existing.url.includes("localhost") || existing.url.includes("127.0.0.1")) byId.set(server.serverId, server);
		}
		servers.value = [...byId.values()].sort((a, b) => a.label.localeCompare(b.label));
	}

	async function scanServers() {
		if (!import.meta.client) return [];

		scanning.value = true;
		const found = new Map<string, DiscoveredServer>();
		const port = scanPort.value;

		if (isTauri()) {
			// Desktop: mDNS + sweep of the real interface subnets (done natively)
			try {
				const [native, stored] = await Promise.all([
					invoke<Omit<DiscoveredServer, "label">[]>("discover_servers", { timeoutMs: 2500, ports: [port] }),
					Promise.all(getStoredServers().map((url) => probeServer(url)))
				]);
				for (const server of native) found.set(server.url, { ...server, label: `${server.serverName} (${server.url})` });
				for (const server of stored) {
					if (server) found.set(server.url, server);
				}
				finish(found);
			} finally {
				scanning.value = false;
			}
			return servers.value;
		}

		try {
			const staticResults = await Promise.all(getStaticCandidates(port).map((url) => probeServer(url)));
			for (const result of staticResults) {
				if (result) found.set(result.url, result);
			}

			const { fullSubnet, vlanSubnets } = getNetworkScanHosts();
			await probeHosts(fullSubnet, port, found);
			await probeHosts(vlanSubnets, port, found, 500, 50);

			finish(found);
		} finally {
			scanning.value = false;
		}

		return servers.value;
	}

	async function validateServerUrl(url: string): Promise<DiscoveredServer | null> {
		const normalized = normalizeApiUrl(url, scanPort.value);
		if (!normalized) return null;
		const found = await probeServer(normalized, 1500);
		if (found) return found;
		// Full address without a port: also try the default port of http/https (reverse proxy)
		const typed = URL.canParse(url.trim()) ? new URL(url.trim()) : null;
		if (!typed || !/^https?:$/.test(typed.protocol) || typed.port || typed.origin === normalized) return null;
		return probeServer(typed.origin, 1500);
	}

	function selectServer(url: string) {
		if (url) storeServer(url);
	}

	return { servers, scanning, scanPort, scanServers, validateServerUrl, selectServer };
}
