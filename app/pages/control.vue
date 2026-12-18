<template>
	<div class="control-page remote" :class="{ 'has-transport': outputs.length > 0 }">
		<header class="remote-header">
			<UiIconButton icon="back" size="lg" :label="t('remote.back')" @click="goBack" />
			<div class="remote-header__text">
				<h1>{{ t("control.title") }}</h1>
				<p class="remote-header__status">
					<span class="remote-dot" :class="{ 'is-on': network.connected }" aria-hidden="true" />
					{{ network.connected ? t("remote.connected", { n: clients.length }) : t("remote.disconnected") }}
				</p>
			</div>
			<UiIconButton icon="refresh-rounded" size="lg" :label="t('control.refresh')" @click="refreshClients" />
		</header>

		<p v-if="clients.length === 0" class="control-empty">
			{{ t("remote.noTargets") }}
		</p>

		<section v-else class="remote-targets" :aria-labelledby="targetsId">
			<div class="remote-targets__head">
				<h2 :id="targetsId">
					{{ t("remote.targets") }}
				</h2>
				<label class="remote-check remote-check--all">
					<input
						type="checkbox"
						:checked="allSelected"
						:indeterminate="selected.size > 0 && !allSelected"
						@change="toggleAll(($event.target as HTMLInputElement).checked)"
					>
					<span>{{ t("remote.selectAll") }}</span>
				</label>
			</div>
			<p class="ui-hint">
				{{ t("remote.targetsHint") }}
			</p>

			<ul class="remote-targets__list">
				<li v-for="client in clients" :key="client.instanceId" class="remote-card" :class="{ 'is-selected': hasSelection(client.instanceId) }">
					<div class="remote-card__head">
						<DesignIcons :icon="client.role === 'client' ? 'preview' : 'monitor'" />
						<div class="remote-card__title">
							<h3>{{ client.instanceName }}</h3>
							<p>{{ client.role === "client" ? t("remote.roleClient") : t("remote.roleHost") }}</p>
						</div>
					</div>

					<label class="ui-field remote-card__project">
						<span>{{ t("remote.project") }}</span>
						<select class="ui-select" :value="client.projectId ?? ''" @change="onSwitchProject(client, ($event.target as HTMLSelectElement).value)">
							<option v-if="!network.projects.some((p) => p.id === client.projectId)" :value="client.projectId ?? ''">
								{{ client.projectName ?? "–" }}
							</option>
							<option v-for="project in network.projects" :key="project.id" :value="project.id">
								{{ project.name }}
							</option>
						</select>
					</label>

					<ul class="remote-outputs" :aria-label="t('remote.outputs', { name: client.instanceName })">
						<li v-for="output in outputsOf(client.instanceId)" :key="output.key" class="remote-output" :class="{ 'is-selected': selected.has(output.key) }">
							<label class="remote-check remote-output__select">
								<input type="checkbox" :checked="selected.has(output.key)" @change="toggle(output.key, ($event.target as HTMLInputElement).checked)">
								<span class="remote-output__name">{{ output.label }}</span>
							</label>
							<span class="remote-state" :class="{ 'is-playing': output.playing }">
								<DesignIcons :icon="output.playing ? 'play' : 'stop'" />
								<span>{{ output.playing ? t("remote.playing") : t("remote.stopped") }} · {{ formatSpeed(output.speed) }}</span>
							</span>
							<select
								v-if="output.pages.length"
								class="ui-select remote-output__page"
								:aria-label="t('remote.pageOf', { name: `${client.instanceName} – ${output.label}` })"
								:value="output.pageValue"
								@change="onSwitchPage(output, ($event.target as HTMLSelectElement).value)"
							>
								<option v-if="output.projectorId" :value="FOLLOW">
									{{ t("remote.followMain") }}
								</option>
								<option v-for="page in output.pages" :key="page.id" :value="page.id">
									{{ page.name }}
								</option>
							</select>
						</li>
					</ul>
				</li>
			</ul>
		</section>

		<section v-if="singleOutput && singleBookmarks.length" class="remote-bookmarks" :aria-labelledby="bookmarksId">
			<h2 :id="bookmarksId">
				{{ t("bookmarks.title") }}
			</h2>
			<ul class="remote-bookmarks__list">
				<li v-for="bookmark in singleBookmarks" :key="bookmark.id">
					<button type="button" class="ui-btn" @click="send('gotoBookmark', bookmark.id)">
						<DesignIcons icon="bookmark" />{{ bookmark.name }}
					</button>
				</li>
			</ul>
		</section>

		<section v-if="styleClient" class="control-section control-settings-section">
			<ControlClientStyling v-model="clientStyle" />
		</section>

		<!-- Transport: acts on every selected output. Fixed to the bottom edge (thumb zone on phones). -->
		<section v-if="outputs.length" class="remote-transport" :aria-labelledby="transportId">
			<h2 :id="transportId" class="visually-hidden">
				{{ t("nav.playback") }}
			</h2>
			<p class="remote-transport__summary" role="status">
				{{ selectionSummary }}
			</p>
			<div class="remote-transport__grid">
				<button type="button" class="remote-btn remote-btn--start" :aria-disabled="noSelection" :title="t('remote.jumpStart')" @click="send('jumpStart')">
					<DesignIcons icon="jumpstart" /><span class="remote-btn__label">{{ t("remote.jumpStart") }}</span>
				</button>
				<button type="button" class="remote-btn remote-btn--up" :aria-disabled="noMainSelection" :title="t('remote.scrollUp')" @click="send('scrollUp')">
					<DesignIcons icon="scrollup" /><span class="remote-btn__label">{{ t("remote.scrollUp") }}</span>
				</button>
				<button type="button" class="remote-btn remote-btn--down" :aria-disabled="noMainSelection" :title="t('remote.scrollDown')" @click="send('scrollDown')">
					<DesignIcons icon="scrolldown" /><span class="remote-btn__label">{{ t("remote.scrollDown") }}</span>
				</button>
				<button type="button" class="remote-btn remote-btn--end" :aria-disabled="noSelection" :title="t('remote.jumpEnd')" @click="send('jumpEnd')">
					<DesignIcons icon="jumpend" /><span class="remote-btn__label">{{ t("remote.jumpEnd") }}</span>
				</button>
				<button type="button" class="remote-btn remote-btn--direction" :aria-disabled="noSelection" :title="t('remote.direction')" @click="send('toggleDirection')">
					<DesignIcons icon="direction" /><span class="remote-btn__label">{{ t("remote.direction") }}</span>
				</button>

				<button type="button" class="remote-btn remote-btn--play" :aria-disabled="noSelection" @click="send('play')">
					<DesignIcons icon="play" /><span>{{ t("control.play") }}</span>
				</button>
				<button type="button" class="remote-btn remote-btn--stop" :aria-disabled="noSelection" @click="send('stop')">
					<DesignIcons icon="stop" /><span>{{ t("control.stop") }}</span>
				</button>

				<div class="remote-speed" role="group" :aria-label="t('settings.speed')">
					<button type="button" class="remote-btn" :aria-disabled="noSelection" :aria-label="t('remote.slower')" :title="t('remote.slower')" @click="send('speedDown')">
						<DesignIcons icon="minus" />
					</button>
					<output class="remote-speed__value" :aria-label="t('settings.speed')">
						<DesignIcons icon="speed" />{{ speedLabel }}
					</output>
					<button type="button" class="remote-btn" :aria-disabled="noSelection" :aria-label="t('remote.faster')" :title="t('remote.faster')" @click="send('speedUp')">
						<DesignIcons icon="plus" />
					</button>
				</div>

				<div class="remote-pages" role="group" :aria-label="t('pages.title')">
					<button type="button" class="remote-btn" :aria-disabled="noMainSelection" :title="t('remote.prevPage')" @click="send('prevPage')">
						<DesignIcons icon="chevron" customclass="is-prev" /><span class="remote-btn__label">{{ t("remote.prevPage") }}</span>
					</button>
					<button type="button" class="remote-btn" :aria-disabled="noMainSelection" :title="t('remote.nextPage')" @click="send('nextPage')">
						<span class="remote-btn__label">{{ t("remote.nextPage") }}</span><DesignIcons icon="chevron" customclass="is-next" />
					</button>
				</div>
			</div>
		</section>
	</div>
</template>

<script lang="ts" setup>
	import type { ClientStyleModel } from "~/components/Layout/ControlClientStyling.vue";
	import type { RemoteCommand, StatusPage } from "~/composables/project/remoteProtocol";
	import type { NetworkSession } from "~/stores/network";
	import { useNetworkStore } from "@/stores/network";
	import ControlClientStyling from "~/components/Layout/ControlClientStyling.vue";
	import { PAGE_LEVEL_COMMANDS } from "~/composables/project/remoteProtocol";
	import { initServerTarget } from "~/composables/project/serverTarget";
	import {
		loadControlClientStyle,
		persistControlClientStyle
	} from "~/composables/useClientStylePersistence";

	definePageMeta({ layout: "home" });

	/**
	 * Remote control. Every TeleCat instance on the server is a card; its
	 * outputs (main window and each projector that shows its own page) can be
	 * selected individually or together. The transport acts on the selection.
	 */
	const { t, n } = useI18n();
	const router = useRouter();
	const network = useNetworkStore();
	const {
		initServerUrl,
		joinSession,
		requestClientsList,
		sendControlCommand,
		sendControlStyle,
		sendSwitchProject,
		sendControlPage,
		requestClientState,
		onWsMessage,
		fetchNetworkSessions,
		fetchProjects,
		goToDashboard
	} = useTelecatServer();

	const targetsId = useId();
	const bookmarksId = useId();
	const transportId = useId();
	/** Page select value of a projector that follows the main window */
	const FOLLOW = "";

	interface Output {
		key: string
		instanceId: string
		projectId: string | null
		/** null = main window */
		projectorId: string | null
		label: string
		pageId: string | null
		pageValue: string
		pages: StatusPage[]
		playing: boolean
		speed: number
	}

	const clients = computed(() => network.connectedClients);

	const outputs = computed<Output[]>(() => clients.value.flatMap((client) => {
		const status = client.status;
		const pages = status?.pages ?? [];
		const pageOf = (pageId: string | null) => pages.find((p) => p.id === pageId);
		const mainPage = status?.pageId ?? client.pageId;
		const main: Output = {
			key: client.instanceId,
			instanceId: client.instanceId,
			projectId: client.projectId,
			projectorId: null,
			label: t("remote.mainWindow"),
			pageId: mainPage,
			pageValue: mainPage ?? "",
			pages,
			playing: status?.playing ?? false,
			speed: status?.speed ?? 0
		};
		const projectors = (status?.projectors ?? []).filter((p) => p.open).map((p): Output => ({
			key: `${client.instanceId}::${p.id}`,
			instanceId: client.instanceId,
			projectId: client.projectId,
			projectorId: p.id,
			label: p.name,
			pageId: p.pageId,
			pageValue: p.followsMain ? FOLLOW : p.pageId ?? FOLLOW,
			pages,
			playing: pageOf(p.pageId)?.playing ?? false,
			speed: pageOf(p.pageId)?.speed ?? 0
		}));
		return [main, ...projectors];
	}));

	function outputsOf(instanceId: string) {
		return outputs.value.filter((o) => o.instanceId === instanceId);
	}

	// ---------- selection ----------

	const selected = reactive(new Set<string>());
	const selectedOutputs = computed(() => outputs.value.filter((o) => selected.has(o.key)));
	const allSelected = computed(() => outputs.value.length > 0 && outputs.value.every((o) => selected.has(o.key)));
	const noSelection = computed(() => selectedOutputs.value.length === 0);
	/** Scrolling by a step and switching pages need a main window */
	const noMainSelection = computed(() => !selectedOutputs.value.some((o) => !o.projectorId));
	const singleOutput = computed(() => (selectedOutputs.value.length === 1 ? selectedOutputs.value[0]! : null));

	function toggle(key: string, on: boolean) {
		if (on) selected.add(key);
		else selected.delete(key);
	}

	function toggleAll(on: boolean) {
		selected.clear();
		if (on) outputs.value.forEach((o) => selected.add(o.key));
	}

	function hasSelection(instanceId: string) {
		return selectedOutputs.value.some((o) => o.instanceId === instanceId);
	}

	// Outputs that disappeared leave the selection; the first instance is preselected
	let preselected = false;
	watch(outputs, (list) => {
		const keys = new Set(list.map((o) => o.key));
		for (const key of [...selected]) {
			if (!keys.has(key)) selected.delete(key);
		}
		if (!preselected && list.length) {
			preselected = true;
			selected.add(list[0]!.key);
		}
	}, { immediate: true });

	const selectionSummary = computed(() => {
		const list = selectedOutputs.value;
		if (list.length === 0) return t("remote.selectFirst");
		if (allSelected.value && outputs.value.length > 1) return t("remote.controlsAll", { n: list.length });
		if (list.length === 1) {
			const client = clients.value.find((c) => c.instanceId === list[0]!.instanceId);
			return t("remote.controlsOne", { name: `${client?.instanceName ?? ""} – ${list[0]!.label}` });
		}
		return t("remote.controlsSome", { n: list.length });
	});

	function formatSpeed(speed: number) {
		return speed ? n(Math.round(speed * 10) / 10) : "–";
	}

	const speedLabel = computed(() => {
		const speeds = [...new Set(selectedOutputs.value.map((o) => o.speed))];
		return speeds.length === 1 ? formatSpeed(speeds[0]!) : "–";
	});

	const singleBookmarks = computed(() => {
		const output = singleOutput.value;
		if (!output) return [];
		const client = clients.value.find((c) => c.instanceId === output.instanceId);
		return (client?.status?.bookmarks ?? []).filter((b) => output.projectorId ? b.pageId === output.pageId : true);
	});

	// ---------- commands ----------

	function send(command: RemoteCommand, value?: string | number) {
		const list = selectedOutputs.value;
		const mains = list.filter((o) => !o.projectorId);
		if (mains.length) sendControlCommand(command, { target: mains.map((o) => o.instanceId), value });
		if (!PAGE_LEVEL_COMMANDS.includes(command)) return;
		for (const output of list) {
			// A projector on the same instance as a selected main window showing the same page is already covered
			if (!output.projectorId) continue;
			const main = mains.find((m) => m.instanceId === output.instanceId);
			if (main && main.pageId === output.pageId) continue;
			sendControlCommand(command, { target: output.instanceId, projectorId: output.projectorId, value });
		}
	}

	function onSwitchPage(output: Output, pageId: string) {
		sendControlPage(output.instanceId, output.projectId, pageId === FOLLOW && output.projectorId ? null : pageId, output.projectorId);
	}

	function onSwitchProject(client: NetworkSession, projectId: string) {
		if (projectId && projectId !== client.projectId) sendSwitchProject(client.instanceId, projectId);
	}

	function goBack() {
		if (window.history.state?.back) router.back();
		else goToDashboard();
	}

	function refreshClients() {
		requestClientsList();
		fetchNetworkSessions().catch(() => {});
		fetchProjects().catch(() => {});
	}

	// ---------- style overrides (follower instances only) ----------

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
	const isHydrating = ref(false);
	let styleDebounce: ReturnType<typeof setTimeout> | undefined;
	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let unmounted = false;

	/** Overrides only exist for instances opened as follower ("client"), one at a time */
	const styleClient = computed(() => {
		const output = singleOutput.value;
		if (!output || output.projectorId) return null;
		const client = clients.value.find((c) => c.instanceId === output.instanceId);
		return client?.role === "client" ? client : null;
	});

	function hydrateStyle(values: Partial<ClientStyleModel>) {
		isHydrating.value = true;
		const defaults = defaultClientStyle();
		const picked = Object.fromEntries(Object.keys(defaults).filter((key) => (values as Record<string, unknown>)[key] !== undefined).map((key) => [key, (values as Record<string, unknown>)[key]]));
		clientStyle.value = { ...defaults, ...picked, rotation: normalizeRotation(picked.rotation ?? defaults.rotation) };
		nextTick(() => {
			isHydrating.value = false;
		});
	}

	watch(() => styleClient.value?.instanceId, (instanceId) => {
		if (!instanceId) return;
		const saved = loadControlClientStyle(instanceId);
		if (saved) hydrateStyle(saved as Partial<ClientStyleModel>);
		requestClientState(instanceId);
	}, { immediate: true });

	onWsMessage("client:state:response", (data) => {
		if (data.instanceId !== styleClient.value?.instanceId) return;
		if (data.payload && typeof data.payload === "object") hydrateStyle(data.payload as Partial<ClientStyleModel>);
	});

	watch(clientStyle, () => {
		clearTimeout(styleDebounce);
		// Values loaded from the client or from storage are not edits: sending them back would pin them as overrides
		if (isHydrating.value) return;
		styleDebounce = setTimeout(() => {
			const client = styleClient.value;
			if (!client) return;
			persistControlClientStyle(client.instanceId, clientStyle.value);
			sendControlStyle({ ...clientStyle.value }, { projectId: client.projectId ?? undefined, targetInstanceId: client.instanceId });
		}, 150);
	}, { deep: true });

	onMounted(async () => {
		initServerUrl();
		// Needed when this page is loaded directly (reload, bookmark) and not via the dashboard
		await initServerTarget();
		if (unmounted) return;
		joinSession("control");
		refreshClients();
		// Status changes arrive by push; the poll only covers a missed update
		pollTimer = setInterval(() => {
			if (network.connected) requestClientsList();
		}, 10000);
	});

	onUnmounted(() => {
		unmounted = true;
		clearInterval(pollTimer);
		clearTimeout(styleDebounce);
	});
</script>

<style>
.remote {
	--remote-btn: 5.2rem;
	container: remote / inline-size;
	max-inline-size: 96rem;
	padding-block-start: max(var(--space-4), env(safe-area-inset-top, 0px));
}

/* Room for the fixed transport, so the last card can scroll above it */
.remote.has-transport {
	padding-block-end: calc(var(--remote-transport-h, 18rem) + var(--space-5));
}

.remote-header {
	display: flex;
	align-items: center;
	gap: var(--space-3);
	margin-block-end: var(--space-5);
}

.remote-header__text {
	flex: 1;
	min-inline-size: 0;
}

.remote-header h1 {
	margin: 0;
	font-size: var(--fs-xl);
	line-height: 1.2;
}

.remote-header__status {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	margin: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.remote-dot {
	flex: none;
	inline-size: 0.9rem;
	block-size: 0.9rem;
	border-radius: 50%;
	background: var(--ui-danger);
}

.remote-dot.is-on {
	background: var(--ui-success, #2ecc71);
}

.remote h2 {
	margin: 0;
	font-size: var(--fs-lg);
}

.remote-targets__head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2) var(--space-4);
}

.remote-targets .ui-hint {
	margin-block: var(--space-1) var(--space-3);
}

/* Checkbox with its label: the whole label is the target */
.remote-check {
	display: inline-flex;
	align-items: center;
	gap: var(--space-2);
	min-block-size: var(--control-min);
	cursor: pointer;
}

.remote-check input {
	flex: none;
	inline-size: 2rem;
	block-size: 2rem;
	margin: 0;
	accent-color: var(--ui-accent);
}

.remote-targets__list,
.remote-outputs,
.remote-bookmarks__list {
	margin: 0;
	padding: 0;
	list-style: none;
}

.remote-targets__list {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(30rem, 100%), 1fr));
	gap: var(--space-3);
}

.remote-card {
	display: flex;
	flex-direction: column;
	gap: var(--space-3);
	min-inline-size: 0;
	padding: var(--space-4);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-l);
	background: var(--ui-surface);
}

.remote-card.is-selected {
	border-color: var(--ui-accent);
}

.remote-card__head {
	display: flex;
	align-items: center;
	gap: var(--space-3);
}

.remote-card__head > .tc-icon {
	--icon-size: 2.4rem;
	flex: none;
	color: var(--ui-text-muted);
}

.remote-card__title {
	min-inline-size: 0;
}

.remote-card__title h3 {
	margin: 0;
	font-size: var(--fs-md);
	overflow-wrap: anywhere;
}

.remote-card__title p {
	margin: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.remote-card__project .ui-select,
.remote-output__page {
	inline-size: 100%;
	min-inline-size: 0;
}

.remote-outputs {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
}

.remote-output {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	align-items: center;
	gap: var(--space-1) var(--space-3);
	padding: var(--space-2) var(--space-3);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
}

.remote-output.is-selected {
	border-color: var(--ui-accent);
	background: var(--ui-accent-soft);
}

.remote-output__name {
	min-inline-size: 0;
	font-weight: 600;
	overflow-wrap: anywhere;
}

.remote-output__page {
	grid-column: 1 / -1;
}

.remote-state {
	display: inline-flex;
	align-items: center;
	gap: var(--space-1);
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}

.remote-state .tc-icon {
	--icon-size: 1.6rem;
}

.remote-state.is-playing {
	color: var(--ui-success, #2ecc71);
}

.remote-bookmarks {
	margin-block-start: var(--space-5);
}

.remote-bookmarks__list {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-2);
	margin-block-start: var(--space-3);
}

.remote .control-settings-section {
	margin-block-start: var(--space-5);
}

/* ---------- Transport ---------- */
.remote-transport {
	position: fixed;
	inset-inline: 0;
	inset-block-end: 0;
	z-index: 98;
	padding-block: var(--space-2) max(var(--space-3), env(safe-area-inset-bottom, 0px));
	padding-inline: max(var(--space-3), env(safe-area-inset-left, 0px)) max(var(--space-3), env(safe-area-inset-right, 0px));
	border-block-start: 0.1rem solid var(--ui-border-subtle);
	background: color-mix(in oklab, var(--ui-surface) 94%, transparent);
	backdrop-filter: blur(1rem);
	font-family: var(--ui-font);
	color: var(--ui-text);
}

.remote-transport__summary {
	max-inline-size: 96rem;
	margin: 0 auto var(--space-2);
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
	text-align: center;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.remote-transport__grid {
	display: grid;
	grid-template-columns: repeat(10, minmax(0, 1fr));
	grid-template-areas:
		"start start up up direction direction down down end end"
		"play play play play play play stop stop stop stop"
		"speed speed speed speed speed pages pages pages pages pages";
	gap: var(--space-2);
	max-inline-size: 96rem;
	margin-inline: auto;
}

.remote-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: var(--space-2);
	box-sizing: border-box;
	min-inline-size: 0;
	min-block-size: var(--remote-btn);
	padding: var(--space-1) var(--space-2);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-m);
	background: var(--ui-surface);
	color: var(--ui-text);
	font: inherit;
	font-size: var(--fs-md);
	font-weight: 600;
	cursor: pointer;
	touch-action: manipulation;
}

.remote-btn .tc-icon {
	--icon-size: 2.4rem;
	flex: none;
}

.remote-btn .is-prev {
	rotate: 90deg;
}

.remote-btn .is-next {
	rotate: -90deg;
}

.remote-btn:focus-visible {
	outline: 0.3rem solid var(--ui-focus);
	outline-offset: 0.2rem;
}

.remote-btn[aria-disabled="true"] {
	opacity: 0.4;
	cursor: not-allowed;
}

@media (hover: hover) {
	.remote-btn:not([aria-disabled="true"]):hover {
		background: var(--ui-hover);
	}
}

.remote-btn:not([aria-disabled="true"]):active {
	scale: 0.97;
}

.remote-btn--start { grid-area: start; }
.remote-btn--up { grid-area: up; }
.remote-btn--direction { grid-area: direction; }
.remote-btn--down { grid-area: down; }
.remote-btn--end { grid-area: end; }

.remote-btn--play {
	grid-area: play;
	border-color: var(--ui-accent);
	background: var(--ui-accent);
	color: var(--ui-accent-text);
}

.remote-btn--stop {
	grid-area: stop;
}

@media (hover: hover) {
	.remote-btn--play:not([aria-disabled="true"]):hover {
		background: color-mix(in oklab, var(--ui-accent) 85%, var(--ui-bg));
	}
}

.remote-speed,
.remote-pages {
	display: grid;
	gap: var(--space-2);
	min-inline-size: 0;
}

.remote-speed {
	grid-area: speed;
	grid-template-columns: minmax(var(--remote-btn), auto) minmax(0, 1fr) minmax(var(--remote-btn), auto);
}

.remote-pages {
	grid-area: pages;
	grid-template-columns: repeat(2, minmax(0, 1fr));
}

.remote-speed__value {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: var(--space-1);
	min-inline-size: 0;
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
	color: var(--ui-text);
	font-size: var(--fs-lg);
	font-variant-numeric: tabular-nums;
}

.remote-speed__value .tc-icon {
	--icon-size: 1.8rem;
	color: var(--ui-text-muted);
}

/* Narrow: the top row is icon-only, labels stay the accessible names */
@container remote (inline-size < 64rem) {
	.remote-btn--start .remote-btn__label,
	.remote-btn--up .remote-btn__label,
	.remote-btn--down .remote-btn__label,
	.remote-btn--end .remote-btn__label,
	.remote-btn--direction .remote-btn__label,
	.remote-pages .remote-btn__label {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
}

/* Wide: one row for everything */
@media (min-width: 1000px) {
	.remote.has-transport {
		--remote-transport-h: 11rem;
	}

	.remote-transport__grid {
		grid-template-columns: repeat(5, minmax(0, 1fr)) minmax(0, 1.6fr) minmax(0, 1.2fr) minmax(0, 2.8fr) minmax(0, 1.8fr);
		grid-template-areas: "start up direction down end play stop speed pages";
	}

	.remote-btn--start .remote-btn__label,
	.remote-btn--up .remote-btn__label,
	.remote-btn--down .remote-btn__label,
	.remote-btn--end .remote-btn__label,
	.remote-btn--direction .remote-btn__label,
	.remote-pages .remote-btn__label {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
}

@media (prefers-reduced-motion: no-preference) {
	.remote-btn {
		transition: scale 0.08s ease, background 0.15s ease;
	}
}

@media (forced-colors: active) {
	.remote-output.is-selected,
	.remote-card.is-selected {
		border-color: Highlight;
	}
}
</style>
