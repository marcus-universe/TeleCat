<template>
	<div class="settings-section">
		<LayoutLanguageDropdown v-if="!projectOnly" show-label class="settings-span" />
		<ProjectLookSettings v-if="!projectOnly && session.projectId" class="settings-span" />
		<SettingsPresets />
		<UiSlider
			:model-value="store.speed"
			:label="t('settings.speed')"
			icon="speed"
			:min="SPEED_MIN"
			:max="SPEED_MAX"
			:step="0.5"
			@update:model-value="store.setSpeed($event)"
		/>
		<UiSlider
			v-model="store.settings.fontScale"
			:label="t('settings.fontScale')"
			icon="textsize"
			unit="×"
			:min="0.5"
			:max="20"
			:step="0.1"
		/>
		<UiSlider
			v-model="store.settings.sidePadding"
			:label="t('settings.sidePadding')"
			icon="padding"
			unit="rem"
			:min="0.4"
			:max="50"
			:step="0.1"
		/>

		<fieldset class="ui-fieldset">
			<legend>{{ t("settings.scrolling") }}</legend>
			<UiSwitch
				:model-value="!store.settings.direction"
				:label="t('settings.reverse')"
				@update:model-value="store.settings.direction = !$event"
			/>
		</fieldset>

		<fieldset class="ui-fieldset">
			<legend>{{ t("settings.mirroring") }}</legend>
			<UiSwitch v-model="store.settings.mirroredX" :label="t('settings.mirrorX')" />
			<UiSwitch v-model="store.settings.mirroredY" :label="t('settings.mirrorY')" />
			<UiSegmented v-model="store.settings.rotation" :label="t('settings.rotation')" :options="rotations" />
			<p class="ui-hint">
				{{ t("settings.mirrorHint") }}
			</p>
		</fieldset>

		<LayoutUpdatePanel v-if="!projectOnly" class="settings-span" />
	</div>
</template>

<script lang="ts" setup>
	import { SPEED_MAX, SPEED_MIN, useStore } from "@/stores/store";
	import ProjectLookSettings from "~/components/Layout/settings/ProjectLookSettings.vue";
	import SettingsPresets from "~/components/Layout/settings/SettingsPresets.vue";
	import { useProjectSession } from "~/composables/project/useProjectSession";

	/** Only what belongs to a project, without language and updates */
	defineProps<{ projectOnly?: boolean }>();

	const { t } = useI18n();
	const rotations = rotationOptions();
	const store = useStore();
	const { state: session } = useProjectSession();
</script>
