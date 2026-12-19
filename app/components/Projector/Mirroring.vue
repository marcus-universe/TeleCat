<template>
	<details class="projector-card__mirror">
		<summary>{{ t("projector.mirroring") }}</summary>
		<UiSwitch :model-value="modelValue.inheritMirror" :label="t('projector.inheritMirror')" @update:model-value="emit('change', { inheritMirror: $event })" />
		<UiSwitch :model-value="modelValue.mirrorX" :label="t('projector.mirrorX')" :disabled="modelValue.inheritMirror" @update:model-value="emit('change', { mirrorX: $event })" />
		<UiSwitch :model-value="modelValue.mirrorY" :label="t('projector.mirrorY')" :disabled="modelValue.inheritMirror" @update:model-value="emit('change', { mirrorY: $event })" />
		<UiSegmented :model-value="modelValue.rotation" :label="t('settings.rotation')" :options="rotations" :disabled="modelValue.inheritMirror" @update:model-value="emit('change', { rotation: $event })" />
	</details>
</template>

<script lang="ts" setup>
	import type { Mirroring } from "~/composables/project/remoteProtocol";

	/** Mirroring and rotation of one projector; emits only what changed */
	defineProps<{ modelValue: Mirroring }>();
	const emit = defineEmits<{ change: [value: Partial<Mirroring>] }>();

	const { t } = useI18n();
	const rotations = rotationOptions();
</script>

<style>
.projector-card__mirror summary {
	cursor: pointer;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.projector-card__mirror[open] {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
}
</style>
