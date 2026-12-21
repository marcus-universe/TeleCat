<template>
	<div class="remote-play">
		<button
			ref="pad"
			type="button"
			class="remote-pad"
			:class="{ 'is-playing': playing, 'is-held': held, [`shows-${hud ?? 'state'}`]: true }"
			:aria-disabled="noSelection"
			:aria-describedby="hintId"
			:aria-label="playing ? t('control.stop') : t('control.play')"
			@pointerdown="onDown"
			@pointermove="onMove"
			@pointerup="onUp"
			@pointercancel="onCancel"
			@click="onClick"
			@keydown="onKeydown"
			@contextmenu.prevent
		>
			<span class="remote-pad__layer remote-pad__state">
				<DesignIcons :icon="playing ? 'stop' : 'play'" />
				<span class="remote-pad__label">{{ playing ? t("control.stop") : t("control.play") }}</span>
				<span class="remote-pad__facts">
					<span><DesignIcons icon="speed" />{{ formatSpeed(speed) }}</span>
					<span><DesignIcons :icon="directionIcon" />{{ directionText }}</span>
					<span v-if="pageNav.current"><DesignIcons icon="pages" /><span class="remote-pad__page-name">{{ pageNav.current.name }}</span></span>
				</span>
			</span>

			<span class="remote-pad__layer remote-pad__speed">
				<DesignIcons icon="speed" />
				<span class="remote-pad__value">{{ Math.round(baseSpeed) }}</span>
				<span class="remote-pad__gauge" :style="{ '--share': baseSpeed / SPEED_MAX }" />
			</span>

			<span class="remote-pad__layer remote-pad__turn">
				<DesignIcons :icon="directionIcon" />
				<span class="remote-pad__label">{{ directionText }}</span>
			</span>

			<span class="remote-pad__layer remote-pad__pages" :class="{ 'is-sliding': !held }" :style="{ '--offset': `${offset}px` }">
				<span v-for="(page, index) in [pageNav.previous, pageNav.current, pageNav.next]" :key="page?.id ?? `edge-${index}`" class="remote-pad__page" :style="{ '--place': index - 1 }">
					<template v-if="page">
						<small>{{ pageNav.index + index }} / {{ pageNav.count }}</small>
						<strong>{{ page.name }}</strong>
					</template>
				</span>
			</span>
		</button>
		<p :id="hintId" class="remote-pad__hint">
			{{ t("remote.gestures") }}
		</p>
		<p class="visually-hidden" aria-live="polite">
			{{ announcement }}
		</p>

		<details class="remote-more" :open="moreOpen" @toggle="moreOpen = ($event.target as HTMLDetailsElement).open">
			<summary>
				<DesignIcons icon="tune" />
				<span class="remote-more__label">{{ t("remote.more") }}</span>
				<DesignIcons icon="chevron" customclass="remote-more__chevron" />
			</summary>
			<div class="remote-controls">
				<div class="remote-row" role="group" :aria-label="t('settings.speed')">
					<button type="button" class="remote-btn" :aria-disabled="noSelection" :aria-label="t('remote.slower')" :title="t('remote.slower')" @click="setSpeed(baseSpeed - SPEED_STEP)">
						<DesignIcons icon="minus" />
					</button>
					<output class="remote-speed" :aria-label="t('settings.speed')">
						<DesignIcons icon="speed" />{{ formatSpeed(speed) }}
					</output>
					<button type="button" class="remote-btn" :aria-disabled="noSelection" :aria-label="t('remote.faster')" :title="t('remote.faster')" @click="setSpeed(baseSpeed + SPEED_STEP)">
						<DesignIcons icon="plus" />
					</button>
				</div>
				<div class="remote-row" role="group" :aria-label="t('nav.playback')">
					<button
						v-for="{ name, icon, label, run } in position"
						:key="name"
						type="button"
						class="remote-btn"
						:class="`remote-btn--${name}`"
						:aria-disabled="noSelection"
						:aria-label="label"
						:title="label"
						@click="run"
					>
						<DesignIcons :icon="icon" />
					</button>
				</div>
				<div class="remote-row" role="group" :aria-label="t('pages.title')">
					<button type="button" class="remote-btn" :aria-disabled="!pageNav.previous" @click="turnPage(-1)">
						<DesignIcons icon="chevron" customclass="is-prev" />{{ t("remote.prevPage") }}
					</button>
					<button type="button" class="remote-btn" :aria-disabled="!pageNav.next" @click="turnPage(1)">
						{{ t("remote.nextPage") }}<DesignIcons icon="chevron" customclass="is-next" />
					</button>
				</div>
			</div>
		</details>
	</div>
</template>

<script lang="ts" setup>
	import { useRemoteTargets } from "~/composables/project/useRemoteTargets";
	import { SPEED_STEP } from "~/composables/project/useScrollCommand";
	import { SPEED_MAX } from "~/stores/store";

	/**
	 * A trackpad to operate without looking: tap = play/stop, double tap = direction,
	 * up and down = speed, sideways = page. What changes is shown large in the middle
	 * meanwhile. Everything also works with the buttons below and the keyboard.
	 */
	const { t } = useI18n();
	const { noSelection, playing, direction, speed, baseSpeed, formatSpeed, pageNav, togglePlay, toggleDirection, setSpeed, stepPage, sendScroll } = useRemoteTargets();
	const moreOpen = useLocalStorage("telecat-remote-more", false);
	const hintId = useId();

	/** Movement before it counts as a slide (px) */
	const SLOP = 12;
	/** A quick second tap often slips a little */
	const SECOND_TAP_SLOP = 28;
	/** Way for one step of speed (px) */
	const PX_PER_SPEED = 4;
	/** A single tap waits this long for a second finger down */
	const DOUBLE_TAP_MS = 300;
	const LONG_PRESS_MS = 600;
	const HUD_MS = 900;

	const directionIcon = computed(() => (direction.value ? "scrolldown" : "scrollup"));
	const directionText = computed(() => (direction.value ? t("remote.forwards") : t("remote.backwards")));

	function scroll(command: "jumpStart" | "jumpEnd" | "scrollUp" | "scrollDown") {
		if (!noSelection.value) sendScroll(command);
	}

	const position = computed(() => [
		{ name: "jumpStart", icon: "jumpstart", label: t("remote.jumpStart"), run: () => scroll("jumpStart") },
		{ name: "scrollUp", icon: "scrollup", label: t("remote.scrollUp"), run: () => scroll("scrollUp") },
		{ name: "toggleDirection", icon: "direction", label: t("remote.direction"), run: turn },
		{ name: "scrollDown", icon: "scrolldown", label: t("remote.scrollDown"), run: () => scroll("scrollDown") },
		{ name: "jumpEnd", icon: "jumpend", label: t("remote.jumpEnd"), run: () => scroll("jumpEnd") }
	]);

	// ---------- what the middle shows ----------

	const hud = ref<"speed" | "page" | "turn" | null>(null);
	const announcement = ref("");
	const { start: hideLater, stop: keepShowing } = useTimeoutFn(() => {
		hud.value = null;
	}, HUD_MS, { immediate: false });

	function show(what: "speed" | "page" | "turn", text = "") {
		hud.value = what;
		if (text) announcement.value = text;
		hideLater();
	}

	/** Different patterns can be told apart without looking (not on iPhones) */
	function buzz(...pattern: number[]) {
		navigator.vibrate?.(pattern);
	}

	// ---------- actions ----------

	function tap() {
		if (noSelection.value) return;
		togglePlay();
		if (playing.value) buzz(30);
		else buzz(30, 60, 30);
	}

	function turn() {
		if (noSelection.value) return;
		toggleDirection();
		buzz(15, 40, 15, 40, 15);
		show("turn", directionText.value);
	}

	function turnPage(delta: 1 | -1) {
		const page = delta > 0 ? pageNav.value.next : pageNav.value.previous;
		if (!page) return;
		stepPage(delta);
		buzz(20);
		show("page", page.name);
	}

	// ---------- gestures ----------

	const pad = ref<HTMLElement | null>(null);
	const held = ref(false);
	/** Where the page names are while they follow the finger (px) */
	const offset = ref(0);
	let gesture: { id: number, x: number, y: number, at: number, speed: number, slide: "speed" | "page" | null, isSecond: boolean } | null = null;
	/** Runs out when no second tap follows */
	const { start: waitForSecondTap, stop: dropFirstTap, isPending: tappedOnce } = useTimeoutFn(tap, DOUBLE_TAP_MS, { immediate: false });
	/** The click after a pointer gesture is not another tap */
	let handledAt = 0;

	function onDown(event: PointerEvent) {
		if (event.button !== 0 || gesture || noSelection.value) return;
		pad.value?.setPointerCapture(event.pointerId);
		gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, speed: baseSpeed.value, slide: null, isSecond: tappedOnce.value };
		// Decided when the finger goes down: however long it stays, the first tap must not stop playback
		dropFirstTap();
		held.value = true;
	}

	function onMove(event: PointerEvent) {
		if (gesture?.id !== event.pointerId) return;
		const dx = event.clientX - gesture.x;
		const dy = event.clientY - gesture.y;
		if (!gesture.slide) {
			if (Math.hypot(dx, dy) < (gesture.isSecond ? SECOND_TAP_SLOP : SLOP)) return;
			// A tap and then a slide: both count
			if (gesture.isSecond) tap();
			gesture.slide = Math.abs(dx) > Math.abs(dy) ? "page" : "speed";
			// Count from here, so nothing jumps
			Object.assign(gesture, { x: event.clientX, y: event.clientY, at: event.timeStamp });
			show(gesture.slide);
			keepShowing();
			buzz(8);
			return;
		}
		if (gesture.slide === "speed") {
			setSpeed(gesture.speed - dy / PX_PER_SPEED);
			return;
		}
		// Without another page on that side it only gives way a little
		offset.value = (dx < 0 ? pageNav.value.next : pageNav.value.previous) ? dx : dx / 5;
	}

	function finish() {
		gesture = null;
		held.value = false;
	}

	function onUp(event: PointerEvent) {
		if (gesture?.id !== event.pointerId) return;
		const { x, at, slide, isSecond } = gesture;
		finish();
		handledAt = Date.now();
		if (!slide) {
			if (isSecond) turn();
			else if (event.timeStamp - at <= LONG_PRESS_MS) waitForSecondTap();
		} else if (slide === "speed") {
			show("speed", `${t("settings.speed")}: ${Math.round(baseSpeed.value)}`);
		} else {
			const dx = event.clientX - x;
			const width = pad.value?.clientWidth ?? 300;
			const isFlick = Math.abs(dx) / Math.max(1, event.timeStamp - at) > 0.4;
			const delta = dx < 0 ? 1 : -1;
			if (Math.abs(dx) > (isFlick ? 24 : width * 0.25) && (delta > 0 ? pageNav.value.next : pageNav.value.previous)) {
				turnPage(delta);
				// The names moved up by one: start where the finger left them and slide the rest
				held.value = true;
				offset.value = dx + delta * width;
				requestAnimationFrame(() => requestAnimationFrame(() => {
					held.value = !!gesture;
					offset.value = 0;
				}));
				return;
			}
			show("page");
			offset.value = 0;
		}
	}

	function onCancel(event: PointerEvent) {
		if (gesture?.id !== event.pointerId) return;
		finish();
		offset.value = 0;
		hideLater();
	}

	/** Keyboard and screen readers; fingers and mice are done in onUp */
	function onClick() {
		if (Date.now() - handledAt > 500) tap();
	}

	function onKeydown(event: KeyboardEvent) {
		const speedStep = { ArrowUp: 1, ArrowDown: -1 }[event.key];
		const pageStep = { ArrowRight: 1, ArrowLeft: -1 }[event.key] as 1 | -1 | undefined;
		if (!speedStep && !pageStep) return;
		event.preventDefault();
		if (noSelection.value) return;
		if (pageStep) {
			turnPage(pageStep);
		} else {
			setSpeed(baseSpeed.value + speedStep! * SPEED_STEP);
			show("speed", `${t("settings.speed")}: ${Math.round(baseSpeed.value)}`);
		}
	}
</script>

<style>
.remote-play {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	min-inline-size: 0;
}

.remote-pad {
	position: relative;
	display: grid;
	flex: 1;
	min-block-size: 14rem;
	padding: 0;
	overflow: hidden;
	border: 0.2rem solid var(--ui-accent);
	border-radius: var(--radius-l);
	background: var(--ui-accent);
	color: var(--ui-accent-text);
	font: inherit;
	font-size: var(--fs-xl);
	font-weight: 700;
	cursor: pointer;
	touch-action: none;
	-webkit-user-select: none;
	user-select: none;
	-webkit-touch-callout: none;
	-webkit-tap-highlight-color: transparent;
}

/* Not only another colour: icon and text change too */
.remote-pad.is-playing {
	background: var(--ui-surface);
	color: var(--ui-text);
}

/* All layers lie on top of each other, one is visible */
.remote-pad__layer {
	grid-area: 1 / 1;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: var(--space-2);
	min-inline-size: 0;
	padding: var(--space-3);
	opacity: 0;
	scale: 0.85;
	pointer-events: none;
}

.remote-pad.shows-state .remote-pad__state,
.remote-pad.shows-speed .remote-pad__speed,
.remote-pad.shows-turn .remote-pad__turn,
.remote-pad.shows-page .remote-pad__pages {
	opacity: 1;
	scale: 1;
}

.remote-pad .tc-icon {
	--icon-size: min(9.6rem, 12vh);
}

.remote-pad__facts {
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: var(--space-1) var(--space-4);
	max-inline-size: 100%;
	font-size: var(--fs-md);
	font-variant-numeric: tabular-nums;
	font-weight: 600;
}

.remote-pad__facts > span {
	display: inline-flex;
	align-items: center;
	gap: var(--space-1);
	min-inline-size: 0;
}

.remote-pad__facts .tc-icon {
	--icon-size: 1.8rem;
	flex: none;
}

.remote-pad__page-name {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.remote-pad__speed > .tc-icon {
	--icon-size: 3.2rem;
}

.remote-pad__value {
	font-size: clamp(7.2rem, 28vmin, 16rem);
	font-variant-numeric: tabular-nums;
	line-height: 1;
}

.remote-pad__gauge {
	position: absolute;
	inset-block: var(--space-4);
	inset-inline-end: var(--space-3);
	inline-size: 0.8rem;
	overflow: hidden;
	border-radius: var(--radius-pill);
	background: color-mix(in srgb, currentColor 25%, transparent);
}

.remote-pad__gauge::after {
	content: "";
	position: absolute;
	inset: 0;
	border-radius: inherit;
	background: currentColor;
	scale: 1 var(--share);
	transform-origin: bottom;
}

.remote-pad__pages {
	position: relative;
}

.remote-pad__page {
	position: absolute;
	inset: 0;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: var(--space-2);
	padding: var(--space-4);
	translate: calc(var(--place) * 100% + var(--offset));
}

.remote-pad__page small {
	font-size: var(--fs-md);
	font-variant-numeric: tabular-nums;
}

.remote-pad__page strong {
	max-inline-size: 100%;
	font-size: clamp(2.8rem, 9vmin, 5.6rem);
	line-height: 1.15;
	overflow-wrap: anywhere;
}

.remote-pad__hint {
	margin: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
	text-align: center;
	text-wrap: balance;
}

.remote-more {
	flex: none;
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-l);
	background: var(--ui-surface);
}

.remote-more summary {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	min-block-size: 4.8rem;
	padding-inline: var(--space-3);
	border-radius: inherit;
	font-weight: 600;
	list-style: none;
	cursor: pointer;
	touch-action: manipulation;
}

.remote-more summary::-webkit-details-marker {
	display: none;
}

.remote-more summary .tc-icon {
	--icon-size: 2rem;
	flex: none;
	color: var(--ui-text-muted);
}

.remote-more__label {
	flex: 1;
	min-inline-size: 0;
}

/* Closed it points up, where the controls will appear */
.remote-more:not([open]) .remote-more__chevron {
	rotate: 180deg;
}

.remote-controls {
	display: grid;
	gap: var(--space-2);
	padding: 0 var(--space-2) var(--space-2);
}

.remote-row {
	display: grid;
	grid-auto-columns: minmax(0, 1fr);
	grid-auto-flow: column;
	gap: var(--space-2);
}

.remote-speed {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: var(--space-1);
	font-size: var(--fs-xl);
	font-variant-numeric: tabular-nums;
	font-weight: 600;
}

.remote-speed .tc-icon {
	--icon-size: 2rem;
	color: var(--ui-text-muted);
}

.remote-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: var(--space-1);
	box-sizing: border-box;
	min-inline-size: 0;
	min-block-size: 5.2rem;
	padding: var(--space-1);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-m);
	background: var(--ui-surface);
	color: var(--ui-text);
	font: inherit;
	font-size: var(--fs-sm);
	font-weight: 600;
	cursor: pointer;
	touch-action: manipulation;
}

.remote-btn .tc-icon {
	--icon-size: 2.4rem;
	flex: none;
}

.remote-btn .is-prev {
	rotate: 90deg;
}

.remote-btn .is-next {
	rotate: -90deg;
}

.remote-pad:focus-visible,
.remote-btn:focus-visible {
	outline: 0.3rem solid var(--ui-focus);
	outline-offset: 0.2rem;
}

.remote-pad[aria-disabled="true"],
.remote-btn[aria-disabled="true"] {
	opacity: 0.4;
	cursor: not-allowed;
}

.remote-pad.is-held:not([aria-disabled="true"]),
.remote-btn:not([aria-disabled="true"]):active {
	scale: 0.98;
}

@media (hover: hover) {
	.remote-btn:not([aria-disabled="true"]):hover {
		background: var(--ui-hover);
	}
}

@media (prefers-reduced-motion: no-preference) {
	.remote-pad,
	.remote-btn {
		transition: scale 0.08s ease;
	}

	.remote-pad__layer {
		transition: opacity 0.18s ease, scale 0.22s ease;
	}

	.remote-pad__pages.is-sliding .remote-pad__page {
		transition: translate 0.25s ease-out;
	}
}

/* Phone held sideways: next to each other instead of below */
@media (orientation: landscape) and (max-height: 520px) {
	.remote-play {
		flex-direction: row;
	}

	.remote-pad {
		min-block-size: 10rem;
	}

	.remote-pad .remote-pad__state > .tc-icon {
		--icon-size: 4.8rem;
	}

	.remote-pad__hint {
		display: none;
	}

	.remote-more {
		align-self: end;
	}

	.remote-more[open] {
		flex: 1;
	}

	.remote-more .remote-btn {
		min-block-size: 4.4rem;
	}
}
</style>
