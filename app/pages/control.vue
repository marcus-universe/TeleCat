<template>
	<div class="control-page">
		<header class="control-header">
			<h1>{{ t("control.title") }}</h1>
			<p>{{ t("control.subtitle") }}</p>
		</header>

		<section class="control-section client-tabs-section">
			<div class="client-tabs-row">
				<div class="client-tabs-scroll" role="group" :aria-label="t('control.selectClient')">
					<button
						v-for="client in displayClients"
						:key="client.instanceId"
						type="button"
						class="client-tab"
						:class="{ offline: client.online === false }"
						:aria-pressed="selectedClientId === client.instanceId"
						@click="selectClient(client.instanceId)"
					>
						<span class="client-tab-name">{{ client.instanceName }}</span>
						<span class="client-tab-project">{{ client.projectName }}{{ pageLabel(client) }}</span>
						<span class="client-tab-status">{{ client.online === false ? t("control.offline") : t("control.online") }}</span>
					</button>
				</div>
				<UiIconButton icon="refresh-rounded" variant="solid" :label="t('control.refresh')" @click="refreshClients" />
			</div>
		</section>

		<section v-if="selectedClient" class="control-section">
			<label for="switch-project">{{ t("control.switchProject") }}</label>
			<select id="switch-project" v-model="switchProjectId" class="ui-select" @change="onSwitchProject">
				<option value="" disabled>
					{{ t("control.selectProject") }}
				</option>
				<option v-for="project in network.projects" :key="project.id" :value="project.id">
					{{ project.name }}
				</option>
			</select>
		</section>

		<section v-if="selectedClient && clientPages.length" class="control-section">
			<label for="switch-page">{{ t("control.switchPage") }}</label>
			<select id="switch-page" :value="selectedClient.pageId ?? ''" class="ui-select" @change="onSwitchPage(($event.target as HTMLSelectElement).value)">
				<option v-for="page in clientPages" :key="page.id" :value="page.id">
					{{ page.name }}
				</option>
			</select>
		</section>

		<section v-if="selectedClient" class="control-buttons" :aria-label="t('nav.playback')">
			<div class="control-row">
				<button type="button" class="control-btn control-btn--up" @click="send('scrollUp')">
					<DesignIcons icon="scrollup" />
					<span class="control-btn__label">{{ t("control.scrollUp") }}</span>
				</button>
				<button type="button" class="control-btn control-btn--down" @click="send('scrollDown')">
					<DesignIcons icon="scrolldown" />
					<span class="control-btn__label">{{ t("control.scrollDown") }}</span>
				</button>
			</div>

			<div class="control-row">
				<button type="button" class="control-btn play" @click="send('play')">
					<DesignIcons icon="play" />
					<span>{{ t("control.play") }}</span>
				</button>
				<button type="button" class="control-btn stop" @click="send('stop')">
					<DesignIcons icon="stop" />
					<span>{{ t("control.stop") }}</span>
				</button>
			</div>

			<div class="control-row">
				<button type="button" class="control-btn control-btn--start" @click="send('jumpStart')">
					<DesignIcons icon="jumpstart" />
					<span class="control-btn__label">{{ t("control.jumpStart") }}</span>
				</button>
				<button type="button" class="control-btn control-btn--end" @click="send('jumpEnd')">
					<DesignIcons icon="jumpend" />
					<span class="control-btn__label">{{ t("control.jumpEnd") }}</span>
				</button>
			</div>

			<div class="control-row">
				<button type="button" class="control-btn direction-btn" @click="send('toggleDirection')">
					<DesignIcons icon="direction" />
					<span class="control-btn__label">{{ t("control.toggleDirection") }}</span>
				</button>
			</div>
		</section>

		<section v-if="selectedClient" class="control-section control-settings-section">
			<ControlClientStyling v-model="clientStyle" />
		</section>

		<section v-if="displayClients.length === 0" class="control-empty">
			{{ t("control.noClients") }}
		</section>
		<section v-else-if="!selectedClient" class="control-empty">
			{{ t("control.selectClientHint") }}
		</section>
	</div>
</template>

<script lang="ts" setup>
	import type { ClientStyleModel } from "~/components/Layout/ControlClientStyling.vue";
	import type { PageInfo } from "~/composables/project/projectDoc";
	import type { ControlCommand } from "~/composables/useTelecatServer";
	import type { NetworkSession } from "~/stores/network";
	import * as Y from "yjs";
	import { useNetworkStore } from "@/stores/network";
	import ControlClientStyling from "~/components/Layout/ControlClientStyling.vue";
	import { base64ToBytes, listPages } from "~/composables/project/projectDoc";
	import {
		loadControlClientStyle,
		persistControlClientStyle
	} from "~/composables/useClientStylePersistence";

	definePageMeta({ layout: "home" });

	const { t } = useI18n();
	const network = useNetworkStore();
	const {
		initServerUrl,
		connectWebSocket,
		requestClientsList,
		sendControlCommand,
		sendControlStyle,
		sendSwitchProject,
		sendControlPage,
		getProjectState,
		requestClientState,
		onWsMessage,
		fetchNetworkSessions,
		fetchProjects
	} = useTelecatServer();

	const selectedClientId = ref("");
	const switchProjectId = ref("");
	const isHydrating = ref(false);
	let pollTimer: ReturnType<typeof setInterval> | null = null;
	let styleDebounce: ReturnType<typeof setTimeout> | null = null;

	function defaultClientStyle(): ClientStyleModel {
		return {
			speed: 80,
			fontScale: 3,
			sidePadding: 6.4,
			mirroredX: false,
			mirroredY: false,
			rotation: 0,
			colorText: "#eeeeee",
			colorBackground: "0, 0, 0",
			colorTheme: "#eeeeee",
			colorHighlight: "#6038FF",
			h1Scale: 4.5,
			h2Scale: 3.5,
			h3Scale: 2.5,
			pSize: 1.5,
			pSpacing: 1,
			pLineHeight: 1.5
		};
	}

	const clientStyle = ref<ClientStyleModel>(defaultClientStyle());

	const displayClients = computed(() => network.connectedClients);
	const clientPages = ref<PageInfo[]>([]);
	const pagesByProject = reactive(new Map<string, PageInfo[]>());

	/** Page names of a project (read once from its current state) */
	async function loadPages(projectId: string | null | undefined) {
		if (!projectId) return [];
		if (!pagesByProject.has(projectId)) {
			try {
				const { state } = await getProjectState(projectId);
				const doc = new Y.Doc();
				Y.applyUpdate(doc, base64ToBytes(state));
				pagesByProject.set(projectId, listPages(doc));
				doc.destroy();
			} catch {
				pagesByProject.set(projectId, []);
			}
		}
		return pagesByProject.get(projectId) ?? [];
	}

	function pageLabel(client: NetworkSession) {
		const pages = client.projectId ? pagesByProject.get(client.projectId) : null;
		const page = pages?.find((p) => p.id === client.pageId);
		return page ? ` · ${page.name}` : "";
	}

	const selectedClient = computed(() =>
		displayClients.value.find((c) => c.instanceId === selectedClientId.value) ?? null
	);

	function onSwitchPage(pageId: string) {
		const client = selectedClient.value;
		if (!client?.projectId || !pageId) return;
		sendControlPage(client.instanceId, client.projectId, pageId);
	}

	function applyPayloadToStyle(payload: Record<string, unknown>) {
		isHydrating.value = true;
		const current = defaultClientStyle();
		clientStyle.value = {
			speed: (payload.speed as number) ?? current.speed,
			fontScale: (payload.fontScale as number) ?? current.fontScale,
			sidePadding: (payload.sidePadding as number) ?? current.sidePadding,
			mirroredX: (payload.mirroredX as boolean) ?? current.mirroredX,
			mirroredY: (payload.mirroredY as boolean) ?? current.mirroredY,
			rotation: payload.rotation !== undefined ? normalizeRotation(payload.rotation) : current.rotation,
			colorText: (payload.colorText as string) ?? current.colorText,
			colorBackground: (payload.colorBackground as string) ?? current.colorBackground,
			colorTheme: (payload.colorTheme as string) ?? current.colorTheme,
			colorHighlight: (payload.colorHighlight as string) ?? current.colorHighlight,
			h1Scale: (payload.h1Scale as number) ?? current.h1Scale,
			h2Scale: (payload.h2Scale as number) ?? current.h2Scale,
			h3Scale: (payload.h3Scale as number) ?? current.h3Scale,
			pSize: (payload.pSize as number) ?? current.pSize,
			pSpacing: (payload.pSpacing as number) ?? current.pSpacing,
			pLineHeight: (payload.pLineHeight as number) ?? current.pLineHeight
		};
		switchProjectId.value = (payload.projectId as string) ?? selectedClient.value?.projectId ?? "";
		nextTick(() => {
			isHydrating.value = false;
		});
	}

	function selectClient(instanceId: string) {
		selectedClientId.value = instanceId;
		const client = displayClients.value.find((c) => c.instanceId === instanceId);
		switchProjectId.value = client?.projectId ?? "";

		const savedStyle = loadControlClientStyle(instanceId);
		if (savedStyle) {
			isHydrating.value = true;
			clientStyle.value = { ...defaultClientStyle(), ...savedStyle };
			nextTick(() => {
				isHydrating.value = false;
			});
		}

		requestClientState(instanceId);
	}

	function buildStylePayload(): Record<string, unknown> {
		const s = clientStyle.value;
		return {
			speed: s.speed,
			fontScale: s.fontScale,
			sidePadding: s.sidePadding,
			mirroredX: s.mirroredX,
			mirroredY: s.mirroredY,
			rotation: s.rotation,
			colorText: s.colorText,
			colorBackground: s.colorBackground,
			colorTheme: s.colorTheme,
			colorHighlight: s.colorHighlight,
			h1Scale: s.h1Scale,
			h2Scale: s.h2Scale,
			h3Scale: s.h3Scale,
			pSize: s.pSize,
			pSpacing: s.pSpacing,
			pLineHeight: s.pLineHeight
		};
	}

	function liveSendStyle() {
		if (isHydrating.value || !selectedClient.value) return;
		persistControlClientStyle(selectedClient.value.instanceId, clientStyle.value);
		sendControlStyle(buildStylePayload(), {
			projectId: selectedClient.value.projectId ?? undefined,
			targetInstanceId: selectedClient.value.instanceId
		});
	}

	function send(command: ControlCommand) {
		if (!selectedClient.value?.projectId) return;
		sendControlCommand(command, {
			projectId: selectedClient.value.projectId,
			targetInstanceId: selectedClient.value.instanceId
		});
	}

	function onSwitchProject() {
		if (!selectedClient.value || !switchProjectId.value) return;
		sendSwitchProject(selectedClient.value.instanceId, switchProjectId.value);
	}

	function refreshClients() {
		pagesByProject.clear();
		requestClientsList();
		fetchNetworkSessions().catch(() => {});
		fetchProjects().catch(() => {});
	}

	onWsMessage("client:state:response", (data) => {
		if (data.instanceId !== selectedClientId.value) return;
		if (data.payload && typeof data.payload === "object") {
			applyPayloadToStyle({
				...(data.payload as Record<string, unknown>),
				projectId: data.projectId
			});
		}
	});

	onMounted(() => {
		initServerUrl();
		connectWebSocket("control");
		onWsMessage("clients:list", () => {});
		onWsMessage("network:update", () => {
			requestClientsList();
		});
		refreshClients();
		pollTimer = setInterval(() => requestClientsList(), 3000);
	});

	onUnmounted(() => {
		if (pollTimer) clearInterval(pollTimer);
		if (styleDebounce) clearTimeout(styleDebounce);
	});

	watch(displayClients, (clients) => {
		if (clients.length === 0) {
			selectedClientId.value = "";
			return;
		}
		if (!clients.some((c) => c.instanceId === selectedClientId.value)) {
			selectClient(clients[0].instanceId);
		}
	}, { immediate: true });

	watch(() => [selectedClient.value?.projectId, displayClients.value.map((c) => c.projectId).join()] as const, async ([projectId]) => {
		await Promise.all(displayClients.value.map((c) => loadPages(c.projectId)));
		clientPages.value = await loadPages(projectId);
	}, { immediate: true });

	watch(clientStyle, () => {
		if (styleDebounce) clearTimeout(styleDebounce);
		styleDebounce = setTimeout(liveSendStyle, 150);
	}, { deep: true });
</script>
