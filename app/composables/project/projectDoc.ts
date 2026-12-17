import { generateHTML, generateJSON, getSchema } from "@tiptap/core";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { getDefaultProjectData } from "../../../shared/defaultProjectData";
import { contentExtensions } from "./editorExtensions";

/**
 * One project = one Y.Doc:
 *   Y.Map    "project"            global look: colors + mirroring (+ name)
 *   Y.Array  "pageOrder"          page ids in display order
 *   Y.Map    "pages"              pageId → Y.Map { name, speed, direction, typography… }
 *   XmlFrag  "content:<pageId>"   TipTap content of the page
 *   Y.Map    "playback"           pageId → { anchor, playing, driver, updatedAt }
 *   Y.Map    "bookmarks"          bookmarkId → Bookmark (named jump targets per page)
 */

export const PAGE_KEYS = [
	"speed",
	"direction",
	"fontScale",
	"sidePadding",
	"h1Scale",
	"h2Scale",
	"h3Scale",
	"pSize",
	"pSpacing",
	"pLineHeight"
] as const;

export const GLOBAL_KEYS = [
	"colorText",
	"colorTheme",
	"colorBackground",
	"colorHighlight",
	"mirroredX",
	"mirroredY",
	"rotation"
] as const;

export type PageKey = typeof PAGE_KEYS[number];
export type GlobalKey = typeof GLOBAL_KEYS[number];

export interface PageInfo {
	id: string
	name: string
}

/** Scroll position independent of layout: top visible block + fraction inside it */
export interface ScrollAnchor {
	block: number
	offset: number
}

export interface PlaybackState {
	anchor: ScrollAnchor
	playing: boolean
	/** Awareness client id of the window that drives the scrolling */
	driver: number | null
	updatedAt: number
	/** Changes when a remote asks every window on the page to jump to `anchor` */
	jumpSeq?: number
}

export const START_ANCHOR: ScrollAnchor = { block: 0, offset: -1 };

export function projectMap(doc: Y.Doc) {
	return doc.getMap<unknown>("project");
}

export function pagesMap(doc: Y.Doc) {
	return doc.getMap<Y.Map<unknown>>("pages");
}

export function pageOrder(doc: Y.Doc) {
	return doc.getArray<string>("pageOrder");
}

export function playbackMap(doc: Y.Doc) {
	return doc.getMap<PlaybackState>("playback");
}

export interface Bookmark {
	id: string
	pageId: string
	name: string
	/** "text": a spot in the text (right click) · "scroll": a remembered scroll position */
	kind: "text" | "scroll"
	/**
	 * Yjs relative position (base64) of the text spot, or of the start of the top block for
	 * scroll bookmarks. It moves with the text when others edit above it.
	 */
	rel: string | null
	/** Scroll bookmarks: fraction scrolled into the top block (0…1) */
	offset: number
	/** Fallback when the text at `rel` was deleted */
	anchor: ScrollAnchor
	createdAt: number
}

export function bookmarksMap(doc: Y.Doc) {
	return doc.getMap<Bookmark>("bookmarks");
}

export function listBookmarks(doc: Y.Doc, pageId?: string): Bookmark[] {
	const all = [...bookmarksMap(doc).values()].filter((b) => !pageId || b.pageId === pageId);
	return all.sort((a, b) => a.createdAt - b.createdAt);
}

export function addBookmark(doc: Y.Doc, bookmark: Omit<Bookmark, "id" | "createdAt">): string {
	const id = newId();
	bookmarksMap(doc).set(id, { ...bookmark, id, createdAt: Date.now() });
	return id;
}

export function renameBookmark(doc: Y.Doc, id: string, name: string) {
	const map = bookmarksMap(doc);
	const bookmark = map.get(id);
	if (bookmark) map.set(id, { ...bookmark, name });
}

export function deleteBookmark(doc: Y.Doc, id: string) {
	bookmarksMap(doc).delete(id);
}

export function contentFragment(doc: Y.Doc, pageId: string) {
	return doc.getXmlFragment(`content:${pageId}`);
}

function newId() {
	return crypto.randomUUID().slice(0, 8);
}

export function defaultPageSettings(): Record<PageKey, unknown> {
	const defaults = getDefaultProjectData() as Record<string, unknown>;
	return Object.fromEntries(PAGE_KEYS.map((key) => [key, defaults[key]])) as Record<PageKey, unknown>;
}

export function defaultGlobals(): Record<GlobalKey, unknown> {
	const defaults = getDefaultProjectData() as Record<string, unknown>;
	return Object.fromEntries(GLOBAL_KEYS.map((key) => [key, defaults[key]])) as Record<GlobalKey, unknown>;
}

/** Pages in display order; tolerant of concurrent edits (duplicates, missing order entries) */
export function listPages(doc: Y.Doc): PageInfo[] {
	const pages = pagesMap(doc);
	const seen = new Set<string>();
	const result: PageInfo[] = [];
	for (const id of pageOrder(doc).toArray()) {
		const page = pages.get(id);
		if (!page || seen.has(id)) continue;
		seen.add(id);
		result.push({ id, name: String(page.get("name") ?? "") });
	}
	for (const [id, page] of pages.entries()) {
		if (seen.has(id)) continue;
		result.push({ id, name: String(page.get("name") ?? "") });
	}
	return result;
}

export function readPageSettings(doc: Y.Doc, pageId: string): Partial<Record<PageKey, unknown>> {
	const page = pagesMap(doc).get(pageId);
	if (!page) return {};
	const out: Partial<Record<PageKey, unknown>> = {};
	for (const key of PAGE_KEYS) {
		const value = page.get(key);
		if (value !== undefined) out[key] = value;
	}
	return out;
}

export function readGlobals(doc: Y.Doc): Partial<Record<GlobalKey, unknown>> {
	const map = projectMap(doc);
	const out: Partial<Record<GlobalKey, unknown>> = {};
	for (const key of GLOBAL_KEYS) {
		const value = map.get(key);
		if (value !== undefined) out[key] = value;
	}
	return out;
}

let cachedSchema: ReturnType<typeof getSchema> | null = null;
function schema() {
	cachedSchema ??= getSchema(contentExtensions());
	return cachedSchema;
}

/** Writes HTML into an (empty) page fragment using the editor schema */
export function fillFragmentFromHtml(fragment: Y.XmlFragment, html: string) {
	const json = generateJSON(html || "<p></p>", contentExtensions());
	prosemirrorJSONToYXmlFragment(schema(), json, fragment);
}

export function pageToHtml(doc: Y.Doc, pageId: string): string {
	const fragment = contentFragment(doc, pageId);
	if (fragment.length === 0) return "";
	return generateHTML(yXmlFragmentToProsemirrorJSON(fragment), contentExtensions());
}

export function addPage(
	doc: Y.Doc,
	options: { name: string, settings?: Partial<Record<PageKey, unknown>>, html?: string, after?: string | null } = { name: "Page" }
): string {
	const id = newId();
	doc.transact(() => {
		const page = new Y.Map<unknown>();
		page.set("name", options.name);
		const settings = { ...defaultPageSettings(), ...(options.settings ?? {}) };
		for (const key of PAGE_KEYS) page.set(key, settings[key]);
		pagesMap(doc).set(id, page);
		const order = pageOrder(doc);
		const afterIndex = options.after ? order.toArray().indexOf(options.after) : -1;
		if (afterIndex >= 0) order.insert(afterIndex + 1, [id]);
		else order.push([id]);
		if (options.html !== undefined) fillFragmentFromHtml(contentFragment(doc, id), options.html);
	});
	return id;
}

export function duplicatePage(doc: Y.Doc, pageId: string, name: string): string | null {
	const source = pagesMap(doc).get(pageId);
	if (!source) return null;
	const id = addPage(doc, { name, settings: readPageSettings(doc, pageId), after: pageId });
	const json = yXmlFragmentToProsemirrorJSON(contentFragment(doc, pageId));
	doc.transact(() => {
		prosemirrorJSONToYXmlFragment(schema(), json, contentFragment(doc, id));
		const playback = playbackMap(doc).get(pageId);
		if (playback) playbackMap(doc).set(id, { ...playback, playing: false, driver: null });
		for (const bookmark of listBookmarks(doc, pageId)) {
			const copyId = newId();
			bookmarksMap(doc).set(copyId, { ...bookmark, id: copyId, pageId: id, rel: null });
		}
	});
	return id;
}

export function renamePage(doc: Y.Doc, pageId: string, name: string) {
	pagesMap(doc).get(pageId)?.set("name", name);
}

export function deletePage(doc: Y.Doc, pageId: string) {
	doc.transact(() => {
		pagesMap(doc).delete(pageId);
		playbackMap(doc).delete(pageId);
		for (const bookmark of listBookmarks(doc, pageId)) bookmarksMap(doc).delete(bookmark.id);
		const order = pageOrder(doc);
		for (let i = order.length - 1; i >= 0; i--) {
			if (order.get(i) === pageId) order.delete(i, 1);
		}
		const fragment = contentFragment(doc, pageId);
		if (fragment.length) fragment.delete(0, fragment.length);
	});
}

export function movePage(doc: Y.Doc, pageId: string, delta: number) {
	const ids = listPages(doc).map((p) => p.id);
	const from = ids.indexOf(pageId);
	const to = from + delta;
	if (from < 0 || to < 0 || to >= ids.length) return;
	ids.splice(from, 1);
	ids.splice(to, 0, pageId);
	doc.transact(() => {
		const order = pageOrder(doc);
		order.delete(0, order.length);
		order.push(ids);
	});
}

export function setPlayback(doc: Y.Doc, pageId: string, patch: Partial<PlaybackState>) {
	const map = playbackMap(doc);
	const prev = map.get(pageId) ?? { anchor: START_ANCHOR, playing: false, driver: null, updatedAt: 0 };
	map.set(pageId, { ...prev, ...patch, updatedAt: Date.now() });
}

/** Fills an empty doc: globals + one page from flat (legacy / v1) project data */
export function initDocFromLegacy(doc: Y.Doc, data: Record<string, unknown> | null | undefined, pageName: string) {
	const source = { ...getDefaultProjectData(), ...(data ?? {}) } as Record<string, unknown>;
	doc.transact(() => {
		const map = projectMap(doc);
		for (const key of GLOBAL_KEYS) {
			if (source[key] !== undefined) map.set(key, source[key]);
		}
		const settings: Partial<Record<PageKey, unknown>> = {};
		for (const key of PAGE_KEYS) {
			if (source[key] !== undefined) settings[key] = source[key];
		}
		addPage(doc, { name: pageName, settings, html: String(source.textContent ?? "") });
	});
}

export function isDocEmpty(doc: Y.Doc) {
	return pagesMap(doc).size === 0;
}

// ---------- binary helpers ----------

export function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
	const binary = atob(value);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

export function encodeDoc(doc: Y.Doc): string {
	return bytesToBase64(Y.encodeStateAsUpdate(doc));
}

/** Builds the initial state of a new project (base64 Yjs update) */
export function buildProjectState(data: Record<string, unknown> | null | undefined, pageName: string): string {
	const doc = new Y.Doc();
	initDocFromLegacy(doc, data, pageName);
	const state = encodeDoc(doc);
	doc.destroy();
	return state;
}

/** .telecat file, version 2 (multi-page). Version 1 files are flat project data. */
export interface TelecatFileV2 {
	format: "telecat"
	version: 2
	name: string
	state: string
}

export function isTelecatFileV2(data: unknown): data is TelecatFileV2 {
	return !!data && typeof data === "object" && (data as TelecatFileV2).version === 2 && typeof (data as TelecatFileV2).state === "string";
}

/** Replaces the whole content of `doc` with the content of a v2 file / another doc state */
export function replaceDocContent(doc: Y.Doc, state: string) {
	const incoming = new Y.Doc();
	Y.applyUpdate(incoming, base64ToBytes(state));
	doc.transact(() => {
		for (const id of listPages(doc).map((p) => p.id)) deletePage(doc, id);
		const globals = readGlobals(incoming);
		for (const [key, value] of Object.entries(globals)) projectMap(doc).set(key, value);
		for (const page of listPages(incoming)) {
			const id = addPage(doc, { name: page.name, settings: readPageSettings(incoming, page.id) });
			const json = yXmlFragmentToProsemirrorJSON(contentFragment(incoming, page.id));
			prosemirrorJSONToYXmlFragment(schema(), json, contentFragment(doc, id));
		}
	});
	incoming.destroy();
}
