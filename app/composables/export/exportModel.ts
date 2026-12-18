/**
 * Format-neutral document model for exports.
 *
 * The editor HTML (TipTap) is parsed once into blocks with styled inline runs;
 * every writer (DOCX, ODT, PDF, Markdown) renders the same model, so all formats
 * keep the same formatting: headings, bold, italic, underline, strike-through,
 * highlight (with colour), inline code, code blocks, quotes, nested lists,
 * links, line breaks, horizontal rules and images.
 */

export interface TextStyle {
	bold?: boolean
	italic?: boolean
	underline?: boolean
	strike?: boolean
	code?: boolean
	/** CSS colour of a highlight (mark) */
	highlight?: string
	link?: string
}

export type Inline
	= | { kind: "text", text: string, style: TextStyle }
		| { kind: "break" }
		| { kind: "image", src: string, alt: string, width?: number, height?: number };

export type Block
	= | { type: "heading", level: 1 | 2 | 3 | 4 | 5 | 6, inlines: Inline[] }
		| { type: "paragraph", inlines: Inline[], quote: number }
	/** `number`: 1-based position in an ordered list; `list`: id of the list (numbering restarts per list) */
		| { type: "listItem", ordered: boolean, level: number, number: number, list: number, inlines: Inline[], quote: number }
		| { type: "code", text: string, quote: number }
		| { type: "rule" };

export interface ExportSection {
	title: string
	blocks: Block[]
}

export interface ExportDocument {
	title: string
	sections: ExportSection[]
	/** Each section starts with its title as a level-1 heading */
	sectionTitles: boolean
	/** Each section after the first starts on a new page */
	pageBreaks: boolean
}

/** Highlight colour when a mark has none (TipTap single-colour highlight) */
export const DEFAULT_HIGHLIGHT = "#fff176";

const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "pre", "blockquote", "hr", "div", "section", "article", "figure"]);

interface ParseContext {
	quote: number
	listLevel: number
	highlight: string
}

let listIds = 0;

function styleFor(el: HTMLElement, base: TextStyle, ctx: ParseContext): TextStyle {
	const tag = el.tagName.toLowerCase();
	const style = { ...base };
	switch (tag) {
		case "strong":
		case "b":
			style.bold = true;
			break;
		case "em":
		case "i":
			style.italic = true;
			break;
		case "u":
			style.underline = true;
			break;
		case "s":
		case "strike":
		case "del":
			style.strike = true;
			break;
		case "code":
			style.code = true;
			break;
		case "mark":
			style.highlight = el.getAttribute("data-color") || el.style.backgroundColor || ctx.highlight;
			break;
		case "a": {
			const href = el.getAttribute("href");
			if (href) style.link = href;
			break;
		}
	}
	// Inline CSS used by pasted content
	const css = el.style;
	if (css.fontWeight === "bold" || Number(css.fontWeight) >= 600) style.bold = true;
	if (css.fontStyle === "italic") style.italic = true;
	if (css.textDecorationLine?.includes("line-through") || css.textDecoration?.includes("line-through")) style.strike = true;
	if (css.textDecorationLine?.includes("underline") || css.textDecoration?.includes("underline")) style.underline = true;
	return style;
}

function collectInlines(node: Node, style: TextStyle, out: Inline[], ctx: ParseContext) {
	if (node.nodeType === Node.TEXT_NODE) {
		const text = (node.textContent ?? "").replace(/[\t\n\r ]+/g, " ");
		if (text) out.push({ kind: "text", text, style });
		return;
	}
	if (!(node instanceof HTMLElement)) return;
	const tag = node.tagName.toLowerCase();
	if (tag === "br") {
		out.push({ kind: "break" });
		return;
	}
	if (tag === "img") {
		const src = node.getAttribute("src");
		if (src) {
			const width = Number(node.getAttribute("width")) || undefined;
			const height = Number(node.getAttribute("height")) || undefined;
			out.push({ kind: "image", src, alt: node.getAttribute("alt") ?? "", width, height });
		}
		return;
	}
	const next = styleFor(node, style, ctx);
	for (const child of node.childNodes) collectInlines(child, next, out, ctx);
}

/** Merges neighbouring runs with the same style and trims the edges of a block */
function normalizeInlines(inlines: Inline[]): Inline[] {
	const out: Inline[] = [];
	for (const item of inlines) {
		const last = out.at(-1);
		if (item.kind === "text" && last?.kind === "text" && JSON.stringify(last.style) === JSON.stringify(item.style)) {
			last.text += item.text;
		} else {
			out.push(item.kind === "text" ? { ...item } : item);
		}
	}
	// Collapse spaces around line breaks and at the block edges
	for (let i = 0; i < out.length; i++) {
		const item = out[i]!;
		if (item.kind !== "text") continue;
		const prev = out[i - 1];
		const next = out[i + 1];
		if (!prev || prev.kind === "break") item.text = item.text.replace(/^ +/, "");
		if (!next || next.kind === "break") item.text = item.text.replace(/ +$/, "");
	}
	return out.filter((item) => item.kind !== "text" || item.text.length > 0);
}

function hasContent(inlines: Inline[]) {
	return inlines.some((i) => i.kind !== "text" || i.text.trim().length > 0);
}

function parseChildren(parent: Element, ctx: ParseContext, out: Block[]) {
	let pending: Inline[] = [];
	const flush = () => {
		const inlines = normalizeInlines(pending);
		pending = [];
		if (hasContent(inlines)) out.push({ type: "paragraph", inlines, quote: ctx.quote });
	};
	for (const node of parent.childNodes) {
		if (node instanceof HTMLElement && BLOCK_TAGS.has(node.tagName.toLowerCase())) {
			flush();
			parseBlock(node, ctx, out);
		} else {
			collectInlines(node, {}, pending, ctx);
		}
	}
	flush();
}

function parseList(el: HTMLElement, ctx: ParseContext, out: Block[]) {
	const ordered = el.tagName.toLowerCase() === "ol";
	const list = ++listIds;
	const start = Number(el.getAttribute("start")) || 1;
	let number = start;
	for (const li of el.children) {
		if (li.tagName.toLowerCase() !== "li") continue;
		// The first paragraph is the item text, nested lists become deeper levels,
		// further paragraphs continue the item (joined with line breaks)
		const inlines: Inline[] = [];
		const nested: HTMLElement[] = [];
		for (const child of li.childNodes) {
			if (child instanceof HTMLElement && ["ul", "ol"].includes(child.tagName.toLowerCase())) {
				nested.push(child);
			} else if (child instanceof HTMLElement && BLOCK_TAGS.has(child.tagName.toLowerCase())) {
				if (hasContent(inlines)) inlines.push({ kind: "break" });
				collectInlines(child, {}, inlines, ctx);
			} else {
				collectInlines(child, {}, inlines, ctx);
			}
		}
		out.push({ type: "listItem", ordered, level: ctx.listLevel, number, list, inlines: normalizeInlines(inlines), quote: ctx.quote });
		number++;
		for (const sub of nested) parseList(sub, { ...ctx, listLevel: ctx.listLevel + 1 }, out);
	}
}

function parseBlock(el: HTMLElement, ctx: ParseContext, out: Block[]) {
	const tag = el.tagName.toLowerCase();
	if (/^h[1-6]$/.test(tag)) {
		const inlines: Inline[] = [];
		collectInlines(el, {}, inlines, ctx);
		const normalized = normalizeInlines(inlines);
		if (hasContent(normalized)) out.push({ type: "heading", level: Number(tag[1]) as 1, inlines: normalized });
		return;
	}
	switch (tag) {
		case "p": {
			const inlines: Inline[] = [];
			collectInlines(el, {}, inlines, ctx);
			out.push({ type: "paragraph", inlines: normalizeInlines(inlines), quote: ctx.quote });
			return;
		}
		case "ul":
		case "ol":
			parseList(el, ctx, out);
			return;
		case "pre":
			out.push({ type: "code", text: (el.textContent ?? "").replace(/\n$/, ""), quote: ctx.quote });
			return;
		case "blockquote":
			parseChildren(el, { ...ctx, quote: ctx.quote + 1 }, out);
			return;
		case "hr":
			out.push({ type: "rule" });
			return;
		default:
			parseChildren(el, ctx, out);
	}
}

/** Parses editor HTML into export blocks. Empty paragraphs are kept (they are spacing in a script). */
export function htmlToBlocks(html: string, highlight = DEFAULT_HIGHLIGHT): Block[] {
	const root = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
	const blocks: Block[] = [];
	parseChildren(root, { quote: 0, listLevel: 0, highlight }, blocks);
	// Drop empty paragraphs at the start and end
	const isEmpty = (b: Block | undefined) => b?.type === "paragraph" && !hasContent(b.inlines);
	while (isEmpty(blocks[0])) blocks.shift();
	while (isEmpty(blocks.at(-1))) blocks.pop();
	return blocks;
}

/** Section titles become level-1 headings when requested */
export function sectionBlocks(doc: ExportDocument, section: ExportSection): Block[] {
	if (!doc.sectionTitles || !section.title.trim()) return section.blocks;
	return [{ type: "heading", level: 1, inlines: [{ kind: "text", text: section.title, style: {} }] }, ...section.blocks];
}

// ---------- Images ----------

export interface LoadedImage {
	bytes: Uint8Array
	/** Only PNG and JPEG are passed on; everything else is converted to PNG */
	type: "png" | "jpg"
	width: number
	height: number
}

const imageCache = new Map<string, Promise<LoadedImage | null>>();

function decodeImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.crossOrigin = "anonymous";
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error(`image failed to load: ${src.slice(0, 60)}`));
		img.src = src;
	});
}

async function toPng(img: HTMLImageElement): Promise<Uint8Array> {
	const canvas = document.createElement("canvas");
	canvas.width = img.naturalWidth || 1;
	canvas.height = img.naturalHeight || 1;
	canvas.getContext("2d")!.drawImage(img, 0, 0);
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
	if (!blob) throw new Error("image conversion failed");
	return new Uint8Array(await blob.arrayBuffer());
}

/** Loads an image (data URL or http) as PNG/JPEG bytes; null if it cannot be loaded (CORS, offline) */
export function loadImage(src: string): Promise<LoadedImage | null> {
	let cached = imageCache.get(src);
	if (!cached) {
		cached = (async () => {
			try {
				const img = await decodeImage(src);
				const width = img.naturalWidth;
				const height = img.naturalHeight;
				const response = await fetch(src);
				const mime = (response.headers.get("content-type") ?? "").toLowerCase();
				if (mime.includes("png") || mime.includes("jpeg") || mime.includes("jpg")) {
					return { bytes: new Uint8Array(await response.arrayBuffer()), type: mime.includes("png") ? "png" : "jpg", width, height } as LoadedImage;
				}
				return { bytes: await toPng(img), type: "png", width, height } as LoadedImage;
			} catch (e) {
				console.warn("Export: image skipped", e);
				return null;
			}
		})();
		imageCache.set(src, cached);
	}
	return cached;
}

/** Display size of an image in CSS px: its width/height attributes, else its natural size, fitted to maxWidth */
export function imageDisplaySize(inline: Extract<Inline, { kind: "image" }>, image: LoadedImage, maxWidth: number) {
	let width = inline.width ?? image.width;
	let height = inline.height ?? (inline.width ? (image.height / image.width) * inline.width : image.height);
	if (width > maxWidth) {
		height *= maxWidth / width;
		width = maxWidth;
	}
	return { width: Math.max(1, width), height: Math.max(1, height) };
}

export function clearImageCache() {
	imageCache.clear();
}

/** Lets the UI update between long export steps (break-up-long-tasks) */
export function yieldToMain(): Promise<void> {
	const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
	if (scheduler?.yield) return scheduler.yield();
	return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Safe file name part from a title */
export function fileSafeName(name: string, fallback = "TeleCat") {
	// eslint-disable-next-line no-control-regex
	const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
	return cleaned || fallback;
}

const colorCache = new Map<string, string | null>();

/** CSS colour → "RRGGBB" (for DOCX/ODT/PDF); null if it cannot be parsed. Called per word, hence the cache */
export function cssColorToHex(color: string): string | null {
	let hex = colorCache.get(color);
	if (hex === undefined) {
		hex = parseCssColor(color);
		colorCache.set(color, hex);
	}
	return hex;
}

function parseCssColor(color: string): string | null {
	const ctx = document.createElement("canvas").getContext("2d");
	if (!ctx) return null;
	ctx.fillStyle = "#000000";
	ctx.fillStyle = color;
	const value = ctx.fillStyle; // "#rrggbb" or "rgba(…)"
	if (value.startsWith("#")) return value.slice(1).toUpperCase();
	const match = value.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
	if (!match) return null;
	// Blend translucent colours onto white
	const alpha = match[4] === undefined ? 1 : Number(match[4]);
	return [match[1], match[2], match[3]]
		.map((v) => Math.round(Number(v) * alpha + 255 * (1 - alpha)).toString(16).padStart(2, "0"))
		.join("")
		.toUpperCase();
}
