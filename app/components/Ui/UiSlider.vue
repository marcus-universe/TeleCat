<template>
	<div class="ui-slider">
		<div class="ui-slider__head">
			<label :for="inputId" class="ui-slider__label">
				<DesignIcons v-if="icon" :icon="icon" :customclass="iconClass" />
				{{ label }}
			</label>
			<span class="ui-slider__value">
				<input
					class="ui-slider__number"
					type="number"
					:min="min"
					:max="max"
					:step="step"
					:value="modelValue"
					:aria-label="unit ? `${label} (${unit})` : label"
					@change="onNumber"
				>
				<span class="ui-slider__unit" aria-hidden="true">{{ unit }}</span>
			</span>
		</div>
		<input
			:id="inputId"
			class="ui-slider__range"
			type="range"
			:min="min"
			:max="max"
			:step="step"
			:value="modelValue"
			:aria-valuetext="unit ? `${modelValue} ${unit}` : undefined"
			:style="{ '--control-value': `${percent}%` }"
			@input="onRange"
		>
	</div>
</template>

<script lang="ts" setup>
	/** Labelled range slider with a synced, labelled number field (forms/slider). */
	const props = withDefaults(defineProps<{
		modelValue: number
		label: string
		min?: number
		max?: number
		step?: number
		unit?: string
		icon?: string
		iconClass?: string
	}>(), {
		min: 0,
		max: 100,
		step: 1,
		unit: "",
		icon: "",
		iconClass: ""
	});

	const emit = defineEmits<{ "update:modelValue": [value: number] }>();
	const inputId = useId();

	const percent = computed(() => {
		const range = props.max - props.min;
		if (range <= 0) return 0;
		return Math.min(100, Math.max(0, ((props.modelValue - props.min) / range) * 100));
	});

	function clamp(value: number) {
		return Math.min(props.max, Math.max(props.min, value));
	}

	function onRange(event: Event) {
		emit("update:modelValue", Number((event.target as HTMLInputElement).value));
	}

	function onNumber(event: Event) {
		const input = event.target as HTMLInputElement;
		const value = Number(input.value);
		if (!Number.isFinite(value)) {
			input.value = String(props.modelValue);
			return;
		}
		emit("update:modelValue", clamp(value));
	}
</script>

<style>
.ui-slider {
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
}

.ui-slider__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
}

.ui-slider__label {
	--icon-size: 2rem;
	display: inline-flex;
	align-items: center;
	gap: var(--space-2);
	font-size: var(--fs-md);
	color: var(--ui-text);
}

.ui-slider__label .tc-icon {
	color: var(--ui-text-muted);
}

.ui-slider__value {
	display: inline-flex;
	align-items: center;
	gap: var(--space-1);
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.ui-slider__unit {
	min-inline-size: 3ch;
}

.ui-slider__number {
	box-sizing: border-box;
	inline-size: 8ch;
	min-block-size: 3rem;
	padding: 0 var(--space-2);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-s);
	background: var(--ui-surface);
	color: var(--ui-text);
	font: inherit;
	font-size: var(--fs-sm);
	font-variant-numeric: tabular-nums;
	text-align: end;
}

.ui-slider__range {
	appearance: none;
	inline-size: 100%;
	min-block-size: 3.2rem;
	margin: 0;
	background: transparent;
	cursor: pointer;
}

/* WebKit/Blink and Firefox pseudo-elements must stay in separate rules */
.ui-slider__range::-webkit-slider-runnable-track {
	block-size: 0.8rem;
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-pill);
	background: linear-gradient(to right, var(--ui-accent) var(--control-value), var(--ui-surface-raised) var(--control-value));
}

.ui-slider__range::-moz-range-track {
	block-size: 0.8rem;
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-pill);
	background: linear-gradient(to right, var(--ui-accent) var(--control-value), var(--ui-surface-raised) var(--control-value));
}

.ui-slider__range::-webkit-slider-thumb {
	appearance: none;
	inline-size: 2.2rem;
	block-size: 2.2rem;
	margin-block-start: -0.8rem;
	border: 0.3rem solid var(--ui-surface);
	border-radius: 50%;
	background: var(--ui-accent);
	box-shadow: 0 0 0 0.1rem var(--ui-border);
}

.ui-slider__range::-moz-range-thumb {
	inline-size: 1.6rem;
	block-size: 1.6rem;
	border: 0.3rem solid var(--ui-surface);
	border-radius: 50%;
	background: var(--ui-accent);
	box-shadow: 0 0 0 0.1rem var(--ui-border);
}

@media (forced-colors: active) {
	.ui-slider__range::-webkit-slider-runnable-track {
		background: CanvasText;
	}
}
</style>
