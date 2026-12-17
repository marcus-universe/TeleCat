<template>
	<div v-if="supported" class="projector-menu">
		<UiIconButton
			icon="monitor"
			size="lg"
			:label="t('projector.title')"
			v-bind="triggerAttrs"
			@click="onTriggerClick"
		>
			<span v-if="projectorOpen" class="projector-live" aria-hidden="true" />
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
				<span v-if="projectorOpen" class="ui-badge ui-badge--danger">{{ t("projector.live") }}</span>
			</div>

			<section
				v-for="(projector, index) in projectors"
				:key="projector.id"
				class="projector-card"
				:aria-label="t('projector.numbered', { n: index + 1 })"
			>
				<div class="projector-card__head">
					<h3>{{ t("projector.numbered", { n: index + 1 }) }}</h3>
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

				<details class="projector-card__mirror">
					<summary>{{ t("projector.mirroring") }}</summary>
					<UiSwitch v-model="projector.inheritMirror" :label="t('projector.inheritMirror')" />
					<UiSwitch v-model="projector.mirrorX" :label="t('projector.mirrorX')" :disabled="projector.inheritMirror" />
					<UiSwitch v-model="projector.mirrorY" :label="t('projector.mirrorY')" :disabled="projector.inheritMirror" />
					<UiSegmented v-model="projector.rotation" :label="t('settings.rotation')" :options="rotations" :disabled="projector.inheritMirror" />
				</details>

				<div class="projector-panel__actions">
					<button v-if="isOpen(projector.id)" type="button" class="ui-btn" :disabled="busy" @click="onClose(projector.id)">
						{{ t("projector.close") }}
					</button>
					<button type="button" class="ui-btn ui-btn--primary" :disabled="busy" @click="onOpen(projector)">
						{{ isOpen(projector.id) ? t("projector.move") : t("projector.open") }}
					</button>
				</div>
			</section>

			<div class="projector-panel__footer">
				<button type="button" class="ui-btn" @click="onAdd">
					<DesignIcons icon="plus" />
					{{ t("projector.add") }}
				</button>
				<button v-if="openIds.length > 1" type="button" class="ui-btn" :disabled="busy" @click="onCloseAll">
					{{ t("projector.closeAll") }}
				</button>
			</div>
			<p class="ui-hint">
				{{ t("projector.hint") }}
			</p>
			<p v-if="error" class="projector-error" role="alert">
				{{ error }}
			</p>
		</div>
	</div>
</template>

<script lang="ts" setup>
	import type { ProjectorConfig, ProjectorMonitor } from "~/composables/useProjector";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";
	import { projectorSupported, useProjector } from "~/composables/useProjector";

	const { t } = useI18n();
	const rotations = rotationOptions();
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
	inline-size: min(40rem, calc(100vw - var(--space-4)));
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
	border-radius: var(--radius-md, 0.8rem);
	background: var(--ui-surface-2, transparent);
}

.projector-card__head {
	display: flex;
	align-items: center;
	gap: var(--space-2);
}

.projector-card__head h3 {
	margin: 0;
	margin-inline-end: auto;
	font-size: var(--fs-md, 1.6rem);
}

.projector-card__fields {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
	gap: var(--space-2);
}

.projector-card__mirror summary {
	cursor: pointer;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.projector-card__mirror[open] {
	display: flex;
	flex-direction: column;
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
