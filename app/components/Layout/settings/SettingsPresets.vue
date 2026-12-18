<template>
	<div class="settings-presets settings-span">
		<div class="settings-presets__label">
			<label :for="selectId">{{ t("presets.title") }}</label>
			<UiInfo :label="t('presets.title')">
				{{ t("presets.hint") }}<br>{{ place === "server" ? t("presets.storedOnServer", { name: serverName || t("presets.server") }) : t("presets.storedLocal") }}
			</UiInfo>
		</div>
		<div class="settings-presets__row">
			<select :id="selectId" class="ui-select" :value="selected?.id ?? ''" :disabled="!presets.length" @change="onSelect">
				<option value="" disabled>
					{{ presets.length || loading ? t("presets.none") : t("presets.empty") }}
				</option>
				<option v-for="preset in presets" :key="preset.id" :value="preset.id">
					{{ preset.name }}{{ preset.id === selected?.id && !matchesCurrent(preset) ? ` (${t("theme.modified")})` : "" }}
				</option>
			</select>
			<UiIconButton icon="save" variant="solid" :label="t('presets.saveTitle')" :disabled="busy" aria-haspopup="dialog" @click="naming = true" />
			<UiIconButton
				icon="trash"
				variant="danger"
				:label="selected ? t('presets.delete', { name: selected.name }) : t('presets.deleteTitle')"
				:disabled="busy || !selected"
				aria-haspopup="dialog"
				@click="deleteTarget = selected"
			/>
		</div>
		<!-- Always in the DOM so results are announced reliably; visible only when something went wrong -->
		<p class="settings-presets__status" :class="{ 'visually-hidden': !failed }" role="status">
			{{ status }}
		</p>

		<NamePromptDialog
			:show="naming"
			:title="t('presets.saveTitle')"
			:message="`${t('presets.nameLabel')} (${t('presets.overwriteHint')})`"
			:placeholder="t('presets.namePlaceholder')"
			:initial-value="selected?.name ?? ''"
			:confirm-text="t('common.save')"
			:cancel-text="t('common.cancel')"
			@confirm="onSave"
			@cancel="naming = false"
		/>
		<ConfirmDialog
			:show="!!deleteTarget"
			:title="t('presets.deleteTitle')"
			:message="t('presets.deleteMessage', { name: deleteTarget?.name ?? '' })"
			:confirm-text="t('common.delete')"
			:cancel-text="t('common.cancel')"
			destructive
			@confirm="onDelete"
			@cancel="deleteTarget = null"
		/>
	</div>
</template>

<script lang="ts" setup>
	import type { SettingsPreset } from "~/composables/usePresets";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { usePresets } from "~/composables/usePresets";

	/**
	 * Presets of the appearance settings: choose one to load it, save the current
	 * settings under a new or an existing name, delete the chosen one.
	 */
	const { t } = useI18n();
	const { presets, loading, base, place, serverName, ensureLoaded, saveAs, overwrite, remove, apply, matchesCurrent } = usePresets();
	const { state: session } = useProjectSession();

	const selectId = useId();
	const selectedId = ref<string | null>(null);
	const naming = ref(false);
	const deleteTarget = ref<SettingsPreset | null>(null);
	const busy = ref(false);
	const failed = ref(false);
	const status = ref("");

	/** The preset chosen here, else one that equals the current settings */
	const selected = computed(() => presets.value.find((preset) => preset.id === selectedId.value)
		?? presets.value.find(matchesCurrent)
		?? null);

	watch(() => session.projectId, () => {
		selectedId.value = null;
	});

	function report(message: string, isError = false) {
		status.value = message;
		failed.value = isError;
	}

	async function run(task: () => Promise<string>) {
		busy.value = true;
		try {
			report(await task());
		} catch (error) {
			console.error("Preset action failed:", error);
			report(t("presets.failed"), true);
		} finally {
			busy.value = false;
		}
	}

	function onSelect(event: Event) {
		const preset = presets.value.find((item) => item.id === (event.target as HTMLSelectElement).value);
		if (!preset) return;
		selectedId.value = preset.id;
		apply(preset);
		report(t("presets.applied", { name: preset.name }));
	}

	function onSave(name: string) {
		naming.value = false;
		const existing = presets.value.find((preset) => preset.name.toLocaleLowerCase() === name.toLocaleLowerCase());
		run(async () => {
			const saved = existing ? await overwrite(existing) : await saveAs(name);
			selectedId.value = saved.id;
			return t("presets.saved", { name: saved.name });
		});
	}

	function onDelete() {
		const preset = deleteTarget.value;
		deleteTarget.value = null;
		if (!preset) return;
		run(async () => {
			await remove(preset);
			selectedId.value = null;
			return t("presets.deleted", { name: preset.name });
		});
	}

	// The server is only known once a project is open, and changes with the project
	watch(base, () => {
		ensureLoaded().catch((error) => {
			console.error("Loading presets failed:", error);
			report(t("presets.failed"), true);
		});
	}, { immediate: true });
</script>

<style>
.settings-presets {
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
}

.settings-presets__label {
	display: flex;
	align-items: center;
	gap: var(--space-1);
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.settings-presets__row {
	display: flex;
	align-items: center;
	gap: var(--space-1);
}

/* base-select sizes to the chosen option: fill the row, whatever the name */
.settings-presets__row .ui-select {
	flex: 1;
	min-inline-size: 0;
}

.settings-presets__status {
	margin: 0;
	color: var(--ui-danger);
	font-size: var(--fs-sm);
}
</style>
