import type { Extensions } from "@tiptap/core";
import type { Awareness } from "y-protocols/awareness";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import StarterKit from "@tiptap/starter-kit";
import { defaultDeleteFilter, defaultProtectedNodes, yCursorPlugin, ySyncPluginKey } from "@tiptap/y-tiptap";
import * as Y from "yjs";

/**
 * Content extensions shared by the editor, the projector and the headless
 * HTML ⇄ Yjs conversion (legacy import, new pages, export). They must stay
 * identical everywhere, otherwise the Yjs content cannot be mapped to the schema.
 */
export function contentExtensions(options: { collaborative?: boolean } = {}): Extensions {
	return [
		StarterKit.configure({
			// Collaboration brings its own (Yjs-aware) undo history
			...(options.collaborative ? { undoRedo: false } : {}),
			link: {
				openOnClick: true,
				autolink: true,
				linkOnPaste: true,
				HTMLAttributes: {
					rel: "noopener noreferrer nofollow",
					target: "_blank"
				}
			}
		}),
		Highlight.configure({ multicolor: true }),
		Image.configure({
			allowBase64: true,
			inline: true,
			HTMLAttributes: {
				style: "max-width:100%;height:auto;margin:0.25rem;display:inline-block;vertical-align:middle;"
			}
		})
	];
}

/**
 * Undo history for one collaborative editor instance.
 *
 * Yjs' UndoManager registers `doc.on("destroy", …)` in its constructor and
 * never removes it again, and TipTap's Collaboration keeps a `restore` closure
 * on it that references the destroyed EditorView. Left alone, every page switch
 * would keep the complete old editor (DOM + state) alive for the whole session.
 * We therefore create the UndoManager ourselves and release all of it on dispose.
 */
export function createEditorUndoManager(fragment: Y.XmlFragment) {
	const doc = fragment.doc!;
	const observers = (doc as unknown as { _observers: Map<string, Set<(...args: unknown[]) => void>> })._observers;
	const before = new Set(observers.get("destroy") ?? []);
	const undoManager = new Y.UndoManager(fragment, {
		trackedOrigins: new Set([ySyncPluginKey]),
		deleteFilter: (item) => defaultDeleteFilter(item, defaultProtectedNodes),
		captureTransaction: (tr) => tr.meta.get("addToHistory") !== false
	});
	const destroyListeners = [...(observers.get("destroy") ?? [])].filter((fn) => !before.has(fn));

	function dispose() {
		undoManager.clear();
		undoManager.destroy();
		for (const fn of destroyListeners) doc.off("destroy", fn);
		(undoManager as unknown as { restore?: () => void }).restore = undefined;
	}

	return { undoManager, dispose };
}

/**
 * Carets of the other editors. Same as TipTap's CollaborationCaret, minus its
 * `awareness.on("update")` listener that is never removed (it kept every
 * destroyed editor alive and rebuilt a user list on every scroll update).
 */
export const CollaborationCarets = CollaborationCaret.extend({
	addProseMirrorPlugins() {
		const awareness = this.options.provider.awareness as Awareness;
		awareness.setLocalStateField("user", this.options.user);
		return [yCursorPlugin(awareness, {
			cursorBuilder: this.options.render,
			selectionBuilder: this.options.selectionRender
		})];
	}
});
