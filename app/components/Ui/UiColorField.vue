<template>
	<label class="ui-color">
		<input
			class="ui-color__swatch"
			type="color"
			:value="hexValue"
			@input="onInput"
		>
		<span class="ui-color__text">
			<span class="ui-color__label">{{ label }}</span>
			<span class="ui-color__hex">{{ hexValue.toUpperCase() }}</span>
		</span>
	</label>
</template>

<script lang="ts" setup>
	import { toHexColor } from "~/utils/color";

	/**
	 * Labelled colour picker with a visible swatch of the current value.
	 * Accepts "#rrggbb" or the legacy "r, g, b" triple; emits "#rrggbb".
	 */
	const props = defineProps<{
		modelValue: string
		label: string
	}>();

	const emit = defineEmits<{ "update:modelValue": [value: string] }>();

	const hexValue = computed(() => toHexColor(props.modelValue));

	function onInput(event: Event) {
		emit("update:modelValue", (event.target as HTMLInputElement).value);
	}
</script>

<style>
.ui-color {
	display: flex;
	align-items: center;
	gap: var(--space-3);
	min-block-size: 4.4rem;
	padding: var(--space-1) var(--space-2);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
	background: var(--ui-surface);
	cursor: pointer;
}

@media (hover: hover) {
	.ui-color:hover {
		background: var(--ui-hover);
	}
}

.ui-color:has(:focus-visible) {
	outline: 0.3rem solid var(--ui-focus);
	outline-offset: 0.2rem;
}

.ui-color__swatch {
	appearance: none;
	flex-shrink: 0;
	inline-size: 3.6rem;
	block-size: 3.6rem;
	padding: 0;
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-s);
	background: none;
	cursor: inherit;
	/* The swatch colour IS the information — keep it in forced-colours mode */
	forced-color-adjust: none;
}

.ui-color__swatch:focus-visible {
	outline: none;
}

.ui-color__swatch::-webkit-color-swatch-wrapper {
	padding: 0;
}

.ui-color__swatch::-webkit-color-swatch {
	border: 0;
	border-radius: calc(var(--radius-s) - 0.1rem);
}

.ui-color__swatch::-moz-color-swatch {
	border: 0;
	border-radius: calc(var(--radius-s) - 0.1rem);
}

.ui-color__text {
	display: flex;
	flex-direction: column;
	min-inline-size: 0;
}

.ui-color__label {
	font-size: var(--fs-md);
	color: var(--ui-text);
}

.ui-color__hex {
	font-size: var(--fs-xs);
	color: var(--ui-text-muted);
	font-variant-numeric: tabular-nums;
}
</style>
