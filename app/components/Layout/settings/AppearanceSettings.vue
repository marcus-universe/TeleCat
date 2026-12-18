<template>
	<div class="settings-section">
		<ThemePicker v-if="!hideThemes" />

		<fieldset class="ui-fieldset settings-span">
			<legend>{{ t("settings.colors") }}</legend>
			<UiTabs v-model="colorTab" :tabs="colorTabs" :label="t('settings.colors')">
				<template #prompter>
					<div class="color-panel">
						<div class="color-grid">
							<UiColorField v-model="store.settings.colorText" :label="t('settings.colorText')" />
							<UiColorField v-model="background" :label="t('settings.colorBackground')" />
							<UiColorField v-model="store.settings.colorTheme" :label="t('settings.colorAccent')" />
							<UiColorField v-model="store.settings.colorHighlight" :label="t('settings.colorHighlight')" />
						</div>

						<div class="prompt-preview" :aria-label="t('settings.preview')" role="img">
							<span class="prompt-preview__text">{{ t("settings.previewText") }}</span>
							<mark>{{ t("settings.previewMark") }}</mark>
						</div>
						<p v-if="textContrast < 4.5" class="contrast-warning" role="status">
							{{ t("settings.contrastLow", { ratio: textContrast.toFixed(1) }) }}
						</p>
					</div>
				</template>

				<template #interface>
					<div class="color-panel">
						<p class="ui-hint">
							{{ t("settings.uiColorsHint") }}
						</p>
						<div class="color-grid">
							<UiColorField
								v-for="key in UI_COLOR_KEYS"
								:key="key"
								:model-value="toHexColor(effectiveUi[key])"
								:label="t(`settings.ui.${key}`)"
								@update:model-value="setUiColor(key, $event)"
							/>
						</div>
						<p v-if="uiContrast < 4.5" class="contrast-warning" role="status">
							{{ t("settings.contrastLow", { ratio: uiContrast.toFixed(1) }) }}
						</p>
						<button
							type="button"
							class="ui-btn ui-btn--small"
							:disabled="Object.keys(uiOverrides).length === 0"
							@click="resetUiColors()"
						>
							<DesignIcons icon="reset" />{{ t("settings.resetUiColors") }}
						</button>
					</div>
				</template>
			</UiTabs>
		</fieldset>

		<fieldset class="ui-fieldset settings-span settings-grid">
			<legend>{{ t("settings.typography") }}</legend>
			<UiSlider v-model="store.settings.h1Scale" :label="t('settings.h1')" unit="rem" :min="1" :max="10" :step="0.1" />
			<UiSlider v-model="store.settings.h2Scale" :label="t('settings.h2')" unit="rem" :min="1" :max="10" :step="0.1" />
			<UiSlider v-model="store.settings.h3Scale" :label="t('settings.h3')" unit="rem" :min="1" :max="10" :step="0.1" />
			<UiSlider v-model="store.settings.pSize" :label="t('settings.paragraph')" unit="rem" :min="0.5" :max="10" :step="0.1" />
			<UiSlider v-model="store.settings.pSpacing" :label="t('settings.paragraphSpacing')" unit="×" :min="0" :max="3" :step="0.05" />
			<UiSlider v-model="store.settings.pLineHeight" :label="t('settings.lineHeight')" unit="×" :min="0.3" :max="3" :step="0.05" />
		</fieldset>

		<div class="settings-span settings-actions">
			<button type="button" class="ui-btn" @click="resetToTheme">
				<DesignIcons icon="reset" />{{ t("settings.resetToTheme") }}
			</button>
			<button type="button" class="ui-btn" @click="resetTypography">
				<DesignIcons icon="reset" />{{ t("settings.resetTypography") }}
			</button>
		</div>
	</div>
</template>

<script lang="ts" setup>
	import { getDefaultProjectData } from "#shared/defaultProjectData";
	import { useStore } from "@/stores/store";
	import { UI_COLOR_KEYS, useThemes } from "~/composables/useThemes";
	import { contrastRatio, hexToRgbString, toHexColor } from "~/utils/color";
	import ThemePicker from "./ThemePicker.vue";

	defineProps<{ hideThemes?: boolean }>();

	const { t } = useI18n();
	const store = useStore();
	const { activeId, effectiveUi, uiOverrides, setUiColor, resetUiColors, selectTheme } = useThemes();

	const colorTab = ref("prompter");
	const colorTabs = computed(() => [
		{ id: "prompter", label: t("settings.colorsPrompter") },
		{ id: "interface", label: t("settings.colorsUi") }
	]);

	/** Stored as "r, g, b" (legacy format of --prompt_bg) */
	const background = computed({
		get: () => toHexColor(store.settings.colorBackground),
		set: (hex: string) => {
			store.settings.colorBackground = hexToRgbString(hex);
		}
	});

	const textContrast = computed(() => contrastRatio(store.settings.colorText, store.settings.colorBackground));
	const uiContrast = computed(() => Math.min(
		contrastRatio(effectiveUi.value.text, toHexColor(effectiveUi.value.surfaceRaised)),
		contrastRatio(effectiveUi.value.textMuted, toHexColor(effectiveUi.value.surfaceRaised))
	));

	/** Re-apply the selected theme (prompter colours, UI colours, stored sizes) */
	function resetToTheme() {
		selectTheme(activeId.value);
	}

	const TYPOGRAPHY_DEFAULT_KEYS = ["h1Scale", "h2Scale", "h3Scale", "pSize", "pSpacing", "pLineHeight"] as const;

	function resetTypography() {
		const defaults = getDefaultProjectData() as Record<string, unknown>;
		store.importSettings(Object.fromEntries(TYPOGRAPHY_DEFAULT_KEYS.map((key) => [key, defaults[key]])));
	}
</script>

<style>
.color-panel {
	display: grid;
	gap: var(--space-3);
}

.color-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
	gap: var(--space-2);
}

.settings-actions {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-2);
}

.prompt-preview {
	padding: var(--space-3) var(--space-4);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-m);
	background: rgb(var(--prompt_bg));
	color: var(--text_color);
	font-family: var(--mainFont);
	font-size: var(--fs-lg);
	line-height: 1.4;
	forced-color-adjust: none;
}

.prompt-preview mark {
	margin-inline-start: var(--space-1);
	padding: 0 var(--space-1);
	border-radius: var(--radius-s);
	background: var(--highlight_color);
	color: var(--text_color);
}

.contrast-warning {
	margin: 0;
	padding: var(--space-2) var(--space-3);
	border-inline-start: 0.4rem solid var(--ui-warning);
	border-radius: var(--radius-s);
	background: var(--ui-surface-raised);
	font-size: var(--fs-sm);
}
</style>
