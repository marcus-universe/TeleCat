<template>
	<div
		class="markdown-editor"
		:class="{ 'is-preview': previewState, 'is-rotated': rotation !== 0 }"
		:data-rotation="rotation"
		:style="{ '--tc-highlight': store.settings.colorHighlight }"
		@contextmenu="onContextMenu"
	>
		<EditBar v-if="!readonly" :editor="editor" :show="!previewState && !isClientMode" />
		<EditorContent :class="tiptapClasses" :editor="editor" />
		<ImageResizer v-if="!readonly" />
		<EditorContextMenu v-if="!readonly" ref="contextMenu" :editor="editor" :editable="!previewState && !isClientMode" />
	</div>
</template>

<script lang="ts" setup>
	import type { Rotation } from "~/composables/useRotation";
	import Collaboration from "@tiptap/extension-collaboration";
	import { EditorContent, useEditor } from "@tiptap/vue-3";
	import EditBar from "~/components/Markdown/EditBar.vue";
	import EditorContextMenu from "~/components/Markdown/EditorContextMenu.vue";
	import ImageResizer from "~/components/Markdown/ImageResizer.vue";
	import { CollaborationCarets, contentExtensions, createEditorUndoManager } from "~/composables/project/editorExtensions";
	import { contentFragment } from "~/composables/project/projectDoc";
	import { registerBookmarkEditor } from "~/composables/project/useBookmarks";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { onAppEvent } from "~/composables/useAppEvents";
	import { plainTextToHtml, splitBreakParagraphs } from "~/composables/useDocumentImport";
	import { normalizeRotation } from "~/composables/useRotation";
	import { notifyContentReady, notifyViewportChanged } from "~/composables/useScrollEngine";
	import { tiptapEditorKey } from "~/composables/useTiptapEditor";

	/**
	 * Editor/teleprompter view of ONE page. The parent re-creates it (`:key`)
	 * when the page changes; the content lives in the page's Yjs fragment.
	 */
	const props = defineProps<{
		pageId: string
		/** Projector: never editable, own mirroring */
		readonly?: boolean
		mirror?: { x: boolean, y: boolean } | null
		/** Projector: own rotation; otherwise the project setting */
		rotation?: Rotation | null
	}>();

	const store = useStore();
	const { doc, awareness } = useProjectSession();

	const previewState = computed(() => props.readonly || store.previewState);
	const isClientMode = computed(() => store.isClientMode);
	const mirrorX = computed(() => props.mirror ? props.mirror.x : store.settings.mirroredX);
	const mirrorY = computed(() => props.mirror ? props.mirror.y : store.settings.mirroredY);
	// Like mirroring, rotation only applies to the prompter view, never while editing
	const rotation = computed<Rotation>(() => previewState.value ? normalizeRotation(props.rotation ?? store.settings.rotation) : 0);
	watch(rotation, () => notifyViewportChanged(), { flush: "post" });
	const canEdit = () => !props.readonly && !previewState.value && !store.isClientMode;

	// Compute classes for the EditorContent so CSS can handle mirroring in SASS
	const tiptapClasses = computed(() => {
		const classes: Record<string, boolean> = { tiptap: true };
		if (previewState.value) {
			if (mirrorX.value) classes.mirrorX = true;
			if (mirrorY.value) classes.mirrorY = true;
		}
		return classes;
	});

	const userAwareness = awareness.value;
	const localUser = (userAwareness?.getLocalState()?.user as Record<string, unknown> | undefined) ?? { name: "TeleCat", color: "#6038ff" };

	const fragment = contentFragment(doc.value!, props.pageId);
	const undoHistory = createEditorUndoManager(fragment);

	const editor = useEditor({
		extensions: [
			...contentExtensions({ collaborative: true }),
			Collaboration.configure({ fragment, yUndoOptions: { undoManager: undoHistory.undoManager } }),
			...(userAwareness && !props.readonly
				? [CollaborationCarets.configure({ provider: { awareness: userAwareness }, user: localUser })]
				: [])
		],
		editorProps: {
			// Double line breaks from mail/web/chat sources become real paragraphs
			transformPastedHTML: (html) => splitBreakParagraphs(html),
			// Plain text with line breaks: keep its paragraphs (blank lines) and line breaks
			handlePaste: (view, event) => {
				const data = event.clipboardData;
				if (!data || data.types.includes("text/html") || data.files.length) return false;
				const text = data.getData("text/plain");
				if (!text.includes("\n") || view.state.selection.$from.parent.type.spec.code) return false;
				const html = plainTextToHtml(text);
				if (!html || !editor.value) return false;
				editor.value.chain().insertContent(html).scrollIntoView().run();
				return true;
			}
		},
		editable: canEdit(),
		autofocus: canEdit(),
		onCreate: () => notifyContentReady()
	});

	provide(tiptapEditorKey, editor);

	// Bookmarks (nav menu, right click) work on the editor of the main view
	let unregisterBookmarks: (() => void) | null = null;
	watch(editor, (ed) => {
		unregisterBookmarks?.();
		unregisterBookmarks = ed && !props.readonly ? registerBookmarkEditor(ed, props.pageId) : null;
	}, { immediate: true });

	const contextMenu = ref<InstanceType<typeof EditorContextMenu> | null>(null);
	function onContextMenu(event: MouseEvent) {
		if (props.readonly || !(event.target as Element | null)?.closest(".ProseMirror")) return;
		contextMenu.value?.open(event);
	}

	// Toggle editability with preview / client mode
	watch([previewState, isClientMode], () => {
		editor.value?.setEditable(canEdit());
	});

	// Imported document (File → Import): replace everything or insert at the cursor; both can be undone
	const disposeImport = onAppEvent("file:importContent", ({ detail }) => {
		if (!editor.value || store.isClientMode || props.readonly) return;
		if (detail.mode === "replace") {
			editor.value.chain().setContent(detail.content, { emitUpdate: true }).setTextSelection(0).run();
		} else {
			editor.value.chain().focus().insertContent(detail.content).scrollIntoView().run();
		}
	});

	// Clean up on unmount
	onUnmounted(() => {
		// After useEditor destroyed the view: release the undo history (see createEditorUndoManager)
		undoHistory.dispose();
		unregisterBookmarks?.();
		disposeImport();
	});
</script>

<style>
.tiptap-wrapper {
	display: block;
	width: 100%;
}

.markdown-editor {
	display: flex;
	flex-direction: column;
}

/* Basic editor styles similar to the Tiptap example */
.tiptap :first-child {
	margin-top: 0;
}

.tiptap img {
	display: inline-block;
	vertical-align: middle;
	height: auto;
	margin: 0.25rem;
	max-width: 100%;
	position: relative;
}

.tiptap img.ProseMirror-selectednode {
	outline: 3px solid var(--tc-highlight);
}

/* Collaboration carets of other editors (hidden on the teleprompter view) */
.collaboration-carets__caret {
	position: relative;
	margin-inline: -1px;
	border-inline: 1px solid currentcolor;
	pointer-events: none;
	word-break: normal;
}

.collaboration-carets__label {
	position: absolute;
	top: -1.4em;
	left: -1px;
	padding: 0.1rem 0.3rem;
	border-radius: 0.3rem 0.3rem 0.3rem 0;
	color: #fff;
	font-family: var(--ui-font, system-ui);
	font-size: 0.75rem;
	font-weight: 600;
	line-height: normal;
	white-space: nowrap;
	user-select: none;
}

.markdown-editor.is-preview .collaboration-carets__caret,
.markdown-editor.is-preview .collaboration-carets__selection {
	display: none;
}

/* Prevent dev/debug overlays (e.g., vue-tracer) from blocking mouse/drag events */
.vue-tracer-overlay,
.vue-tracer-overlay * {
	pointer-events: none !important;
}
</style>
