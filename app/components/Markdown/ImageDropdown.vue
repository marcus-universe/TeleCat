<template>
	<div class="image-dropdown">
		<button
			type="button"
			:aria-label="t('editor.image')"
			:title="t('editor.image')"
			v-bind="triggerAttrs"
			@click="onTriggerClick"
		>
			<Icons icon="image" customclass="icon" />
		</button>
		<div
			:id="popoverId"
			ref="popoverEl"
			popover
			class="ui-popover"
			focusgroup="menu nomemory"
			:aria-labelledby="triggerId"
			@toggle="onToggle"
		>
			<button type="button" class="ui-menu-item" @click="addFromUrl">
				<Icons icon="web" />{{ t("editor.imageFromUrl") }}
			</button>
			<button type="button" class="ui-menu-item" @click="triggerFile">
				<Icons icon="upload" />{{ t("editor.imageUpload") }}
			</button>
		</div>
		<input
			ref="fileInput"
			type="file"
			accept="image/png, image/jpeg, image/gif, image/webp"
			class="visually-hidden"
			tabindex="-1"
			aria-hidden="true"
			@change="onFileChange"
		>
		<NamePromptDialog
			:show="showUrlDialog"
			:title="t('editor.imageFromUrl')"
			:message="t('editor.imageUrlPrompt')"
			placeholder="https://…"
			input-type="url"
			:confirm-text="t('editor.insert')"
			@confirm="insertUrl"
			@cancel="showUrlDialog = false"
		/>
	</div>
</template>

<script lang="ts" setup>
	import Icons from "~/components/Design/Icons.vue";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";

	const props = defineProps<{ editor: any }>();

	const { t } = useI18n();
	const { triggerId, popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();
	const fileInput = ref<HTMLInputElement | null>(null);
	const showUrlDialog = ref(false);

	function addFromUrl() {
		close(false);
		showUrlDialog.value = true;
	}

	function insertUrl(url: string) {
		showUrlDialog.value = false;
		props.editor?.chain()?.focus()?.setImage?.({ src: url })?.run();
	}

	function triggerFile() {
		close(false);
		fileInput.value?.click();
	}

	function onFileChange(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = (ev) => {
			const src = ev.target?.result as string;
			if (src) {
				props.editor?.chain()?.focus()?.setImage?.({ src })?.run();
			}
		};
		reader.readAsDataURL(file);
		input.value = "";
	}
</script>
