<template>
	<button
		type="button"
		class="ui-icon-btn"
		:class="[`ui-icon-btn--${variant}`, `ui-icon-btn--${size}`]"
		:aria-label="label"
		:title="label"
		:aria-pressed="pressed"
	>
		<DesignIcons :icon="icon" :customclass="iconClass" />
		<slot />
	</button>
</template>

<script lang="ts" setup>
	/**
	 * Icon-only button. `label` is mandatory: it becomes the accessible name
	 * (aria-label) and the hover tooltip (title). Pass `pressed` only for
	 * toggle buttons; the label must then stay the same in both states.
	 */
	withDefaults(defineProps<{
		icon: string
		label: string
		pressed?: boolean
		variant?: "ghost" | "solid" | "danger"
		size?: "sm" | "md" | "lg"
		iconClass?: string
	}>(), {
		pressed: undefined,
		variant: "ghost",
		size: "md",
		iconClass: ""
	});
</script>

<style>
.ui-icon-btn {
	position: relative;
	box-sizing: border-box;
	display: inline-grid;
	place-items: center;
	min-inline-size: var(--control-min);
	min-block-size: var(--control-min);
	padding: var(--space-1);
	border: 0.1rem solid transparent;
	border-radius: var(--radius-s);
	background: transparent;
	color: var(--ui-text);
	cursor: pointer;
	-webkit-app-region: no-drag;
}

.ui-icon-btn--sm {
	--icon-size: 1.8rem;
	min-inline-size: 3rem;
	min-block-size: 3rem;
}

/* Touch screens: small icon buttons still get a 44px target (WCAG 2.5.5) */
@media (pointer: coarse) {
	.ui-icon-btn--sm {
		min-inline-size: 4.4rem;
		min-block-size: 4.4rem;
	}
}

.ui-icon-btn--lg {
	--icon-size: var(--nav-icon-size);
	min-inline-size: var(--nav-btn-size);
	min-block-size: var(--nav-btn-size);
}

.ui-icon-btn--solid {
	background: var(--ui-surface-raised);
	border-color: var(--ui-border);
}

.ui-icon-btn--danger {
	color: var(--ui-danger);
}

.ui-icon-btn[aria-pressed="true"] {
	background: var(--ui-accent-soft);
	border-color: var(--ui-accent);
}

.ui-icon-btn:disabled {
	opacity: 0.5;
	cursor: not-allowed;
}

@media (hover: hover) {
	.ui-icon-btn:not(:disabled):hover {
		background: var(--ui-hover);
	}
	.ui-icon-btn--danger:not(:disabled):hover {
		background: var(--ui-danger-soft);
	}
	.ui-icon-btn[aria-pressed="true"]:hover {
		background: color-mix(in oklab, var(--ui-accent-soft) 80%, var(--ui-text));
	}
}
</style>
