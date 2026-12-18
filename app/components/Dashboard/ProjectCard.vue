<template>
	<article class="project-card" :class="{ 'is-playing': playing }">
		<!-- A small prompter: the name is the line being read, the next lines roll in on hover or while it plays -->
		<div class="project-card__screen">
			<DesignIcons icon="scrollarrow" customclass="project-card__arrow" />
			<h3>
				<button type="button" class="project-open" @click="emit('open', 'host')">
					{{ project.name }}
				</button>
			</h3>
			<div class="project-card__lines" aria-hidden="true">
				<div class="project-card__roll">
					<!-- Twice the same lines, so the loop has no visible jump -->
					<span v-for="(width, index) in [...lines, ...lines]" :key="index" :style="{ inlineSize: `${width}%` }" />
				</div>
			</div>
		</div>
		<div class="project-card__foot">
			<p class="project-card__meta">
				<span v-if="playing" class="project-card__live">{{ t("remote.playing") }}</span>
				<span v-else-if="project.connections > 0" class="project-card__open">{{ t("dashboard.openWindows", { n: project.connections }) }}</span>
				<time :datetime="new Date(project.updatedAt).toISOString()" :title="`${t('dashboard.updated')}: ${absolute(project.updatedAt)}`">{{ relative(project.updatedAt) }}</time>
			</p>
			<div class="project-card__actions">
				<UiIconButton icon="preview" size="sm" :label="`${t('dashboard.openAsClient')}: ${project.name}`" @click="emit('open', 'client')" />
				<UiIconButton icon="edit" size="sm" :label="`${t('dashboard.renameProject')}: ${project.name}`" @click="emit('rename')" />
				<template v-if="copyTargets.length">
					<UiIconButton
						icon="copy"
						size="sm"
						:label="`${t('dashboard.copyTo')}: ${project.name}`"
						v-bind="triggerAttrs"
						@click="onTriggerClick"
					/>
					<div :id="popoverId" ref="popoverEl" popover class="ui-popover" role="group" :aria-labelledby="triggerId" @toggle="onToggle">
						<p class="ui-menu-label">
							{{ t("dashboard.copyTo") }}
						</p>
						<button v-for="option in copyTargets" :key="option.value" type="button" class="ui-menu-item" @click="copyTo(option.value)">
							<DesignIcons icon="server" />
							{{ option.label }}
						</button>
					</div>
				</template>
				<UiIconButton icon="trash" size="sm" variant="danger" :label="`${t('dashboard.deleteProject')}: ${project.name}`" @click="emit('remove')" />
			</div>
		</div>
	</article>
</template>

<script lang="ts" setup>
	import type { ProjectSummary } from "~/stores/network";

	const props = defineProps<{
		project: ProjectSummary
		/** A window of this project is scrolling right now */
		playing: boolean
		copyTargets: { value: string, label: string }[]
	}>();

	const emit = defineEmits<{
		open: [role: "host" | "client"]
		rename: []
		remove: []
		copy: [server: string]
	}>();

	const { t } = useI18n();
	const { relative, absolute } = useRelativeTime();
	const { triggerId, popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	/** Line lengths derived from the id: every project keeps its own look */
	const lines = computed(() => {
		let seed = 7;
		for (const char of props.project.id) seed = (seed * 31 + char.charCodeAt(0)) % 100_003;
		return Array.from({ length: 5 }, (_, index) => 48 + (seed * (index + 3) * 17) % 47);
	});

	function copyTo(server: string) {
		close();
		emit("copy", server);
	}
</script>
