<template>
	<fieldset class="ui-fieldset settings-presets settings-span">
		<legend>{{ t("presets.title") }}</legend>
		<p class="ui-hint">
			{{ t("presets.hint") }}
		</p>

		<ul v-if="presets.length" class="settings-presets__list">
			<li v-for="preset in presets" :key="preset.id" class="settings-presets__row" :class="{ 'is-active': matchesCurrent(preset) }">
				<button type="button" class="ui-menu-item settings-presets__apply" :title="t('presets.apply', { name: preset.name })" @click="onApply(preset)">
					<DesignIcons :icon="matchesCurrent(preset) ? 'check' : 'tune'" />
					<span class="settings-presets__name">{{ preset.name }}</span>
					<span v-if="matchesCurrent(preset)" class="settings-presets__state">{{ t("presets.active") }}</span>
				</button>
				<div class="settings-presets__tools" role="group" :aria-label="preset.name">
					<UiIconButton icon="save" size="sm" :label="t('presets.overwrite', { name: preset.name })" :disabled="busy" @click="onOverwrite(preset)" />
					<UiIconButton icon="trash" size="sm" variant="danger" :label="t('presets.delete', { name: preset.name })" :disabled="busy" @click="deleteTarget = preset" />
				</div>
			</li>
		</ul>
		<p v-else-if="!loading" class="ui-hint">
			{{ t("presets.empty") }}
		</p>

		<div class="settings-presets__footer">
			<button type="button" class="ui-btn" :disabled="busy" @click="naming = true">
				<DesignIcons icon="plus" />{{ t("presets.saveAs") }}
			</button>
			<span class="settings-presets__place">
				<DesignIcons :icon="place === 'server' ? 'serverRun' : 'monitor'" />
				{{ place === "server" ? t("presets.storedOnServer", { name: serverName || t("presets.server") }) : t("presets.storedLocal") }}
			</span>
		</div>
		<!-- Always in the DOM so results are announced reliably -->
		<p class="settings-presets__status" role="status">
			{{ status }}
		</p>

		<NamePromptDialog
			:show="naming"
			:title="t('presets.saveTitle')"
			:message="t('presets.nameLabel')"
			:placeholder="t('presets.namePlaceholder')"
			initial-value=""
			:confirm-text="t('common.save')"
			:cancel-text="t('common.cancel')"
			@confirm="onSaveAs"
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
	</fieldset>
</template>

<script lang="ts" setup>
	import type { SettingsPreset } from "~/composables/usePresets";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { usePresets } from "~/composables/usePresets";

	/**
	 * Presets of the appearance settings: load, save the current settings under
	 * a name, overwrite, delete. Shows where they are stored.
	 */
	const { t } = useI18n();
	const { presets, loading, base, place, serverName, ensureLoaded, saveAs, overwrite, remove, apply, matchesCurrent } = usePresets();

	const naming = ref(false);
	const deleteTarget = ref<SettingsPreset | null>(null);
	const busy = ref(false);
	const status = ref("");

	async function run(task: () => Promise<string>) {
		busy.value = true;
		try {
			status.value = await task();
		} catch (error) {
			console.error("Preset action failed:", error);
			status.value = t("presets.failed");
		} finally {
			busy.value = false;
		}
	}

	function onApply(preset: SettingsPreset) {
		apply(preset);
		status.value = t("presets.applied", { name: preset.name });
	}

	function onSaveAs(name: string) {
		naming.value = false;
		if (!name.trim()) return;
		run(async () => t("presets.saved", { name: (await saveAs(name)).name }));
	}

	function onOverwrite(preset: SettingsPreset) {
		run(async () => t("presets.saved", { name: (await overwrite(preset)).name }));
	}

	function onDelete() {
		const preset = deleteTarget.value;
		deleteTarget.value = null;
		if (!preset) return;
		run(async () => {
			await remove(preset);
			return t("presets.deleted", { name: preset.name });
		});
	}

	// The server is only known once a project is open, and changes with the project
	watch(base, () => {
		ensureLoaded().catch((error) => {
			console.error("Loading presets failed:", error);
			status.value = t("presets.failed");
		});
	}, { immediate: true });
</script>

<style>
.settings-presets__list {
	display: flex;
	flex-direction: column;
	gap: 0.2rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.settings-presets__row {
	display: flex;
	align-items: center;
	gap: var(--space-1);
	border-radius: var(--radius-s);
}

.settings-presets__row.is-active {
	background: var(--ui-accent-soft);
}

.settings-presets__apply {
	flex: 1;
	min-inline-size: 0;
}

.settings-presets__apply .tc-icon {
	flex: none;
	color: var(--ui-text-muted);
}

.settings-presets__name {
	flex: 1;
	min-inline-size: 0;
	overflow-wrap: anywhere;
	text-align: start;
}

.settings-presets__state {
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.settings-presets__tools {
	display: flex;
	flex: none;
}

.settings-presets__footer {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2) var(--space-3);
}

.settings-presets__footer .ui-btn {
	max-inline-size: 100%;
	white-space: normal;
	text-align: start;
}

.settings-presets__place {
	display: inline-flex;
	align-items: center;
	gap: var(--space-1);
	min-inline-size: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.settings-presets__place .tc-icon {
	--icon-size: 1.6rem;
	flex: none;
}

.settings-presets__status {
	min-block-size: 1.4em;
	margin: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}
</style>
