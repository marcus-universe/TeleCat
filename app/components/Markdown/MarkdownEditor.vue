<template>
	<div class="markdown-editor" :class="{ 'is-preview': previewState }" :style="{ '--tc-highlight': store.settings.colorHighlight }">
		<EditBar v-if="!readonly" :editor="editor" :show="!previewState && !isClientMode" />
		<EditorContent :class="tiptapClasses" :editor="editor" />
		<ImageResizer v-if="!readonly" />
	</div>
</template>

<script lang="ts" setup>
	import type { ExportFormat } from "~/composables/useFileConverter";
	import Collaboration from "@tiptap/extension-collaboration";
	import CollaborationCaret from "@tiptap/extension-collaboration-caret";
	import { EditorContent, useEditor } from "@tiptap/vue-3";
	import EditBar from "~/components/Markdown/EditBar.vue";
	import ImageResizer from "~/components/Markdown/ImageResizer.vue";
	import { contentExtensions } from "~/composables/project/editorExtensions";
	import { contentFragment } from "~/composables/project/projectDoc";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { onAppEvent } from "~/composables/useAppEvents";
	import { plainTextToHtml, splitBreakParagraphs } from "~/composables/useDocumentImport";
	import { useFileConverter } from "~/composables/useFileConverter";
	import { notifyContentReady } from "~/composables/useScrollEngine";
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
	}>();

	const store = useStore();
	const { doc, awareness } = useProjectSession();

	const previewState = computed(() => props.readonly || store.previewState);
	const isClientMode = computed(() => store.isClientMode);
	const mirrorX = computed(() => props.mirror ? props.mirror.x : store.settings.mirroredX);
	const mirrorY = computed(() => props.mirror ? props.mirror.y : store.settings.mirroredY);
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

	const editor = useEditor({
		extensions: [
			...contentExtensions({ collaborative: true }),
			Collaboration.configure({ fragment: contentFragment(doc.value!, props.pageId) }),
			...(userAwareness && !props.readonly
				? [CollaborationCaret.configure({ provider: { awareness: userAwareness }, user: localUser })]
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

	// Toggle editability with preview / client mode
	watch([previewState, isClientMode], () => {
		editor.value?.setEditable(canEdit());
	});

	// BubbleMenu removed in favor of resize handle on the node itself

	// Handle export events
	const { convert } = useFileConverter();

	async function saveBlobWithDialog(blob: Blob, suggestedName: string, mime: string) {
		// Try File System Access API
		const anyWin = window as any;
		if (anyWin.showSaveFilePicker) {
			try {
				const handle = await anyWin.showSaveFilePicker({
					suggestedName,
					types: [{ description: mime, accept: { [mime]: [`.${suggestedName.split(".").pop()}`] } }]
				});
				const writable = await handle.createWritable();
				await writable.write(blob);
				await writable.close();
				return;
			} catch {}
		}
		// Fallback: trigger download
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = suggestedName;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	}

	async function handleExport(format: ExportFormat) {
		if (!editor.value) return;
		const html = editor.value.getHTML();
		try {
			const result = await convert(html, format);
			await saveBlobWithDialog(result.blob, result.defaultFileName, result.mime);
		} catch (e) {
			console.warn("Export failed:", e);
		}
	}

	// Imported document (File → Import): replace everything or insert at the cursor; both can be undone
	const disposeImport = onAppEvent("file:importContent", ({ detail }) => {
		if (!editor.value || store.isClientMode || props.readonly) return;
		if (detail.mode === "replace") {
			editor.value.chain().setContent(detail.content, { emitUpdate: true }).setTextSelection(0).run();
		} else {
			editor.value.chain().focus().insertContent(detail.content).scrollIntoView().run();
		}
	});

	const disposeExportMd = onAppEvent("file:export:md", () => {
		handleExport("md");
	});

	const disposeExportDocx = onAppEvent("file:export:docx", () => {
		handleExport("docx");
	});
	const disposeExportOdt = onAppEvent("file:export:odt", () => {
		handleExport("odt" as any);
	});

	const disposeExportPdf = onAppEvent("file:export:pdf", () => {
		handleExport("pdf" as any);
	});

	// Clean up on unmount
	onUnmounted(() => {
		disposeImport();
		try {
			disposeExportMd();
		} catch {}
		try {
			disposeExportDocx();
		} catch {}
		try {
			disposeExportOdt();
		} catch {}
		try {
			disposeExportPdf();
		} catch {}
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
