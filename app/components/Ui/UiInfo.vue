<template>
	<span class="ui-info">
		<button
			type="button"
			class="ui-info__btn"
			v-bind="{ interestfor: tipId }"
			:popovertarget="tipId"
			popovertargetaction="show"
			:aria-label="t('common.moreInfo', { topic: label })"
			:aria-expanded="open"
		>
			<DesignIcons icon="info" />
		</button>
		<!-- Right after the button, so it is read in sequence -->
		<span
			:id="tipId"
			v-bind="{ popover: 'hint' }"
			role="tooltip"
			class="ui-info__tip"
			@toggle="open = ($event as ToggleEvent).newState === 'open'"
		><slot>{{ text }}</slot></span>
	</span>
</template>

<script lang="ts" setup>
	import { setupToggletips } from "~/utils/toggletip";

	/**
	 * "i" button with an explanation (toggletip): opens on hover, focus, long press, click and Enter;
	 * Escape or a click elsewhere closes it. `label` is the topic, e.g. "Server name".
	 */
	defineProps<{ label: string, text?: string }>();

	const { t } = useI18n();
	const tipId = useId();
	const open = ref(false);

	onMounted(setupToggletips);
</script>

<style>
.ui-info {
	display: inline-flex;
	flex: none;
	vertical-align: middle;
}

.ui-info__btn {
	--icon-size: 1.8rem;
	--interest-delay-start: 0.15s;
	--interest-delay-end: 0.15s;
	interest-delay-start: var(--interest-delay-start);
	interest-delay-end: var(--interest-delay-end);
	position: relative;
	display: inline-grid;
	place-items: center;
	inline-size: 2.4rem;
	block-size: 2.4rem;
	padding: 0;
	border: 0;
	border-radius: 50%;
	background: transparent;
	color: var(--ui-text-muted);
	cursor: help;
}

/* 44px touch target without taking the space */
@media (pointer: coarse) {
	.ui-info__btn::after {
		content: "";
		position: absolute;
		inset: -1rem;
	}
}

.ui-info__btn[aria-expanded="true"] {
	color: var(--ui-accent);
}

@media (hover: hover) {
	.ui-info__btn:hover {
		color: var(--ui-text);
	}
}

.ui-info__tip {
	box-sizing: border-box;
	inline-size: max-content;
	max-inline-size: min(32rem, calc(100vw - var(--space-4) * 2));
	padding: var(--space-2) var(--space-3);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-m);
	background: var(--ui-surface-raised);
	color: var(--ui-text);
	box-shadow: var(--ui-shadow);
	font-family: var(--ui-font);
	font-size: var(--fs-sm);
	font-weight: 400;
	line-height: 1.45;
	letter-spacing: normal;
	text-align: start;
	text-transform: none;
	white-space: normal;
	overflow-wrap: break-word;
}

/* Below the button (its implicit anchor). Without anchor positioning: a note at the bottom edge */
@supports (position-area: block-end) {
	.ui-info__tip {
		inset: auto;
		margin: var(--space-1);
		position-area: block-end;
		position-try-fallbacks: flip-block, block-end span-inline-end, block-end span-inline-start, block-start span-inline-end, block-start span-inline-start;
	}
}

@supports not (position-area: block-end) {
	.ui-info__tip {
		inset: auto 0 calc(var(--dockHeight, 0px) + var(--space-4));
		margin-inline: auto;
	}
}

@media (prefers-reduced-motion: no-preference) {
	.ui-info__tip:popover-open {
		transition: opacity var(--ui-duration) ease;
	}
	@starting-style {
		.ui-info__tip:popover-open {
			opacity: 0;
		}
	}
}
</style>
