<template>
	<span ref="anchorEl" class="editor-ctx__anchor" aria-hidden="true" />
	<div
		:id="menuId"
		ref="menuEl"
		popover
		class="ui-popover editor-ctx"
		role="menu"
		:aria-label="t('bookmarks.contextMenu')"
		@toggle="onToggle"
	>
		<button type="button" role="menuitem" class="ui-menu-item" @click="startBookmark">
			<DesignIcons icon="bookmark-add" />{{ t("bookmarks.addHere") }}
		</button>
		<template v-if="editable">
			<hr>
			<button type="button" role="menuitem" class="ui-menu-item" :disabled="!hasSelection" @click="clipboard('cut')">
				<DesignIcons icon="cut" />{{ t("bookmarks.cut") }}<kbd class="editor-ctx__key">{{ mod }}X</kbd>
			</button>
			<button type="button" role="menuitem" class="ui-menu-item" :disabled="!hasSelection" @click="clipboard('copy')">
				<DesignIcons icon="copy" />{{ t("bookmarks.copy") }}<kbd class="editor-ctx__key">{{ mod }}C</kbd>
			</button>
			<button type="button" role="menuitem" class="ui-menu-item" @click="paste">
				<DesignIcons icon="paste" />{{ t("bookmarks.paste") }}<kbd class="editor-ctx__key">{{ mod }}V</kbd>
			</button>
		</template>
		<template v-else-if="hasSelection">
			<hr>
			<button type="button" role="menuitem" class="ui-menu-item" @click="clipboard('copy')">
				<DesignIcons icon="copy" />{{ t("bookmarks.copy") }}<kbd class="editor-ctx__key">{{ mod }}C</kbd>
			</button>
		</template>
		<p class="editor-ctx__hint">
			{{ t("bookmarks.nativeMenuHint") }}
		</p>
	</div>

	<NamePromptDialog
		:show="!!draft"
		:title="t('bookmarks.addTitle')"
		:message="t('bookmarks.nameLabel')"
		:placeholder="t('bookmarks.namePlaceholder')"
		:initial-value="draft?.name ?? ''"
		:confirm-text="t('bookmarks.add')"
		:cancel-text="t('common.cancel')"
		@confirm="confirmBookmark"
		@cancel="draft = null"
	/>
</template>

<script lang="ts" setup>
	import type { Editor } from "@tiptap/vue-3";
	import type { Bookmark } from "~/composables/project/projectDoc";
	import NamePromptDialog from "~/components/Layout/NamePromptDialog.vue";
	import { useBookmarks } from "~/composables/project/useBookmarks";
	import { plainTextToHtml, splitBreakParagraphs } from "~/composables/useDocumentImport";

	/**
	 * Right-click menu of the editor (ui-components/context-menu): set a bookmark
	 * at the clicked spot, plus cut/copy/paste since the browser menu is replaced.
	 * Shift + right click still opens the browser's own menu.
	 */
	const props = defineProps<{
		editor: Editor | undefined
		editable: boolean
	}>();

	const { t } = useI18n();
	const bookmarks = useBookmarks();
	const menuId = useId();
	const menuEl = ref<HTMLElement | null>(null);
	const anchorEl = ref<HTMLElement | null>(null);
	const hasSelection = ref(false);
	const draft = ref<Omit<Bookmark, "id" | "createdAt"> | null>(null);
	let clickedPos: number | null = null;

	const mod = import.meta.client && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
	const supportsAnchors = import.meta.client && CSS.supports("anchor-name: --a");

	/** Opens the menu at the pointer (or at the caret when opened with the keyboard) */
	function open(event: MouseEvent) {
		const ed = props.editor;
		if (!ed || event.shiftKey) return; // Shift: browser menu
		event.preventDefault();
		let x = event.clientX;
		let y = event.clientY;
		const fromKeyboard = event.button !== 2 && x === 0 && y === 0;
		if (fromKeyboard) {
			const caret = ed.view.coordsAtPos(ed.state.selection.head);
			x = caret.left;
			y = caret.bottom;
			clickedPos = ed.state.selection.head;
		} else {
			clickedPos = ed.view.posAtCoords({ left: x, top: y })?.pos ?? ed.state.selection.head;
			// Right click outside the selection moves the caret there (like native editors)
			const { from, to } = ed.state.selection;
			if (clickedPos < from || clickedPos > to) ed.commands.setTextSelection(clickedPos);
		}
		hasSelection.value = !ed.state.selection.empty;

		const menu = menuEl.value;
		const anchor = anchorEl.value;
		if (!menu || !anchor) return;
		if (menu.matches(":popover-open")) menu.hidePopover();
		if (supportsAnchors) {
			anchor.style.left = `${x}px`;
			anchor.style.top = `${y}px`;
			menu.style.removeProperty("left");
			menu.style.removeProperty("top");
		} else {
			// No anchor positioning: place it at the pointer and keep it on screen
			menu.style.left = `${Math.min(x, window.innerWidth - 260)}px`;
			menu.style.top = `${Math.min(y, window.innerHeight - 260)}px`;
		}
		try {
			(menu as HTMLElement & { showPopover: (o?: { source?: HTMLElement }) => void }).showPopover({ source: anchor });
		} catch {
			menu.showPopover();
		}
	}

	function onToggle(event: Event) {
		if ((event as ToggleEvent).newState === "open") {
			menuEl.value?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
		}
	}

	function close() {
		if (menuEl.value?.matches(":popover-open")) menuEl.value.hidePopover();
	}

	function startBookmark() {
		close();
		if (clickedPos === null) return;
		draft.value = bookmarks.draftAtPosition(clickedPos);
	}

	function confirmBookmark(name: string) {
		if (draft.value) bookmarks.create(draft.value, name);
		draft.value = null;
	}

	function clipboard(action: "cut" | "copy") {
		close();
		props.editor?.commands.focus();
		document.execCommand(action);
	}

	async function paste() {
		close();
		const ed = props.editor;
		if (!ed) return;
		ed.commands.focus();
		try {
			const items = await navigator.clipboard.read();
			for (const item of items) {
				if (item.types.includes("text/html")) {
					const html = await (await item.getType("text/html")).text();
					ed.chain().focus().insertContent(splitBreakParagraphs(html)).scrollIntoView().run();
					return;
				}
				if (item.types.includes("text/plain")) {
					const text = await (await item.getType("text/plain")).text();
					ed.chain().focus().insertContent(text.includes("\n") ? plainTextToHtml(text) : text).scrollIntoView().run();
					return;
				}
			}
		} catch {
			// Clipboard access denied: Ctrl+V still works
		}
	}

	defineExpose({ open });
</script>

<style>
/* Invisible anchor that follows the pointer */
.editor-ctx__anchor {
	position: fixed;
	inline-size: 0;
	block-size: 0;
	anchor-name: --editor-ctx;
}

.editor-ctx {
	min-inline-size: 24rem;
}

@supports (position-area: block-end) {
	.ui-popover.editor-ctx {
		position-anchor: --editor-ctx;
		position-area: block-end span-inline-end;
		position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
		margin: 0.2rem;
	}
}

@supports not (position-area: block-end) {
	.ui-popover.editor-ctx {
		position: fixed;
		margin: 0;
		inset: auto;
	}
}

.editor-ctx .ui-menu-item:disabled {
	opacity: 0.45;
	cursor: default;
}

.editor-ctx__key {
	margin-inline-start: auto;
	padding-inline-start: var(--space-3);
	color: var(--ui-text-muted);
	font-family: inherit;
	font-size: var(--fs-sm);
}

.editor-ctx__hint {
	margin: var(--space-1) var(--space-3) var(--space-1);
	color: var(--ui-text-muted);
	font-size: var(--fs-xs);
}
</style>
