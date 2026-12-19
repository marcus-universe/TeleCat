<template>
	<div>
		<ProjectorView :view="assignment">
			<div class="screen-ready">
				<DesignIcons icon="monitor" />
				<h1>{{ t("projector.title") }}</h1>
				<p role="status">
					{{ statusText }}
				</p>
				<label class="ui-field">
					<span>{{ t("projector.name") }}</span>
					<input class="ui-input" :value="network.instanceName" maxlength="60" @change="rename(($event.target as HTMLInputElement).value)">
				</label>
				<p class="ui-hint">
					{{ t("projector.keepAwake") }}
				</p>
			</div>
		</ProjectorView>
		<div class="screen-controls" :class="{ 'is-visible': controlsVisible }" role="toolbar" :aria-label="t('projector.title')">
			<button v-if="canFullscreen" type="button" class="ui-btn" :aria-pressed="isFullscreen" @click="toggleFullscreen">
				<DesignIcons :icon="isFullscreen ? 'minimize' : 'fullscreen'" />
				{{ t("nav.fullscreen") }}
			</button>
			<button type="button" class="ui-btn" @click="leave">
				<DesignIcons icon="back" />
				{{ t("projector.leave") }}
			</button>
		</div>
	</div>
</template>

<script lang="ts" setup>
	import { getCurrentWindow } from "@tauri-apps/api/window";
	import { AuthRequiredError, initServerTarget, resolveServerUrl, useServerTarget } from "@/composables/project/serverTarget";
	import { useProjectorOutput } from "@/composables/project/useProjectorOutput";
	import { useProjectSession } from "@/composables/project/useProjectSession";
	import { useNetworkStore } from "@/stores/network";

	/**
	 * This browser (or app) as a projector: it waits until a TeleCat window on the same
	 * server takes it over (projector menu) or a remote gives it a project. It
	 * keeps its assignment itself, so it survives a reload and a closed window.
	 */
	definePageMeta({ layout: false });

	const { t } = useI18n();
	const network = useNetworkStore();
	const target = useServerTarget();
	const session = useProjectSession();
	const { initServerUrl, joinSession, fetchNetworkSessions, onWsMessage } = useTelecatServer();
	const { assignment, start } = useProjectorOutput();

	const statusText = computed(() => {
		if (session.state.status === "notFound") return t("project.notFound");
		if (session.state.status === "unauthorized") return t("project.unauthorized");
		return network.connected && session.state.status !== "connecting" ? t("projector.ready") : t("project.connecting");
	});

	function rename(name: string) {
		network.setInstanceName(name);
		joinSession("projector", assignment.projectId ?? undefined, session.state.pageId);
	}

	// ---------- own controls ----------

	// Shown on every touch or mouse move, hidden again while someone reads
	const { idle } = useIdle(3000, { events: ["pointermove", "pointerdown", "keydown"] });
	const controlsVisible = computed(() => !idle.value || !session.state.synced);
	watchEffect(() => document.documentElement.classList.toggle("projector-controls", controlsVisible.value));

	// iPhone Safari has no element fullscreen; in the app the window itself changes
	const inApp = "__TAURI_INTERNALS__" in window;
	const canFullscreen = inApp || document.fullscreenEnabled;
	const isFullscreen = ref(false);
	useEventListener(document, "fullscreenchange", () => {
		isFullscreen.value = !!document.fullscreenElement;
	});

	async function setFullscreen(on: boolean) {
		if (inApp) {
			await getCurrentWindow().setFullscreen(on);
			isFullscreen.value = on;
		} else if (on) {
			await document.documentElement.requestFullscreen();
		} else if (document.fullscreenElement) {
			await document.exitFullscreen();
		}
	}

	function toggleFullscreen() {
		setFullscreen(!isFullscreen.value).catch(() => {});
	}

	// Browsers only allow this over HTTPS or on localhost; the waiting screen says what to do otherwise
	const { request: keepAwake } = useWakeLock();

	async function leave() {
		Object.assign(assignment, { controller: null, projectId: null, pageId: null, look: null, style: null });
		await navigateTo("/");
	}

	onWsMessage("session:kicked", () => {
		leave();
	});

	let unmounted = false;

	onMounted(async () => {
		initServerUrl();
		await initServerTarget();
		if (unmounted) return;
		if (target.kind === "origin") network.setServerUrl("");
		if (!resolveServerUrl(network.serverUrl)) {
			await navigateTo("/");
			return;
		}
		try {
			await fetchNetworkSessions();
		} catch (e) {
			// The dashboard asks for the password
			if (e instanceof AuthRequiredError) {
				await navigateTo("/");
				return;
			}
		}
		if (unmounted) return;
		start();
		keepAwake("screen").catch(() => {});
	});

	onUnmounted(() => {
		unmounted = true;
		document.documentElement.classList.remove("projector-controls");
		if (isFullscreen.value) setFullscreen(false).catch(() => {});
	});
</script>

<style>
html.projector-mode.projector-controls,
html.projector-mode.projector-controls body {
	cursor: auto;
}

.screen-ready {
	display: grid;
	place-content: center;
	justify-items: center;
	gap: var(--space-4);
	box-sizing: border-box;
	min-block-size: 100dvh;
	padding: var(--space-5) var(--space-4) 10rem;
	background: var(--ui-bg);
	color: var(--ui-text);
	font-family: var(--ui-font);
	font-size: var(--fs-md);
	text-align: center;
}

.screen-ready > .tc-icon {
	--icon-size: 6.4rem;
	color: var(--ui-accent);
}

.screen-ready h1,
.screen-ready p {
	max-inline-size: 48rem;
	margin: 0;
}

.screen-ready .ui-field {
	inline-size: min(32rem, 100%);
	text-align: start;
}

.screen-controls {
	position: fixed;
	inset-inline: 0;
	inset-block-end: max(var(--space-4), env(safe-area-inset-bottom, 0px));
	z-index: 100;
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: var(--space-3);
	inline-size: fit-content;
	margin-inline: auto;
	font-family: var(--ui-font);
	opacity: 0;
	pointer-events: none;
}

.screen-controls.is-visible,
.screen-controls:focus-within {
	opacity: 1;
	pointer-events: auto;
}

@media (prefers-reduced-motion: no-preference) {
	.screen-controls {
		transition: opacity var(--ui-duration) ease;
	}
}
</style>
