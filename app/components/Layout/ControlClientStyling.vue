<template>
	<div class="control-settings-panel">
		<h2>{{ t("control.clientStyling") }}</h2>
		<p class="ui-hint">
			{{ t("control.mirrorOverrideHint") }}
		</p>
		<UiTabs v-model="activeTab" :tabs="tabs" :label="t('control.clientStyling')">
			<template #general>
				<div class="settings-section">
					<UiSlider v-model="model.speed" :label="t('settings.speed')" icon="speed" :min="1" :max="150" :step="0.5" />
					<UiSlider v-model="model.fontScale" :label="t('settings.fontScale')" icon="textsize" unit="×" :min="0.5" :max="7" :step="0.1" />
					<UiSlider v-model="model.sidePadding" :label="t('settings.sidePadding')" icon="padding" unit="rem" :min="0.4" :max="50" :step="0.1" />
					<fieldset class="ui-fieldset">
						<legend>{{ t("settings.mirroring") }}</legend>
						<UiSwitch v-model="model.mirroredX" :label="t('control.mirrorOverrideX')" />
						<UiSwitch v-model="model.mirroredY" :label="t('control.mirrorOverrideY')" />
						<UiSegmented v-model="model.rotation" :label="t('settings.rotation')" :options="rotations" />
					</fieldset>
				</div>
			</template>
			<template #styling>
				<div class="settings-section">
					<fieldset class="ui-fieldset">
						<legend>{{ t("settings.colors") }}</legend>
						<div class="color-grid">
							<UiColorField v-model="model.colorText" :label="t('settings.colorText')" />
							<UiColorField v-model="colorBackgroundHex" :label="t('settings.colorBackground')" />
							<UiColorField v-model="model.colorTheme" :label="t('settings.colorAccent')" />
							<UiColorField v-model="model.colorHighlight" :label="t('settings.colorHighlight')" />
						</div>
					</fieldset>
					<fieldset class="ui-fieldset">
						<legend>{{ t("settings.typography") }}</legend>
						<UiSlider v-model="model.h1Scale" :label="t('settings.h1')" unit="rem" :min="1" :max="10" :step="0.1" />
						<UiSlider v-model="model.h2Scale" :label="t('settings.h2')" unit="rem" :min="1" :max="10" :step="0.1" />
						<UiSlider v-model="model.h3Scale" :label="t('settings.h3')" unit="rem" :min="1" :max="10" :step="0.1" />
						<UiSlider v-model="model.pSize" :label="t('settings.paragraph')" unit="rem" :min="0.5" :max="10" :step="0.1" />
						<UiSlider v-model="model.pSpacing" :label="t('settings.paragraphSpacing')" unit="×" :min="0" :max="3" :step="0.05" />
						<UiSlider v-model="model.pLineHeight" :label="t('settings.lineHeight')" unit="×" :min="0.3" :max="3" :step="0.05" />
					</fieldset>
				</div>
			</template>
		</UiTabs>
	</div>
</template>

<script lang="ts" setup>
	import { hexToRgbString, toHexColor } from "~/utils/color";

	export interface ClientStyleModel {
		speed: number
		fontScale: number
		sidePadding: number
		mirroredX: boolean
		mirroredY: boolean
		rotation: Rotation
		colorText: string
		colorBackground: string
		colorTheme: string
		colorHighlight: string
		h1Scale: number
		h2Scale: number
		h3Scale: number
		pSize: number
		pSpacing: number
		pLineHeight: number
	}

	const model = defineModel<ClientStyleModel>({ required: true });

	const { t } = useI18n();
	const activeTab = ref("general");
	const rotations = rotationOptions();

	const tabs = computed(() => [
		{ id: "general", label: t("control.tabs.general"), icon: "tune" },
		{ id: "styling", label: t("control.tabs.styling"), icon: "textcolor" }
	]);

	const colorBackgroundHex = computed({
		get: () => toHexColor(model.value.colorBackground),
		set: (hex: string) => {
			model.value = { ...model.value, colorBackground: hexToRgbString(hex) };
		}
	});
</script>
