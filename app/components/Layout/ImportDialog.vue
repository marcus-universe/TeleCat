<template>
	<UiDialog :open="state !== 'idle'" :title="t('import.title')" @close="emit('cancel')">
		<p v-if="state === 'loading'" class="import-dialog__status" role="status">
			<span class="import-dialog__spinner" aria-hidden="true" />{{ t("import.loading", { name: fileName }) }}
		</p>
		<template v-else-if="state === 'choose'">
			<p>{{ t("import.chooseMessage", { name: fileName }) }}</p>
			<p class="import-dialog__hint">
				{{ t("import.undoHint") }}
			</p>
		</template>
		<p v-else-if="state === 'error'" role="alert">
			{{ error }}
		</p>

		<template #actions>
			<button type="button" class="ui-btn" autofocus @click="emit('cancel')">
				{{ state === "error" ? t("common.ok") : t("common.cancel") }}
			</button>
			<template v-if="state === 'choose'">
				<button type="button" class="ui-btn" @click="emit('insert')">
					{{ t("import.insert") }}
				</button>
				<button type="button" class="ui-btn ui-btn--primary" @click="emit('replace')">
					{{ t("import.replace") }}
				</button>
			</template>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	/** Import progress, replace-or-insert choice and error message in one dialog. Focus starts on the safe action (Cancel). */
	defineProps<{
		state: "idle" | "loading" | "choose" | "error"
		fileName: string
		error?: string
	}>();
	const emit = defineEmits<{ cancel: [], replace: [], insert: [] }>();
	const { t } = useI18n();
</script>

<style>
.import-dialog__status {
	display: flex;
	align-items: center;
	gap: var(--space-3);
}

.import-dialog__hint {
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.import-dialog__spinner {
	inline-size: 2rem;
	block-size: 2rem;
	border: 0.3rem solid var(--ui-border-subtle);
	border-block-start-color: var(--ui-accent);
	border-radius: 50%;
}

@media (prefers-reduced-motion: no-preference) {
	.import-dialog__spinner {
		animation: import-spin 0.8s linear infinite;
	}
}

@keyframes import-spin {
	to {
		rotate: 1turn;
	}
}
</style>
