<template>
	<nav
		:id="navId"
		class="nav-top"
		:class="{ 'is-collapsed': navCollapsed }"
		:aria-label="t('nav.main')"
		:inert="navCollapsed"
	>
		<div class="nav-top__group">
			<a
				v-if="logoUsesDashboardNav"
				href="/"
				class="nav-top__brand"
				:aria-label="t('nav.dashboard')"
				:title="t('nav.dashboard')"
				@click.prevent="goToDashboard()"
			>
				<DesignIcons icon="logo" customclass="nav-top__logo" />
			</a>
			<NuxtLink
				v-else
				:to="logoTarget"
				class="nav-top__brand"
				:aria-label="isAbout ? t('nav.dashboard') : t('nav.about')"
				:title="isAbout ? t('nav.dashboard') : t('nav.about')"
			>
				<DesignIcons icon="logo" customclass="nav-top__logo" />
			</NuxtLink>
			<FileMenu v-if="showFileMenu" />
			<PageMenu v-if="showEditorControls" />
			<BookmarkMenu v-if="showEditorControls" />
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
				:icon-class="direction ? '' : 'is-flipped'"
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

		<div v-if="showEditorControls && !isNarrow" class="nav-top__group nav-top__group--end" role="toolbar" :aria-label="t('nav.view')">
			<UiIconButton
				size="lg"
				icon="preview"
				:label="t('nav.preview')"
				:pressed="previewState"
				@click="store.switchPreviewState()"
			/>
			<UiIconButton
				size="lg"
				icon="settings"
				class="settingsButton"
				:icon-class="settingsOpen ? 'is-rotated' : ''"
				:label="t('settings.title')"
				:aria-expanded="settingsOpen"
				@click="store.settings.open ? store.setSettingsClosed() : store.setSettingsOpen()"
			/>
		</div>

		<LayoutLanguageDropdown v-if="isDashboard || isAbout" class="nav-top__group--end" />
	</nav>
	<!-- Collapse handle: hangs below the nav, stays reachable when the nav is hidden -->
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
			icon="preview"
			class="nav-dock__preview"
			:label="t('nav.preview')"
			:pressed="previewState"
			@click="store.switchPreviewState()"
		/>
		<UiIconButton
			size="lg"
			icon="direction"
			class="nav-dock__direction"
			:icon-class="direction ? '' : 'is-flipped'"
			:label="t('nav.reverse')"
			:pressed="!direction"
			@click="store.toggleDirection()"
		/>
		<UiIconButton
			size="lg"
			variant="solid"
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
			:icon-class="settingsOpen ? 'is-rotated' : ''"
			:label="t('settings.title')"
			:aria-expanded="settingsOpen"
			@click="store.settings.open ? store.setSettingsClosed() : store.setSettingsOpen()"
		/>
	</div>
</template>

<script lang="ts" setup>
	import { getCurrentWindow } from "@tauri-apps/api/window";
	import { useStore } from "@/stores/store";
	import BookmarkMenu from "~/components/Layout/BookmarkMenu.vue";
	import FileMenu from "~/components/Layout/FileMenu.vue";
	import PageMenu from "~/components/Layout/PageMenu.vue";
	import ProjectorMenu from "~/components/Layout/ProjectorMenu.vue";
	import { useNavCollapse } from "~/composables/useNavCollapse";

	const { t } = useI18n();
	const route = useRoute();
	const { goToDashboard } = useTelecatServer();
	const { navCollapsed, toggleNav } = useNavCollapse();
	const navId = useId();
	// Same breakpoint as the narrow nav styles in navbar.sass
	const isNarrow = useMediaQuery("(max-width: 739.98px)");
	// iPhone Safari has no element fullscreen; Tauri always can (window API)
	const canFullscreen = import.meta.client && (document.fullscreenEnabled || "__TAURI_INTERNALS__" in window);

	const store = useStore();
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
	const showEditorControls = computed(() => isProjectHost.value);
	const logoUsesDashboardNav = computed(() =>
		route.path.startsWith("/project") || route.path === "/control"
	);
	const logoTarget = computed(() => (isAbout.value ? "/" : "/about"));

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
</script>
