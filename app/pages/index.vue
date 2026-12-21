<template>
	<div class="dashboard">
		<!-- Only visible when the daily check found a newer version -->
		<LayoutUpdatePanel banner />
		<!-- Linux: asks to open the firewall when sharing is on -->
		<DashboardFirewallPrompt />
		<h1 class="visually-hidden">
			{{ t("nav.dashboard") }}
		</h1>
		<DashboardDeviceRole v-if="choosesRole" @dashboard="dashboardChosen = true" />
		<UiTabs v-else-if="target.ready || dashboardChosen || isApp" v-model="tab" class="dashboard-tabs" :tabs="tabs" :label="t('nav.dashboard')">
			<template #projects>
				<div class="dash-bar">
					<button type="button" class="server-chip" :title="t('dashboard.changeServer')" @click="tab = 'server'">
						<span class="status-dot" :class="`status-dot--${status.state}`" aria-hidden="true" />
						<strong>{{ currentServerLabel }}</strong>
						<span class="server-chip__status" role="status">{{ status.text }}</span>
						<span class="visually-hidden">{{ t("dashboard.changeServer") }}</span>
					</button>
					<UiInfo :label="t('dashboard.tabProjects')" :text="t('dashboard.projectsInfo')" />
					<div class="dash-bar__end dashboard-actions">
						<UiIconButton icon="refresh" :class="{ spinning: loading }" :label="t('dashboard.refresh')" @click="refreshAll" />
						<button type="button" class="ui-btn" :title="t('dashboard.importHint')" :disabled="importing" @click="onImport">
							<DesignIcons icon="import" />
							{{ t("dashboard.import") }}
						</button>
						<button type="button" class="ui-btn ui-btn--primary" @click="onNewProject">
							<DesignIcons icon="plus" />
							{{ t("dashboard.newProject") }}
						</button>
					</div>
				</div>
				<p class="dash-status" role="status">
					{{ importStatus }}
				</p>
				<div v-if="loading && projects.length === 0" class="dash-empty" role="status">
					{{ t("dashboard.loading") }}
				</div>
				<div v-else-if="projects.length === 0" class="dash-empty">
					<DesignIcons icon="projects" />
					<p>{{ serverError || authFailed ? status.text : t("dashboard.noProjects") }}</p>
				</div>
				<div v-else class="project-grid">
					<DashboardProjectCard
						v-for="(project, index) in projects"
						:key="project.id"
						:style="{ '--sibling-index': index + 1 }"
						:project="project"
						:playing="playingProjects.has(project.id)"
						:targets="transferTargets"
						@open="requestOpen(project, $event)"
						@rename="onRenameProject(project.id, project.name)"
						@remove="onDeleteProject(project.id, project.name)"
						@download="onDownload(project.id, project.name)"
						@transfer="(action, to) => onTransfer(project, action, to)"
						@servers="tab = 'server'"
					/>
				</div>
			</template>

			<template #server>
				<DashboardServerPanel
					:servers="knownServers"
					:selected="network.serverUrl"
					:local-name="localLabel"
					:status="status"
					:scanning="scanning"
					:scan-ports="scanPorts"
					:connecting="validatingCustomUrl"
					@select="useServer"
					@custom="connectCustomServer"
					@scan="scanServers"
					@scan-ports="changeScanPorts"
					@renamed="announceName"
				/>
			</template>

			<template #sessions>
				<div class="dash-bar">
					<h2>{{ t("dashboard.activeSessions") }}</h2>
					<UiInfo :label="t('dashboard.activeSessions')" :text="t('dashboard.sessionsInfo')" />
					<UiIconButton class="dash-bar__end" icon="refresh" :class="{ spinning: loading }" :label="t('dashboard.refresh')" @click="refreshAll" />
				</div>
				<DashboardSessionList v-if="network.networkSessions.length" :sessions="network.networkSessions" @kick="onKickSession($event.instanceId, $event.instanceName)" />
				<div v-else class="dash-empty">
					<DesignIcons icon="sessions" />
					<p>{{ t("dashboard.noSessions") }}</p>
				</div>
			</template>

			<template #settings>
				<DashboardProjectDefaults />
			</template>
		</UiTabs>

		<div v-if="dragging" class="drop-overlay" aria-hidden="true">
			<DesignIcons icon="import" />
			{{ t("dashboard.dropHint") }}
		</div>

		<UiDialog :open="!!passwordServer" :title="t('auth.title')" @close="passwordServer = null">
			<form :id="passwordFormId" class="name-prompt" @submit.prevent="submitPassword">
				<p>{{ t("auth.message", { server: passwordServer ?? "" }) }}</p>
				<label class="ui-field">
					<span>{{ t("auth.password") }}</span>
					<input v-model="passwordInput" class="ui-input" type="password" autocomplete="current-password" autofocus required>
				</label>
				<p v-if="passwordError" class="share-error" role="alert">
					{{ passwordError }}
				</p>
			</form>
			<template #actions>
				<button type="button" class="ui-btn" @click="passwordServer = null">
					{{ t("common.cancel") }}
				</button>
				<button type="submit" :form="passwordFormId" class="ui-btn ui-btn--primary" :disabled="!passwordInput">
					{{ t("auth.login") }}
				</button>
			</template>
		</UiDialog>

		<DashboardOpenProject :project="pendingOpen?.project ?? null" @choose="confirmOpen" @cancel="pendingOpen = null" />

		<ConfirmDialog
			:show="showDeleteDialog"
			:title="t('dashboard.deleteProjectTitle')"
			:message="deleteMessage"
			:confirm-text="t('dashboard.deleteConfirm')"
			:cancel-text="t('common.cancel')"
			destructive
			@confirm="confirmDelete"
			@cancel="showDeleteDialog = false"
		/>

		<ConfirmDialog
			:show="!!pendingMove"
			:title="t('dashboard.moveTitle')"
			:message="t('dashboard.moveOpenMessage', { name: pendingMove?.project.name ?? '' })"
			:confirm-text="t('dashboard.moveConfirm')"
			@confirm="confirmMove"
			@cancel="pendingMove = null"
		/>

		<ConfirmDialog
			:show="showKickDialog"
			:title="t('dashboard.kickSession')"
			:message="kickMessage"
			:confirm-text="t('dashboard.kickSession')"
			:cancel-text="t('common.cancel')"
			destructive
			@confirm="confirmKick"
			@cancel="showKickDialog = false"
		/>

		<ConfirmDialog
			:show="!!infoMessage"
			:title="infoTitle"
			:message="infoMessage"
			:confirm-text="t('common.ok')"
			:cancel-text="t('common.close')"
			@confirm="infoMessage = ''"
			@cancel="infoMessage = ''"
		/>

		<NamePromptDialog
			:show="showNameDialog"
			:title="nameDialogTitle"
			:message="nameDialogMessage"
			:placeholder="t('dashboard.enterProjectName')"
			:initial-value="nameDialogInitial"
			:confirm-text="t('dashboard.confirm')"
			:cancel-text="t('common.cancel')"
			@confirm="onNameConfirmed"
			@cancel="showNameDialog = false"
		/>
	</div>
</template>

<script lang="ts" setup>
	import type { ProjectLook } from "~/composables/project/projectLook";
	import type { DiscoveredServer } from "~/composables/useServerDiscovery";
	import type { ProjectSummary } from "~/stores/network";
	import { isTauri } from "@tauri-apps/api/core";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { copyProject, createProjectFromData, deleteProjectOn, migrateLegacyLocalProjects } from "~/composables/project/projectFiles";
	import { rememberedLook, rememberLook } from "~/composables/project/projectLook";
	import { AuthRequiredError, initServerTarget, loginToServer, refreshLocalInfo, resolveServerUrl, useServerTarget } from "~/composables/project/serverTarget";
	import { pickProjectFiles, PROJECT_ACCEPT, useProjectImport } from "~/composables/project/useProjectImport";
	import { IMPORT_ACCEPT } from "~/composables/useDocumentImport";
	import { useLocalProjects } from "~/composables/useLocalProjects";
	import { canScanUnasked, useServerDiscovery } from "~/composables/useServerDiscovery";
	import { useTelecatFileHandler } from "~/composables/useTelecatFileHandler";
	import { useNetworkStore } from "~/stores/network";
	import { useStore } from "~/stores/store";

	definePageMeta({ layout: "home" });

	const { t } = useI18n();
	const network = useNetworkStore();
	const store = useStore();
	const router = useRouter();
	const target = useServerTarget();
	const {
		initServerUrl,
		fetchProjects,
		fetchNetworkSessions,
		renameProject,
		deleteProject,
		kickSession,
		joinSession,
		reconnect,
		disconnectWebSocket,
		onWsMessage
	} = useTelecatServer();
	const { servers: discoveredServers, scanning, scanPorts, setScanPorts, scanServers, validateServerUrl, selectServer } = useServerDiscovery();
	const localProjectsStore = useLocalProjects();
	const { busy: importing, importFiles } = useProjectImport();
	const { downloadProject } = useTelecatFileHandler();

	/** Stays selected when coming back from a project */
	const tab = useState<string>("dashboard-tab", () => "projects");
	/** A browser on the address of a server first picks what it is for; the dashboard is remembered for this tab */
	const isApp = isTauri();
	const dashboardChosen = useSessionStorage("telecat-dashboard-chosen", false);
	const choosesRole = computed(() => target.kind === "origin" && !dashboardChosen.value);
	const loading = ref(true);
	const authFailed = ref(false);
	const serverError = ref(false);
	const validatingCustomUrl = ref(false);
	const manualServers = ref<DiscoveredServer[]>([]);

	const passwordServer = ref<string | null>(null);
	const passwordInput = ref("");
	const passwordError = ref("");
	const passwordFormId = useId();

	const showDeleteDialog = ref(false);
	const deleteMessage = ref("");
	const pendingDeleteId = ref<string | null>(null);
	const pendingMove = ref<{ project: ProjectSummary, to: string } | null>(null);
	const importStatus = ref("");
	const dragging = ref(false);
	const showKickDialog = ref(false);
	const kickMessage = ref("");
	const pendingKickId = ref<string | null>(null);
	const infoTitle = ref("");
	const infoMessage = ref("");

	const showNameDialog = ref(false);
	const nameDialogTitle = ref("");
	const nameDialogMessage = ref("");
	const nameDialogInitial = ref("");
	const nameDialogMode = ref<"create" | "rename">("create");
	const pendingRenameId = ref<string | null>(null);

	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let unmounted = false;
	/** Only the latest refreshAll() may change the state (an unreachable server answers late) */
	let refreshRun = 0;

	onWsMessage("network:update", () => {
		fetchProjects().catch(() => {});
	});

	const localLabel = computed(() => {
		if (target.kind === "embedded") return t("dashboard.thisComputer");
		if (target.kind === "origin") return target.info?.serverName ?? "TeleCat";
		return t("dashboard.thisBrowser");
	});

	const knownServers = computed(() => {
		const byUrl = new Map<string, DiscoveredServer>();
		for (const server of [...manualServers.value, ...discoveredServers.value]) byUrl.set(server.url, server);
		return [...byUrl.values()];
	});

	const currentServerLabel = computed(() => {
		if (!network.serverUrl) return localLabel.value;
		return knownServers.value.find((s) => s.url === network.serverUrl)?.serverName ?? network.serverUrl;
	});

	const status = computed<{ state: "ok" | "wait" | "error" | "off", text: string }>(() => {
		if (authFailed.value) return { state: "error", text: t("auth.required") };
		if (!network.serverUrl && target.kind === "offline") return { state: "off", text: t("dashboard.offlineMode") };
		if (serverError.value) return { state: "error", text: t("dashboard.disconnected") };
		return network.connected
			? { state: "ok", text: t("dashboard.connected") }
			: { state: "wait", text: t("dashboard.connecting") };
	});

	const offlineProjects = computed<ProjectSummary[]>(() => localProjectsStore.localProjects.value.map((p) => ({
		id: p.id,
		name: p.name,
		createdAt: Date.parse(p.created_at),
		updatedAt: Date.parse(p.updated_at),
		connections: 0,
		sessions: 0
	})));

	const isOffline = computed(() => !resolveServerUrl(network.serverUrl));
	const projects = computed(() => (isOffline.value ? offlineProjects.value : network.projects));

	const tabs = computed(() => [
		{ id: "projects", label: t("dashboard.tabProjects"), icon: "projects", badge: projects.value.length },
		{ id: "server", label: t("dashboard.tabServer"), icon: "server" },
		{ id: "sessions", label: t("dashboard.tabSessions"), icon: "sessions", badge: network.networkSessions.length },
		{ id: "settings", label: t("dashboard.tabSettings"), icon: "settings" }
	]);

	/** Projects that are scrolling in some window right now */
	const playingProjects = computed(() => new Set(
		network.networkSessions.filter((session) => session.status?.playing).map((session) => session.projectId)
	));

	/** Other servers a project can be copied or moved to */
	const transferTargets = computed(() => {
		// The web UI of a server only works with that server
		if (target.kind === "origin") return null;
		const options: { value: string, label: string }[] = [];
		if (network.serverUrl && target.kind !== "offline") options.push({ value: "", label: localLabel.value });
		for (const server of knownServers.value) {
			if (server.url !== network.serverUrl) options.push({ value: server.url, label: server.serverName });
		}
		return options;
	});

	function showInfo(title: string, message: string) {
		infoTitle.value = title;
		infoMessage.value = message;
	}

	async function refreshAll() {
		const run = ++refreshRun;
		loading.value = true;
		try {
			if (isOffline.value) {
				await localProjectsStore.fetchLocalProjects();
				if (run === refreshRun) network.setNetworkSessions([]);
				return;
			}
			await Promise.all([fetchProjects(), fetchNetworkSessions()]);
			if (run !== refreshRun) return;
			authFailed.value = false;
			serverError.value = false;
		} catch (e) {
			if (run !== refreshRun) return;
			if (e instanceof AuthRequiredError) {
				authFailed.value = true;
				if (!passwordServer.value) {
					passwordInput.value = "";
					passwordError.value = "";
					passwordServer.value = e.serverUrl;
				}
			} else {
				serverError.value = true;
				console.error("Dashboard refresh failed:", e);
			}
			network.setProjects([]);
		} finally {
			if (run === refreshRun) loading.value = false;
		}
	}

	async function useServer(url: string) {
		network.setServerUrl(url);
		if (url) selectServer(url);
		authFailed.value = false;
		serverError.value = false;
		network.setProjects([]);
		network.setNetworkSessions([]);
		await refreshAll();
		if (unmounted) return;
		if (isOffline.value) disconnectWebSocket();
		else joinSession("control");
	}

	function changeScanPorts(ports: number[]) {
		setScanPorts(ports);
		scanServers().catch(() => {});
	}

	async function connectCustomServer(candidate: string) {
		validatingCustomUrl.value = true;
		try {
			const server = await validateServerUrl(candidate);
			if (!server) {
				showInfo(t("common.error"), t("dashboard.customServerUrlInvalid"));
				return;
			}
			server.source = "manual";
			manualServers.value = [...manualServers.value.filter((s) => s.url !== server.url), server];
			await useServer(server.url);
		} finally {
			validatingCustomUrl.value = false;
		}
	}

	async function submitPassword() {
		const url = passwordServer.value;
		if (!url) return;
		passwordError.value = "";
		try {
			if (await loginToServer(url, passwordInput.value)) {
				passwordServer.value = null;
				passwordInput.value = "";
				await refreshAll();
				reconnect();
			} else {
				passwordError.value = t("auth.wrong");
			}
		} catch {
			passwordError.value = t("dashboard.customServerUrlInvalid");
		}
	}

	/** Others see the new name right away */
	function announceName() {
		if (!isOffline.value) joinSession("control");
	}

	// ---------- projects ----------

	const pendingOpen = ref<{ project: ProjectSummary, role: "host" | "client" } | null>(null);

	/** Asks whose settings to use, unless that is remembered for the project */
	function requestOpen(project: ProjectSummary, role: "host" | "client") {
		const look = rememberedLook(project.id);
		if (look) openProject(project.id, role, look);
		else pendingOpen.value = { project, role };
	}

	function confirmOpen(look: ProjectLook, remember: boolean) {
		const open = pendingOpen.value;
		pendingOpen.value = null;
		if (!open) return;
		if (remember) rememberLook(open.project.id, look);
		openProject(open.project.id, open.role, look);
	}

	async function openProject(id: string, role: "host" | "client" = "host", look: ProjectLook = "project") {
		store.setClientMode(role === "client");
		const query: Record<string, string> = {};
		if (network.serverUrl) query.server = network.serverUrl;
		if (role === "client") query.role = "client";
		if (look === "device") query.settings = "device";
		await router.push({ path: `/project/${id}`, query });
	}

	function onNewProject() {
		nameDialogMode.value = "create";
		nameDialogTitle.value = t("dashboard.newProjectTitle");
		nameDialogMessage.value = t("dashboard.enterProjectNameHint");
		nameDialogInitial.value = "";
		showNameDialog.value = true;
	}

	function onRenameProject(id: string, name: string) {
		pendingRenameId.value = id;
		nameDialogMode.value = "rename";
		nameDialogTitle.value = t("dashboard.renameProjectTitle");
		nameDialogMessage.value = t("dashboard.renameProjectMessage");
		nameDialogInitial.value = name;
		showNameDialog.value = true;
	}

	async function onNameConfirmed(name: string) {
		showNameDialog.value = false;
		try {
			if (nameDialogMode.value === "create") {
				const id = await createProjectFromData(name, null, network.serverUrl);
				await openProject(id);
				return;
			}
			const id = pendingRenameId.value;
			pendingRenameId.value = null;
			if (!id) return;
			if (isOffline.value) await localProjectsStore.renameLocalProject(id, name);
			else await renameProject(id, name);
		} catch (e) {
			showInfo(t("common.error"), String((e as Error).message ?? e));
		}
	}

	function onDeleteProject(id: string, name: string) {
		pendingDeleteId.value = id;
		deleteMessage.value = t("dashboard.deleteProjectMessage", { name });
		showDeleteDialog.value = true;
	}

	async function confirmDelete() {
		showDeleteDialog.value = false;
		const id = pendingDeleteId.value;
		pendingDeleteId.value = null;
		if (!id) return;
		try {
			if (isOffline.value) await deleteProjectOn(id, network.serverUrl);
			else await deleteProject(id);
		} catch (e) {
			showInfo(t("common.error"), String((e as Error).message ?? e));
		}
	}

	async function onDownload(id: string, name: string) {
		try {
			await downloadProject(id, name, network.serverUrl);
		} catch (e) {
			showInfo(t("common.error"), String((e as Error).message ?? e));
		}
	}

	function onTransfer(project: ProjectSummary, action: "copy" | "move", to: string) {
		// Windows that have the project open lose it when it moves
		if (action === "move" && project.connections > 0) pendingMove.value = { project, to };
		else transfer(project, action, to);
	}

	function confirmMove() {
		const move = pendingMove.value;
		pendingMove.value = null;
		if (move) transfer(move.project, "move", move.to);
	}

	async function transfer({ id, name }: ProjectSummary, action: "copy" | "move", to: string) {
		const server = transferTargets.value?.find((o) => o.value === to)?.label ?? to;
		// The selected server can change while this runs
		const from = network.serverUrl;
		try {
			await copyProject(id, name, from, to);
		} catch (e) {
			if (e instanceof AuthRequiredError) passwordServer.value = e.serverUrl;
			else showInfo(t("common.error"), String((e as Error).message ?? e));
			return;
		}
		if (action === "copy") {
			showInfo(t("dashboard.copyTo"), t("dashboard.copied", { name, server }));
			return;
		}
		try {
			await deleteProjectOn(id, from);
			showInfo(t("dashboard.moveTitle"), t("dashboard.moved", { name, server }));
		} catch (e) {
			console.error("Deleting the moved project failed:", e);
			showInfo(t("common.error"), t("dashboard.moveKept", { name, server }));
		}
		await refreshAll();
	}

	// ---------- import (button or drag and drop) ----------

	let statusTimer: ReturnType<typeof setTimeout> | undefined;

	function importProjects(files: File[]) {
		return importFiles(files, {
			server: network.serverUrl,
			onDone: async (created) => {
				tab.value = "projects";
				importStatus.value = t("projectImport.done", { names: created.map((project) => project.name).join(", ") });
				clearTimeout(statusTimer);
				statusTimer = setTimeout(() => {
					importStatus.value = "";
				}, 8000);
				await refreshAll();
			}
		});
	}

	async function onImport() {
		await importProjects(await pickProjectFiles(`${PROJECT_ACCEPT},${IMPORT_ACCEPT}`, true));
	}

	function hasFiles(event: DragEvent) {
		return !!event.dataTransfer?.types.includes("Files");
	}

	// The whole window is the drop area, so a file dropped beside the list does not replace the app
	useEventListener(window, "dragover", (event) => {
		if (!hasFiles(event)) return;
		event.preventDefault();
		event.dataTransfer!.dropEffect = "copy";
		dragging.value = true;
	});

	useEventListener(window, "dragleave", (event) => {
		// Without a related target the pointer left the window
		if (!event.relatedTarget) dragging.value = false;
	});

	useEventListener(window, "drop", (event) => {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragging.value = false;
		importProjects([...event.dataTransfer!.files]);
	});

	// ---------- sessions ----------

	function onKickSession(instanceId: string, instanceName: string) {
		pendingKickId.value = instanceId;
		kickMessage.value = t("dashboard.kickSessionMessage", { name: instanceName });
		showKickDialog.value = true;
	}

	async function confirmKick() {
		showKickDialog.value = false;
		const instanceId = pendingKickId.value;
		pendingKickId.value = null;
		if (!instanceId) return;
		try {
			await kickSession(instanceId);
		} catch (e) {
			console.error("Kick session failed:", e);
		}
	}

	onMounted(async () => {
		initServerUrl();
		await initServerTarget();
		if (unmounted) return;
		if (target.kind === "origin") network.setServerUrl("");
		if (network.serverUrl && !knownServers.value.some((s) => s.url === network.serverUrl)) {
			const server = await validateServerUrl(network.serverUrl);
			if (unmounted) return;
			if (server) manualServers.value = [server];
		}
		if (target.kind === "embedded" && target.localUrl) {
			try {
				await migrateLegacyLocalProjects(target.localUrl);
			} catch (e) {
				console.error("Migration of local projects failed:", e);
			}
			if (unmounted) return;
		}
		await refreshAll();
		if (unmounted) return;
		if (!isOffline.value) joinSession("control");
		if (target.kind !== "origin" && await canScanUnasked()) scanServers().catch(() => {});
		if (unmounted) return;
		pollTimer = setInterval(() => {
			if (isOffline.value || authFailed.value) return;
			fetchProjects().catch(() => {});
			fetchNetworkSessions().catch(() => {});
			if (target.kind === "embedded") refreshLocalInfo().catch(() => {});
		}, 5000);
	});

	onUnmounted(() => {
		unmounted = true;
		clearInterval(pollTimer);
		clearTimeout(statusTimer);
	});
</script>
