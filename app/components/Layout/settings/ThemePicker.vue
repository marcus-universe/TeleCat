<template>
	<fieldset class="ui-fieldset settings-span theme-picker">
		<legend>{{ t("theme.title") }}</legend>

		<!-- Native radios in a horizontal scroller: arrow keys select, Tab leaves; edge fades hint at more themes -->
		<div
			:id="scrollerId"
			ref="scroller"
			class="theme-scroller"
			:class="{ 'is-expanded': expanded, 'is-dragging': dragging }"
			@pointerdown="onPointerDown"
			@pointermove="onPointerMove"
			@pointerup="onPointerEnd"
			@pointercancel="onPointerEnd"
			@click.capture="onClickCapture"
		>
			<label
				v-for="theme in themes"
				:key="theme.id"
				class="theme-card"
				:data-theme-id="theme.id"
			>
				<input
					type="radio"
					class="theme-card__input"
					:name="groupName"
					:value="theme.id"
					:checked="theme.id === activeId"
					@change="choose(theme.id)"
				>
				<span
					class="theme-card__preview"
					aria-hidden="true"
					:style="{ background: theme.prompter.background, color: theme.prompter.text }"
				>
					<span class="theme-card__ui" :style="{ background: theme.ui.surfaceRaised, borderColor: theme.ui.borderSubtle }">
						<span :style="{ background: theme.ui.accent }" />
						<span :style="{ background: theme.ui.text }" />
						<span :style="{ background: theme.ui.textMuted }" />
					</span>
					<span class="theme-card__sample">
						Aa <mark :style="{ background: theme.prompter.highlight, color: theme.prompter.text }">Tc</mark>
						<span class="theme-card__arrow" :style="{ borderBlockStartColor: theme.prompter.accent }" />
					</span>
				</span>
				<span class="theme-card__label">
					<span class="theme-card__name">{{ themeName(theme) }}</span>
					<span v-if="hint(theme)" class="theme-card__hint">{{ hint(theme) }}</span>
				</span>
			</label>
		</div>

		<div class="theme-actions">
			<button
				type="button"
				class="ui-btn ui-btn--small theme-actions__expand"
				:aria-expanded="expanded"
				:aria-controls="scrollerId"
				@click="expanded = !expanded"
			>
				<DesignIcons icon="chevron" />{{ expanded ? t("theme.showLess") : t("theme.showMore") }}
			</button>
			<UiInfo v-if="projectOpen" :label="t('theme.title')" :text="t('theme.projectInfo')" />
			<span v-if="isModified" class="ui-badge ui-badge--accent">{{ t("theme.modified") }}</span>
			<button type="button" class="ui-btn ui-btn--small" @click="openSave('new')">
				<DesignIcons icon="plus" />{{ t("theme.saveNew") }}
			</button>
			<button v-if="activeTheme.custom && isModified" type="button" class="ui-btn ui-btn--small" @click="openSave('update')">
				{{ t("theme.update") }}
			</button>
			<button v-if="activeTheme.custom" type="button" class="ui-btn ui-btn--small ui-btn--danger" @click="showDelete = true">
				<DesignIcons icon="trash" />{{ t("theme.delete") }}
			</button>
		</div>
		<p class="visually-hidden" aria-live="polite">
			{{ announcement }}
		</p>

		<SaveThemeDialog
			:open="saveMode !== null"
			:mode="saveMode ?? 'new'"
			:theme-name="themeName(activeTheme)"
			:typography="saveMode === 'update' && !!activeTheme.typography"
			@save="onSave"
			@cancel="saveMode = null"
		/>
		<ConfirmDialog
			:show="showDelete"
			:title="t('theme.delete')"
			:message="t('theme.deleteMessage', { name: themeName(activeTheme) })"
			:confirm-text="t('theme.delete')"
			destructive
			@confirm="onDelete"
			@cancel="showDelete = false"
		/>
	</fieldset>
</template>

<script lang="ts" setup>
	import type { TelecatTheme } from "~/composables/useThemes";
	import { useEventListener, useLocalStorage, useResizeObserver } from "@vueuse/core";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import { DEFAULT_THEME_ID, useThemes } from "~/composables/useThemes";
	import SaveThemeDialog from "./SaveThemeDialog.vue";

	const { t } = useI18n();
	const {
		themes,
		activeTheme,
		activeId,
		isModified,
		projectOpen,
		themeName,
		selectTheme,
		saveAsNew,
		updateActive,
		deleteTheme
	} = useThemes();

	const groupName = useId();
	const scrollerId = useId();
	const scroller = ref<HTMLElement | null>(null);
	/** Three rows instead of one, remembered per machine */
	const expanded = useLocalStorage("telecat-theme-picker-expanded", false);
	const saveMode = ref<"new" | "update" | null>(null);
	const showDelete = ref(false);
	const announcement = ref("");

	function hint(theme: TelecatTheme) {
		if (theme.id === DEFAULT_THEME_ID) return t("theme.default");
		if (theme.custom) return theme.typography ? t("theme.customWithText") : t("theme.custom");
		return theme.light ? t("theme.lightHint") : "";
	}

	function choose(id: string) {
		selectTheme(id);
	}

	function openSave(mode: "new" | "update") {
		saveMode.value = mode;
	}

	function onSave(name: string, includeTypography: boolean) {
		if (saveMode.value === "update") {
			updateActive(includeTypography);
			announcement.value = t("theme.updated", { name: themeName(activeTheme.value) });
		} else {
			const theme = saveAsNew(name, includeTypography);
			announcement.value = t("theme.saved", { name: theme.name });
		}
		saveMode.value = null;
	}

	function onDelete() {
		const name = themeName(activeTheme.value);
		deleteTheme(activeTheme.value.id);
		showDelete.value = false;
		announcement.value = t("theme.deleted", { name });
	}

	/** Keep the selected card visible inside the scroller (without scrolling the panel) */
	function revealActive(smooth: boolean) {
		const el = scroller.value;
		const card = el?.querySelector<HTMLElement>(`[data-theme-id="${CSS.escape(activeId.value)}"]`);
		if (!el || !card) return;
		const left = card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2;
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		el.scrollTo({ left, behavior: smooth && !reduce ? "smooth" : "instant" });
	}

	/* Vertical mouse wheel scrolls the row sideways; at either end the panel scrolls on as usual */
	useEventListener(scroller, "wheel", (event: WheelEvent) => {
		const el = scroller.value;
		if (!el || event.ctrlKey || event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
		const delta = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? el.clientWidth : 1);
		const max = el.scrollWidth - el.clientWidth;
		if ((delta < 0 && el.scrollLeft <= 0) || (delta > 0 && el.scrollLeft >= max - 1)) return;
		event.preventDefault();
		el.scrollBy({ left: delta, behavior: "instant" });
	}, { passive: false });

	/* Mouse drag-to-scroll (touch and pen pan natively). A 4px threshold keeps plain clicks selecting a theme. */
	const DRAG_THRESHOLD = 4;
	const dragging = ref(false);
	let drag: { id: number, x: number, left: number } | null = null;
	let suppressClick = false;

	function onPointerDown(event: PointerEvent) {
		if (event.pointerType !== "mouse" || event.button !== 0) return;
		drag = { id: event.pointerId, x: event.clientX, left: scroller.value?.scrollLeft ?? 0 };
	}

	function onPointerMove(event: PointerEvent) {
		const el = scroller.value;
		if (!drag || !el || event.pointerId !== drag.id) return;
		const dx = event.clientX - drag.x;
		if (!dragging.value) {
			if (Math.abs(dx) < DRAG_THRESHOLD) return;
			dragging.value = true;
			el.setPointerCapture(event.pointerId);
		}
		el.scrollLeft = drag.left - dx;
	}

	function onPointerEnd(event: PointerEvent) {
		if (!drag || event.pointerId !== drag.id) return;
		if (dragging.value) {
			suppressClick = true;
			dragging.value = false;
			// The click (if any) fires right after pointerup; drop the flag afterwards either way
			setTimeout(() => {
				suppressClick = false;
			}, 0);
		}
		drag = null;
	}

	/** A drag must not also pick the card it ended on */
	function onClickCapture(event: MouseEvent) {
		if (!suppressClick) return;
		suppressClick = false;
		event.preventDefault();
		event.stopPropagation();
	}

	onMounted(() => nextTick(() => revealActive(false)));
	// Hidden tab panel / resized settings panel: bring the selected card back into view if needed
	useResizeObserver(scroller, (entries) => {
		const el = scroller.value;
		if (!el || (entries[0]?.contentRect.width ?? 0) === 0) return;
		const card = el.querySelector<HTMLElement>(".theme-card:has(:checked)");
		if (!card) return;
		const box = el.getBoundingClientRect();
		const rect = card.getBoundingClientRect();
		if (rect.left < box.left || rect.right > box.right) revealActive(false);
	});
	watch(activeId, () => nextTick(() => revealActive(true)));
	watch(expanded, () => nextTick(() => revealActive(false)));
	watch(() => themes.value.length, () => nextTick(() => revealActive(true)));
</script>

<style>
@property --fade-start {
	syntax: "<length>";
	inherits: false;
	initial-value: 0px;
}

@property --fade-end {
	syntax: "<length>";
	inherits: false;
	initial-value: 0px;
}

.theme-scroller {
	--fade-size: 3.2rem;
	position: relative;
	display: flex;
	gap: var(--space-2);
	overflow-x: auto;
	overscroll-behavior-x: contain;
	scroll-snap-type: x proximity;
	scroll-padding-inline: var(--fade-size);
	padding-block: var(--space-1) var(--space-2);
	padding-inline: 0.3rem;
	scrollbar-width: thin;
	scrollbar-color: var(--ui-border) transparent;
	user-select: none;
}

@media (pointer: fine) {
	.theme-scroller {
		cursor: grab;
	}
}

/* Expanded: three rows that still scroll sideways */
.theme-scroller.is-expanded {
	display: grid;
	grid-template-rows: repeat(3, auto);
	grid-auto-flow: column;
	grid-auto-columns: 13.2rem;
}

/* While dragging, snapping would fight the pointer */
.theme-scroller.is-dragging {
	scroll-snap-type: none;
	cursor: grabbing;
}

.theme-scroller.is-dragging .theme-card {
	cursor: grabbing;
}

/* Fade the cards at the edges where more themes are (ui-atoms/scrollability-affordance-hints) */
@supports (animation-timeline: scroll()) {
	.theme-scroller {
		mask:
			linear-gradient(black, black) no-clip subtract,
			linear-gradient(to right, black, transparent) 0 0 / var(--fade-start) 100% no-repeat no-clip,
			linear-gradient(to right, transparent, black) 100% 0 / var(--fade-end) 100% no-repeat no-clip;
		animation: theme-fade-start linear both, theme-fade-end linear both;
		animation-timeline: scroll(self inline);
		animation-range: 0 var(--fade-size), calc(100% - var(--fade-size)) 100%;
	}
}

@keyframes theme-fade-start {
	to {
		--fade-start: var(--fade-size);
	}
}

@keyframes theme-fade-end {
	from {
		--fade-end: var(--fade-size);
	}
}

.theme-card {
	position: relative;
	flex: 0 0 13.2rem;
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	padding: var(--space-2);
	border: 0.2rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
	background: var(--ui-surface-raised);
	scroll-snap-align: start;
	cursor: pointer;
}

/* Selected: accent border + check mark shape, not colour alone */
.theme-card:has(:checked) {
	border-color: var(--ui-accent);
}

.theme-card:has(:checked)::after {
	content: "✓";
	position: absolute;
	inset-block-end: var(--space-2);
	inset-inline-end: var(--space-2);
	color: var(--ui-accent);
	font-weight: 800;
}

.theme-card:has(:focus-visible) {
	outline: 0.3rem solid var(--ui-focus);
	outline-offset: 0.2rem;
}

.theme-card__input {
	position: absolute;
	opacity: 0;
	pointer-events: none;
}

.theme-card__preview {
	display: flex;
	flex-direction: column;
	gap: var(--space-1);
	padding: var(--space-1);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-s);
	font-family: var(--mainFont, var(--ui-font));
	forced-color-adjust: none;
}

.theme-card__ui {
	display: flex;
	gap: 0.3rem;
	padding: 0.3rem;
	border: 0.1rem solid;
	border-radius: 0.4rem;
}

.theme-card__ui span {
	block-size: 0.6rem;
	border-radius: var(--radius-pill);
}

.theme-card__ui span:nth-child(1) {
	inline-size: 1.4rem;
}

.theme-card__ui span:nth-child(2) {
	inline-size: 2.4rem;
}

.theme-card__ui span:nth-child(3) {
	inline-size: 1.6rem;
}

.theme-card__sample {
	display: flex;
	align-items: center;
	gap: var(--space-1);
	font-size: var(--fs-lg);
	font-weight: 700;
	line-height: 1.2;
}

.theme-card__sample mark {
	padding: 0 0.3rem;
	border-radius: 0.3rem;
	font-size: var(--fs-sm);
}

/* The prompter's direction arrow in the theme's accent colour */
.theme-card__arrow {
	margin-inline-start: auto;
	border-inline: 0.5rem solid transparent;
	border-block-start: 0.7rem solid;
}

.theme-card__label {
	display: flex;
	flex-direction: column;
	padding-inline-end: var(--space-4);
	font-size: var(--fs-sm);
	font-weight: 600;
	line-height: 1.3;
}

.theme-card__hint {
	color: var(--ui-text-muted);
	font-size: var(--fs-xs);
	font-weight: 400;
}

@media (hover: hover) {
	.theme-card:hover {
		background: var(--ui-hover);
	}
}

.theme-actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-2);
}

.theme-actions__expand .tc-icon {
	transition: rotate 0.15s;
}

.theme-actions__expand[aria-expanded="true"] .tc-icon {
	rotate: 180deg;
}

@media (prefers-reduced-motion: reduce) {
	.theme-actions__expand .tc-icon {
		transition: none;
	}
}
</style>
