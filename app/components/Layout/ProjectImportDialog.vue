<template>
	<UiDialog :open="conflicts.length > 0 || (errors.length > 0 && !busy)" :title="t('projectImport.title')" @close="cancelImport">
		<form v-if="conflicts.length" :id="formId" class="project-import" @submit.prevent="confirmImport">
			<p>{{ t("projectImport.taken") }}</p>
			<label v-for="(item, index) in conflicts" :key="item.key" class="ui-field">
				<span>{{ t("projectImport.newName", { file: item.fileName }) }}</span>
				<input
					v-model="item.name"
					class="ui-input"
					type="text"
					autocomplete="off"
					required
					:autofocus="index === 0 || undefined"
					:aria-invalid="isTaken(item)"
					:aria-describedby="`${formId}-${item.key}`"
				>
				<span :id="`${formId}-${item.key}`" class="project-import__error" role="status">{{ item.name.trim() && isTaken(item) ? t("projectImport.nameTaken") : "" }}</span>
			</label>
		</form>
		<ul v-if="errors.length" class="project-import__errors" role="alert">
			<li v-for="error in errors" :key="error">
				{{ error }}
			</li>
		</ul>
		<template #actions>
			<button type="button" class="ui-btn" @click="cancelImport">
				{{ conflicts.length ? t("common.cancel") : t("common.ok") }}
			</button>
			<button v-if="conflicts.length" type="submit" :form="formId" class="ui-btn ui-btn--primary" :disabled="busy || pending.some(isTaken)">
				{{ t("projectImport.confirm") }}
			</button>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	import { useProjectImport } from "~/composables/project/useProjectImport";

	/** Asks for new names when imported projects exist already, and lists files that could not be read */
	const { t } = useI18n();
	const { pending, errors, busy, isTaken, confirmImport, cancelImport } = useProjectImport();
	const formId = useId();
	const conflicts = computed(() => pending.value.filter((item) => item.conflict));
</script>

<style>
.project-import {
	display: grid;
	gap: var(--space-3);
}

.project-import .ui-input {
	inline-size: 100%;
}

.project-import .ui-input[aria-invalid="true"] {
	border-color: var(--ui-danger);
}

.project-import__error {
	min-block-size: 1.5em;
	color: var(--ui-danger);
}

.project-import__errors {
	display: grid;
	gap: var(--space-2);
	margin: 0;
	padding: 0;
	list-style: none;
	overflow-wrap: anywhere;
}
</style>
