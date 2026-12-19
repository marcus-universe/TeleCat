<template>
	<div v-if="supported || online" class="projector-menu">
		<UiIconButton
			icon="monitor"
			size="lg"
			:label="t('projector.title')"
			v-bind="triggerAttrs"
			@click="onTriggerClick"
		>
			<span v-if="isLive" class="projector-live" aria-hidden="true" />
		</UiIconButton>

		<div
			:id="popoverId"
			ref="popoverEl"
			popover
			class="ui-popover projector-panel"
			role="dialog"
			:aria-labelledby="titleId"
			@toggle="onPanelToggle"
		>
			<div class="projector-panel__head">
				<h2 :id="titleId">
					{{ t("projector.title") }}
				</h2>
				<span v-if="isLive" class="ui-badge ui-badge--danger">{{ t("projector.live") }}</span>
			</div>

			<h3 v-if="supported && online" class="projector-panel__group">
				{{ t("projector.monitors") }}
			</h3>
			<section
				v-for="(projector, index) in supported ? projectors : []"
				:key="projector.id"
				class="projector-card"
				:aria-label="t('projector.numbered', { n: index + 1 })"
			>
				<div class="projector-card__head">
					<h4>{{ t("projector.numbered", { n: index + 1 }) }}</h4>
					<span v-if="isOpen(projector.id)" class="ui-badge ui-badge--danger">{{ t("projector.live") }}</span>
					<UiIconButton
						icon="trash"
						size="sm"
						variant="danger"
						:label="`${t('projector.remove')}: ${t('projector.numbered', { n: index + 1 })}`"
						@click="removeProjector(projector.id)"
					/>
				</div>

				<div class="projector-card__fields">
					<label class="ui-field">
						<span>{{ t("projector.monitor") }}</span>
						<select v-model="projector.monitorName" class="ui-select">
							<option v-for="m in monitors" :key="m.name" :value="m.name">
								{{ m.label }}{{ m.isCurrent ? ` – ${t("projector.thisMonitor")}` : "" }}
							</option>
						</select>
					</label>
					<label class="ui-field">
						<span>{{ t("pages.page") }}</span>
						<select v-model="projector.pageId" class="ui-select">
							<option :value="null">
								{{ t("projector.followMain") }}
							</option>
							<option v-for="page in pages" :key="page.id" :value="page.id">
								{{ page.name }}
							</option>
						</select>
					</label>
				</div>

				<ProjectorMirroring :model-value="projector" @change="Object.assign(projector, $event)" />
				<UiSwitch
					v-if="onMyPage(projector.id)"
					:model-value="isTogether(onMyPage(projector.id)!)"
					:label="t('projector.together')"
					@update:model-value="setTogether(onMyPage(projector.id)!, $event)"
				/>
				<button v-if="projector.style" type="button" class="ui-btn ui-btn--small" @click="projector.style = null">
					<DesignIcons icon="reset" />{{ t("remote.resetLook") }}
				</button>

				<div class="projector-panel__actions">
					<button v-if="isOpen(projector.id)" type="button" class="ui-btn" :disabled="busy" @click="onClose(projector.id)">
						{{ t("projector.close") }}
					</button>
					<button type="button" class="ui-btn ui-btn--primary" :disabled="busy" @click="onOpen(projector)">
						{{ isOpen(projector.id) ? t("projector.move") : t("projector.open") }}
					</button>
				</div>
			</section>

			<div v-if="supported" class="projector-panel__footer">
				<button type="button" class="ui-btn" @click="onAdd">
					<DesignIcons icon="plus" />
					{{ t("projector.add") }}
				</button>
				<button v-if="openIds.length > 1" type="button" class="ui-btn" :disabled="busy" @click="onCloseAll">
					{{ t("projector.closeAll") }}
				</button>
			</div>
			<p v-if="supported" class="ui-hint">
				{{ t("projector.hint") }}
			</p>
			<UiSwitch v-if="online" :model-value="follows" :label="t('remote.mainFollows')" @update:model-value="setFollows" />

			<template v-if="online">
				<h3 class="projector-panel__group">
					{{ t("projector.devices") }}
				</h3>
				<section v-for="{ id, name, own, other, view, ownStyle } in deviceCards" :key="id" class="projector-card" :aria-label="name">
					<div class="projector-card__head">
						<h4>{{ name }}</h4>
						<span v-if="own" class="ui-badge ui-badge--danger">{{ t("projector.live") }}</span>
					</div>
					<template v-if="own && view">
						<label class="ui-field">
							<span>{{ t("pages.page") }}</span>
							<select class="ui-select" :value="view.pageId ?? ''" @change="assign(id, { pageId: ($event.target as HTMLSelectElement).value || null })">
								<option value="">
									{{ t("projector.followMain") }}
								</option>
								<option v-for="page in pages" :key="page.id" :value="page.id">
									{{ page.name }}
								</option>
							</select>
						</label>
						<ProjectorMirroring :model-value="view" @change="assign(id, $event)" />
						<UiSwitch v-if="onMyPage(id)" :model-value="isTogether(id)" :label="t('projector.together')" @update:model-value="setTogether(id, $event)" />
						<button v-if="ownStyle" type="button" class="ui-btn ui-btn--small" @click="assign(id, { style: null })">
							<DesignIcons icon="reset" />{{ t("remote.resetLook") }}
						</button>
					</template>
					<p v-else-if="other" class="ui-hint">
						{{ t("projector.usedBy", { name: other }) }}
					</p>
					<div class="projector-panel__actions">
						<button v-if="own" type="button" class="ui-btn" @click="release(id)">
							{{ t("projector.release") }}
						</button>
						<button v-else type="button" class="ui-btn ui-btn--primary" @click="take(id, session.projectId)">
							{{ t("projector.use") }}
						</button>
					</div>
				</section>
				<div class="projector-panel__address">
					<p class="ui-hint">
						{{ address ? t("projector.devicesHint", { address }) : t("projector.devicesShare") }}
					</p>
					<UiQrButton v-if="address" :url="address" />
				</div>
			</template>
			<p v-if="error" class="projector-error" role="alert">
				{{ error }}
			</p>
		</div>
	</div>
</template>

<script lang="ts" setup>
	import type { ProjectorConfig, ProjectorMonitor } from "~/composables/useProjector";
	import { resolveServerUrl } from "~/composables/project/serverTarget";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { useScrollTogether } from "~/composables/project/useScrollTogether";
	import { useNetworkProjectors } from "~/composables/useNetworkProjectors";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";
	import { projectorSupported, useProjector } from "~/composables/useProjector";
	import { useServerShare } from "~/composables/useServerShare";

	const { t } = useI18n();
	const supported = projectorSupported();
	const {
		projectors,
		openIds,
		projectorOpen,
		isOpen,
		initOpenState,
		listMonitors,
		openProjector,
		closeProjector,
		closeAll,
		addProjector,
		removeProjector
	} = useProjector();
	const { state: session } = useProjectSession();
	const { popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle } = usePopoverMenu();

	const titleId = useId();
	const busy = ref(false);
	const error = ref("");
	const monitors = ref<ProjectorMonitor[]>([]);
	const pages = computed(() => session.pages);

	// ---------- browsers on the network ----------

	const { devices, ownDevices, ownProjector, isOwn, usedBy, assign, take, release } = useNetworkProjectors();
	const { follows, isTogether, setTogether, setFollows } = useScrollTogether();

	/** Instance id of an own projector that shows the page of this window (only then they can scroll together) */
	function onMyPage(id: string) {
		const projector = ownProjector(id);
		return projector && projector.status?.pageId === session.pageId ? projector.instanceId : undefined;
	}

	const { embedded, addresses, shownAddresses } = useServerShare();
	const online = computed(() => !!session.projectId && !!resolveServerUrl(session.serverUrl));
	const isLive = computed(() => projectorOpen.value || ownDevices.value.length > 0);
	const deviceCards = computed(() => devices.value.map((device) => {
		const view = device.status?.projector;
		return { id: device.instanceId, name: device.instanceName, own: isOwn(view), other: usedBy(view), view, ownStyle: !!device.status?.ownStyle };
	}));

	/** What to open on the other device; empty while this computer does not share */
	const address = computed(() => {
		if (session.serverUrl || !embedded.value) return resolveServerUrl(session.serverUrl);
		return embedded.value.shared ? shownAddresses.value[0] ?? addresses.value[0] : "";
	});

	function defaultMonitor(skip: Set<string | null>) {
		return (monitors.value.find((m) => !m.isCurrent && !skip.has(m.name))
			?? monitors.value.find((m) => !m.isCurrent)
			?? monitors.value[0])?.name ?? null;
	}

	async function refreshMonitors() {
		monitors.value = await listMonitors();
		const used = new Set<string | null>();
		for (const projector of projectors) {
			if (!monitors.value.some((m) => m.name === projector.monitorName)) {
				projector.monitorName = defaultMonitor(used);
			}
			used.add(projector.monitorName);
		}
	}

	function onPanelToggle(event: Event) {
		onToggle(event);
		if ((event as ToggleEvent).newState === "open") {
			error.value = "";
			refreshMonitors().catch((e) => {
				error.value = String(e);
			});
		}
	}

	async function run(task: () => Promise<void>) {
		busy.value = true;
		error.value = "";
		try {
			await task();
		} catch (e) {
			console.error("Projector:", e);
			error.value = String(e);
		} finally {
			busy.value = false;
		}
	}

	const onOpen = (projector: ProjectorConfig) => run(() => openProjector(projector));
	const onClose = (id: string) => run(() => closeProjector(id));
	const onCloseAll = () => run(() => closeAll());

	function onAdd() {
		const projector = addProjector();
		projector.monitorName = defaultMonitor(new Set(projectors.map((p) => p.monitorName)));
	}

	onMounted(() => {
		initOpenState().catch(() => {});
	});
</script>

<style>
.projector-menu {
	display: inline-flex;
}

.projector-live {
	position: absolute;
	inset-block-start: 0.6rem;
	inset-inline-end: 0.6rem;
	inline-size: 0.9rem;
	block-size: 0.9rem;
	border: 0.2rem solid var(--ui-surface);
	border-radius: 50%;
	background: var(--ui-danger);
}

.projector-panel {
	display: none;
	box-sizing: border-box;
	inline-size: min(43rem, calc(100vw - 2 * var(--space-2)));
	max-block-size: calc(100vh - var(--navHeight) - var(--space-4));
	overflow-y: auto;
	padding: var(--space-4);
}

.projector-card {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	padding: var(--space-3);
	border: 0.1rem solid var(--ui-border);
	border-radius: 0.8rem;
}

.projector-card__head {
	display: flex;
	align-items: center;
	gap: var(--space-2);
}

.projector-panel__group {
	margin: 0;
	font-size: var(--fs-md);
}

.projector-panel__address {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--space-2);
	overflow-wrap: anywhere;
}

.projector-card__head h4 {
	min-inline-size: 0;
	overflow-wrap: anywhere;
	margin: 0;
	margin-inline-end: auto;
	font-size: var(--fs-md, 1.6rem);
}

.projector-card__fields {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
	gap: var(--space-2);
}

.projector-panel__footer {
	display: flex;
	justify-content: space-between;
	gap: var(--space-2);
}

.projector-panel:popover-open {
	display: flex;
	flex-direction: column;
	gap: var(--space-3);
}

.projector-panel__head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

.projector-panel__head h2 {
	margin: 0;
	font-size: var(--fs-lg);
}

.projector-panel .ui-select {
	inline-size: 100%;
}

.projector-panel__actions {
	display: flex;
	justify-content: flex-end;
	gap: var(--space-2);
}

.projector-error {
	margin: 0;
	color: var(--ui-danger);
	font-size: var(--fs-sm);
}
</style>
