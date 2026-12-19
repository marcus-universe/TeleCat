<template>
	<div class="remote-targets">
		<p class="ui-hint">
			{{ t("remote.activeHint") }}
		</p>

		<section v-for="card in cards" :key="card.main.id" class="remote-card" :aria-label="card.main.name">
			<div class="remote-card__head">
				<DesignIcons :icon="card.main.isProjector ? 'monitor' : card.main.role === 'client' ? 'preview' : 'edit'" />
				<div>
					<h2>{{ card.main.name }}</h2>
					<p>{{ roleLabel(card.main) }}</p>
				</div>
			</div>

			<ul class="remote-outputs" :aria-label="t('remote.outputs', { name: card.main.name })">
				<li v-for="output in card.outputs" :key="output.id" class="remote-output" :class="{ 'is-selected': selected.has(output.id) }">
					<label class="remote-check">
						<input type="checkbox" :checked="selected.has(output.id)" @change="toggle(output.id, ($event.target as HTMLInputElement).checked)">
						<span class="remote-output__name">{{ output.isProjector ? output.name : t("remote.mainWindow") }}</span>
						<span class="remote-state" :class="{ 'is-playing': output.playing }">
							<DesignIcons :icon="output.playing ? 'play' : 'stop'" />
							{{ output.playing ? t("remote.playing") : t("remote.stopped") }} · {{ formatSpeed(output.speed) }}
						</span>
					</label>
					<select
						v-if="output.pages.length"
						class="ui-select"
						:aria-label="t('remote.pageOf', { name: output.name })"
						:value="output.pageValue"
						@change="switchPage(output, ($event.target as HTMLSelectElement).value)"
					>
						<option v-if="output.mainId || output.pageValue === FOLLOW" :value="FOLLOW">
							{{ t("remote.followMain") }}
						</option>
						<option v-for="page in output.pages" :key="page.id" :value="page.id">
							{{ page.name }}
						</option>
					</select>
					<UiSwitch v-if="!output.isProjector" :model-value="output.follows" :label="t('remote.mainFollows')" @update:model-value="setFollow(output, $event)" />
				</li>
			</ul>

			<label class="remote-card__project">
				<span>{{ t("remote.project") }}</span>
				<select class="ui-select" :value="card.main.projectId ?? ''" @change="switchProject(card.main, ($event.target as HTMLSelectElement).value)">
					<option v-if="!network.projects.some((p) => p.id === card.main.projectId)" :value="card.main.projectId ?? ''">
						{{ card.main.projectName ?? "–" }}
					</option>
					<option v-for="project in network.projects" :key="project.id" :value="project.id">
						{{ project.name }}
					</option>
				</select>
			</label>
		</section>
	</div>
</template>

<script lang="ts" setup>
	import type { RemoteOutput } from "~/composables/project/useRemoteTargets";
	import { FOLLOW, useRemoteTargets } from "~/composables/project/useRemoteTargets";
	import { useNetworkStore } from "~/stores/network";

	/** Every output with its project and page: a card per main window with its projectors, or per projector without one */
	const { t } = useI18n();
	const network = useNetworkStore();
	const { outputs, selected, toggle, formatSpeed, switchPage, switchProject, setFollow } = useRemoteTargets();

	const cards = computed(() => outputs.value
		.filter((o) => !o.mainId)
		.map((main) => ({ main, outputs: [main, ...outputs.value.filter((o) => o.mainId === main.id)] })));

	function roleLabel(output: RemoteOutput) {
		if (output.isProjector) return output.projectId ? t("projector.title") : t("remote.projectorWaiting");
		return output.role === "client" ? t("remote.roleClient") : t("remote.roleHost");
	}
</script>

<style>
.remote-targets {
	display: grid;
	align-content: start;
	gap: var(--space-2);
	min-inline-size: 0;
}

/* Checkbox with its label: the whole label is the target */
.remote-check {
	display: flex;
	align-items: center;
	gap: var(--space-3);
	min-block-size: 4.8rem;
	cursor: pointer;
	touch-action: manipulation;
}

.remote-check input {
	flex: none;
	inline-size: 2.4rem;
	block-size: 2.4rem;
	margin: 0;
	accent-color: var(--ui-accent);
}

.remote-card {
	display: grid;
	gap: var(--space-2);
	min-inline-size: 0;
	padding: var(--space-3);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-l);
	background: var(--ui-surface);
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

.remote-card__head > div {
	display: flex;
	flex: 1;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 0 var(--space-3);
	min-inline-size: 0;
}

.remote-card h2 {
	margin: 0;
	font-size: var(--fs-md);
	overflow-wrap: anywhere;
}

.remote-card__head p {
	margin: 0;
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.remote-outputs {
	display: grid;
	gap: var(--space-2);
	margin: 0;
	padding: 0;
	list-style: none;
}

.remote-output {
	display: grid;
	gap: var(--space-1);
	min-inline-size: 0;
	padding: 0 var(--space-2) var(--space-2);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
}

.remote-output.is-selected {
	border-color: var(--ui-accent);
	background: var(--ui-accent-soft);
}

.remote-output__name {
	flex: 1;
	min-inline-size: 0;
	font-weight: 600;
	overflow-wrap: anywhere;
}

.remote-card .ui-select {
	inline-size: 100%;
	min-inline-size: 0;
}

.remote-card__project {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	align-items: center;
	gap: var(--space-3);
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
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

@media (forced-colors: active) {
	.remote-output.is-selected {
		border-color: Highlight;
	}
}
</style>
