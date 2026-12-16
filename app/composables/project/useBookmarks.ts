import type { Editor } from "@tiptap/vue-3";
import type { Bookmark, ScrollAnchor } from "./projectDoc";
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { useScrollEngine, whenContentReady } from "~/composables/useScrollEngine";
import {
	addBookmark,
	base64ToBytes,
	bookmarksMap,
	bytesToBase64,
	deleteBookmark,
	listBookmarks,
	renameBookmark
} from "./projectDoc";
import { useProjectSession } from "./useProjectSession";

/**
 * Named jump targets, stored in the project doc (synced, saved with the project).
 *
 * - "text" bookmarks remember a spot in the text (right click in the editor)
 * - "scroll" bookmarks remember the current scroll position
 *
 * Both keep a Yjs relative position, so they stay on their text while anyone
 * edits above them; the block anchor is the fallback if that text was deleted.
 */

/** Editor of the page shown in the main view (set by MarkdownEditor) */
const activeEditor = shallowRef<{ editor: Editor, pageId: string } | null>(null);

export function registerBookmarkEditor(editor: Editor, pageId: string) {
	activeEditor.value = { editor, pageId };
	return () => {
		if (activeEditor.value?.editor === editor) activeEditor.value = null;
	};
}

/** Text spots are shown this far below the top edge, so they are not hidden behind the toolbar */
function readingOffset() {
	return Math.round(window.innerHeight * 0.2);
}

interface SyncBinding { type: Y.XmlFragment, doc: Y.Doc, mapping: Map<unknown, unknown> }

function binding(editor: Editor): SyncBinding | null {
	return (ySyncPluginKey.getState(editor.state)?.binding as SyncBinding | undefined) ?? null;
}

function relFromPos(editor: Editor, pos: number): string | null {
	const b = binding(editor);
	if (!b) return null;
	const rel = absolutePositionToRelativePosition(pos, b.type, b.mapping as never);
	return bytesToBase64(Y.encodeRelativePosition(rel));
}

function posFromRel(editor: Editor, rel: string | null): number | null {
	const b = binding(editor);
	if (!b || !rel) return null;
	try {
		const pos = relativePositionToAbsolutePosition(b.doc, b.type, Y.decodeRelativePosition(base64ToBytes(rel)), b.mapping as never);
		if (pos === null) return null;
		return Math.min(Math.max(0, pos), editor.state.doc.content.size);
	} catch {
		return null;
	}
}

/** Position just inside the start of a top-level block */
function blockStart(editor: Editor, index: number) {
	const doc = editor.state.doc;
	let pos = 0;
	for (let i = 0; i < Math.min(index, doc.childCount); i++) pos += doc.child(i).nodeSize;
	return Math.min(pos + 1, doc.content.size);
}

/** A short default name: the first words at that spot */
function snippet(editor: Editor, pos: number) {
	const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
	const block = $pos.depth > 0 ? $pos.node(1) : null;
	const text = (block?.textContent ?? "").replace(/\s+/g, " ").trim();
	if (!text) return "";
	// From the start of the clicked word (or the block start when clicked near it)
	let offset = block ? Math.max(0, $pos.pos - $pos.start(1)) : 0;
	const raw = (block?.textContent ?? "").replace(/\s+/g, " ");
	while (offset > 0 && raw[offset - 1] !== " ") offset--;
	const fromCursor = raw.slice(offset).trim();
	const source = fromCursor.length >= 3 ? fromCursor : text;
	const words = source.split(" ").slice(0, 6).join(" ");
	return words.length > 48 ? `${words.slice(0, 47)}…` : words;
}

export function useBookmarks() {
	const { state, doc, setPage } = useProjectSession();
	const scroll = useScrollEngine();
	const { t } = useI18n();

	/** Bumped on every change of the bookmark map (for computed lists) */
	const tick = ref(0);
	let observed: Y.Doc | null = null;
	const onChange = () => tick.value++;
	watch(doc, (d) => {
		if (observed) bookmarksMap(observed).unobserve(onChange);
		observed = d ?? null;
		if (d) bookmarksMap(d).observe(onChange);
		tick.value++;
	}, { immediate: true });
	onScopeDispose(() => {
		if (observed) bookmarksMap(observed).unobserve(onChange);
	});

	const all = computed<Bookmark[]>(() => {
		void tick.value;
		return doc.value ? listBookmarks(doc.value) : [];
	});

	const editor = () => (activeEditor.value?.pageId === state.pageId ? activeEditor.value.editor : null);
	const canEdit = computed(() => !!activeEditor.value && !!state.pageId);

	function defaultName(text: string) {
		return text || t("bookmarks.defaultName", { n: (doc.value ? listBookmarks(doc.value, state.pageId ?? undefined).length : 0) + 1 });
	}

	/** Draft for a bookmark at a text position (right click); null if no editor */
	function draftAtPosition(pos: number): Omit<Bookmark, "id" | "createdAt"> | null {
		const ed = editor();
		if (!ed || !state.pageId) return null;
		const coords = ed.view.coordsAtPos(Math.min(pos, ed.state.doc.content.size));
		const anchor = scroll.anchorAt(coords.top + window.scrollY - readingOffset()) ?? { block: 0, offset: 0 };
		return { pageId: state.pageId, name: defaultName(snippet(ed, pos)), kind: "text", rel: relFromPos(ed, pos), offset: 0, anchor };
	}

	/** Draft for a bookmark at the current scroll position */
	function draftAtScroll(): Omit<Bookmark, "id" | "createdAt"> | null {
		const ed = editor();
		if (!ed || !state.pageId) return null;
		const anchor: ScrollAnchor = scroll.anchorAt() ?? { block: 0, offset: 0 };
		const start = blockStart(ed, anchor.block);
		return { pageId: state.pageId, name: defaultName(snippet(ed, start)), kind: "scroll", rel: relFromPos(ed, start), offset: anchor.offset, anchor };
	}

	function create(draft: Omit<Bookmark, "id" | "createdAt">, name: string) {
		if (!doc.value) return null;
		return addBookmark(doc.value, { ...draft, name: name.trim() || draft.name });
	}

	function rename(id: string, name: string) {
		if (doc.value && name.trim()) renameBookmark(doc.value, id, name.trim());
	}

	function remove(id: string) {
		if (doc.value) deleteBookmark(doc.value, id);
	}

	function jumpOnCurrentPage(bookmark: Bookmark) {
		const ed = editor();
		const pos = ed ? posFromRel(ed, bookmark.rel) : null;
		if (!ed || pos === null) {
			scroll.jumpToAnchor(bookmark.anchor);
			return;
		}
		if (bookmark.kind === "text") {
			const coords = ed.view.coordsAtPos(pos);
			scroll.jumpToY(coords.top + window.scrollY - readingOffset());
		} else {
			const block = ed.state.doc.resolve(pos).index(0);
			scroll.jumpToAnchor({ block, offset: bookmark.offset });
		}
	}

	/** Jumps to a bookmark, switching the page first if needed */
	async function jump(bookmark: Bookmark) {
		if (bookmark.pageId !== state.pageId) {
			setPage(bookmark.pageId);
			// Let the page switch reset the engine first, then wait until the new page is restored
			await nextTick();
			await whenContentReady(bookmark.pageId);
		}
		if (state.pageId === bookmark.pageId) jumpOnCurrentPage(bookmark);
	}

	return { all, canEdit, draftAtPosition, draftAtScroll, create, rename, remove, jump };
}
