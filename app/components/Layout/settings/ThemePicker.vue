<template>
	<fieldset class="ui-fieldset settings-span theme-picker">
		<legend>{{ t("theme.title") }}</legend>

		<ThemeScroller :id="scrollerId" :themes="themes" :active-id="activeId" :expanded="expanded" @choose="selectTheme" />

		<div class="theme-actions">
			<button
				type="button"
				class="ui-btn ui-btn--small theme-actions__expand"
				:aria-expanded="expanded"
				:aria-controls="scrollerId"
				@click="expanded = !expanded"
			>
				<DesignIcons icon="chevron" />{{ expanded ? t("theme.showLess") : t("theme.showMore") }}
			</button>
			<UiInfo v-if="projectOpen" :label="t('theme.title')" :text="t('theme.projectInfo')" />
			<span v-if="isModified" class="ui-badge ui-badge--accent">{{ t("theme.modified") }}</span>
			<button type="button" class="ui-btn ui-btn--small" @click="openSave('new')">
				<DesignIcons icon="plus" />{{ t("theme.saveNew") }}
			</button>
			<button v-if="activeTheme.custom && isModified" type="button" class="ui-btn ui-btn--small" @click="openSave('update')">
				{{ t("theme.update") }}
			</button>
			<button v-if="activeTheme.custom" type="button" class="ui-btn ui-btn--small ui-btn--danger" @click="showDelete = true">
				<DesignIcons icon="trash" />{{ t("theme.delete") }}
			</button>
		</div>
		<p class="visually-hidden" aria-live="polite">
			{{ announcement }}
		</p>

		<SaveThemeDialog
			:open="saveMode !== null"
			:mode="saveMode ?? 'new'"
			:theme-name="themeName(activeTheme)"
			:typography="saveMode === 'update' && !!activeTheme.typography"
			@save="onSave"
			@cancel="saveMode = null"
		/>
		<ConfirmDialog
			:show="showDelete"
			:title="t('theme.delete')"
			:message="t('theme.deleteMessage', { name: themeName(activeTheme) })"
			:confirm-text="t('theme.delete')"
			destructive
			@confirm="onDelete"
			@cancel="showDelete = false"
		/>
	</fieldset>
</template>

<script lang="ts" setup>
	import { useLocalStorage } from "@vueuse/core";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import { useThemes } from "~/composables/useThemes";
	import SaveThemeDialog from "./SaveThemeDialog.vue";
	import ThemeScroller from "./ThemeScroller.vue";

	const { t } = useI18n();
	const {
		themes,
		activeTheme,
		activeId,
		isModified,
		projectOpen,
		themeName,
		selectTheme,
		saveAsNew,
		updateActive,
		deleteTheme
	} = useThemes();

	const scrollerId = useId();
	/** Three rows instead of one, remembered per machine */
	const expanded = useLocalStorage("telecat-theme-picker-expanded", false);
	const saveMode = ref<"new" | "update" | null>(null);
	const showDelete = ref(false);
	const announcement = ref("");

	function openSave(mode: "new" | "update") {
		saveMode.value = mode;
	}

	function onSave(name: string, includeTypography: boolean) {
		if (saveMode.value === "update") {
			updateActive(includeTypography);
			announcement.value = t("theme.updated", { name: themeName(activeTheme.value) });
		} else {
			const theme = saveAsNew(name, includeTypography);
			announcement.value = t("theme.saved", { name: theme.name });
		}
		saveMode.value = null;
	}

	function onDelete() {
		const name = themeName(activeTheme.value);
		deleteTheme(activeTheme.value.id);
		showDelete.value = false;
		announcement.value = t("theme.deleted", { name });
	}
</script>

<style>
.theme-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-2);
}

.theme-actions__expand .tc-icon {
	transition: rotate 0.15s;
}

.theme-actions__expand[aria-expanded="true"] .tc-icon {
	rotate: 180deg;
}

@media (prefers-reduced-motion: reduce) {
	.theme-actions__expand .tc-icon {
		transition: none;
	}
}
</style>
