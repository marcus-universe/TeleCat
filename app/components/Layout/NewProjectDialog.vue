<template>
	<UiDialog :open="show" :title="t('dashboard.newProjectTitle')" @close="emit('cancel')">
		<p>{{ t("dashboard.newProjectMessage") }}</p>
		<div class="new-project-choices">
			<button type="button" class="new-project-choice" autofocus @click="emit('local')">
				<DesignIcons icon="save" />
				<span class="new-project-choice__text">
					<strong>{{ t("dashboard.local") }}</strong>
					<span>{{ t("dashboard.localHint") }}</span>
				</span>
			</button>
			<button type="button" class="new-project-choice" @click="emit('remote')">
				<DesignIcons icon="serverRun" />
				<span class="new-project-choice__text">
					<strong>{{ t("dashboard.remote") }}</strong>
					<span>{{ t("dashboard.remoteHint") }}</span>
				</span>
			</button>
		</div>
	</UiDialog>
</template>

<script lang="ts" setup>
	/** Lets the user choose where a new project lives. Dismissing = cancel. */
	defineProps<{ show: boolean }>();
	const emit = defineEmits<{ local: [], remote: [], cancel: [] }>();
	const { t } = useI18n();
</script>

<style>
.new-project-choices {
	display: grid;
	gap: var(--space-2);
}

.new-project-choice {
	--icon-size: 2.8rem;
	display: flex;
	align-items: center;
	gap: var(--space-4);
	padding: var(--space-4);
	border: 0.1rem solid var(--ui-border);
	border-radius: var(--radius-m);
	background: var(--ui-surface-raised);
	color: var(--ui-text);
	font: inherit;
	text-align: start;
	cursor: pointer;
}

.new-project-choice .tc-icon {
	color: var(--ui-accent);
}

.new-project-choice__text {
	display: flex;
	flex-direction: column;
	gap: 0.2rem;
}

.new-project-choice__text strong {
	font-size: var(--fs-lg);
}

.new-project-choice__text span {
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
}

@media (hover: hover) {
	.new-project-choice:hover {
		border-color: var(--ui-accent);
		background: var(--ui-hover);
	}
}
</style>
