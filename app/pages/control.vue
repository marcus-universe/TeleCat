<template>
	<div class="control-page remote">
		<header class="remote-header">
			<UiIconButton icon="back" size="lg" :label="t('remote.back')" @click="goBack" />
			<div class="remote-header__text">
				<h1>{{ t("control.title") }}</h1>
				<p class="remote-header__status" role="status">
					<span class="remote-dot" :class="{ 'is-on': network.connected }" aria-hidden="true" />
					{{ network.connected ? t("remote.connected", { n: outputs.length }) : t("remote.disconnected") }}
				</p>
			</div>
			<UiIconButton icon="refresh-rounded" size="lg" :label="t('control.refresh')" @click="refreshClients" />
		</header>

		<p v-if="outputs.length === 0" class="control-empty remote-empty">
			{{ t("remote.noTargets") }}
		</p>
		<!-- What the remote acts on; the row scrolls sideways -->
		<ul v-else class="remote-badges" :aria-label="t('remote.active')">
			<li v-if="outputs.length > 1">
				<button type="button" class="remote-badge" :aria-pressed="allSelected" @click="toggleAll(!allSelected)">
					{{ t("remote.all") }}
				</button>
			</li>
			<li v-for="output in outputs" :key="output.id">
				<button type="button" class="remote-badge" :aria-pressed="selected.has(output.id)" @click="toggle(output.id, !selected.has(output.id))">
					<DesignIcons :icon="output.isProjector ? 'monitor' : output.role === 'client' ? 'preview' : 'edit'" />
					{{ output.name }}
					<span class="remote-dot" :class="{ 'is-on': output.playing }" aria-hidden="true" />
					<span class="visually-hidden">{{ output.playing ? t("remote.playing") : t("remote.stopped") }}</span>
				</button>
			</li>
		</ul>

		<UiTabs v-model="tab" bottom :tabs="tabs" :label="t('control.title')">
			<template #play>
				<RemotePlay />
			</template>
			<template #bookmarks>
				<RemoteBookmarks />
			</template>
			<template #targets>
				<RemoteTargets />
			</template>
			<template #view>
				<RemoteView />
			</template>
			<template v-if="canFullscreen" #bar-end>
				<UiIconButton :icon="isFullscreen ? 'minimize' : 'fullscreen'" size="lg" :label="t('nav.fullscreen')" :aria-pressed="isFullscreen" @click="toggleFullscreen" />
			</template>
		</UiTabs>
	</div>
</template>

<script lang="ts" setup>
	import { useNetworkStore } from "@/stores/network";
	import { initServerTarget } from "~/composables/project/serverTarget";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { useRemoteTargets } from "~/composables/project/useRemoteTargets";
	import { projectorSupported, useProjector } from "~/composables/useProjector";
	import { currentTheme, leaveProjectTheme, parseProjectTheme, setProjectTheme, useThemes } from "~/composables/useThemes";

	definePageMeta({ layout: "home" });

	/**
	 * Remote control, made for a phone in one hand: it fills the screen, the tabs
	 * are at the bottom. What the tabs share is in useRemoteTargets().
	 */
	const { t } = useI18n();
	const router = useRouter();
	const network = useNetworkStore();
	const { initServerUrl, joinSession, requestClientsList, fetchNetworkSessions, fetchProjects, goToDashboard } = useTelecatServer();
	const { outputs, selected, selectedOutputs, allSelected, toggle, toggleAll } = useRemoteTargets();
	const { state: session } = useProjectSession();
	const { projectOpen } = useThemes();

	const tab = ref("play");
	const tabs = computed(() => [
		{ id: "play", label: t("control.play"), icon: "play" },
		{ id: "bookmarks", label: t("bookmarks.title"), icon: "bookmark" },
		{ id: "targets", label: t("remote.targets"), icon: "monitor" },
		{ id: "view", label: t("settings.title"), icon: "tune" }
	]);

	// iPhone Safari has no element fullscreen
	const { isSupported: canFullscreen, isFullscreen, toggle: toggleFullscreen } = useFullscreen(undefined, { autoExit: true });

	function goBack() {
		if (window.history.state?.back) router.back();
		else goToDashboard();
	}

	function refreshClients() {
		requestClientsList();
		fetchNetworkSessions().catch(() => {});
		fetchProjects().catch(() => {});
	}

	// ---------- look of the main window ----------

	/** Kept when the main window is gone, e.g. because it shows this page now */
	const theme = useSessionStorage("telecat-remote-theme", "");
	if (session.projectId) theme.value = JSON.stringify(currentTheme());

	const mainTheme = computed(() => {
		const candidates = [...selectedOutputs.value, ...outputs.value];
		return (candidates.find((o) => !o.isProjector && o.theme) ?? candidates.find((o) => o.theme))?.theme;
	});

	watch(() => JSON.stringify(mainTheme.value), (json) => {
		if (json) theme.value = json;
	}, { immediate: true });

	// Also when the project page closes after this one has opened: that resets the theme
	watch([theme, projectOpen], () => {
		const parsed = theme.value ? parseProjectTheme(JSON.parse(theme.value)) : null;
		if (parsed) setProjectTheme(parsed);
	}, { immediate: true });

	// The phone is held without being touched for a long time (needs HTTPS or localhost)
	const { request: keepAwake } = useWakeLock();

	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let unmounted = false;

	onMounted(async () => {
		initServerUrl();
		// Needed when this page is loaded directly (reload, bookmark) and not via the dashboard
		await initServerTarget();
		if (unmounted) return;
		joinSession("control");
		// The projectors of this computer keep reporting to this window
		if (projectorSupported()) useProjector().initOpenState().catch(() => {});
		keepAwake("screen").catch(() => {});
		refreshClients();
		// Status changes arrive by push; the poll only covers a missed update
		pollTimer = setInterval(() => {
			if (network.connected) requestClientsList();
		}, 10000);
	});

	onUnmounted(() => {
		unmounted = true;
		clearInterval(pollTimer);
		// The next page may have opened a project already
		if (!session.projectId) leaveProjectTheme();
	});
</script>

<style>
.control-page.remote {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	box-sizing: border-box;
	max-inline-size: 72rem;
	block-size: 100vh;
	block-size: 100dvh;
	padding: max(var(--space-2), env(safe-area-inset-top, 0px)) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
	touch-action: manipulation;
}

.remote-header {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	padding-inline: var(--space-2);
}

.remote-header__text {
	flex: 1;
	min-inline-size: 0;
}

.remote-header h1 {
	margin: 0;
	font-size: var(--fs-lg);
	line-height: 1.2;
}

.remote-header__status {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	margin: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.remote-dot {
	flex: none;
	inline-size: 0.9rem;
	block-size: 0.9rem;
	border-radius: 50%;
	background: var(--ui-danger);
}

.remote-dot.is-on {
	background: var(--ui-success, #2ecc71);
}

.remote-empty {
	margin: var(--space-2) var(--space-3);
}

/* One row that scrolls sideways; it fades out where there is more */
@property --badges-start {
	syntax: "<length>";
	inherits: false;
	initial-value: 0px;
}

@property --badges-end {
	syntax: "<length>";
	inherits: false;
	initial-value: 0px;
}

.remote-badges {
	--fade-size: 3.2rem;
	display: flex;
	flex: none;
	gap: var(--space-2);
	margin: 0;
	padding: 0.4rem var(--space-3);
	overflow-x: auto;
	overscroll-behavior-x: contain;
	scroll-padding-inline: var(--fade-size);
	scroll-snap-type: x proximity;
	list-style: none;
	scrollbar-width: none;
}

.remote-badges > li {
	flex: none;
	scroll-snap-align: start;
}

@supports (animation-timeline: scroll()) {
	.remote-badges {
		mask:
			linear-gradient(black, black) no-clip subtract,
			linear-gradient(to right, black, transparent) 0 0 / var(--badges-start) 100% no-repeat no-clip,
			linear-gradient(to right, transparent, black) 100% 0 / var(--badges-end) 100% no-repeat no-clip;
		animation: badges-start linear both, badges-end linear both;
		animation-timeline: scroll(self inline);
		animation-range: 0 var(--fade-size), calc(100% - var(--fade-size)) 100%;
	}
}

/* Without the fade the scrollbar shows that there is more */
@supports not (animation-timeline: scroll()) {
	.remote-badges {
		scrollbar-width: thin;
	}
}

@keyframes badges-start {
	to {
		--badges-start: var(--fade-size);
	}
}

@keyframes badges-end {
	from {
		--badges-end: var(--fade-size);
	}
}

.remote-badge {
	display: inline-flex;
	align-items: center;
	gap: var(--space-2);
	min-block-size: 4.4rem;
	padding: 0 var(--space-3);
	border: 0.2rem dashed var(--ui-border);
	border-radius: var(--radius-pill);
	background: transparent;
	color: var(--ui-text-muted);
	font: inherit;
	font-size: var(--fs-sm);
	font-weight: 600;
	white-space: nowrap;
	cursor: pointer;
	touch-action: manipulation;
}

/* Active: filled with a solid border, so not only the colour says it */
.remote-badge[aria-pressed="true"] {
	border-style: solid;
	border-color: var(--ui-accent);
	background: var(--ui-accent-soft);
	color: var(--ui-text);
}

/* Stopped is not an error here */
.remote-badge .remote-dot:not(.is-on) {
	background: var(--ui-text-muted);
}

.remote-badge .tc-icon {
	--icon-size: 1.8rem;
}

.remote > .ui-tabs {
	flex: 1;
	min-block-size: 0;
}

.remote > .ui-tabs > .ui-tabs__panel {
	padding: var(--space-2) var(--space-3) var(--space-3);
}

.remote > .ui-tabs > .ui-tabs__bar {
	padding-block-end: env(safe-area-inset-bottom, 0px);
	padding-inline-end: var(--space-1);
}

.remote .control-empty {
	align-self: start;
}

@media (hover: hover) {
	.remote-badge:hover {
		background: var(--ui-hover);
	}
}

/* Phone held sideways: title and status share a line */
@media (orientation: landscape) and (max-height: 520px) {
	.control-page.remote {
		gap: 0;
		max-inline-size: none;
	}

	.remote-header__text {
		display: flex;
		align-items: baseline;
		gap: var(--space-3);
	}

	.remote > .ui-tabs > .ui-tabs__bar .ui-tabs__tab {
		flex-direction: row;
	}
}
</style>
