<template>
	<nav
		:id="navId"
		class="nav-top"
		:class="{ 'is-collapsed': navCollapsed }"
		:aria-label="t('nav.main')"
		:inert="navCollapsed"
	>
		<div class="nav-top__group">
			<NuxtLink
				to="/about"
				class="nav-top__brand"
				:aria-label="t('nav.about')"
				:title="t('nav.about')"
				@click="leaveProject()"
			>
				<DesignIcons icon="logo" customclass="nav-top__logo" />
			</NuxtLink>
			<NuxtLink
				to="/"
				class="ui-icon-btn ui-icon-btn--lg"
				:aria-label="t('nav.dashboard')"
				:title="t('nav.dashboard')"
				@click="leaveProject()"
			>
				<DesignIcons icon="dashboard" />
			</NuxtLink>
			<FileMenu v-if="showFileMenu" />
			<PageMenu v-if="showEditorControls" />
			<ProjectorMenu v-if="showEditorControls" />
			<NuxtLink
				v-if="showControlLink"
				to="/control"
				class="ui-icon-btn ui-icon-btn--lg"
				:aria-label="t('nav.control')"
				:title="t('nav.control')"
			>
				<DesignIcons icon="joystick" />
			</NuxtLink>
			<NuxtLink
				v-if="showScreenLink"
				to="/screen"
				class="ui-icon-btn ui-icon-btn--lg"
				:aria-label="t('start.projector')"
				:title="t('start.projector')"
			>
				<DesignIcons icon="monitor" />
			</NuxtLink>
		</div>

		<div
			v-if="showEditorControls && !isNarrow"
			class="nav-top__group nav-top__group--center"
			role="toolbar"
			:aria-label="t('nav.playback')"
		>
			<UiIconButton
				size="lg"
				:icon="playState ? 'stop' : 'play'"
				:label="t('nav.play')"
				:pressed="playState"
				@click="store.togglePlayback()"
			/>
			<UiIconButton
				size="lg"
				icon="direction"
				:icon-class="direction ? 'turning-icon' : 'turning-icon is-turned'"
				:label="t('nav.reverse')"
				:pressed="!direction"
				@click="store.toggleDirection()"
			/>
			<UiIconButton
				size="lg"
				:icon="isFullscreen ? 'minimize' : 'fullscreen'"
				:label="t('nav.fullscreen')"
				:pressed="isFullscreen"
				@click="store.toggleFullscreen()"
			/>
		</div>

		<div class="nav-top__group nav-top__group--end" :role="showEditorControls && !isNarrow ? 'toolbar' : undefined" :aria-label="showEditorControls && !isNarrow ? t('nav.view') : undefined">
			<template v-if="showEditorControls && !isNarrow">
				<UiIconButton
					size="lg"
					:icon="previewState ? 'edit' : 'preview'"
					:label="t('nav.preview')"
					:pressed="previewState"
					@click="store.switchPreviewState()"
				/>
				<UiIconButton
					size="lg"
					icon="settings"
					class="settingsButton"
					:icon-class="settingsOpen ? 'turning-icon is-turned' : 'turning-icon'"
					:label="t('settings.title')"
					:aria-expanded="settingsOpen"
					@click="store.settings.open ? store.setSettingsClosed() : store.setSettingsOpen()"
				/>
			</template>
			<LayoutLanguageDropdown v-if="isDashboard || isAbout" />
		</div>
	</nav>
	<!-- Drop below the bar (below the edit toolbar while editing): stays reachable when the nav is hidden -->
	<button
		type="button"
		class="nav-handle"
		:aria-expanded="!navCollapsed"
		:aria-controls="navId"
		:aria-label="navCollapsed ? t('nav.expand') : t('nav.collapse')"
		:title="navCollapsed ? t('nav.expand') : t('nav.collapse')"
		@click="toggleNav()"
	>
		<DesignIcons icon="chevron" />
	</button>
	<!-- Phones: playback and view controls sit in a bottom bar within thumb reach -->
	<div
		v-if="showEditorControls && isNarrow"
		class="nav-dock"
		role="toolbar"
		:aria-label="t('nav.playback')"
	>
		<UiIconButton
			size="lg"
			:icon="previewState ? 'edit' : 'preview'"
			class="nav-dock__preview"
			:label="t('nav.preview')"
			:pressed="previewState"
			@click="store.switchPreviewState()"
		/>
		<UiIconButton
			size="lg"
			icon="direction"
			class="nav-dock__direction"
			:icon-class="direction ? 'turning-icon' : 'turning-icon is-turned'"
			:label="t('nav.reverse')"
			:pressed="!direction"
			@click="store.toggleDirection()"
		/>
		<UiIconButton
			size="lg"
			class="nav-dock__play"
			:icon="playState ? 'stop' : 'play'"
			:label="t('nav.play')"
			:pressed="playState"
			@click="store.togglePlayback()"
		/>
		<UiIconButton
			v-if="canFullscreen"
			size="lg"
			class="nav-dock__fullscreen"
			:icon="isFullscreen ? 'minimize' : 'fullscreen'"
			:label="t('nav.fullscreen')"
			:pressed="isFullscreen"
			@click="store.toggleFullscreen()"
		/>
		<UiIconButton
			size="lg"
			icon="settings"
			class="nav-dock__settings settingsButton"
			:icon-class="settingsOpen ? 'turning-icon is-turned' : 'turning-icon'"
			:label="t('settings.title')"
			:aria-expanded="settingsOpen"
			@click="store.settings.open ? store.setSettingsClosed() : store.setSettingsOpen()"
		/>
	</div>
</template>

<script lang="ts" setup>
	import { getCurrentWindow } from "@tauri-apps/api/window";
	import { useStore } from "@/stores/store";
	import FileMenu from "~/components/Layout/FileMenu.vue";
	import PageMenu from "~/components/Layout/PageMenu.vue";
	import ProjectorMenu from "~/components/Layout/ProjectorMenu.vue";
	import { resolveServerUrl } from "~/composables/project/serverTarget";
	import { useNavCollapse } from "~/composables/useNavCollapse";
	import { projectorSupported } from "~/composables/useProjector";
	import { useNetworkStore } from "~/stores/network";

	const { t } = useI18n();
	const route = useRoute();
	const { navCollapsed, toggleNav } = useNavCollapse();
	const navId = useId();
	// Same breakpoint as the narrow nav styles in navbar.sass
	const isNarrow = useMediaQuery("(max-width: 739.98px)");
	// iPhone Safari has no element fullscreen; Tauri always can (window API)
	const canFullscreen = import.meta.client && (document.fullscreenEnabled || "__TAURI_INTERNALS__" in window);

	const store = useStore();
	const network = useNetworkStore();
	const playState = computed(() => store.playState);
	const previewState = computed(() => store.previewState);
	const direction = computed(() => store.settings.direction);
	const settingsOpen = computed(() => store.settings.open);
	const isFullscreen = computed(() => store.fullscreen);
	const isAbout = computed(() => route.path === "/about");
	const isDashboard = computed(() => route.path === "/");
	const isProjectHost = computed(() => route.path.startsWith("/project") && !store.isClientMode);
	const showFileMenu = computed(() => isDashboard.value || isProjectHost.value);
	const showControlLink = computed(() => isDashboard.value || isProjectHost.value);
	/** The desktop app has its own monitors for that, but it can be the screen of another computer */
	const showScreenLink = computed(() => isDashboard.value && (!projectorSupported() || !!network.serverUrl) && !!resolveServerUrl(network.serverUrl));
	const showEditorControls = computed(() => isProjectHost.value);

	/** Logo and dashboard links: the follow-only role and an open settings panel belong to the project */
	function leaveProject() {
		store.setClientMode(false);
		store.setSettingsClosed();
	}

	async function setWindowFullscreen(fullscreen: boolean) {
		try {
			await getCurrentWindow().setFullscreen(fullscreen);
		} catch {
			// Not running inside Tauri: browser fullscreen API is used below
		}
	}

	watch(isFullscreen, (fullscreen) => {
		if (fullscreen) {
			document.documentElement.requestFullscreen?.().catch(() => {});
		} else if (document.fullscreenElement) {
			document.exitFullscreen();
		}
		setWindowFullscreen(fullscreen);
	});

	// Esc and the browser UI leave fullscreen without going through the store (in the app the window decides)
	useEventListener(document, "fullscreenchange", () => {
		if (!document.fullscreenElement && !("__TAURI_INTERNALS__" in window)) store.fullscreen = false;
	});
</script>
