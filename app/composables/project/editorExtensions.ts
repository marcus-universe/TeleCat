import type { Extensions } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import StarterKit from "@tiptap/starter-kit";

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
