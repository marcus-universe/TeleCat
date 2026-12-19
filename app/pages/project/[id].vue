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
	import type { ProjectLook } from "@/composables/project/projectLook";
	import { useInputRouter } from "@/composables/controls/useInputRouter";
	import { cleanStyle, loadOwnStyle, saveOwnStyle } from "@/composables/project/ownStyle";
	import { rememberedLook } from "@/composables/project/projectLook";
	import { useProjectSession } from "@/composables/project/useProjectSession";
	import { useRemoteHost } from "@/composables/project/useRemoteHost";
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
		goToDashboard
	} = useTelecatServer();
	useProjectorHost();
	useInputRouter();

	const previewState = computed(() => store.previewState);
	const direction = computed(() => store.settings.direction);
	const isClientMode = computed(() => store.isClientMode);

	const projectId = computed(() => ("id" in route.params ? route.params.id : ""));
	// Commands from remotes (remote page, Companion) and the live status they show
	useRemoteHost(projectId);
	const serverUrl = computed(() => (route.query.server as string | undefined) ?? network.serverUrl);
	const role = computed(() => (route.query.role === "client" ? "client" : "host"));

	/** Chosen when opening it (DashboardOpenProject) */
	const look = computed<ProjectLook>(() => {
		const { settings } = route.query;
		return settings === "device" || settings === "project" ? settings : rememberedLook(projectId.value) ?? "project";
	});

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

	function isForThisProject(data: Record<string, unknown>) {
		return !data.projectId || data.projectId === projectId.value;
	}

	onWsMessage("control:style", (data) => {
		if (!isForThisProject(data)) return;
		const style = cleanStyle(data.payload);
		session.setOwnStyle(style && { ...session.state.ownStyle, ...style });
	});

	watch(() => session.state.ownStyle, (style) => {
		if (session.state.projectId) saveOwnStyle(session.state.projectId, network.instanceId, style);
	});

	onWsMessage("control:switchProject", async (data) => {
		const newProjectId = data.projectId as string;
		if (!newProjectId || newProjectId === projectId.value) return;
		await router.replace({ path: `/project/${newProjectId}`, query: { ...route.query } });
	});

	onWsMessage("session:kicked", () => {
		goToDashboard();
	});

	async function initProject() {
		const isClient = role.value === "client";
		store.setClientMode(isClient);
		network.setProjectId(projectId.value);
		try {
			const opened = await session.openProject(projectId.value, {
				serverUrl: serverUrl.value,
				pageId: (route.query.page as string | undefined) ?? null,
				role: "main",
				look: look.value,
				ownStyle: loadOwnStyle(projectId.value, network.instanceId)
			});
			// Left or replaced while opening
			if (!opened) return;
		} catch (e) {
			console.error("Opening project failed:", e);
			return;
		}
		if (isClient) store.previewState = true;
		joinSession(role.value, projectId.value, session.state.pageId);
	}

	watch(() => session.state.pageId, (pageId) => updateSessionPage(pageId));

	watch(projectId, () => initProject());

	onMounted(() => {
		initProject();
	});

	onUnmounted(() => {
		if (session.closeProject(projectId.value)) store.playState = false;
		leaveSession(projectId.value);
	});
</script>

<style scoped>
.client-mode-banner,
.project-status {
	position: fixed;
	/* Below the nav handle */
	top: calc(var(--navHeight) + var(--editbar-height, 0px) + var(--nav-handle-height) + var(--space-2));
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
	top: calc(var(--navHeight) + var(--editbar-height, 0px) + var(--nav-handle-height) + 4.4rem);
}
</style>
