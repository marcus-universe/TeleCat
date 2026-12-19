import type { EmbeddedInfo } from "@/composables/project/serverTarget";
import { invoke } from "@tauri-apps/api/core";
import { useServerTarget } from "@/composables/project/serverTarget";
import { DEFAULT_SCAN_PORT } from "@/composables/useServerDiscovery";

const busy = ref(false);
const error = ref("");
/** How the own addresses are shown: numbers or the name in the network */
const addressKind = useLocalStorage<"ip" | "local">("telecat-share-address", "ip");

export interface UsedLocalId {
	id: string
	serverName: string
}

/**
 * Network sharing of the desktop app's built-in sync server: one switch, one
 * port and one optional password for other TeleCat clients, browsers and
 * Bitfocus Companion. Used by the dashboard and the Companion settings tab.
 */
export function useServerShare() {
	const target = useServerTarget();

	/** Info of the built-in server; null in the browser and on a Docker server */
	const embedded = computed(() => (target.kind === "embedded" ? target.info as EmbeddedInfo | null : null));
	const port = computed(() => embedded.value?.lanPort ?? embedded.value?.sharePort ?? DEFAULT_SCAN_PORT);
	/** LAN addresses as `http://ip:port` */
	const addresses = computed(() => (embedded.value?.addresses ?? []).map(url));
	/** The address to pass on: every IP address, or `http://telecat1234.local:port` */
	const shownAddresses = computed(() => {
		if (addressKind.value === "ip") return addresses.value;
		return embedded.value?.localHost ? [url(embedded.value.localHost)] : [];
	});

	function url(host: string) {
		return `http://${host}${port.value === 80 ? "" : `:${port.value}`}`;
	}

	async function run(task: () => Promise<EmbeddedInfo>) {
		busy.value = true;
		error.value = "";
		try {
			target.info = await task();
			return true;
		} catch (e) {
			error.value = String(e);
			return false;
		} finally {
			busy.value = false;
		}
	}

	function setShared(enabled: boolean) {
		return run(() => invoke<EmbeddedInfo>("server_set_shared", { enabled }));
	}

	function setName(name: string) {
		if (!name.trim()) return Promise.resolve(false);
		return run(() => invoke<EmbeddedInfo>("server_configure", { settings: { name: name.trim() } }));
	}

	/** Empty string removes the password */
	function setPassword(password: string) {
		return run(() => invoke<EmbeddedInfo>("server_configure", { settings: { password } }));
	}

	function setPort(value: number) {
		return run(() => invoke<EmbeddedInfo>("server_configure", { settings: { port: value } }));
	}

	/** Four digits for `telecat<id>.local` */
	function setLocalId(localId: string) {
		return run(() => invoke<EmbeddedInfo>("server_configure", { settings: { localId } }));
	}

	/** Ids other servers in the network use right now */
	function fetchUsedLocalIds() {
		return invoke<UsedLocalId[]>("used_local_ids");
	}

	return { embedded, port, addresses, shownAddresses, addressKind, busy, error, setShared, setName, setPassword, setPort, setLocalId, fetchUsedLocalIds };
}
