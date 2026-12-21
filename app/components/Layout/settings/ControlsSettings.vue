<template>
	<div class="settings-section controls-settings">
		<UiTabs v-model="source" :tabs="allTabs" :label="t('controls.sourceLabel')">
			<template #companion>
				<CompanionSettings />
			</template>
			<template #osc>
				<!-- Polls the server: only while its tab is open -->
				<OscSettings v-if="source === 'osc'" />
			</template>
			<template v-for="tab in sourceTabs" :key="tab.id" #[tab.id]>
				<div class="settings-section">
					<!-- Device header: enable + status + activity LED -->
					<div class="device-card">
						<UiSwitch
							:model-value="enabled[tab.id as Source]"
							:label="t(`controls.enable.${tab.id}`)"
							@update:model-value="setEnabled(tab.id as Source, $event)"
						/>
						<p class="device-status">
							<span class="device-led" :class="{ 'is-lit': lit[tab.id as Source] }" aria-hidden="true" />
							<span>{{ statusText(tab.id as Source) }}</span>
						</p>
						<p v-if="inputStatus.lastInput[tab.id as Source]" class="ui-hint">
							{{ t("controls.lastInput") }}: <code>{{ inputStatus.lastInput[tab.id as Source] }}</code>
						</p>

						<template v-if="tab.id === 'midi' && controlConfig.midiEnabled">
							<label v-if="inputStatus.midiState === 'ready'" class="ui-field">
								<span>{{ t("controls.midiDevice") }}</span>
								<select v-model="controlConfig.midiDevice" class="ui-select">
									<option value="all">{{ t("controls.allDevices") }}</option>
									<option v-for="device in inputStatus.midiDevices" :key="device.id" :value="device.id">
										{{ device.name }}
									</option>
								</select>
							</label>
							<button v-if="inputStatus.midiState === 'denied'" type="button" class="ui-btn ui-btn--small" @click="enableMidi()">
								{{ t("controls.retry") }}
							</button>
						</template>
					</div>

					<!-- Speed range for faders / analog triggers -->
					<fieldset v-if="tab.id !== 'keyboard'" class="ui-fieldset">
						<legend>{{ t("controls.speedRange") }}</legend>
						<p class="ui-hint">
							{{ t("controls.speedRangeHint") }}
						</p>
						<UiSlider v-model="controlConfig.speedMin" :label="t('controls.speedMin')" :min="SPEED_MIN" :max="controlConfig.speedMax" :step="1" />
						<UiSlider v-model="controlConfig.speedMax" :label="t('controls.speedMax')" :min="controlConfig.speedMin" :max="SPEED_MAX" :step="1" />
					</fieldset>

					<!-- Conflict confirmation -->
					<div v-if="capture.pending && capture.source === tab.id" class="binding-conflict" role="alert">
						<p>
							{{ t("controls.conflict", {
								input: describeInput({ source: tab.id as Source, input: capture.pending.input } as Binding),
								action: actionLabel(capture.pending.conflict!)
							}) }}
						</p>
						<div class="binding-conflict__actions">
							<button type="button" class="ui-btn ui-btn--small" @click="cancelCapture()">
								{{ t("common.cancel") }}
							</button>
							<button type="button" class="ui-btn ui-btn--small ui-btn--primary" @click="confirmPendingCapture()">
								{{ t("controls.replace") }}
							</button>
						</div>
					</div>

					<!-- Bindings per action group -->
					<section v-for="group in groups" :key="group" class="binding-group" :aria-labelledby="`${uid}-${tab.id}-${group}`">
						<h3 :id="`${uid}-${tab.id}-${group}`" class="binding-group__title">
							{{ t(`controls.groups.${group}`) }}
						</h3>
						<ul class="binding-list">
							<li v-for="action in actionsFor(tab.id as Source, group)" :key="action.id" class="binding-row">
								<span :id="`${uid}-${tab.id}-${action.id}`" class="binding-row__label">
									{{ actionLabel(action.id) }}
									<span v-if="action.kind === 'continuous'" class="ui-badge">{{ t("controls.continuous") }}</span>
								</span>
								<span class="binding-row__chips">
									<span v-for="binding in bindingsFor(tab.id as Source, action.id)" :key="binding.id" class="binding-chip">
										<kbd>{{ describeInput(binding) }}</kbd>
										<UiIconButton
											icon="close"
											size="sm"
											:label="t('controls.removeBinding', { input: describeInput(binding), action: actionLabel(action.id) })"
											@click="removeBinding(binding.id)"
										/>
									</span>
									<span v-if="bindingsFor(tab.id as Source, action.id).length === 0" class="binding-row__empty">
										{{ t("controls.unbound") }}
									</span>
								</span>
								<button
									type="button"
									class="ui-btn ui-btn--small binding-row__assign"
									:class="{ 'is-capturing': isCapturing(tab.id as Source, action.id) }"
									:aria-describedby="`${uid}-${tab.id}-${action.id}`"
									:aria-pressed="isCapturing(tab.id as Source, action.id)"
									:disabled="!enabled[tab.id as Source]"
									@click="toggleCapture(tab.id as Source, action.id)"
								>
									{{ isCapturing(tab.id as Source, action.id) ? t(`controls.press.${tab.id}`) : t("controls.assign") }}
								</button>
							</li>
						</ul>
					</section>

					<button type="button" class="ui-btn" @click="resetBindings(tab.id as Source)">
						<DesignIcons icon="reset" />{{ t("controls.resetDefaults") }}
					</button>
				</div>
			</template>
		</UiTabs>

		<!-- Announces learn-mode state to screen readers -->
		<p class="visually-hidden" aria-live="polite">
			{{ announcement }}
		</p>
	</div>
</template>

<script lang="ts" setup>
	import type { ControlActionDef, ControlActionId } from "~/composables/controls/actions";
	import type { Binding, InputSource } from "~/composables/controls/bindings";
	import CompanionSettings from "~/components/Layout/settings/CompanionSettings.vue";
	import OscSettings from "~/components/Layout/settings/OscSettings.vue";
	import { CONTROL_ACTIONS } from "~/composables/controls/actions";
	import {
		cancelCapture,
		capture,
		confirmPendingCapture,
		controlConfig,
		describeInput,
		removeBinding,
		resetBindings,
		startCapture
	} from "~/composables/controls/bindings";
	import { enableMidi, initControlInputs, inputStatus } from "~/composables/controls/inputs";
	import { SPEED_MAX, SPEED_MIN } from "~/stores/store";

	type Source = InputSource;

	const { t } = useI18n();
	const uid = useId();
	const source = useState<string>("controls-source", () => "keyboard");
	const groups = ["playback", "navigation", "view"] as const;

	const sourceTabs = computed(() => [
		{ id: "keyboard", label: t("controls.sources.keyboard"), icon: "keyboard" },
		{ id: "midi", label: t("controls.sources.midi"), icon: "midi" },
		{ id: "gamepad", label: t("controls.sources.gamepad"), icon: "gamepad" }
	]);

	// Companion and OSC are not input devices with bindings: they have their own panels
	const allTabs = computed(() => [
		...sourceTabs.value,
		{ id: "companion", label: t("controls.sources.companion"), icon: "companion" },
		{ id: "osc", label: t("controls.sources.osc"), icon: "osc" }
	]);

	const enabled = computed<Record<Source, boolean>>(() => ({
		keyboard: controlConfig.keyboardEnabled,
		midi: controlConfig.midiEnabled,
		gamepad: controlConfig.gamepadEnabled
	}));

	function setEnabled(src: Source, value: boolean) {
		if (src === "keyboard") controlConfig.keyboardEnabled = value;
		else if (src === "midi") controlConfig.midiEnabled = value;
		else controlConfig.gamepadEnabled = value;
		if (!value && capture.source === src) cancelCapture();
	}

	function actionLabel(id: ControlActionId) {
		return t(`controls.actions.${id}`);
	}

	function actionsFor(src: Source, group: ControlActionDef["group"]) {
		// Keys can't provide an absolute value, so continuous actions are MIDI/gamepad only
		return CONTROL_ACTIONS.filter((a) => a.group === group && (src !== "keyboard" || a.kind === "trigger"));
	}

	function bindingsFor(src: Source, action: ControlActionId) {
		return controlConfig.bindings.filter((b) => b.source === src && b.action === action);
	}

	function isCapturing(src: Source, action: ControlActionId) {
		return capture.active && capture.source === src && capture.action === action;
	}

	function toggleCapture(src: Source, action: ControlActionId) {
		if (isCapturing(src, action)) cancelCapture();
		else startCapture(src, action);
	}

	function statusText(src: Source) {
		if (src === "keyboard") return t("controls.keyboardHint");
		if (src === "midi") {
			if (!inputStatus.midiSupported) return t("controls.midiStatus.unsupported");
			if (!controlConfig.midiEnabled) return t("controls.midiStatus.off");
			if (inputStatus.midiState === "ready") {
				return inputStatus.midiDevices.length > 0
					? t("controls.midiStatus.ready", { count: inputStatus.midiDevices.length })
					: t("controls.noMidiDevices");
			}
			return t(`controls.midiStatus.${inputStatus.midiState}`);
		}
		if (inputStatus.gamepads.length === 0) return t("controls.gamepadNone");
		return inputStatus.gamepads.map((p) => p.id).join(", ");
	}

	// Activity LEDs: light up briefly on each incoming signal
	const lit = reactive<Record<Source, boolean>>({ keyboard: false, midi: false, gamepad: false });
	const ledTimers: Partial<Record<Source, ReturnType<typeof setTimeout>>> = {};
	for (const src of ["keyboard", "midi", "gamepad"] as const) {
		watch(() => inputStatus.activity[src], () => {
			lit[src] = true;
			clearTimeout(ledTimers[src]);
			ledTimers[src] = setTimeout(() => (lit[src] = false), 220);
		});
	}

	const announcement = computed(() => {
		if (capture.active && capture.source && capture.action) {
			return `${t(`controls.press.${capture.source}`)} – ${actionLabel(capture.action)}`;
		}
		return "";
	});

	onMounted(() => initControlInputs());
	onUnmounted(() => {
		cancelCapture();
		Object.values(ledTimers).forEach((timer) => clearTimeout(timer));
	});
</script>

<style>
.device-card {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	padding: var(--space-3) var(--space-4);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
	background: var(--ui-surface-raised);
}

.device-status {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	margin: 0;
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
}

.device-led {
	flex-shrink: 0;
	inline-size: 1rem;
	block-size: 1rem;
	border: 0.1rem solid var(--ui-border);
	border-radius: 50%;
	background: transparent;
}

.device-led.is-lit {
	border-color: var(--ui-success);
	background: var(--ui-success);
}

.binding-group__title {
	margin: 0 0 var(--space-2);
	font-size: var(--fs-sm);
	font-weight: 700;
	color: var(--ui-text-muted);
}

.binding-list {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
}

.binding-row {
	display: grid;
	grid-template-columns: minmax(10rem, 1fr) auto;
	grid-template-areas:
		"label assign"
		"chips chips";
	align-items: center;
	gap: var(--space-1) var(--space-2);
	padding: var(--space-2) var(--space-3);
}

.binding-row + .binding-row {
	border-block-start: 0.1rem solid var(--ui-border-subtle);
}

.binding-row__label {
	grid-area: label;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-2);
	font-size: var(--fs-md);
}

.binding-row__chips {
	grid-area: chips;
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-1);
}

.binding-row__assign {
	grid-area: assign;
}

.binding-row__assign.is-capturing {
	border-color: var(--ui-accent);
	background: var(--ui-accent-soft);
}

@media (prefers-reduced-motion: no-preference) {
	.binding-row__assign.is-capturing {
		animation: capture-pulse 1.2s ease-in-out infinite;
	}
}

@keyframes capture-pulse {
	50% {
		border-color: var(--ui-border);
	}
}

.binding-row__empty {
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
}

.binding-chip {
	display: inline-flex;
	align-items: center;
	gap: 0.2rem;
	padding-inline-start: var(--space-2);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-s);
	background: var(--ui-surface);
}

.binding-chip kbd {
	font-family: var(--ui-font);
	font-size: var(--fs-sm);
	font-weight: 700;
}

.binding-conflict {
	padding: var(--space-3) var(--space-4);
	border-inline-start: 0.4rem solid var(--ui-warning);
	border-radius: var(--radius-s);
	background: var(--ui-surface-raised);
}

.binding-conflict p {
	margin: 0 0 var(--space-2);
}

.binding-conflict__actions {
	display: flex;
	justify-content: flex-end;
	gap: var(--space-2);
}

.controls-settings code {
	font-size: var(--fs-xs);
}
</style>
