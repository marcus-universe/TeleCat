<template>
	<div class="ui-tabs" :class="{ 'ui-tabs--bottom': bottom }" :style="{ '--tabs-anchor': `--tabs-${uid.replace(/\W/g, '_')}` }">
		<div class="ui-tabs__bar">
			<div
				ref="listEl"
				class="ui-tabs__list"
				role="tablist"
				:aria-label="label"
				focusgroup="tablist nomemory"
				@keydown="onFallbackKeydown"
			>
				<button
					v-for="tab in tabs"
					:id="tabId(tab.id)"
					:key="tab.id"
					type="button"
					role="tab"
					class="ui-tabs__tab"
					:aria-selected="tab.id === modelValue"
					:tabindex="useFallback ? (tab.id === modelValue ? 0 : -1) : undefined"
					:focusgroupstart="tab.id === modelValue ? '' : undefined"
					@click="select(tab.id)"
					@focus="select(tab.id)"
				>
					<DesignIcons v-if="tab.icon" :icon="tab.icon" />
					<span>{{ tab.label }}</span>
					<span v-if="tab.badge !== undefined" class="ui-tabs__badge">{{ tab.badge }}</span>
				</button>
			</div>
			<!-- Extra controls next to the tabs (not part of the tablist) -->
			<div v-if="$slots['bar-end']" class="ui-tabs__bar-end">
				<slot name="bar-end" />
			</div>
		</div>
		<div
			v-for="tab in tabs"
			:key="tab.id"
			role="tabpanel"
			class="ui-tabs__panel"
			:aria-labelledby="tabId(tab.id)"
			:hidden="tab.id !== modelValue"
		>
			<slot :name="tab.id" />
		</div>
	</div>
</template>

<script lang="ts" setup>
	/**
	 * Tabs (ui-components/tabs): native `focusgroup` gives arrow-key navigation
	 * (Chromium 150+); a small roving-tabindex handler covers other browsers.
	 * Selection follows focus.
	 */
	const props = defineProps<{
		tabs: Array<{ id: string, label: string, icon?: string, badge?: number }>
		modelValue: string
		label: string
		/** Tab bar below the panel (needs a fixed height): in reach of the thumb on a phone */
		bottom?: boolean
	}>();

	const emit = defineEmits<{ "update:modelValue": [id: string] }>();

	const uid = useId();
	const listEl = ref<HTMLElement | null>(null);
	const useFallback = import.meta.client && !("focusgroup" in HTMLElement.prototype);

	function tabId(id: string) {
		return `${uid}-tab-${id}`;
	}

	function select(id: string) {
		if (id !== props.modelValue) emit("update:modelValue", id);
	}

	// A tab that is cut off at the edge scrolls into view; the page itself stays where it is
	watch(() => props.modelValue, async () => {
		await nextTick();
		listEl.value?.querySelector("[aria-selected=true]")
			?.scrollIntoView({ block: "nearest", inline: "nearest", container: "nearest" } as ScrollIntoViewOptions);
	});

	function onFallbackKeydown(event: KeyboardEvent) {
		if (!useFallback || !listEl.value) return;
		const buttons = [...listEl.value.querySelectorAll<HTMLButtonElement>("[role=tab]")];
		const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
		if (index === -1) return;
		let next = -1;
		if (event.key === "ArrowRight") next = (index + 1) % buttons.length;
		else if (event.key === "ArrowLeft") next = (index - 1 + buttons.length) % buttons.length;
		else if (event.key === "Home") next = 0;
		else if (event.key === "End") next = buttons.length - 1;
		if (next === -1) return;
		event.preventDefault();
		buttons[next]?.focus();
	}
</script>

<style>
.ui-tabs__bar {
	display: flex;
	align-items: center;
	gap: var(--space-1);
	border-block-end: 0.1rem solid var(--ui-border-subtle);
}

.ui-tabs__list {
	position: relative;
	display: flex;
	flex: 1;
	min-inline-size: 0;
	gap: var(--space-1);
	overflow-x: auto;
	overflow-y: hidden;
	scrollbar-width: none;
}

.ui-tabs__bar-end {
	display: flex;
	flex-shrink: 0;
	gap: var(--space-1);
}

/* Icon stacked above the label: four tabs fit a narrow side panel without
   horizontal scrolling, and every tab keeps a ≥44px target. */
.ui-tabs__tab {
	--icon-size: 2rem;
	position: relative;
	display: inline-flex;
	flex: 1 1 0;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 0.2rem;
	min-inline-size: max-content;
	min-block-size: 4.4rem;
	padding: var(--space-2) var(--space-2);
	border: 0;
	border-radius: var(--radius-s) var(--radius-s) 0 0;
	background: transparent;
	color: var(--ui-text-muted);
	font: inherit;
	font-size: var(--fs-sm);
	font-weight: 600;
	cursor: pointer;
}

/* Selected: colour + an underline shape (not colour alone, WCAG 1.4.1) */
.ui-tabs__tab[aria-selected="true"] {
	color: var(--ui-text);
}

/* One underline per tab list that slides to the selected tab */
@supports (position-anchor: --x) {
	.ui-tabs__tab[aria-selected="true"] {
		anchor-name: var(--tabs-anchor);
	}

	.ui-tabs__list::before {
		content: "";
		position: absolute;
		position-anchor: var(--tabs-anchor);
		z-index: 1;
		inset-block-end: 0;
		inset-inline: calc(anchor(self-start) + var(--space-2)) calc(anchor(self-end) + var(--space-2));
		block-size: 0.3rem;
		border-radius: var(--radius-pill);
		background: var(--ui-accent);
		pointer-events: none;
	}

	@media (prefers-reduced-motion: no-preference) {
		.ui-tabs__list::before {
			transition: inset 0.2s ease;
		}
	}

	@media (forced-colors: active) {
		.ui-tabs__list::before {
			background: CanvasText;
		}
	}
}

@supports not (position-anchor: --x) {
	.ui-tabs__tab[aria-selected="true"]::after {
		content: "";
		position: absolute;
		inset-inline: var(--space-2);
		inset-block-end: 0;
		border-block-end: 0.3rem solid var(--ui-accent);
		border-radius: var(--radius-pill);
	}
}

.ui-tabs__badge {
	box-sizing: border-box;
	min-inline-size: 2.2rem;
	padding: 0.1rem 0.6rem;
	border-radius: var(--radius-pill);
	background: var(--ui-accent-soft);
	color: var(--ui-text);
	font-size: var(--fs-xs);
	font-variant-numeric: tabular-nums;
	line-height: 1.6;
	text-align: center;
}

.ui-tabs__tab:focus-visible {
	outline-offset: -0.3rem;
}

@media (hover: hover) {
	.ui-tabs__tab:hover {
		background: var(--ui-hover);
		color: var(--ui-text);
	}
}

.ui-tabs__panel {
	padding-block-start: var(--space-4);
}

.ui-tabs--bottom {
	display: flex;
	flex-direction: column;
}

.ui-tabs--bottom > .ui-tabs__bar {
	order: 1;
	flex: none;
	border-block: 0.1rem solid var(--ui-border-subtle);
	border-block-end: 0;
}

.ui-tabs--bottom > .ui-tabs__panel {
	flex: 1;
	min-block-size: 0;
	overflow-y: auto;
	overscroll-behavior: contain;
}

/* The content may fill the panel */
.ui-tabs--bottom > .ui-tabs__panel:not([hidden]) {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
}

.ui-tabs--bottom > .ui-tabs__bar .ui-tabs__tab {
	min-block-size: 5.2rem;
	border-radius: 0;
}
</style>
