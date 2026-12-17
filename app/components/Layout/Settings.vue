<template>
	<!-- Mobile: modal bottom sheet (no title row; the close button sits next to the tabs) -->
	<UiDialog
		v-if="isMobile"
		:open="open"
		:title="t('settings.title')"
		variant="sheet"
		bare
		@close="close(false)"
	>
		<SettingsContent>
			<template #bar-end>
				<UiIconButton icon="close" :label="t('common.close')" @click="close(false)" />
			</template>
		</SettingsContent>
	</UiDialog>

	<!-- Desktop/tablet: non-modal side panel, resizable up to the full window -->
	<aside
		v-else
		ref="panel"
		class="settings-panel"
		:class="{ 'is-open': open, 'is-full': isFull, 'is-resizing': resizing }"
		:style="panelStyle"
		:aria-label="t('settings.title')"
		:inert="!open"
		@keydown.esc.stop="close()"
	>
		<!-- Resize handle (ui-behaviors/drag): a real button; pointer drag, arrow keys/Home/End, double-click = full width -->
		<button
			ref="handle"
			type="button"
			class="settings-panel__resize"
			:aria-label="t('settings.panel.resize')"
			:title="t('settings.panel.resize')"
			@pointerdown="onPointerDown"
			@pointermove="onPointerMove"
			@lostpointercapture="onPointerEnd"
			@keydown="onHandleKeydown"
			@dblclick="toggleFull"
		/>
		<div class="settings-panel__body">
			<SettingsContent>
				<template #bar-end>
					<UiIconButton
						icon="fullscreen"
						:label="t('settings.panel.maximize')"
						:pressed="isFull"
						@click="toggleFull"
					/>
					<UiIconButton ref="closeButton" icon="close" :label="t('common.close')" @click="close()" />
				</template>
			</SettingsContent>
		</div>
		<p class="visually-hidden" aria-live="polite">
			{{ announcement }}
		</p>
	</aside>
</template>

<script lang="ts" setup>
	import { onClickOutside, useMediaQuery, useWindowSize } from "@vueuse/core";
	import { useStore } from "@/stores/store";
	import SettingsContent from "~/components/Layout/settings/SettingsContent.vue";

	const { t } = useI18n();
	const store = useStore();
	const isMobile = useMediaQuery("(max-width: 739px)");
	const open = computed(() => store.settings.open);
	const panel = ref<HTMLElement | null>(null);
	const handle = ref<HTMLButtonElement | null>(null);
	const closeButton = ref<{ $el: HTMLElement } | null>(null);
	const resizing = ref(false);

	function close(returnFocus = true) {
		store.setSettingsClosed();
		if (returnFocus) {
			nextTick(() => document.querySelector<HTMLElement>(".settingsButton")?.focus());
		}
	}

	// Move focus into the panel when it opens (the close button, like a drawer's autofocus)
	watch(open, (isOpen) => {
		if (isOpen && !isMobile.value) {
			nextTick(() => closeButton.value?.$el?.focus());
		}
	});

	onClickOutside(panel, (event) => {
		if (!open.value || isMobile.value || resizing.value) return;
		const target = event.target as HTMLElement | null;
		// Ignore the toggle button and anything rendered in the top layer (popovers, dialogs)
		if (target?.closest(".settingsButton, [popover], dialog")) return;
		close(false);
	});

	// ---------- Resizable width (per machine) ----------
	const WIDTH_KEY = "telecat-settings-width";
	const MIN_WIDTH = 320;
	const KEY_STEP = 48;

	const { width: viewportWidth } = useWindowSize();
	const width = ref<number | null>(null);
	const isFull = ref(false);
	const announcement = ref("");
	let announceTimer: ReturnType<typeof setTimeout> | null = null;
	let startX = 0;
	let startWidth = 0;

	try {
		const saved = JSON.parse(localStorage.getItem(WIDTH_KEY) ?? "null") as { width?: number, full?: boolean } | null;
		if (saved && typeof saved.width === "number") width.value = saved.width;
		isFull.value = !!saved?.full;
	} catch { /* default width */ }

	watch([width, isFull], () => {
		localStorage.setItem(WIDTH_KEY, JSON.stringify({ width: width.value, full: isFull.value }));
	});

	const panelStyle = computed(() => {
		if (isFull.value) return { inlineSize: "100vw" };
		if (width.value === null) return {};
		return { inlineSize: `${Math.min(width.value, viewportWidth.value)}px` };
	});

	function currentWidth() {
		return panel.value?.getBoundingClientRect().width ?? MIN_WIDTH;
	}

	function setWidth(px: number) {
		const max = viewportWidth.value;
		const next = Math.round(Math.min(Math.max(px, MIN_WIDTH), max));
		// Reaching the window edge switches to full width (stays full when the window grows)
		isFull.value = next >= max - 1;
		if (!isFull.value) width.value = next;
	}

	function announce() {
		const percent = Math.round((currentWidth() / viewportWidth.value) * 100);
		announcement.value = isFull.value ? t("settings.panel.full") : t("settings.panel.width", { percent });
		if (announceTimer) clearTimeout(announceTimer);
		announceTimer = setTimeout(() => {
			announcement.value = "";
		}, 1500);
	}

	function toggleFull() {
		if (isFull.value) {
			isFull.value = false;
			if (width.value === null || width.value >= viewportWidth.value - 1) width.value = 440;
		} else {
			isFull.value = true;
		}
		announce();
	}

	function onPointerDown(event: PointerEvent) {
		if (event.button !== 0 || !handle.value) return;
		// Stop the browser from starting a text selection; keep keyboard focus on the handle
		event.preventDefault();
		handle.value.focus();
		startX = event.clientX;
		startWidth = currentWidth();
		handle.value.setPointerCapture(event.pointerId);
	}

	function onPointerMove(event: PointerEvent) {
		if (!handle.value?.hasPointerCapture(event.pointerId)) return;
		// Small threshold so a click/double-click on the handle does not resize
		if (!resizing.value && Math.abs(event.clientX - startX) < 4) return;
		resizing.value = true;
		// The panel is anchored to the right edge: moving left makes it wider
		setWidth(startWidth + (startX - event.clientX));
	}

	function onPointerEnd() {
		if (resizing.value) announce();
		// Let the click-outside check of this pointerup see the resizing state first
		requestAnimationFrame(() => {
			resizing.value = false;
		});
	}

	function onHandleKeydown(event: KeyboardEvent) {
		const current = currentWidth();
		let next: number | null = null;
		if (event.key === "ArrowLeft") next = current + KEY_STEP;
		else if (event.key === "ArrowRight") next = current - KEY_STEP;
		else if (event.key === "Home") next = MIN_WIDTH;
		else if (event.key === "End") next = viewportWidth.value;
		if (next === null) return;
		event.preventDefault();
		setWidth(next);
		announce();
	}

	onBeforeUnmount(() => {
		if (announceTimer) clearTimeout(announceTimer);
	});
</script>

<style>
.settings-panel {
	position: fixed;
	inset-block: var(--navHeight) 0;
	inset-inline-end: 0;
	z-index: 98;
	display: flex;
	flex-direction: column;
	inline-size: clamp(34rem, 32vw, 46rem);
	min-inline-size: min(32rem, 100vw);
	max-inline-size: 100vw;
	box-sizing: border-box;
	border-inline-start: 0.1rem solid var(--ui-border-subtle);
	background: var(--ui-surface);
	color: var(--ui-text);
	box-shadow: var(--ui-shadow);
	font-family: var(--ui-font);
	font-size: var(--fs-md);
	translate: 100% 0;
	visibility: hidden;
}

.settings-panel.is-open {
	translate: 0 0;
	visibility: visible;
}

.settings-panel.is-full {
	border-inline-start: 0;
	box-shadow: none;
}

@media (prefers-reduced-motion: no-preference) {
	.settings-panel {
		transition: translate 0.25s ease, visibility 0s linear 0.25s;
	}

	.settings-panel.is-open {
		transition: translate 0.25s ease, visibility 0s;
	}
}

/* No text selection anywhere while dragging the edge */
.settings-panel.is-resizing,
.settings-panel.is-resizing * {
	-webkit-user-select: none;
	user-select: none;
}

.settings-panel__resize {
	position: absolute;
	inset-block: 0;
	inset-inline-start: -0.6rem;
	z-index: 2;
	inline-size: 1.2rem;
	padding: 0;
	border: 0;
	background: transparent;
	cursor: col-resize;
	touch-action: none;
	-webkit-user-select: none;
	user-select: none;
}

.settings-panel.is-full .settings-panel__resize {
	inset-inline-start: 0;
}

/* Visible grip: a line on the edge that lights up on hover, focus and while dragging */
.settings-panel__resize::before {
	content: "";
	position: absolute;
	inset-block: 0;
	inset-inline-start: 50%;
	inline-size: 0.2rem;
	translate: -50% 0;
	background: transparent;
}

.settings-panel__resize::after {
	content: "";
	position: absolute;
	inset-block-start: 50%;
	inset-inline-start: 50%;
	inline-size: 0.4rem;
	block-size: 4rem;
	translate: -50% -50%;
	border-radius: var(--radius-pill);
	background: var(--ui-border);
}

.settings-panel__resize:focus-visible {
	outline-offset: -0.2rem;
}

.settings-panel__resize:focus-visible::before,
.settings-panel.is-resizing .settings-panel__resize::before {
	background: var(--ui-accent);
}

@media (hover: hover) {
	.settings-panel__resize:hover::before {
		background: var(--ui-accent);
	}
}

.settings-panel__body {
	flex: 1;
	overflow-y: auto;
	overscroll-behavior: contain;
	padding: 0 var(--space-5) var(--space-6);
	scrollbar-width: thin;
}

/* Main tab bar (incl. full-width + close buttons) stays visible while the content scrolls */
.settings-content > .ui-tabs > .ui-tabs__bar {
	position: sticky;
	inset-block-start: 0;
	z-index: 1;
	padding-block-start: var(--space-2);
	background: var(--ui-tabs-bg, var(--ui-surface));
}

.ui-dialog__body .settings-content > .ui-tabs > .ui-tabs__bar {
	inset-block-start: calc(-1 * var(--space-5));
}
</style>
