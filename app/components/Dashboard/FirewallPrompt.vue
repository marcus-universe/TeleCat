<template>
	<UiDialog :open="!!block" :title="t('share.firewallTitle')" @close="later">
		<p>{{ t("share.firewallText", { port: blockedPort }) }}</p>
		<p>{{ t("share.firewallPassword") }}</p>
		<template v-if="error">
			<p class="firewall-error" role="alert">
				{{ t("share.firewallFailed", { message: error }) }}
			</p>
			<p>{{ t("share.firewallManual") }}</p>
			<pre class="firewall-command"><code>{{ block?.command }}</code></pre>
		</template>
		<template #actions>
			<button type="button" class="ui-btn" :disabled="busy" @click="later">
				{{ t("share.firewallLater") }}
			</button>
			<button type="button" class="ui-btn ui-btn--primary" autofocus :disabled="busy" @click="allow">
				{{ t("share.firewallAllow") }}
			</button>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	import type { EmbeddedInfo } from "@/composables/project/serverTarget";
	import { invoke } from "@tauri-apps/api/core";
	import { useServerTarget } from "@/composables/project/serverTarget";

	/**
	 * Linux: firewalls like ufw block other devices from reaching the shared server (they
	 * time out). When sharing is on, explain that and add the rule; the system asks for the
	 * admin password. Nothing happens on other platforms or without a blocking firewall.
	 */
	interface FirewallBlock {
		tool: "ufw" | "firewalld"
		command: string
	}

	const { t } = useI18n();
	const target = useServerTarget();
	const block = ref<FirewallBlock | null>(null);
	const blockedPort = ref(0);
	const busy = ref(false);
	const error = ref("");
	/** Ports the user postponed; asked again on the next app start */
	const postponed = useState<number[]>("firewall-postponed", () => []);

	/** Port that is shared right now, null when sharing is off */
	const sharedPort = computed(() => {
		if (target.kind !== "embedded") return null;
		const info = target.info as EmbeddedInfo | null;
		return info?.shared && info.lanPort ? info.lanPort : null;
	});

	watch(sharedPort, async (port) => {
		if (!port || postponed.value.includes(port) || (block.value && blockedPort.value === port)) return;
		try {
			const found = await invoke<FirewallBlock | null>("firewall_check", { port });
			if (found && sharedPort.value === port) {
				blockedPort.value = port;
				error.value = "";
				block.value = found;
			}
		} catch (e) {
			console.error("Firewall check failed:", e);
		}
	}, { immediate: true });

	async function allow() {
		busy.value = true;
		error.value = "";
		try {
			// Waits until the password dialog is answered
			if (await invoke<boolean>("firewall_open", { port: blockedPort.value })) block.value = null;
		} catch (e) {
			error.value = String(e);
		} finally {
			busy.value = false;
		}
	}

	function later() {
		if (busy.value) return;
		postponed.value.push(blockedPort.value);
		block.value = null;
	}
</script>

<style scoped>
	.firewall-error {
		color: var(--ui-danger);
	}

	.firewall-command {
		overflow-x: auto;
		user-select: all;
		white-space: pre;
	}
</style>
