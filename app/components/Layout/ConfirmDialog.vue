<template>
	<UiDialog :open="show" :title="title" @close="emit('cancel')">
		<!-- eslint-disable-next-line vue/no-v-html -->
		<div v-if="rawHtml" v-html="message" />
		<p v-else-if="message">
			{{ message }}
		</p>
		<template #actions>
			<button type="button" class="ui-btn" :autofocus="destructive || undefined" @click="emit('cancel')">
				{{ cancelText || t("common.cancel") }}
			</button>
			<button
				type="button"
				class="ui-btn"
				:class="destructive ? 'ui-btn--danger' : 'ui-btn--primary'"
				:autofocus="!destructive || undefined"
				@click="emit('confirm')"
			>
				{{ confirmText || t("common.ok") }}
			</button>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	/** Confirmation dialog. Dismissing it (Esc, backdrop, X) counts as cancel. */
	withDefaults(defineProps<{
		show: boolean
		title?: string
		message?: string
		confirmText?: string
		cancelText?: string
		rawHtml?: boolean
		/** Destructive action: danger styling and focus starts on Cancel */
		destructive?: boolean
	}>(), {
		title: "",
		message: "",
		confirmText: "",
		cancelText: "",
		rawHtml: false,
		destructive: false
	});

	const emit = defineEmits<{ confirm: [], cancel: [] }>();
	const { t } = useI18n();
</script>
