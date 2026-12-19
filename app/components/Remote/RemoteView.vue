<template>
	<p v-if="noSelection" class="control-empty">
		{{ t("remote.noneSelected") }}
	</p>
	<div v-else class="remote-view">
		<p class="remote-view__scope">
			<span class="ui-hint">{{ t("remote.lookHint", { names: selectedOutputs.map((o) => o.name).join(", ") }) }}</span>
			<button v-if="selectedOutputs.some((o) => o.ownStyle)" type="button" class="ui-btn ui-btn--small" @click="reset">
				<DesignIcons icon="reset" />{{ t("remote.resetLook") }}
			</button>
		</p>

		<fieldset class="ui-fieldset">
			<legend>{{ t("settings.typography") }}</legend>
			<UiSlider
				v-for="{ key, label, unit, min, max, step } in sizes"
				:key="key"
				:model-value="size(key)"
				:label="label"
				:unit="unit"
				:min="min"
				:max="max"
				:step="step"
				@update:model-value="change({ [key]: $event })"
			/>
		</fieldset>

		<fieldset class="ui-fieldset">
			<legend>{{ t("theme.title") }}</legend>
			<ThemeScroller :themes="themes" :active-id="shared((o) => o.theme?.id) ?? null" @choose="chooseTheme" />
		</fieldset>

		<label class="ui-field">
			<span>{{ t("presets.title") }}</span>
			<select ref="presetSelect" class="ui-select" :disabled="!presets.length" @change="choosePreset">
				<option value="">
					{{ presets.length ? t("presets.none") : t("presets.empty") }}
				</option>
				<option v-for="preset in presets" :key="preset.id" :value="preset.id">
					{{ preset.name }}
				</option>
			</select>
		</label>

		<fieldset class="ui-fieldset">
			<legend>{{ t("projector.mirroring") }}</legend>
			<UiSwitch :model-value="!!shared((o) => o.mirroring.mirrorX)" :label="t('projector.mirrorX')" @update:model-value="setMirroring('setMirrorX', $event)" />
			<UiSwitch :model-value="!!shared((o) => o.mirroring.mirrorY)" :label="t('projector.mirrorY')" @update:model-value="setMirroring('setMirrorY', $event)" />
			<!-- -1 = the outputs differ, no option is chosen -->
			<UiSegmented :model-value="shared((o) => o.mirroring.rotation as number) ?? -1" :label="t('settings.rotation')" :options="rotations" @update:model-value="setMirroring('setRotation', $event)" />
			<UiSwitch
				v-if="projectors.length"
				:model-value="projectors.every((o) => o.mirroring.inheritMirror)"
				:label="t('projector.inheritMirror')"
				@update:model-value="inheritMirroring"
			/>
		</fieldset>
	</div>
</template>

<script lang="ts" setup>
	import type { OwnStyle } from "~/composables/project/ownStyle";
	import type { TypographyKey } from "~/composables/themes/builtinThemes";
	import ThemeScroller from "~/components/Layout/settings/ThemeScroller.vue";
	import { STYLE_KEYS } from "~/composables/project/ownStyle";
	import { useRemoteTargets } from "~/composables/project/useRemoteTargets";
	import { usePresets } from "~/composables/usePresets";
	import { prompterSettings, toProjectTheme, useThemes } from "~/composables/useThemes";

	/** Look of the active outputs only: text sizes, theme, presets, mirroring. The project stays as it is. */
	const { t } = useI18n();
	const { selectedOutputs, noSelection, shared, setStyle, setSpeed, sendScroll, setMirroring, inheritMirroring } = useRemoteTargets();
	const { themes } = useThemes();
	const { presets, base, ensureLoaded } = usePresets();
	const rotations: { value: number, label: string }[] = rotationOptions();
	const projectors = computed(() => selectedOutputs.value.filter((o) => o.isProjector));

	// ---------- text sizes ----------

	const sizes = computed<{ key: TypographyKey, label: string, unit: string, min: number, max: number, step: number }[]>(() => [
		{ key: "fontScale", label: t("settings.fontScale"), unit: "×", min: 0.5, max: 20, step: 0.1 },
		{ key: "sidePadding", label: t("settings.sidePadding"), unit: "rem", min: 0.4, max: 50, step: 0.1 },
		{ key: "h1Scale", label: t("settings.h1"), unit: "rem", min: 1, max: 10, step: 0.1 },
		{ key: "h2Scale", label: t("settings.h2"), unit: "rem", min: 1, max: 10, step: 0.1 },
		{ key: "h3Scale", label: t("settings.h3"), unit: "rem", min: 1, max: 10, step: 0.1 },
		{ key: "pSize", label: t("settings.paragraph"), unit: "rem", min: 0.5, max: 10, step: 0.1 },
		{ key: "pSpacing", label: t("settings.paragraphSpacing"), unit: "×", min: 0, max: 3, step: 0.05 },
		{ key: "pLineHeight", label: t("settings.lineHeight"), unit: "×", min: 0.3, max: 3, step: 0.05 }
	]);

	/** Values on their way to the outputs: a slider must not jump back while it is moved */
	const draft = ref<OwnStyle>({});
	const { start: forgetDraft } = useTimeoutFn(() => {
		draft.value = {};
	}, 2000, { immediate: false });
	watch(() => selectedOutputs.value.map((o) => o.id).join(), () => {
		draft.value = {};
	});

	/** The first active output stands for all of them */
	function size(key: TypographyKey) {
		return Number(draft.value[key] ?? selectedOutputs.value[0]?.style?.[key] ?? 0);
	}

	let unsent: OwnStyle = {};
	const flush = useThrottleFn(() => {
		const style = unsent;
		unsent = {};
		if (Object.keys(style).length) setStyle(style);
	}, 80, true);

	function change(style: OwnStyle) {
		Object.assign(draft.value, style);
		Object.assign(unsent, style);
		forgetDraft();
		flush();
	}

	function reset() {
		draft.value = {};
		setStyle(null);
	}

	// ---------- theme, presets ----------

	function chooseTheme(id: string) {
		const theme = themes.value.find((item) => item.id === id);
		if (theme) setStyle({ ...prompterSettings(theme), theme: toProjectTheme(theme) });
	}

	const presetSelect = ref<HTMLSelectElement | null>(null);

	function choosePreset() {
		const data = presets.value.find((preset) => preset.id === presetSelect.value?.value)?.data;
		if (!data) return;
		draft.value = {};
		setStyle(Object.fromEntries(STYLE_KEYS.filter((key) => data[key] !== undefined).map((key) => [key, data[key]])));
		if (data.mirroredX !== undefined) setMirroring("setMirrorX", !!data.mirroredX);
		if (data.mirroredY !== undefined) setMirroring("setMirrorY", !!data.mirroredY);
		if (data.rotation !== undefined) setMirroring("setRotation", Number(data.rotation));
		if (data.speed !== undefined) setSpeed(Number(data.speed));
		if (data.direction !== undefined) sendScroll("setDirection", !!data.direction);
	}

	watch(base, () => {
		ensureLoaded().catch((error) => console.error("Loading presets failed:", error));
	}, { immediate: true });
</script>

<style>
.remote-view {
	display: grid;
	align-content: start;
	gap: var(--space-4);
	min-inline-size: 0;
}

.remote-view__scope {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	margin: 0;
}

.remote-view > .ui-fieldset {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: var(--space-2);
	min-inline-size: 0;
}

.remote-view .ui-select {
	inline-size: 100%;
}
</style>
