<template>
	<label class="ui-switch">
		<input
			type="checkbox"
			role="switch"
			class="ui-switch__input"
			:checked="modelValue"
			:disabled="disabled"
			@change="onChange"
		>
		<span class="ui-switch__text">
			<span class="ui-switch__label"><slot>{{ label }}</slot></span>
			<span v-if="hint" class="ui-switch__hint">{{ hint }}</span>
		</span>
	</label>
</template>

<script lang="ts" setup>
	/**
	 * On/off switch. Chromium has no native `<input switch>` yet (forms/switch),
	 * so this is a checkbox with role="switch" and custom appearance.
	 */
	defineProps<{
		modelValue: boolean
		label?: string
		hint?: string
		disabled?: boolean
	}>();

	const emit = defineEmits<{ "update:modelValue": [value: boolean] }>();

	function onChange(event: Event) {
		emit("update:modelValue", (event.target as HTMLInputElement).checked);
	}
</script>

<style>
.ui-switch {
	display: flex;
	align-items: center;
	gap: var(--space-3);
	min-block-size: 4.4rem;
	cursor: pointer;
	color: var(--ui-text);
	font-size: var(--fs-md);
}

.ui-switch:has(:disabled) {
	opacity: 0.5;
	cursor: not-allowed;
}

.ui-switch__input {
	appearance: none;
	flex-shrink: 0;
	position: relative;
	inline-size: 4.4rem;
	block-size: 2.4rem;
	margin: 0;
	border: 0.2rem solid var(--ui-border);
	border-radius: var(--radius-pill);
	background: var(--ui-surface);
	cursor: inherit;
}

.ui-switch__input::before {
	content: "";
	position: absolute;
	inset-block-start: 50%;
	inset-inline-start: 0.2rem;
	inline-size: 1.6rem;
	block-size: 1.6rem;
	border-radius: 50%;
	background: var(--ui-text-muted);
	translate: 0 -50%;
}

.ui-switch__input:checked {
	background: var(--ui-accent);
	border-color: var(--ui-accent);
}

.ui-switch__input:checked::before {
	background: var(--ui-accent-text);
	translate: 2rem -50%;
}

@media (prefers-reduced-motion: no-preference) {
	.ui-switch__input::before {
		transition: translate var(--ui-duration) ease;
	}
}

@media (forced-colors: active) {
	.ui-switch__input:checked {
		background: Highlight;
	}
}

.ui-switch__text {
	display: flex;
	flex-direction: column;
	gap: 0.2rem;
}

.ui-switch__hint {
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
}
</style>
