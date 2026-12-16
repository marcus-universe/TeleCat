<template>
	<div class="dashboard">
		<!-- Where the projects live + this computer as sync server: one panel -->
		<section class="server-panel" aria-labelledby="server-heading">
			<header class="server-panel__head">
				<h1 id="server-heading">
					{{ t("dashboard.server") }}
				</h1>
				<span class="ui-badge" :class="statusBadge.class" role="status">
					{{ statusBadge.text }}
				</span>
			</header>

			<div class="server-panel__groups">
				<fieldset class="server-group">
					<legend>{{ t("dashboard.connection") }}</legend>
					<div v-if="target.kind !== 'origin'" class="server-field">
						<label for="server-select">{{ t("dashboard.serverUrl") }}</label>
						<div class="server-row">
							<select
								id="server-select"
								:value="selectValue"
								class="ui-select"
								@change="onServerSelect(($event.target as HTMLSelectElement).value)"
							>
								<option value="">
									{{ localLabel }}
								</option>
								<option v-for="server in knownServers" :key="server.url" :value="server.url">
									{{ server.auth ? "🔒 " : "" }}{{ server.label }}
								</option>
								<option :value="CUSTOM_SERVER_OPTION">
									{{ t("dashboard.customServerUrl") }}
								</option>
							</select>
							<button type="button" class="ui-btn" :class="{ spinning: scanning }" :disabled="scanning" @click="onScanServers">
								<DesignIcons icon="refresh" />
								{{ scanning ? t("dashboard.scanning") : t("dashboard.scanServers") }}
							</button>
						</div>
					</div>
					<p v-else class="server-origin">
						{{ t("dashboard.connectedTo", { name: target.info?.serverName ?? "TeleCat" }) }}
					</p>
					<form v-if="selectValue === CUSTOM_SERVER_OPTION" class="server-field" @submit.prevent="applyCustomServerUrl">
						<label for="server-custom-url">{{ t("dashboard.customServerUrl") }}</label>
						<div class="server-row">
							<input
								id="server-custom-url"
								v-model="customServerUrl"
								name="serverUrl"
								type="url"
								class="ui-input"
								autocomplete="url"
								autocorrect="off"
								autocapitalize="none"
								spellcheck="false"
								:placeholder="t('dashboard.customServerUrlPlaceholder', { port: scanPort })"
							>
							<button type="submit" class="ui-btn" :disabled="validatingCustomUrl">
								{{ validatingCustomUrl ? t("dashboard.customServerUrlChecking") : t("dashboard.customServerUrlApply") }}
							</button>
						</div>
					</form>
					<div class="server-field">
						<label :for="clientNameId">{{ t("dashboard.clientName") }}</label>
						<input
							:id="clientNameId"
							v-model="clientName"
							name="clientName"
							class="ui-input"
							type="text"
							maxlength="60"
							@change="saveClientName"
						>
					</div>
				</fieldset>

				<fieldset v-if="target.kind === 'embedded' && embedded" class="server-group">
					<legend>{{ t("share.title") }}</legend>
					<UiSwitch
						:model-value="embedded.shared"
						:label="t('share.enable')"
						:hint="t('share.enableHint')"
						:disabled="shareBusy"
						@update:model-value="onShareToggle"
					/>
					<div v-if="embedded.shared" class="server-field">
						<span class="server-label">{{ t("share.addresses") }}</span>
						<ul class="share-addresses">
							<li v-for="address in shareAddresses" :key="address">
								<code>{{ address }}</code>
							</li>
						</ul>
						<p class="ui-hint">
							{{ t("share.browserHint") }}
						</p>
					</div>
					<div class="share-credentials">
						<div class="server-field">
							<label :for="shareNameId">{{ t("share.name") }}</label>
							<input :id="shareNameId" v-model="shareName" name="serverName" class="ui-input" type="text" maxlength="60" @change="saveShareName">
						</div>
						<form class="server-field" @submit.prevent="saveSharePassword">
							<label :for="passwordFieldId">{{ embedded.auth ? t("share.passwordSet") : t("share.password") }}</label>
							<div class="server-row server-row--tight">
								<input
									:id="passwordFieldId"
									v-model="sharePassword"
									name="password"
									class="ui-input"
									type="password"
									autocomplete="new-password"
									:aria-describedby="passwordHintId"
								>
								<UiIconButton type="submit" icon="save" variant="solid" :label="t('share.savePassword')" :disabled="shareBusy" />
								<UiIconButton v-if="embedded.auth" icon="trash" variant="danger" :label="t('share.removePassword')" :disabled="shareBusy" @click="removeSharePassword" />
							</div>
						</form>
					</div>
					<p :id="passwordHintId" class="ui-hint share-hint">
						{{ embedded.auth ? t("share.firewallHint") : `${t("share.passwordPlaceholder")}. ${t("share.firewallHint")}` }}
					</p>
					<p v-if="shareError" class="share-error" role="alert">
						{{ shareError }}
					</p>
				</fieldset>
			</div>
		</section>

		<section class="dashboard-section" aria-labelledby="projects-heading">
			<div class="section-head">
				<h2 id="projects-heading">
					{{ t("dashboard.projectsOn", { server: currentServerLabel }) }}
				</h2>
				<div class="dashboard-actions">
					<button type="button" class="ui-btn" @click="refreshAll">
						{{ t("dashboard.refresh") }}
					</button>
					<button type="button" class="ui-btn ui-btn--primary" @click="onNewProject">
						<DesignIcons icon="plus" />
						{{ t("dashboard.newProject") }}
					</button>
				</div>
			</div>
			<div v-if="loading && projects.length === 0" class="dashboard-empty">
				{{ t("dashboard.loading") }}
			</div>
			<div v-else-if="projects.length === 0" class="dashboard-empty">
				{{ t("dashboard.noProjects") }}
			</div>
			<div v-else class="project-grid">
				<article v-for="project in projects" :key="project.id" class="project-card">
					<h3>
						<button type="button" class="project-open" @click="openProject(project.id)">
							{{ project.name }}
						</button>
					</h3>
					<div class="project-card-actions">
						<UiIconButton
							icon="preview"
							size="sm"
							:label="`${t('dashboard.openAsClient')}: ${project.name}`"
							@click="openProject(project.id, 'client')"
						/>
						<UiIconButton
							icon="rename"
							size="sm"
							:label="`${t('dashboard.renameProject')}: ${project.name}`"
							@click="onRenameProject(project.id, project.name)"
						/>
						<UiIconButton
							icon="trash"
							size="sm"
							variant="danger"
							:label="`${t('dashboard.deleteProject')}: ${project.name}`"
							@click="onDeleteProject(project.id, project.name)"
						/>
					</div>
					<p class="project-meta">
						{{ t("dashboard.updated") }}: {{ formatDate(project.updatedAt) }}
					</p>
					<div class="project-badges">
						<span v-if="project.connections > 0" class="ui-badge ui-badge--success">
							{{ t("dashboard.openWindows", { n: project.connections }) }}
						</span>
						<select
							v-if="copyTargets.length"
							class="ui-select ui-select--small project-copy"
							:aria-label="`${t('dashboard.copyTo')}: ${project.name}`"
							@change="onCopy(project.id, project.name, $event)"
						>
							<option value="" selected disabled>
								{{ t("dashboard.copyTo") }}
							</option>
							<option v-for="option in copyTargets" :key="option.value" :value="option.value">
								{{ option.label }}
							</option>
						</select>
					</div>
				</article>
			</div>
		</section>

		<section v-if="target.kind !== 'offline' || network.serverUrl" class="dashboard-section" aria-labelledby="sessions-heading">
			<h2 id="sessions-heading">
				{{ t("dashboard.activeSessions") }}
			</h2>
			<div v-if="network.networkSessions.length === 0" class="dashboard-empty">
				{{ t("dashboard.noSessions") }}
			</div>
			<!-- Wide table scrolls inside its own region on phones instead of widening the page -->
			<div v-else class="table-scroll" role="region" tabindex="0" aria-labelledby="sessions-heading">
				<table class="sessions-table">
					<thead>
						<tr>
							<th>{{ t("dashboard.instance") }}</th>
							<th>{{ t("dashboard.project") }}</th>
							<th>{{ t("dashboard.ipAddress") }}</th>
							<th>{{ t("dashboard.role") }}</th>
							<th>{{ t("dashboard.opened") }}</th>
							<th>{{ t("dashboard.actions") }}</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="session in network.networkSessions" :key="session.connectionId">
							<td>
								{{ session.instanceName }}
								<span v-if="session.instanceId === network.instanceId" class="ui-badge">{{ t("dashboard.you") }}</span>
							</td>
							<td>{{ session.projectName || "—" }}</td>
							<td>{{ session.ip || "—" }}</td>
							<td>
								<span class="ui-badge" :class="{ 'ui-badge--accent': session.role === 'host' }">
									{{ roleLabel(session.role) }}
								</span>
							</td>
							<td>{{ formatDate(session.openedAt) }}</td>
							<td>
								<UiIconButton
									v-if="session.instanceId !== network.instanceId"
									icon="kick"
									size="sm"
									variant="danger"
									:label="`${t('dashboard.kickSession')}: ${session.instanceName}`"
									@click="onKickSession(session.instanceId, session.instanceName)"
								/>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</section>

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
	import type { EmbeddedInfo } from "~/composables/project/serverTarget";
	import type { DiscoveredServer } from "~/composables/useServerDiscovery";
	import type { ProjectSummary } from "~/stores/network";
	import { invoke } from "@tauri-apps/api/core";
	import ConfirmDialog from "~/components/Layout/ConfirmDialog.vue";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { copyProject, createProjectFromData, migrateLegacyLocalProjects } from "~/composables/project/projectFiles";
	import { AuthRequiredError, initServerTarget, loginToServer, refreshLocalInfo, resolveServerUrl, useServerTarget } from "~/composables/project/serverTarget";
	import { useLocalProjects } from "~/composables/useLocalProjects";
	import { CUSTOM_SERVER_OPTION, useServerDiscovery } from "~/composables/useServerDiscovery";
	import { useNetworkStore } from "~/stores/network";
	import { useStore } from "~/stores/store";

	definePageMeta({ layout: "home" });

	const { t, locale } = useI18n();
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
		onWsMessage
	} = useTelecatServer();
	const { servers: discoveredServers, scanning, scanPort, scanServers, validateServerUrl, selectServer } = useServerDiscovery();
	const localProjectsStore = useLocalProjects();

	const loading = ref(true);
	const authFailed = ref(false);
	const serverError = ref(false);
	const customServerUrl = ref("");
	const customMode = ref(false);
	const validatingCustomUrl = ref(false);
	const manualServers = ref<DiscoveredServer[]>([]);
	const clientName = ref(network.instanceName);

	const passwordServer = ref<string | null>(null);
	const passwordInput = ref("");
	const passwordError = ref("");
	const passwordFormId = useId();
	const passwordFieldId = useId();
	const passwordHintId = useId();
	const clientNameId = useId();
	const shareNameId = useId();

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

	const shareBusy = ref(false);
	const shareError = ref("");
	const shareName = ref("");
	const sharePassword = ref("");

	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const embedded = computed(() => (target.kind === "embedded" ? target.info as EmbeddedInfo | null : null));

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

	const selectValue = computed(() => (customMode.value ? CUSTOM_SERVER_OPTION : network.serverUrl));

	const currentServerLabel = computed(() => {
		if (!network.serverUrl) return localLabel.value;
		return knownServers.value.find((s) => s.url === network.serverUrl)?.serverName ?? network.serverUrl;
	});

	const statusBadge = computed(() => {
		if (authFailed.value) return { class: "ui-badge--danger", text: t("auth.required") };
		if (!network.serverUrl && target.kind === "offline") return { class: "", text: t("dashboard.offlineMode") };
		if (serverError.value) return { class: "ui-badge--danger", text: t("dashboard.disconnected") };
		return network.connected
			? { class: "ui-badge--success", text: t("dashboard.connected") }
			: { class: "", text: t("dashboard.connecting") };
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

	const copyTargets = computed(() => {
		const options: { value: string, label: string }[] = [];
		if (network.serverUrl && target.kind !== "offline") options.push({ value: "", label: localLabel.value });
		for (const server of knownServers.value) {
			if (server.url !== network.serverUrl) options.push({ value: server.url, label: server.serverName });
		}
		return options;
	});

	const shareAddresses = computed(() => {
		const info = embedded.value;
		if (!info) return [];
		return info.addresses.map((address) => `http://${address}:${info.lanPort ?? 4000}`);
	});

	function formatDate(value: number) {
		return new Date(value).toLocaleString(locale.value);
	}

	function roleLabel(role: string) {
		if (role === "host") return t("dashboard.host");
		if (role === "client") return t("dashboard.client");
		return t("dashboard.controlRole");
	}

	function showInfo(title: string, message: string) {
		infoTitle.value = title;
		infoMessage.value = message;
	}

	async function refreshAll() {
		loading.value = true;
		try {
			if (isOffline.value) {
				await localProjectsStore.fetchLocalProjects();
				network.setNetworkSessions([]);
				return;
			}
			await Promise.all([fetchProjects(), fetchNetworkSessions()]);
			authFailed.value = false;
			serverError.value = false;
		} catch (e) {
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
			loading.value = false;
		}
	}

	async function useServer(url: string) {
		customMode.value = false;
		network.setServerUrl(url);
		if (url) selectServer(url);
		authFailed.value = false;
		serverError.value = false;
		network.setProjects([]);
		network.setNetworkSessions([]);
		await refreshAll();
		if (!isOffline.value) {
			joinSession("control");
			reconnect();
		}
	}

	function onServerSelect(value: string) {
		if (value === CUSTOM_SERVER_OPTION) {
			customMode.value = true;
			customServerUrl.value = network.serverUrl;
			return;
		}
		useServer(value);
	}

	async function applyCustomServerUrl() {
		const candidate = customServerUrl.value.trim();
		if (!candidate) return;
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

	async function onScanServers() {
		await scanServers();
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

	function saveClientName() {
		network.setInstanceName(clientName.value);
		clientName.value = network.instanceName;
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

	async function onCopy(id: string, name: string, event: Event) {
		const select = event.target as HTMLSelectElement;
		const to = select.value;
		select.value = "";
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

	// ---------- desktop sharing ----------

	async function runShare(task: () => Promise<EmbeddedInfo>) {
		shareBusy.value = true;
		shareError.value = "";
		try {
			target.info = await task();
			shareName.value = target.info.serverName;
		} catch (e) {
			shareError.value = String(e);
		} finally {
			shareBusy.value = false;
		}
	}

	function onShareToggle(enabled: boolean) {
		runShare(() => invoke<EmbeddedInfo>("server_set_shared", { enabled }));
	}

	function saveShareName() {
		if (!shareName.value.trim()) return;
		runShare(() => invoke<EmbeddedInfo>("server_configure", { settings: { name: shareName.value.trim() } }));
	}

	function saveSharePassword() {
		if (!sharePassword.value) {
			document.getElementById(passwordFieldId)?.focus();
			return;
		}
		const password = sharePassword.value;
		sharePassword.value = "";
		runShare(() => invoke<EmbeddedInfo>("server_configure", { settings: { password } }));
	}

	function removeSharePassword() {
		runShare(() => invoke<EmbeddedInfo>("server_configure", { settings: { password: "" } }));
	}

	onMounted(async () => {
		initServerUrl();
		await initServerTarget();
		if (target.kind === "origin") network.setServerUrl("");
		shareName.value = target.info?.serverName ?? "";
		if (network.serverUrl && !knownServers.value.some((s) => s.url === network.serverUrl)) {
			const server = await validateServerUrl(network.serverUrl);
			if (server) manualServers.value = [server];
		}
		onWsMessage("network:update", () => {
			fetchProjects().catch(() => {});
		});
		if (target.kind === "embedded" && target.localUrl) {
			try {
				await migrateLegacyLocalProjects(target.localUrl);
			} catch (e) {
				console.error("Migration of local projects failed:", e);
			}
		}
		await refreshAll();
		if (!isOffline.value) joinSession("control");
		if (target.kind !== "origin") scanServers().catch(() => {});
		pollTimer = setInterval(() => {
			if (isOffline.value || authFailed.value) return;
			fetchProjects().catch(() => {});
			fetchNetworkSessions().catch(() => {});
			if (target.kind === "embedded") refreshLocalInfo().catch(() => {});
		}, 5000);
	});

	onUnmounted(() => {
		if (pollTimer) clearInterval(pollTimer);
	});
</script>
