<template>
	<div class="teleprommt_wrapper">
		<div v-if="previewState === true" class="directionArrow" :class="{ up: direction }">
			<DesignIcons icon="scrollarrow" customclass="scrollarrow" />
		</div>
		<div v-if="isClientMode" class="client-mode-banner">
			{{ t("roleDialog.clientBanner") }}
		</div>
		<MarkdownEditor />
	</div>
</template>

<script lang="ts" setup>
	import { applyThemeFromStore } from "@/composables/applyThemeFromStore";
	import { useInputRouter } from "@/composables/controls/useInputRouter";
	import { loadPersistedClientOverrides } from "@/composables/useClientStylePersistence";
	import { isLocalProjectId, useLocalProjects } from "@/composables/useLocalProjects";
	import { useProjectorSync } from "@/composables/useProjector";
	import { useNetworkStore } from "@/stores/network";
	import { useStore } from "@/stores/store";

	definePageMeta({ layout: "home" });

	const { t } = useI18n();
	const route = useRoute();
	const router = useRouter();
	const store = useStore();
	const network = useNetworkStore();
	const {
		openProject,
		getProject,
		saveProject,
		broadcastState,
		onWsMessage,
		onSessionJoined,
		leaveSession,
		goToDashboard,
		sendClientStateResponse
	} = useTelecatServer();
	const { handleControlCommand } = useScrollEngine();
	const { getLocalProject, saveLocalProject } = useLocalProjects();
	useProjectorSync();
	useInputRouter();

	const previewState = computed(() => store.previewState);
	const direction = computed(() => store.settings.direction);
	const isClientMode = computed(() => store.isClientMode);
	const isHost = computed(() => !isLocal.value && network.projectRole === "host");

	const projectId = computed(() => route.params.id as string);
	const isLocal = computed(() =>
		projectId.value === "local" || isLocalProjectId(projectId.value) || route.query.mode === "local"
	);
	const isStoredLocal = computed(() => isLocalProjectId(projectId.value));
	let localProjectLoaded = false;

	function buildSyncPayload() {
		const { mirroredX: _mx, mirroredY: _my, ...settings } = store.exportSettings();
		return {
			...settings,
			textContent: store.textContent,
			playState: store.playState,
			previewState: store.previewState,
			scrollY: typeof window !== "undefined" ? window.scrollY : 0
		};
	}

	function applySyncPayload(payload: Record<string, unknown>) {
		store.importSettings(payload, { syncPlayback: true, applyMirror: false });
	}

	function buildClientStatePayload() {
		return {
			...store.exportSettings(),
			...(store.clientOverrides ?? {}),
			playState: store.playState,
			previewState: store.previewState
		};
	}

	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	let broadcastTimer: ReturnType<typeof setTimeout> | null = null;

	function scheduleLiveSave() {
		if (isStoredLocal.value) {
			if (!localProjectLoaded) return;
			if (saveTimer) clearTimeout(saveTimer);
			saveTimer = setTimeout(async () => {
				try {
					await saveLocalProject(projectId.value, store.exportSettings());
				} catch (e) {
					console.error("Local save failed:", e);
				}
			}, 400);
			return;
		}
		if (isLocal.value || network.projectRole !== "host") return;
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(async () => {
			try {
				const data = store.exportSettings();
				await saveProject(projectId.value, data);
			} catch (e) {
				console.error("Live save failed:", e);
			}
		}, 400);
	}

	function scheduleBroadcast() {
		if (isLocal.value || network.projectRole !== "host") return;
		if (broadcastTimer) clearTimeout(broadcastTimer);
		broadcastTimer = setTimeout(() => {
			broadcastState(projectId.value, buildSyncPayload());
		}, 100);
	}

	function pushFullStateToClients() {
		if (!isHost.value) return;
		broadcastState(projectId.value, buildSyncPayload());
	}

	onWsMessage("state:sync", (data) => {
		if (network.projectRole !== "client") return;
		if (data.projectId !== projectId.value) return;
		if (data.payload && typeof data.payload === "object") {
			applySyncPayload(data.payload as Record<string, unknown>);
		}
	});

	onWsMessage("host:resync", (data) => {
		if (network.projectRole !== "host") return;
		if (data.projectId !== projectId.value) return;
		pushFullStateToClients();
	});

	onWsMessage("control:command", (data) => {
		if (!store.isClientMode) return;
		if (data.projectId && data.projectId !== projectId.value) return;
		if (typeof data.command === "string") {
			handleControlCommand(data.command);
		}
	});

	onWsMessage("control:style", (data) => {
		if (!store.isClientMode) return;
		if (data.projectId && data.projectId !== projectId.value) return;
		if (data.payload && typeof data.payload === "object") {
			store.applyClientOverrides(data.payload as Record<string, unknown>);
		}
	});

	onWsMessage("control:switchProject", async (data) => {
		if (!store.isClientMode) return;
		const newProjectId = data.projectId as string;
		if (!newProjectId || newProjectId === projectId.value) return;
		try {
			await openProject(newProjectId, "client");
			const project = await getProject(newProjectId);
			store.importSettings(JSON.parse(project.data));
			store.previewState = true;
			applyThemeFromStore(store);
			await router.replace(`/project/${newProjectId}?role=client`);
		} catch (e) {
			console.error("Switch project failed:", e);
		}
	});

	onWsMessage("client:state:request", () => {
		if (!store.isClientMode) return;
		sendClientStateResponse({
			instanceId: network.instanceId,
			projectId: projectId.value,
			payload: buildClientStatePayload()
		});
	});

	onWsMessage("session:kicked", () => {
		goToDashboard();
	});

	onSessionJoined(() => {
		if (isHost.value) {
			pushFullStateToClients();
		}
	});

	async function initProject() {
		if (isLocal.value) {
			network.setConnectionMode("local");
			store.setClientMode(false);
			network.setProjectContext(projectId.value, "host");
			if (isStoredLocal.value) {
				const project = await getLocalProject(projectId.value);
				if (!project) {
					console.warn("Local project not found:", projectId.value);
					await goToDashboard();
					return;
				}
				store.applyDefaultProjectData();
				store.importSettings(project.data);
				applyThemeFromStore(store);
				await nextTick();
				localProjectLoaded = true;
			}
			return;
		}

		network.setConnectionMode("remote");
		const rolePreference = route.query.role as "host" | "client" | undefined;

		try {
			const result = await openProject(projectId.value, rolePreference);
			const isClient = result.role === "client";
			store.setClientMode(isClient);

			const project = await getProject(projectId.value);
			const data = JSON.parse(project.data);
			store.importSettings(data);

			if (isClient) {
				store.previewState = true;
				const savedOverrides = loadPersistedClientOverrides(projectId.value, network.instanceId);
				if (savedOverrides) {
					store.applyClientOverrides(savedOverrides);
				}
			}

			applyThemeFromStore(store);

			if (!isClient) {
				pushFullStateToClients();
			}
		} catch (e) {
			const err = e as Error & { status?: number, canJoinAsClient?: boolean, existingHost?: string };
			if (err.status === 409 && err.canJoinAsClient) {
				console.warn("Host already active:", err.existingHost ?? err.message);
				await goToDashboard();
				return;
			}
			console.error("Failed to init project:", e);
		}
	}

	onMounted(async () => {
		await initProject();
	});

	onUnmounted(() => {
		store.playState = false;
		if (saveTimer) {
			clearTimeout(saveTimer);
			if (isStoredLocal.value && localProjectLoaded) {
				// Flush pending edits so leaving the project never loses changes
				saveLocalProject(projectId.value, store.exportSettings()).catch((e) => console.error("Local save failed:", e));
			}
		}
		if (broadcastTimer) clearTimeout(broadcastTimer);
		if (!isLocal.value) {
			leaveSession();
		}
	});

	watch(
		() => store.textContent,
		() => {
			scheduleLiveSave();
			scheduleBroadcast();
		}
	);

	watch(
		() => [store.speed, store.settings, store.playState] as const,
		() => {
			scheduleLiveSave();
			scheduleBroadcast();
		},
		{ deep: true }
	);
</script>

<style scoped>
.client-mode-banner {
	position: fixed;
	top: calc(var(--navHeight) + var(--space-2));
	left: 50%;
	transform: translateX(-50%);
	padding: var(--space-1) var(--space-3);
	border-radius: var(--radius-pill);
	border: 0.1rem solid var(--ui-border);
	background: var(--ui-surface);
	color: var(--ui-text);
	font-size: var(--fs-sm);
	z-index: 50;
	pointer-events: none;
}
</style>
