<template>
	<div class="server-grid">
		<section class="dash-card" aria-labelledby="server-heading">
			<header class="dash-card__head">
				<h2 id="server-heading">
					{{ t("dashboard.server") }}
				</h2>
				<UiInfo :label="t('dashboard.server')" :text="t('dashboard.serverInfo')" />
				<UiIconButton
					v-if="target.kind !== 'origin'"
					icon="refresh"
					class="dash-card__end"
					:class="{ spinning: scanning }"
					:label="scanning ? t('dashboard.scanning') : t('dashboard.scanServers')"
					:disabled="scanning"
					@click="emit('scan')"
				/>
			</header>

			<ul class="server-list">
				<li v-for="option in options" :key="option.url">
					<button
						type="button"
						class="server-option"
						:aria-current="option.url === selected ? 'true' : undefined"
						@click="choose(option.url)"
					>
						<DesignIcons :icon="option.icon" />
						<span class="server-option__text">
							<strong>{{ option.name }}</strong>
							<span v-if="option.url === selected" class="server-option__status">
								<span class="status-dot" :class="`status-dot--${status.state}`" aria-hidden="true" />{{ status.text }}
							</span>
							<span v-else-if="option.address">{{ option.address }}</span>
						</span>
						<span v-if="option.auth" class="server-option__lock">
							<DesignIcons icon="lock" />
							<span class="visually-hidden">{{ t("auth.required") }}</span>
						</span>
						<DesignIcons v-if="option.url === selected" icon="check" customclass="server-option__check" />
					</button>
				</li>
				<li v-if="target.kind !== 'origin'">
					<button type="button" class="server-option server-option--add" :aria-expanded="customOpen" :aria-controls="customFormId" @click="customOpen = !customOpen">
						<DesignIcons icon="plus" />
						<span class="server-option__text">{{ t("dashboard.customServerUrl") }}</span>
					</button>
					<form v-show="customOpen" :id="customFormId" class="server-custom" @submit.prevent="connectCustom">
						<input
							v-model="customUrl"
							name="serverUrl"
							type="url"
							class="ui-input"
							autocomplete="url"
							autocorrect="off"
							autocapitalize="none"
							spellcheck="false"
							required
							:aria-label="t('dashboard.customServerUrl')"
							:placeholder="t('dashboard.customServerUrlPlaceholder', { port: scanPort })"
						>
						<button type="submit" class="ui-btn ui-btn--primary" :disabled="connecting">
							{{ connecting ? t("dashboard.customServerUrlChecking") : t("dashboard.customServerUrlApply") }}
						</button>
					</form>
				</li>
			</ul>

			<div class="dash-field">
				<span class="dash-field__label">
					<label :for="deviceNameId">{{ t("dashboard.deviceName") }}</label>
					<UiInfo :label="t('dashboard.deviceName')" :text="t('dashboard.deviceNameHint')" />
				</span>
				<input :id="deviceNameId" v-model="deviceName" name="clientName" class="ui-input" type="text" maxlength="60" autocomplete="off" @change="saveDeviceName">
			</div>
		</section>

		<section v-if="embedded" class="dash-card" aria-labelledby="share-heading">
			<header class="dash-card__head">
				<h2 id="share-heading">
					{{ t("share.enable") }}
				</h2>
				<UiInfo :label="t('share.enable')">
					{{ t("share.enableHint") }} {{ t("share.firewallHint") }}
				</UiInfo>
				<UiSwitch class="dash-card__end" :model-value="embedded.shared" :disabled="busy" @update:model-value="setShared">
					<span class="visually-hidden">{{ t("share.enable") }}</span>
				</UiSwitch>
			</header>

			<div v-if="embedded.shared" class="dash-field">
				<span class="dash-field__label">
					{{ t("share.addresses") }}
					<UiInfo :label="t('share.addresses')" :text="t('share.browserHint')" />
				</span>
				<ul class="share-addresses">
					<li v-for="address in addresses" :key="address">
						<code>{{ address }}</code>
						<UiIconButton
							:icon="copiedAddress === address ? 'check' : 'copy'"
							size="sm"
							:label="`${t('dashboard.copyAddress')}: ${address}`"
							@click="copyAddress(address)"
						/>
					</li>
				</ul>
				<p class="visually-hidden" aria-live="polite">
					{{ copiedAddress ? t("dashboard.addressCopied") : "" }}
				</p>
			</div>

			<div class="dash-field">
				<label :for="shareNameId">{{ t("share.name") }}</label>
				<input :id="shareNameId" v-model="shareName" name="serverName" class="ui-input" type="text" maxlength="60" autocomplete="off" @change="saveShareName">
			</div>

			<form class="dash-field" @submit.prevent="savePassword">
				<span class="dash-field__label">
					<label :for="passwordId">{{ embedded.auth ? t("share.passwordSet") : t("share.password") }}</label>
					<UiInfo v-if="!embedded.auth" :label="t('share.password')" :text="t('share.passwordPlaceholder')" />
				</span>
				<div class="dash-field__row">
					<input :id="passwordId" ref="passwordEl" v-model="password" name="password" class="ui-input" type="password" autocomplete="new-password">
					<UiIconButton type="submit" icon="save" variant="solid" :label="t('share.savePassword')" :disabled="busy" />
					<UiIconButton v-if="embedded.auth" icon="trash" variant="danger" :label="t('share.removePassword')" :disabled="busy" @click="setPassword('')" />
				</div>
			</form>

			<p v-if="error" class="share-error" role="alert">
				{{ error }}
			</p>
		</section>
	</div>
</template>

<script lang="ts" setup>
	import type { DiscoveredServer } from "~/composables/useServerDiscovery";
	import { useServerTarget } from "~/composables/project/serverTarget";
	import { useNetworkStore } from "~/stores/network";

	/** Server tab: where the projects are stored, and this computer as server for others (desktop app) */
	const props = defineProps<{
		servers: DiscoveredServer[]
		/** URL of the selected server, "" for the local one */
		selected: string
		localName: string
		status: { state: "ok" | "wait" | "error" | "off", text: string }
		scanning: boolean
		scanPort: number
		/** The custom URL is being checked */
		connecting: boolean
	}>();

	const emit = defineEmits<{
		select: [url: string]
		custom: [url: string]
		scan: []
		renamed: []
	}>();

	const { t } = useI18n();
	const network = useNetworkStore();
	const target = useServerTarget();
	const { embedded, addresses, busy, error, setShared, setName, setPassword } = useServerShare();

	const customFormId = useId();
	const deviceNameId = useId();
	const shareNameId = useId();
	const passwordId = useId();

	const customOpen = ref(false);
	const customUrl = ref("");
	const deviceName = ref(network.instanceName);
	const shareName = ref("");
	const password = ref("");
	const passwordEl = ref<HTMLInputElement | null>(null);
	const { copy, copied, text: copiedText } = useClipboard({ legacy: true });
	const copiedAddress = computed(() => (copied.value ? copiedText.value : ""));

	const options = computed(() => {
		const local = {
			url: "",
			name: props.localName,
			address: "",
			auth: false,
			icon: target.kind === "origin" ? "server" : "monitor"
		};
		const others = props.servers.map((server) => ({
			url: server.url,
			name: server.serverName || server.label,
			address: server.url.replace(/^https?:\/\//, ""),
			auth: server.auth,
			icon: "server"
		}));
		// Selected earlier, but not reachable now: still shown as the current choice
		if (props.selected && !others.some((server) => server.url === props.selected)) {
			others.unshift({ url: props.selected, name: props.selected.replace(/^https?:\/\//, ""), address: "", auth: false, icon: "server" });
		}
		return [local, ...others];
	});

	watch(() => target.info?.serverName, (name) => {
		shareName.value = name ?? "";
	}, { immediate: true });

	// Connected: the form has done its job
	watch(() => props.selected, () => {
		customOpen.value = false;
		customUrl.value = "";
	});

	function choose(url: string) {
		if (url !== props.selected) emit("select", url);
	}

	function connectCustom() {
		const url = customUrl.value.trim();
		if (url) emit("custom", url);
	}

	function saveDeviceName() {
		network.setInstanceName(deviceName.value);
		deviceName.value = network.instanceName;
		emit("renamed");
	}

	function copyAddress(address: string) {
		copy(address);
	}

	async function saveShareName() {
		if (!await setName(shareName.value)) shareName.value = target.info?.serverName ?? "";
	}

	function savePassword() {
		if (!password.value) {
			passwordEl.value?.focus();
			return;
		}
		const value = password.value;
		password.value = "";
		setPassword(value);
	}
</script>
