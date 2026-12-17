import type { EmbeddedInfo } from "@/composables/project/serverTarget";
import { invoke } from "@tauri-apps/api/core";
import { useServerTarget } from "@/composables/project/serverTarget";

const busy = ref(false);
const error = ref("");

/**
 * Network sharing of the desktop app's built-in sync server: one switch, one
 * port and one optional password for other TeleCat clients, browsers and
 * Bitfocus Companion. Used by the dashboard and the Companion settings tab.
 */
export function useServerShare() {
	const target = useServerTarget();

	/** Info of the built-in server; null in the browser and on a Docker server */
	const embedded = computed(() => (target.kind === "embedded" ? target.info as EmbeddedInfo | null : null));
	const port = computed(() => embedded.value?.lanPort ?? 4000);
	/** LAN addresses as `http://ip:port` */
	const addresses = computed(() => (embedded.value?.addresses ?? []).map((address) => `http://${address}:${port.value}`));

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

	return { embedded, port, addresses, busy, error, setShared, setName, setPassword };
}
