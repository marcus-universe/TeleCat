<template>
	<div class="settings-section companion-settings">
		<div class="device-card">
			<template v-if="embedded">
				<UiSwitch
					:model-value="embedded.shared"
					:label="t('companion.enable')"
					:hint="t('companion.enableHint')"
					:disabled="busy"
					@update:model-value="setShared"
				/>
				<p class="device-status">
					<span class="device-led" :class="{ 'is-lit': companions.length > 0 }" aria-hidden="true" />
					<span>{{ statusText }}</span>
				</p>
			</template>
			<p v-else-if="target.kind === 'origin'" class="ui-hint">
				{{ t("companion.serverHint") }}
			</p>
			<p v-else class="ui-hint">
				{{ t("companion.offlineHint") }}
			</p>
			<p v-if="error" class="companion-error" role="alert">
				{{ error }}
			</p>
		</div>

		<fieldset v-if="showDetails" class="ui-fieldset">
			<legend>{{ t("companion.connection") }}</legend>
			<p class="ui-hint">
				{{ t("companion.connectionHint") }}
			</p>
			<dl class="companion-facts">
				<div>
					<dt>{{ t("companion.address") }}</dt>
					<dd>
						<ul class="companion-addresses">
							<li v-for="address in hostAddresses" :key="address">
								<code>{{ address }}</code>
							</li>
						</ul>
					</dd>
				</div>
				<div>
					<dt>{{ t("companion.port") }}</dt>
					<dd><code>{{ hostPort }}</code></dd>
				</div>
				<div>
					<dt>{{ t("companion.password") }}</dt>
					<dd>{{ info?.auth ? t("companion.passwordSet") : t("companion.passwordNone") }}</dd>
				</div>
			</dl>

			<template v-if="embedded">
				<label class="ui-field">
					<span>{{ t("companion.name") }}</span>
					<input v-model="name" class="ui-input" type="text" name="serverName" maxlength="60" autocomplete="off" @change="saveName">
				</label>
				<form class="ui-field" @submit.prevent="savePassword">
					<label :for="passwordId">{{ info?.auth ? t("companion.newPassword") : t("companion.setPassword") }}</label>
					<div class="companion-row">
						<input
							:id="passwordId"
							v-model="password"
							class="ui-input"
							type="password"
							name="password"
							autocomplete="new-password"
							:aria-describedby="passwordHintId"
						>
						<UiIconButton type="submit" icon="save" variant="solid" :label="t('share.savePassword')" :disabled="busy || !password" />
						<UiIconButton v-if="info?.auth" icon="trash" variant="danger" :label="t('share.removePassword')" :disabled="busy" @click="setPassword('')" />
					</div>
					<p :id="passwordHintId" class="ui-hint">
						{{ t("companion.passwordHint") }}
					</p>
				</form>
			</template>
			<p v-else class="ui-hint">
				{{ t("companion.name") }}: <strong>{{ info?.serverName }}</strong>
			</p>
		</fieldset>

		<fieldset v-if="showDetails" class="ui-fieldset">
			<legend>{{ t("companion.connected") }}</legend>
			<ul v-if="companions.length" class="companion-sessions">
				<li v-for="session in companions" :key="session.instanceId">
					<DesignIcons icon="companion" />
					<span>{{ session.instanceName }}</span>
					<code>{{ session.ip }}</code>
				</li>
			</ul>
			<p v-else class="ui-hint">
				{{ t("companion.noneConnected") }}
			</p>
		</fieldset>

		<fieldset class="ui-fieldset">
			<legend>{{ t("companion.setup") }}</legend>
			<ol class="companion-steps">
				<li>{{ t("companion.step1") }}</li>
				<li>{{ t("companion.step2") }}</li>
				<li>{{ t("companion.step3") }}</li>
			</ol>
			<p class="ui-hint">
				{{ t("companion.moduleHint") }} <code>companion-module-telecat</code>
			</p>
		</fieldset>
	</div>
</template>

<script lang="ts" setup>
	import { useServerTarget } from "~/composables/project/serverTarget";
	import { useServerShare } from "~/composables/useServerShare";
	import { useNetworkStore } from "~/stores/network";

	/**
	 * Bitfocus Companion: switches on the network access the Companion module
	 * needs (the same sharing as for other TeleCat clients) and shows what to
	 * enter there: address, port, name, whether a password is set.
	 */
	const { t } = useI18n();
	const target = useServerTarget();
	const network = useNetworkStore();
	const { embedded, port, addresses, busy, error, setShared, setName, setPassword } = useServerShare();

	const passwordId = useId();
	const passwordHintId = useId();
	const name = ref("");
	const password = ref("");

	/** Built-in server on the desktop, or the server this page was loaded from */
	const info = computed(() => embedded.value ?? (target.kind === "origin" ? target.info : null));
	const showDetails = computed(() => (embedded.value ? embedded.value.shared : target.kind === "origin"));

	const hostAddresses = computed(() => (embedded.value
		? addresses.value.map((address) => new URL(address).hostname)
		: [window.location.hostname]));
	const hostPort = computed(() => (embedded.value ? port.value : Number(window.location.port) || (window.location.protocol === "https:" ? 443 : 80)));

	const companions = computed(() => network.networkSessions.filter((session) => session.client === "companion"));

	const statusText = computed(() => {
		if (!embedded.value?.shared) return t("companion.statusOff");
		return companions.value.length ? t("companion.statusConnected", { n: companions.value.length }) : t("companion.statusWaiting");
	});

	watch(() => info.value?.serverName, (serverName) => {
		name.value = serverName ?? "";
	}, { immediate: true });

	function saveName() {
		setName(name.value);
	}

	function savePassword() {
		if (!password.value) return;
		const value = password.value;
		password.value = "";
		setPassword(value);
	}
</script>

<style>
.companion-facts {
	display: grid;
	gap: var(--space-2);
	margin: 0;
}

.companion-facts > div {
	display: grid;
	grid-template-columns: minmax(8rem, 12rem) minmax(0, 1fr);
	gap: var(--space-3);
	align-items: baseline;
}

.companion-facts dt {
	color: var(--ui-text-muted);
}

.companion-facts dd {
	min-inline-size: 0;
	margin: 0;
}

.companion-settings code {
	padding: 0.2rem 0.6rem;
	border-radius: var(--radius-s);
	background: var(--ui-hover);
	font-size: var(--fs-sm);
	user-select: all;
	overflow-wrap: anywhere;
}

.companion-addresses,
.companion-sessions {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-2);
	margin: 0;
	padding: 0;
	list-style: none;
}

.companion-sessions {
	flex-direction: column;
}

.companion-sessions li {
	display: flex;
	align-items: center;
	gap: var(--space-2);
}

.companion-sessions .tc-icon {
	--icon-size: 1.8rem;
	flex: none;
	color: var(--ui-text-muted);
}

.companion-row {
	display: flex;
	align-items: center;
	gap: var(--space-2);
}

.companion-row .ui-input {
	flex: 1;
	min-inline-size: 0;
}

.companion-steps {
	display: grid;
	gap: var(--space-2);
	margin: 0;
	padding-inline-start: 2.2rem;
}

.companion-error {
	margin: 0;
	color: var(--ui-danger);
}
</style>
