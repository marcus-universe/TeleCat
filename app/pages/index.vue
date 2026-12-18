<template>
	<div class="dashboard">
		<!-- Only visible when the daily check found a newer version -->
		<LayoutUpdatePanel banner />
		<h1 class="visually-hidden">
			{{ t("nav.dashboard") }}
		</h1>
		<UiTabs v-model="tab" class="dashboard-tabs" :tabs="tabs" :label="t('nav.dashboard')">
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
						<button type="button" class="ui-btn ui-btn--primary" @click="onNewProject">
							<DesignIcons icon="plus" />
							{{ t("dashboard.newProject") }}
						</button>
					</div>
				</div>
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
						:copy-targets="copyTargets"
						@open="openProject(project.id, $event)"
						@rename="onRenameProject(project.id, project.name)"
						@remove="onDeleteProject(project.id, project.name)"
						@copy="onCopy(project.id, project.name, $event)"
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
					:scan-port="scanPort"
					:connecting="validatingCustomUrl"
					@select="useServer"
					@custom="connectCustomServer"
					@scan="scanServers"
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
		</UiTabs>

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
	import type { DiscoveredServer } from "~/composables/useServerDiscovery";
	import type { ProjectSummary } from "~/stores/network";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { copyProject, createProjectFromData, migrateLegacyLocalProjects } from "~/composables/project/projectFiles";
	import { AuthRequiredError, initServerTarget, loginToServer, refreshLocalInfo, resolveServerUrl, useServerTarget } from "~/composables/project/serverTarget";
	import { useLocalProjects } from "~/composables/useLocalProjects";
	import { canScanUnasked, useServerDiscovery } from "~/composables/useServerDiscovery";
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
	const { servers: discoveredServers, scanning, scanPort, scanServers, validateServerUrl, selectServer } = useServerDiscovery();
	const localProjectsStore = useLocalProjects();

	/** Stays selected when coming back from a project */
	const tab = useState<string>("dashboard-tab", () => "projects");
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
		{ id: "sessions", label: t("dashboard.tabSessions"), icon: "sessions", badge: network.networkSessions.length }
	]);

	/** Projects that are scrolling in some window right now */
	const playingProjects = computed(() => new Set(
		network.networkSessions.filter((session) => session.status?.playing).map((session) => session.projectId)
	));

	const copyTargets = computed(() => {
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

	async function openProject(id: string, role: "host" | "client" = "host") {
		store.setClientMode(role === "client");
		const query: Record<string, string> = {};
		if (network.serverUrl) query.server = network.serverUrl;
		if (role === "client") query.role = "client";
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
			if (isOffline.value) {
				await localProjectsStore.deleteLocalProject(id);
				indexedDB.deleteDatabase(`telecat-${id}`);
			} else {
				await deleteProject(id);
			}
		} catch (e) {
			showInfo(t("common.error"), String((e as Error).message ?? e));
		}
	}

	async function onCopy(id: string, name: string, to: string) {
		const label = copyTargets.value.find((o) => o.value === to)?.label ?? to;
		try {
			await copyProject(id, name, network.serverUrl, to);
			showInfo(t("dashboard.copyTo"), t("dashboard.copied", { name, server: label }));
		} catch (e) {
			if (e instanceof AuthRequiredError) {
				passwordServer.value = e.serverUrl;
				return;
			}
			showInfo(t("common.error"), String((e as Error).message ?? e));
		}
	}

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
	});
</script>
