<template>
	<UiDialog :open="show" :title="title" @close="emit('cancel')">
		<p>{{ message }}</p>
		<p v-if="hostTaken" class="role-hint" role="status">
			{{ t("roleDialog.hostTaken") }}
		</p>
		<template #actions>
			<button type="button" class="ui-btn" @click="emit('cancel')">
				{{ t("common.cancel") }}
			</button>
			<button type="button" class="ui-btn" :autofocus="hostTaken || undefined" @click="emit('select', 'client')">
				{{ t("roleDialog.client") }}
			</button>
			<button
				type="button"
				class="ui-btn ui-btn--primary"
				:disabled="hostTaken"
				:autofocus="!hostTaken || undefined"
				@click="emit('select', 'host')"
			>
				{{ t("roleDialog.host") }}
			</button>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	defineProps<{
		show: boolean
		title: string
		message: string
		hostTaken?: boolean
	}>();

	const emit = defineEmits<{
		select: [role: "host" | "client"]
		cancel: []
	}>();

	const { t } = useI18n();
</script>

<style>
.role-hint {
	padding: var(--space-2) var(--space-3);
	border-inline-start: 0.4rem solid var(--ui-warning);
	border-radius: var(--radius-s);
	background: var(--ui-surface-raised);
}
</style>
