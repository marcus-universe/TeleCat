<template>
	<div class="project-defaults">
		<div class="dash-bar">
			<h2>{{ t("dashboard.defaultsTitle") }}</h2>
			<UiInfo :label="t('dashboard.defaultsTitle')" :text="t('dashboard.defaultsInfo')" />
			<button type="button" class="ui-btn ui-btn--small dash-bar__end" @click="confirmReset = true">
				<DesignIcons icon="reset" />{{ t("dashboard.defaultsReset") }}
			</button>
		</div>
		<!-- The same controls as in an open project -->
		<div class="settings-content">
			<div class="project-defaults__content">
				<ThemePicker />
				<GeneralSettings project-only />
				<AppearanceSettings hide-themes />
			</div>
		</div>
		<ConfirmDialog
			:show="confirmReset"
			:title="t('dashboard.defaultsReset')"
			:message="t('dashboard.defaultsResetMessage')"
			:confirm-text="t('dashboard.defaultsReset')"
			destructive
			@confirm="reset"
			@cancel="confirmReset = false"
		/>
	</div>
</template>

<script lang="ts" setup>
	import { useStore } from "@/stores/store";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import AppearanceSettings from "~/components/Layout/settings/AppearanceSettings.vue";
	import GeneralSettings from "~/components/Layout/settings/GeneralSettings.vue";
	import ThemePicker from "~/components/Layout/settings/ThemePicker.vue";
	import { projectDefaults, resetProjectDefaults, saveProjectDefaults } from "~/composables/project/projectDefaults";
	import { useProjectSession } from "~/composables/project/useProjectSession";

	/**
	 * Default look and speed of new projects. While no project is open, the store
	 * holds these defaults, so the settings of a project can be reused as they are.
	 */
	const { t } = useI18n();
	const store = useStore();
	const { state: session } = useProjectSession();
	const confirmReset = ref(false);

	// During a page change the previous project can still be open (its values must not become the
	// defaults and the other way round), or the next one can be opening already
	watch(() => session.projectId, (projectId) => {
		if (projectId) return;
		// A follow-only window would put its own overrides over the defaults
		store.setClientMode(false);
		store.importSettings(projectDefaults());
	}, { immediate: true });

	watch(() => store.exportSettings(), (settings) => {
		if (!session.projectId) saveProjectDefaults(settings);
	});

	function reset() {
		confirmReset.value = false;
		resetProjectDefaults();
		store.importSettings(projectDefaults());
	}
</script>
