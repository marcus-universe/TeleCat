<template>
	<div v-if="supported" class="projector-menu">
		<UiIconButton
			icon="monitor"
			size="lg"
			:label="t('projector.title')"
			v-bind="triggerAttrs"
			@click="onTriggerClick"
		>
			<span v-if="projectorOpen" class="projector-live" aria-hidden="true" />
		</UiIconButton>

		<div
			:id="popoverId"
			ref="popoverEl"
			popover
			class="ui-popover projector-panel"
			role="dialog"
			:aria-labelledby="titleId"
			@toggle="onPanelToggle"
		>
			<div class="projector-panel__head">
				<h2 :id="titleId">
					{{ t("projector.title") }}
				</h2>
				<span v-if="projectorOpen" class="ui-badge ui-badge--danger">{{ t("projector.live") }}</span>
			</div>

			<label class="ui-field">
				<span>{{ t("projector.monitor") }}</span>
				<select v-model="config.monitorName" class="ui-select">
					<option v-for="m in monitors" :key="m.name" :value="m.name">
						{{ m.label }}{{ m.isCurrent ? ` – ${t("projector.thisMonitor")}` : "" }}
					</option>
				</select>
			</label>

			<fieldset class="ui-fieldset">
				<legend>{{ t("projector.mirroring") }}</legend>
				<UiSwitch v-model="config.inheritMirror" :label="t('projector.inheritMirror')" />
				<UiSwitch v-model="config.mirrorX" :label="t('projector.mirrorX')" :disabled="config.inheritMirror" />
				<UiSwitch v-model="config.mirrorY" :label="t('projector.mirrorY')" :disabled="config.inheritMirror" />
			</fieldset>

			<div class="projector-panel__actions">
				<button v-if="projectorOpen" type="button" class="ui-btn" :disabled="busy" @click="onClose">
					{{ t("projector.close") }}
				</button>
				<button type="button" class="ui-btn ui-btn--primary" :disabled="busy" @click="onOpen">
					{{ projectorOpen ? t("projector.move") : t("projector.open") }}
				</button>
			</div>
			<p class="ui-hint">
				{{ t("projector.hint") }}
			</p>
			<p v-if="error" class="projector-error" role="alert">
				{{ error }}
			</p>
		</div>
	</div>
</template>

<script lang="ts" setup>
	import type { ProjectorMonitor } from "~/composables/useProjector";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";
	import { projectorSupported, useProjector } from "~/composables/useProjector";

	const { t } = useI18n();
	const supported = projectorSupported();
	const { config, projectorOpen, initOpenState, listMonitors, openProjector, closeProjector } = useProjector();
	const { popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	const titleId = useId();
	const busy = ref(false);
	const error = ref("");
	const monitors = ref<ProjectorMonitor[]>([]);

	async function refreshMonitors() {
		monitors.value = await listMonitors();
		const known = monitors.value.some((m) => m.name === config.monitorName);
		if (!known) {
			config.monitorName = (monitors.value.find((m) => !m.isCurrent) ?? monitors.value[0])?.name ?? null;
		}
	}

	function onPanelToggle(event: Event) {
		onToggle(event);
		if ((event as ToggleEvent).newState === "open") {
			error.value = "";
			refreshMonitors().catch((e) => {
				error.value = String(e);
			});
		}
	}

	async function onOpen() {
		busy.value = true;
		error.value = "";
		try {
			await openProjector();
			close();
		} catch (e) {
			console.error("Projector open failed:", e);
			error.value = String(e);
		} finally {
			busy.value = false;
		}
	}

	async function onClose() {
		busy.value = true;
		try {
			await closeProjector();
		} finally {
			busy.value = false;
		}
	}

	onMounted(() => {
		initOpenState().catch(() => {});
	});
</script>

<style>
.projector-menu {
	display: inline-flex;
}

.projector-live {
	position: absolute;
	inset-block-start: 0.6rem;
	inset-inline-end: 0.6rem;
	inline-size: 0.9rem;
	block-size: 0.9rem;
	border: 0.2rem solid var(--ui-surface);
	border-radius: 50%;
	background: var(--ui-danger);
}

.projector-panel {
	display: none;
	inline-size: min(36rem, calc(100vw - var(--space-4)));
	padding: var(--space-4);
}

.projector-panel:popover-open {
	display: flex;
	flex-direction: column;
	gap: var(--space-3);
}

.projector-panel__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

.projector-panel__head h2 {
	margin: 0;
	font-size: var(--fs-lg);
}

.projector-panel .ui-select {
	inline-size: 100%;
}

.projector-panel__actions {
	display: flex;
	justify-content: flex-end;
	gap: var(--space-2);
}

.projector-error {
	margin: 0;
	color: var(--ui-danger);
	font-size: var(--fs-sm);
}
</style>
