<template>
	<UiDialog :open="!!project" :title="t('openProject.title', { name: shown?.name ?? '' })" @close="emit('cancel')">
		<p>{{ t("openProject.question") }}</p>
		<div class="open-project">
			<button type="button" class="open-project__choice" autofocus @click="choose('project')">
				<DesignIcons icon="projects" />
				<strong>{{ t("openProject.project") }}</strong>
				<span>{{ t("openProject.projectHint") }}</span>
			</button>
			<button type="button" class="open-project__choice" @click="choose('device')">
				<DesignIcons icon="settings" />
				<strong>{{ t("openProject.device") }}</strong>
				<span>{{ t("openProject.deviceHint") }}</span>
			</button>
		</div>
		<div>
			<label class="ui-check">
				<input v-model="remember" type="checkbox" name="remember" :aria-describedby="hintId">
				{{ t("openProject.remember") }}
			</label>
			<p :id="hintId" class="ui-hint">
				{{ t("openProject.rememberHint") }}
			</p>
		</div>
	</UiDialog>
</template>

<script lang="ts" setup>
	import type { ProjectLook } from "~/composables/project/projectLook";

	/** Asks whose look, speed and sizes a project opens with */
	const props = defineProps<{ project: { id: string, name: string } | null }>();
	const emit = defineEmits<{ choose: [look: ProjectLook, remember: boolean], cancel: [] }>();

	const { t } = useI18n();
	const hintId = useId();
	const remember = ref(false);
	/** Keeps the name while the dialog closes */
	const shown = shallowRef(props.project);

	watch(() => props.project, (project) => {
		if (!project) return;
		shown.value = project;
		remember.value = false;
	});

	function choose(look: ProjectLook) {
		emit("choose", look, remember.value);
	}
</script>

<style>
.open-project {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(20rem, 100%), 1fr));
	gap: var(--space-3);
}

.open-project__choice {
	--icon-size: 3.2rem;
	display: grid;
	grid-template-rows: auto auto 1fr;
	justify-items: start;
	gap: var(--space-1);
	padding: var(--space-4);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-m);
	background: var(--ui-surface-raised);
	color: var(--ui-text);
	font: inherit;
	text-align: start;
	cursor: pointer;
}

.open-project__choice .tc-icon {
	color: var(--ui-accent);
}

.open-project__choice span {
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

@media (hover: hover) {
	.open-project__choice:hover {
		border-color: var(--ui-accent);
		background: var(--ui-hover);
	}
}
</style>
