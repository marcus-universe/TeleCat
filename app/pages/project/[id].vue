<template>
	<div class="teleprommt_wrapper">
		<div v-if="previewState === true" class="directionArrow" :class="{ up: direction }">
			<DesignIcons icon="scrollarrow" customclass="scrollarrow" />
		</div>
		<div v-if="isClientMode" class="client-mode-banner">
			{{ t("roleDialog.clientBanner") }}
		</div>
		<div v-if="statusMessage" class="project-status" role="status">
			{{ statusMessage }}
		</div>
		<MarkdownEditor v-if="session.state.synced && session.state.pageId" :key="`${session.state.projectId}:${session.state.pageId}`" :page-id="session.state.pageId" />
		<LayoutBookmarkFab v-if="!store.settings.open" />
	</div>
</template>

<script lang="ts" setup>
	import { useInputRouter } from "@/composables/controls/useInputRouter";
	import { useProjectSession } from "@/composables/project/useProjectSession";
	import { loadPersistedClientOverrides } from "@/composables/useClientStylePersistence";
	import { useProjectorHost } from "@/composables/useProjector";
	import { useNetworkStore } from "@/stores/network";
	import { useStore } from "@/stores/store";

	definePageMeta({ layout: "home" });

	const { t } = useI18n();
	const route = useRoute();
	const router = useRouter();
	const store = useStore();
	const network = useNetworkStore();
	const session = useProjectSession();
	const {
		joinSession,
		updateSessionPage,
		onWsMessage,
		leaveSession,
		goToDashboard,
		sendClientStateResponse
	} = useTelecatServer();
	const { handleControlCommand } = useScrollEngine();
	useProjectorHost();
	useInputRouter();

	const previewState = computed(() => store.previewState);
	const direction = computed(() => store.settings.direction);
	const isClientMode = computed(() => store.isClientMode);

	const projectId = computed(() => route.params.id as string);
	const serverUrl = computed(() => (route.query.server as string | undefined) ?? network.serverUrl);
	const role = computed(() => (route.query.role === "client" ? "client" : "host"));

	const statusMessage = computed(() => {
		switch (session.state.status) {
		case "connecting":
			return session.state.synced ? "" : t("project.connecting");
		case "disconnected":
			return t("project.disconnected");
		case "unauthorized":
			return t("project.unauthorized");
		case "notFound":
			return t("project.notFound");
		default:
			return "";
		}
	});

	function buildClientStatePayload() {
		return {
			...store.exportSettings(),
			...(store.clientOverrides ?? {}),
			playState: store.playState,
			previewState: store.previewState,
			pageId: session.state.pageId
		};
	}

	function isForThisProject(data: Record<string, unknown>) {
		return !data.projectId || data.projectId === projectId.value;
	}

	onWsMessage("control:command", async (data) => {
		if (!isForThisProject(data) || typeof data.command !== "string") return;
		if (typeof data.pageId === "string" && data.pageId !== session.state.pageId) {
			session.setPage(data.pageId);
			await nextTick();
		}
		handleControlCommand(data.command);
	});

	onWsMessage("control:page", (data) => {
		if (!isForThisProject(data) || typeof data.pageId !== "string") return;
		if (session.state.pages.some((p) => p.id === data.pageId)) session.setPage(data.pageId);
	});

	onWsMessage("control:style", (data) => {
		if (!store.isClientMode || !isForThisProject(data)) return;
		if (data.payload && typeof data.payload === "object") {
			store.applyClientOverrides(data.payload as Record<string, unknown>);
		}
	});

	onWsMessage("control:switchProject", async (data) => {
		const newProjectId = data.projectId as string;
		if (!newProjectId || newProjectId === projectId.value) return;
		await router.replace({ path: `/project/${newProjectId}`, query: { ...route.query } });
	});

	onWsMessage("client:state:request", () => {
		sendClientStateResponse({
			instanceId: network.instanceId,
			projectId: projectId.value,
			payload: buildClientStatePayload()
		});
	});

	onWsMessage("session:kicked", () => {
		goToDashboard();
	});

	async function initProject() {
		const isClient = role.value === "client";
		store.setClientMode(isClient);
		network.setProjectContext(projectId.value, role.value);
		try {
			await session.openProject(projectId.value, {
				serverUrl: serverUrl.value,
				pageId: (route.query.page as string | undefined) ?? null,
				role: "main"
			});
		} catch (e) {
			console.error("Opening project failed:", e);
			return;
		}
		if (isClient) {
			store.previewState = true;
			const saved = loadPersistedClientOverrides(projectId.value, network.instanceId);
			if (saved) store.applyClientOverrides(saved);
		}
		joinSession(role.value, projectId.value, session.state.pageId);
	}

	watch(() => session.state.pageId, (pageId) => updateSessionPage(pageId));

	watch(projectId, () => initProject());

	onMounted(() => {
		initProject();
	});

	onUnmounted(() => {
		session.closeProject();
		store.playState = false;
		leaveSession();
	});
</script>

<style scoped>
.client-mode-banner,
.project-status {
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

.project-status {
	top: calc(var(--navHeight) + var(--space-8, 3rem));
}
</style>
