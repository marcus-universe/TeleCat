<template>
	<div class="project-look">
		<UiSegmented :model-value="session.look" :label="t('openProject.used')" :options="options" @update:model-value="select">
			<template #info>
				<UiInfo :label="t('openProject.used')">
					<span v-for="{ value, label, hint } in options" :key="value" class="project-look__hint"><strong>{{ label }}:</strong> {{ hint }}</span>
				</UiInfo>
			</template>
		</UiSegmented>
		<UiSwitch :model-value="remembered" :label="t('openProject.remember')" @update:model-value="setRemembered" />
		<div v-if="session.ownStyle" class="project-look__own" role="status">
			<button type="button" class="ui-btn ui-btn--small" @click="setOwnStyle(null)">
				<DesignIcons icon="reset" />{{ t("remote.resetLook") }}
			</button>
			<UiInfo :label="t('remote.resetLook')" :text="t('openProject.ownStyle')" />
		</div>
	</div>
</template>

<script lang="ts" setup>
	import type { ProjectLook } from "~/composables/project/projectLook";
	import { rememberedLook, rememberLook } from "~/composables/project/projectLook";
	import { useProjectSession } from "~/composables/project/useProjectSession";

	/** Whose look, speed and sizes the open project uses in this window (asked when opening it) */
	const { t } = useI18n();
	const route = useRoute();
	const router = useRouter();
	const { state: session, setLook, setOwnStyle } = useProjectSession();
	const remembered = ref(false);

	watch(() => session.projectId, (id) => {
		remembered.value = !!id && !!rememberedLook(id);
	}, { immediate: true });

	const options = computed<{ value: ProjectLook, label: string, hint: string }[]>(() => [
		{ value: "project", label: t("openProject.usedProject"), hint: t("openProject.projectHint") },
		{ value: "device", label: t("openProject.usedDevice"), hint: t("openProject.deviceHint") }
	]);

	function select(look: ProjectLook) {
		setLook(look);
		if (remembered.value) setRemembered(true);
		// Stays the same after a reload
		router.replace({ query: { ...route.query, settings: look } });
	}

	function setRemembered(value: boolean) {
		if (!session.projectId) return;
		remembered.value = value;
		rememberLook(session.projectId, value ? session.look : null);
	}
</script>

<style>
/* One line where there is room, the explanations are behind the info buttons */
.project-look {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0 var(--space-4);
}

.project-look .ui-segmented {
	flex: 1 1 auto;
	justify-content: flex-start;
	gap: 0 var(--space-1);
}

.project-look .ui-segmented__legend {
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.project-look .ui-segmented__options {
	margin-inline-start: auto;
}

@media (pointer: fine) {
	.project-look .ui-segmented__option {
		min-block-size: 2.8rem;
		font-size: var(--fs-sm);
	}

	.project-look .ui-switch {
		min-block-size: 3.6rem;
	}
}

.project-look__own {
	display: flex;
	align-items: center;
	gap: var(--space-2);
}

.project-look__hint {
	display: block;
}

.project-look__hint + .project-look__hint {
	margin-block-start: var(--space-2);
}
</style>
