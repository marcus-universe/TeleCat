<template>
	<!-- Render only when shown and editor available -->
	<div v-if="show && editor">
		<!-- Fixed toolbar -->
		<div ref="barEl" class="tc-editbar" role="toolbar" :aria-label="t('editor.toolbar')">
			<div class="button-group">
				<button
					type="button"
					:class="{ 'is-active': editor.isActive('heading', { level: 1 }) }"
					:aria-pressed="editor.isActive('heading', { level: 1 })"
					:title="t('editor.h1')"
					@click="editor.chain().focus().toggleHeading({ level: 1 }).run()"
				>
					H1
				</button>
				<button
					type="button"
					:class="{ 'is-active': editor.isActive('heading', { level: 2 }) }"
					:aria-pressed="editor.isActive('heading', { level: 2 })"
					:title="t('editor.h2')"
					@click="editor.chain().focus().toggleHeading({ level: 2 }).run()"
				>
					H2
				</button>
				<button
					type="button"
					:class="{ 'is-active': editor.isActive('heading', { level: 3 }) }"
					:aria-pressed="editor.isActive('heading', { level: 3 })"
					:title="t('editor.h3')"
					@click="editor.chain().focus().toggleHeading({ level: 3 }).run()"
				>
					H3
				</button>
				<button
					type="button"
					:class="{ 'is-active': editor.isActive('paragraph') }"
					:aria-pressed="editor.isActive('paragraph')"
					:title="t('editor.paragraph')"
					@click="editor.chain().focus().setParagraph().run()"
				>
					P
				</button>

				<span class="divider" aria-hidden="true" />

				<!-- Bold -->
				<button
					type="button"
					:disabled="!editor.can().chain().focus().toggleBold().run()"
					:class="{ 'is-active': editor.isActive('bold') }"
					:aria-pressed="editor.isActive('bold')"
					:title="t('editor.bold')"
					:aria-label="t('editor.bold')"
					@click="editor.chain().focus().toggleBold().run()"
				>
					<Icons icon="bold" customclass="icon" />
				</button>
				<!-- Italic -->
				<button
					type="button"
					:disabled="!editor.can().chain().focus().toggleItalic().run()"
					:class="{ 'is-active': editor.isActive('italic') }"
					:aria-pressed="editor.isActive('italic')"
					:title="t('editor.italic')"
					:aria-label="t('editor.italic')"
					@click="editor.chain().focus().toggleItalic().run()"
				>
					<Icons icon="italic" customclass="icon" />
				</button>
				<!-- Strike -->
				<button
					type="button"
					:disabled="!editor.can().chain().focus().toggleStrike().run()"
					:class="{ 'is-active': editor.isActive('strike') }"
					:aria-pressed="editor.isActive('strike')"
					:title="t('editor.strike')"
					:aria-label="t('editor.strike')"
					@click="editor.chain().focus().toggleStrike().run()"
				>
					<Icons icon="strike" customclass="icon" />
				</button>

				<button
					type="button"
					:disabled="!editor.can().chain().focus().toggleHighlight().run()"
					:class="{ 'is-active': editor.isActive('highlight') }"
					:aria-pressed="editor.isActive('highlight')"
					:title="t('editor.mark')"
					:aria-label="t('editor.mark')"
					@click="editor.chain().focus().toggleHighlight().run()"
				>
					<Icons icon="mark" customclass="icon" />
				</button>

				<button
					type="button"
					:class="{ 'is-active': editor.isActive('codeBlock') }"
					:aria-pressed="editor.isActive('codeBlock')"
					:title="t('editor.codeBlock')"
					:aria-label="t('editor.codeBlock')"
					@click="editor.chain().focus().toggleCodeBlock().run()"
				>
					<Icons icon="code" customclass="icon" />
				</button>
				<button
					type="button"
					:class="{ 'is-active': editor.isActive('blockquote') }"
					:aria-pressed="editor.isActive('blockquote')"
					:title="t('editor.blockquote')"
					:aria-label="t('editor.blockquote')"
					@click="editor.chain().focus().toggleBlockquote().run()"
				>
					<Icons icon="blockquote" customclass="icon" />
				</button>

				<button
					type="button"
					:class="{ 'is-active': editor.isActive('bulletList') }"
					:aria-pressed="editor.isActive('bulletList')"
					:title="t('editor.bulletList')"
					:aria-label="t('editor.bulletList')"
					@click="editor.chain().focus().toggleBulletList().run()"
				>
					<Icons icon="bulletlist" customclass="icon" />
				</button>
				<button
					type="button"
					:class="{ 'is-active': editor.isActive('orderedList') }"
					:aria-pressed="editor.isActive('orderedList')"
					:title="t('editor.orderedList')"
					:aria-label="t('editor.orderedList')"
					@click="editor.chain().focus().toggleOrderedList().run()"
				>
					<Icons icon="orderedlist" customclass="icon" />
				</button>

				<span class="divider" aria-hidden="true" />

				<!-- Image Dropdown Component -->
				<ImageDropdown :editor="editor" />
			</div>
		</div>

		<!-- Spacer to avoid overlap with fixed bar -->
		<div class="tc-editbar-spacer" aria-hidden="true" />
	</div>
</template>

<script lang="ts" setup>
	import Icons from "~/components/Design/Icons.vue";
	import ImageDropdown from "~/components/Markdown/ImageDropdown.vue";

	// Accept the TipTap editor instance and visibility flag
	const _props = defineProps<{ editor: any, show: boolean }>();
	const { t } = useI18n();

	// The bar wraps on narrow screens: its height places the nav handle and the first text line below it
	const barEl = ref<HTMLElement | null>(null);
	const { height } = useElementSize(barEl, undefined, { box: "border-box" });
	watch(height, (value) => {
		document.documentElement.style.setProperty("--editbar-height", `${value}px`);
	});
	onUnmounted(() => {
		document.documentElement.style.removeProperty("--editbar-height");
	});
</script>
