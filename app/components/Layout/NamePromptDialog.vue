<template>
	<UiDialog :open="show" :title="title" @close="emit('cancel')">
		<form :id="formId" class="name-prompt" @submit.prevent="onConfirm">
			<label class="ui-field">
				<span>{{ message || placeholder }}</span>
				<input
					v-model="nameValue"
					class="ui-input"
					:type="inputType"
					:placeholder="placeholder"
					autocomplete="off"
					autofocus
					required
				>
			</label>
		</form>
		<template #actions>
			<button type="button" class="ui-btn" @click="emit('cancel')">
				{{ cancelText || t("common.cancel") }}
			</button>
			<button type="submit" :form="formId" class="ui-btn ui-btn--primary" :disabled="!nameValue.trim()">
				{{ confirmText || t("common.ok") }}
			</button>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	const props = withDefaults(defineProps<{
		show: boolean
		title: string
		message?: string
		placeholder?: string
		initialValue?: string
		confirmText?: string
		cancelText?: string
		inputType?: "text" | "url"
	}>(), {
		message: "",
		placeholder: "",
		initialValue: "",
		confirmText: "",
		cancelText: "",
		inputType: "text"
	});

	const emit = defineEmits<{
		confirm: [name: string]
		cancel: []
	}>();

	const { t } = useI18n();
	const formId = useId();
	const nameValue = ref("");

	watch(() => props.show, (visible) => {
		if (visible) nameValue.value = props.initialValue ?? "";
	}, { immediate: true });

	function onConfirm() {
		const trimmed = nameValue.value.trim();
		if (!trimmed) return;
		emit("confirm", trimmed);
	}
</script>

<style>
.name-prompt .ui-input {
	inline-size: 100%;
	box-sizing: border-box;
}
</style>
