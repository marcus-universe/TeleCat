<template>
	<div class="settings-section osc-settings">
		<div class="device-card">
			<UiSwitch
				v-if="embedded"
				:model-value="status?.enabled ?? false"
				:label="t('osc.enable')"
				:hint="t('osc.enableHint')"
				:disabled="busy || !status"
				@update:model-value="configure({ enabled: $event })"
			/>
			<p v-else class="ui-hint">
				{{ target.kind === "origin" ? t("osc.serverHint") : t("osc.offlineHint") }}
			</p>
			<template v-if="status">
				<p class="device-status">
					<span class="device-led" :class="{ 'is-lit': lit }" aria-hidden="true" />
					<span>{{ status.running ? t("osc.statusRunning", { port: status.port }) : t("osc.statusOff") }}</span>
				</p>
				<p v-if="status.enabled" class="ui-hint">
					{{ t("osc.lastMessage") }}:
					<template v-if="status.lastMessage">
						<code>{{ status.lastMessage.address }}</code>
						<span v-if="!status.lastMessage.known"> ({{ t("osc.unknown") }})</span>
					</template>
					<template v-else>
						–
					</template>
				</p>
			</template>
			<p v-if="error || status?.error" class="companion-error" role="alert">
				{{ error || status?.error }}
			</p>
		</div>

		<fieldset v-if="embedded || status?.enabled" class="ui-fieldset">
			<legend>{{ t("companion.connection") }}</legend>
			<dl v-if="hosts.length" class="companion-facts">
				<div>
					<dt>{{ t("companion.address") }}</dt>
					<dd>
						<ul class="companion-addresses">
							<li v-for="host in hosts" :key="host">
								<code>{{ host }}</code>
							</li>
						</ul>
					</dd>
				</div>
				<div v-if="!embedded">
					<dt>{{ t("osc.port") }}</dt>
					<dd><code>{{ status?.port }}</code></dd>
				</div>
				<div v-if="!embedded && status?.feedback">
					<dt>{{ t("osc.feedback") }}</dt>
					<dd><code>{{ status.feedback }}</code></dd>
				</div>
			</dl>
			<template v-if="embedded">
				<div class="ui-field">
					<label :for="portId">{{ t("osc.port") }}</label>
					<input :id="portId" v-model.number="port" class="ui-input" type="number" name="oscPort" min="1" max="65535" required @change="savePort">
				</div>
				<div class="ui-field">
					<span class="osc-label">
						<label :for="feedbackId">{{ t("osc.feedback") }}</label>
						<UiInfo :label="t('osc.feedback')" :text="t('osc.feedbackHint')" />
					</span>
					<input
						:id="feedbackId"
						v-model.trim="feedback"
						class="ui-input"
						type="text"
						name="oscFeedback"
						placeholder="192.168.1.20:9000"
						autocomplete="off"
						autocapitalize="none"
						spellcheck="false"
						@change="configure({ feedback })"
					>
				</div>
			</template>
		</fieldset>

		<details class="ui-fieldset osc-commands">
			<summary>{{ t("osc.commands") }}</summary>
			<p class="ui-hint">
				{{ t("osc.commandsHint") }}
			</p>
			<dl>
				<div v-for="[address, label] in commands" :key="address">
					<dt><code>/telecat/{{ address }}</code></dt>
					<dd>{{ label }}</dd>
				</div>
			</dl>
			<p class="ui-hint">
				{{ t("osc.instancesHint") }}
			</p>
			<ul class="osc-instances">
				<li v-for="instance in status?.instances ?? []" :key="instance.slug">
					<code>/telecat/instance/{{ instance.slug }}/play</code> {{ instance.name }}
				</li>
			</ul>
		</details>
	</div>
</template>

<script lang="ts" setup>
	import { invoke } from "@tauri-apps/api/core";
	import { resolveServerUrl, useServerTarget } from "~/composables/project/serverTarget";
	import { apiFetch } from "~/composables/useTelecatServer";

	/**
	 * OSC (Open Sound Control): lighting desks, TouchOSC, QLab … control the prompter over UDP.
	 * The desktop app switches it on here; a Docker server is configured with environment
	 * variables, so there this panel only shows the state.
	 */
	interface OscStatus {
		enabled: boolean
		running: boolean
		port: number
		feedback: string | null
		error: string | null
		lastMessage: { address: string, from: string, at: number, known: boolean } | null
		instances: { name: string, slug: string }[]
	}

	const { t } = useI18n();
	const target = useServerTarget();
	const { embedded } = useServerShare();

	const portId = useId();
	const feedbackId = useId();
	const status = ref<OscStatus | null>(null);
	const error = ref("");
	const busy = ref(false);
	const port = ref(8000);
	const feedback = ref("");

	const hosts = computed(() => (embedded.value ? embedded.value.addresses : target.kind === "origin" ? [window.location.hostname] : []));
	/** Lights up for a moment when a message arrives */
	const lit = ref(false);
	const { start: dim } = useTimeoutFn(() => {
		lit.value = false;
	}, 400, { immediate: false });

	watch(() => status.value?.lastMessage?.at, (at, before) => {
		if (!at || before === undefined) return;
		lit.value = true;
		dim();
	});

	const commands = computed<[string, string][]>(() => [
		["toggle", t("controls.actions.togglePlay")],
		["play", t("osc.command.play")],
		["stop", t("osc.command.stop")],
		["playing 1 | 0", t("osc.command.playing")],
		["reverse", t("controls.actions.toggleDirection")],
		["direction 1 | 0", t("osc.command.direction")],
		["speed 1 … 150", t("osc.command.speed")],
		["fader 0.0 … 1.0", t("controls.actions.speed")],
		["speed/up", t("controls.actions.speedUp")],
		["speed/down", t("controls.actions.speedDown")],
		["scroll/up", t("controls.actions.scrollUp")],
		["scroll/down", t("controls.actions.scrollDown")],
		["start", t("controls.actions.jumpStart")],
		["end", t("controls.actions.jumpEnd")],
		["page/next", t("controls.actions.nextPage")],
		["page/prev", t("controls.actions.prevPage")],
		["page 2", t("osc.command.page")],
		["bookmark 1", t("osc.command.bookmark")],
		["preview", t("controls.actions.togglePreview")],
		["mirror/x", t("controls.actions.toggleMirrorX")],
		["mirror/y", t("controls.actions.toggleMirrorY")],
		["rotation 90", t("osc.command.rotation")],
		["status", t("osc.command.status")]
	]);

	async function refresh() {
		// A change that is being saved must not be overwritten by an older answer
		if (busy.value || document.hidden) return;
		try {
			if (embedded.value) status.value = await invoke<OscStatus>("osc_status");
			else if (target.kind === "origin") status.value = await apiFetch<OscStatus>("/api/osc", { timeoutMs: 4000 }, resolveServerUrl(""));
		} catch { /* server restarting: the next poll answers */ }
	}

	async function configure(change: Partial<{ enabled: boolean, port: number, feedback: string }>) {
		busy.value = true;
		error.value = "";
		try {
			status.value = await invoke<OscStatus>("osc_configure", {
				settings: { enabled: status.value?.enabled ?? false, port: port.value, feedback: feedback.value, ...change }
			});
		} catch (e) {
			error.value = String(e);
		} finally {
			busy.value = false;
		}
	}

	function savePort() {
		if (!Number.isInteger(port.value) || port.value < 1 || port.value > 65535) {
			port.value = status.value?.port ?? 8000;
			return;
		}
		configure({ port: port.value });
	}

	// Form starts with the saved values; later polls leave the fields alone
	watch(status, (value, before) => {
		if (!value || before) return;
		port.value = value.port;
		feedback.value = value.feedback ?? "";
	});

	onMounted(refresh);
	useIntervalFn(refresh, 1000);
</script>

<style>
.osc-settings code {
	padding: 0.2rem 0.6rem;
	border-radius: var(--radius-s);
	background: var(--ui-hover);
	font-size: var(--fs-sm);
	user-select: all;
	overflow-wrap: anywhere;
}

.osc-label {
	display: flex;
	align-items: center;
	gap: var(--space-1);
}

.osc-commands {
	display: block;
}

.osc-commands summary {
	min-block-size: 2.4rem;
	font-weight: 700;
	cursor: pointer;
}

.osc-commands[open] summary {
	margin-block-end: var(--space-2);
}

.osc-commands dl {
	display: grid;
	gap: var(--space-2);
	margin: var(--space-3) 0;
}

.osc-commands dl > div {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	justify-content: space-between;
	gap: var(--space-1) var(--space-3);
}

.osc-commands dd {
	margin: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.osc-instances {
	display: grid;
	gap: var(--space-2);
	margin: var(--space-2) 0 0;
	padding: 0;
	list-style: none;
	font-size: var(--fs-sm);
}
</style>
