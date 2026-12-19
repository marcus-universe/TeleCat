<template>
	<fieldset class="ui-segmented" :disabled="disabled">
		<legend class="ui-segmented__legend">
			{{ label }}
		</legend>
		<slot name="info" />
		<div class="ui-segmented__options">
			<label v-for="option in options" :key="String(option.value)" class="ui-segmented__option">
				<input
					type="radio"
					class="visually-hidden"
					:name="name"
					:value="option.value"
					:checked="option.value === modelValue"
					@change="emit('update:modelValue', option.value)"
				>
				<span>{{ option.label }}</span>
			</label>
		</div>
	</fieldset>
</template>

<script lang="ts" setup generic="T extends string | number">
	/**
	 * Segmented choice of a few exclusive values (native radios, so arrow keys,
	 * form semantics and screen readers work without extra script).
	 * The `info` slot is for a UiInfo button next to the label.
	 */
	defineProps<{
		label: string
		options: { value: T, label: string }[]
		modelValue: T
		disabled?: boolean
	}>();
	const emit = defineEmits<{ "update:modelValue": [value: T] }>();
	const name = useId();
</script>

<style>
.ui-segmented {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2) var(--space-3);
	min-inline-size: 0;
	margin: 0;
	padding: 0;
	border: 0;
}

.ui-segmented__legend {
	float: inline-start;
	padding: 0;
	font-size: var(--fs-md);
}

.ui-segmented__options {
	display: inline-flex;
	padding: 0.2rem;
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-s);
	background: var(--ui-bg);
}

.ui-segmented__option {
	display: inline-grid;
	place-items: center;
	min-inline-size: var(--control-min);
	min-block-size: calc(var(--control-min) - 0.6rem);
	padding-inline: var(--space-2);
	border-radius: calc(var(--radius-s) - 0.2rem);
	font-variant-numeric: tabular-nums;
	cursor: pointer;
}

.ui-segmented__option:has(input:checked) {
	background: var(--ui-accent-soft);
	box-shadow: inset 0 0 0 0.1rem var(--ui-accent);
}

.ui-segmented__option:has(input:focus-visible) {
	outline: 0.3rem solid var(--ui-focus);
	outline-offset: 0.1rem;
}

.ui-segmented:disabled .ui-segmented__option {
	opacity: 0.45;
	cursor: not-allowed;
}

@media (hover: hover) {
	.ui-segmented:not(:disabled) .ui-segmented__option:not(:has(input:checked)):hover {
		background: var(--ui-hover);
	}
}

@media (forced-colors: active) {
	.ui-segmented__option:has(input:checked) {
		background: Highlight;
		color: HighlightText;
	}
}
</style>
