<template>
	<div class="settings-content">
		<UiTabs v-model="activeTab" :tabs="tabs" :label="t('settings.title')">
			<template #bar-end>
				<slot name="bar-end" />
			</template>
			<template #general>
				<GeneralSettings />
			</template>
			<template #appearance>
				<AppearanceSettings />
			</template>
			<template #controls>
				<ControlsSettings />
			</template>
		</UiTabs>
	</div>
</template>

<script lang="ts" setup>
	import AppearanceSettings from "./AppearanceSettings.vue";
	import ControlsSettings from "./ControlsSettings.vue";
	import GeneralSettings from "./GeneralSettings.vue";

	const { t } = useI18n();
	const activeTab = useState("settings-active-tab", () => "general");

	const tabs = computed(() => [
		{ id: "general", label: t("settings.tabs.general"), icon: "tune" },
		{ id: "appearance", label: t("settings.tabs.appearance"), icon: "palette" },
		{ id: "controls", label: t("settings.tabs.controls"), icon: "keyboard" }
	]);

	// The former "interface" tab moved into "appearance"
	if (!tabs.value.some((tab) => tab.id === activeTab.value)) activeTab.value = "appearance";
</script>

<style>
/* The settings adapt to the width of their panel, not the window (css/size-aware-styling):
   the panel can be resized from a narrow column up to the full window. */
.settings-content {
	container: settings / inline-size;
}

.settings-section {
	display: flex;
	flex-direction: column;
	gap: var(--space-4);
}

@container settings (min-width: 62rem) {
	/* Main tabs: icon beside the label once there is room */
	.settings-content > .ui-tabs > .ui-tabs__bar .ui-tabs__tab {
		flex: 0 0 auto;
		flex-direction: row;
		gap: var(--space-2);
		padding-inline: var(--space-3);
	}

	/* Settings flow into columns; wide groups (themes, colours) span all of them */
	.settings-section:not(.controls-settings) {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(30rem, 1fr));
		align-items: start;
	}

	.settings-span {
		grid-column: 1 / -1;
	}

	.ui-fieldset.settings-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(26rem, 1fr));
	}
}

@container settings (min-width: 120rem) {
	/* Very wide (up to full screen): keep line lengths readable */
	.settings-content > .ui-tabs > .ui-tabs__panel {
		max-inline-size: 160rem;
		margin-inline: auto;
	}
}
</style>
