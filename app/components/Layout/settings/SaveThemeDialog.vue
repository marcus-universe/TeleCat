<template>
	<UiDialog :open="open" :title="mode === 'update' ? t('theme.updateTitle') : t('theme.saveTitle')" @close="emit('cancel')">
		<form :id="formId" class="save-theme" @submit.prevent="onSubmit">
			<label v-if="mode === 'new'" class="ui-field">
				<span>{{ t("theme.nameLabel") }}</span>
				<input
					v-model="name"
					class="ui-input"
					type="text"
					maxlength="40"
					autocomplete="off"
					autofocus
					required
				>
			</label>
			<p v-else class="ui-hint">
				{{ t("theme.updateMessage", { name: themeName }) }}
			</p>

			<p class="ui-hint">
				{{ t("theme.saveIncludes") }}
			</p>
			<label class="ui-check">
				<input v-model="includeTypography" type="checkbox" :aria-describedby="hintId">
				<span>{{ t("theme.includeTypography") }}</span>
			</label>
			<p :id="hintId" class="ui-hint">
				{{ t("theme.includeTypographyHint") }}
			</p>
		</form>
		<template #actions>
			<button type="button" class="ui-btn" :autofocus="mode === 'update'" @click="emit('cancel')">
				{{ t("common.cancel") }}
			</button>
			<button type="submit" :form="formId" class="ui-btn ui-btn--primary" :disabled="mode === 'new' && !name.trim()">
				{{ mode === "update" ? t("theme.update") : t("theme.save") }}
			</button>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	const props = defineProps<{
		open: boolean
		mode: "new" | "update"
		/** Name of the theme being updated (mode "update") */
		themeName?: string
		/** Pre-checked state of "include text sizes" */
		typography?: boolean
	}>();

	const emit = defineEmits<{
		save: [name: string, includeTypography: boolean]
		cancel: []
	}>();

	const { t } = useI18n();
	const formId = useId();
	const hintId = useId();
	const name = ref("");
	const includeTypography = ref(false);

	watch(() => props.open, (open) => {
		if (!open) return;
		name.value = "";
		includeTypography.value = !!props.typography;
	});

	function onSubmit() {
		if (props.mode === "new" && !name.value.trim()) return;
		emit("save", name.value.trim(), includeTypography.value);
	}
</script>

<style>
.save-theme {
	display: grid;
	gap: var(--space-3);
}
</style>
