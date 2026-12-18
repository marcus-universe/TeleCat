import type { PDFFont, PDFImage, PDFPage } from "pdf-lib";
import type { Block, ExportDocument, Inline, TextStyle } from "./exportModel";
import notoUrl from "~/assets/fonts/NotoSansDisplay-Regular.ttf?url";
import { cssColorToHex, imageDisplaySize, loadImage, sectionBlocks, yieldToMain } from "./exportModel";

/**
 * PDF with its own small layout engine (A4): selectable text in an embedded
 * Unicode font (Latin, Greek, Cyrillic), bold/italic, underline, strike-through,
 * coloured highlights, clickable links, hanging-indent lists, quote bars, code
 * blocks, images and page numbers. Characters the font has no glyph for (CJK,
 * emoji…) are drawn by the browser and embedded as small images, so any text exports.
 */

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 64;
const MARGIN_TOP = 64;
const MARGIN_BOTTOM = 72;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const PT_PER_PX = 0.75;

const BODY_SIZE = 11.5;
const LINE = 1.45;
const HEADING_SIZES = [0, 22, 18, 15, 13, 12, 12];
const TEXT_COLOR = [0.1, 0.1, 0.14] as const;
const MUTED_COLOR = [0.3, 0.3, 0.36] as const;
const LINK_COLOR = [0.02, 0.39, 0.76] as const;
const RULE_COLOR = [0.71, 0.71, 0.78] as const;

/** Scripts written without spaces (CJK, Hangul, full-width forms): a line may break after any character */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303F\uFF01-\uFF60]/u;

type Rgb = readonly [number, number, number];

interface Piece {
	/** Text drawn with the font, or one fallback cluster drawn as image */
	text: string
	fallback: boolean
	width: number
}

interface Token {
	kind: "text" | "space" | "image" | "break"
	style: TextStyle
	pieces: Piece[]
	width: number
	image?: PDFImage
	imageH?: number
}

interface LineBox {
	tokens: Token[]
	width: number
	height: number
	ascent: number
}

interface BlockFormat {
	size: number
	indent: number
	bold?: boolean
	italic?: boolean
	color: Rgb
	quote: number
}

function hexToRgb(hex: string): Rgb {
	const n = Number.parseInt(hex, 16);
	return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function graphemes(text: string): string[] {
	const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
	if (Segmenter) return Array.from(new Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
	return Array.from(text);
}

export async function documentToPdf(doc: ExportDocument): Promise<Blob> {
	const pdfLib = await import("pdf-lib");
	const fontkitModule = await import("@pdf-lib/fontkit");
	const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule;
	const {
		PDFDocument,
		PDFName,
		PDFString,
		popGraphicsState,
		pushGraphicsState,
		rgb,
		setLineWidth,
		setStrokingRgbColor,
		setTextRenderingMode,
		TextRenderingMode,
		degrees
	} = pdfLib;

	const pdf = await PDFDocument.create();
	pdf.registerFontkit(fontkit as Parameters<typeof pdf.registerFontkit>[0]);
	pdf.setTitle(doc.title);
	pdf.setCreator("TeleCat");
	pdf.setProducer("TeleCat");

	const fontBytes = new Uint8Array(await (await fetch(notoUrl)).arrayBuffer());
	const font: PDFFont = await pdf.embedFont(fontBytes, { subset: true });
	const coverage = (fontkit as { create: (b: Uint8Array) => { hasGlyphForCodePoint: (c: number) => boolean } }).create(fontBytes);

	const supported = (cluster: string) => {
		for (const char of cluster) {
			const cp = char.codePointAt(0)!;
			// Joiners/variation selectors only matter inside fallback clusters
			if (cp === 0x200D || (cp >= 0xFE00 && cp <= 0xFE0F)) continue;
			if (!coverage.hasGlyphForCodePoint(cp)) return false;
		}
		return true;
	};

	// ---------- Fallback glyphs (rendered by the browser) ----------
	const fallbackCache = new Map<string, { image: PDFImage, ratio: number }>();
	const FALLBACK_PX = 64;
	const measureCtx = document.createElement("canvas").getContext("2d")!;
	const cssFont = (style: TextStyle, px: number) => `${style.italic ? "italic " : ""}${style.bold ? "700 " : "400 "}${px}px "Noto Sans Display", system-ui, "Segoe UI", "Yu Gothic UI", "Microsoft YaHei UI", "Malgun Gothic", sans-serif`;

	function fallbackWidth(cluster: string, style: TextStyle, size: number) {
		measureCtx.font = cssFont(style, FALLBACK_PX);
		return (measureCtx.measureText(cluster).width / FALLBACK_PX) * size;
	}

	async function fallbackImage(cluster: string, style: TextStyle, color: Rgb) {
		const key = `${cluster}|${style.bold ? 1 : 0}${style.italic ? 1 : 0}|${color.join(",")}`;
		const cached = fallbackCache.get(key);
		if (cached) return cached;
		const canvas = document.createElement("canvas");
		const ctx = canvas.getContext("2d")!;
		ctx.font = cssFont(style, FALLBACK_PX);
		const width = Math.max(1, Math.ceil(ctx.measureText(cluster).width));
		canvas.width = width;
		canvas.height = Math.ceil(FALLBACK_PX * 1.3);
		ctx.font = cssFont(style, FALLBACK_PX);
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = `rgb(${color.map((c) => Math.round(c * 255)).join(",")})`;
		ctx.fillText(cluster, 0, FALLBACK_PX);
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
		const image = await pdf.embedPng(new Uint8Array(await blob!.arrayBuffer()));
		const entry = { image, ratio: canvas.height / width };
		fallbackCache.set(key, entry);
		return entry;
	}

	// ---------- Measuring ----------
	function pieces(text: string, style: TextStyle, size: number): Piece[] {
		const out: Piece[] = [];
		let run = "";
		const flush = () => {
			if (run) out.push({ text: run, fallback: false, width: font.widthOfTextAtSize(run, size) });
			run = "";
		};
		for (const cluster of graphemes(text)) {
			if (supported(cluster)) {
				run += cluster;
			} else {
				flush();
				out.push({ text: cluster, fallback: true, width: fallbackWidth(cluster, style, size) });
			}
		}
		flush();
		return out;
	}

	const sumWidth = (list: Piece[]) => list.reduce((w, p) => w + p.width, 0);

	async function tokenize(inlines: Inline[], format: BlockFormat): Promise<Token[]> {
		const tokens: Token[] = [];
		for (const item of inlines) {
			if (item.kind === "break") {
				tokens.push({ kind: "break", style: {}, pieces: [], width: 0 });
				continue;
			}
			if (item.kind === "image") {
				const loaded = await loadImage(item.src);
				if (!loaded) continue;
				const image = loaded.type === "png" ? await pdf.embedPng(loaded.bytes) : await pdf.embedJpg(loaded.bytes);
				const size = imageDisplaySize(item, loaded, (CONTENT_W - format.indent) / PT_PER_PX);
				tokens.push({ kind: "image", style: {}, pieces: [], width: size.width * PT_PER_PX, image, imageH: size.height * PT_PER_PX });
				continue;
			}
			const style: TextStyle = { ...item.style, bold: item.style.bold || format.bold, italic: item.style.italic || format.italic };
			// Words, spaces and single CJK characters are the units a line may break between
			const parts = item.text.replace(/\t/g, "    ").split(/( +)/);
			for (const part of parts) {
				if (!part) continue;
				if (part.startsWith(" ")) {
					tokens.push({ kind: "space", style, pieces: pieces(part, style, format.size), width: font.widthOfTextAtSize(part, format.size) });
					continue;
				}
				let word = "";
				const pushWord = () => {
					if (!word) return;
					const p = pieces(word, style, format.size);
					tokens.push({ kind: "text", style, pieces: p, width: sumWidth(p) });
					word = "";
				};
				for (const cluster of graphemes(part)) {
					if (CJK.test(cluster)) {
						pushWord();
						word = cluster;
						pushWord();
					} else {
						word += cluster;
					}
				}
				pushWord();
			}
		}
		return tokens;
	}

	/** Splits a word that is wider than the line into grapheme chunks */
	function splitLongToken(token: Token, maxWidth: number, size: number): Token[] {
		const out: Token[] = [];
		let current = "";
		for (const cluster of graphemes(token.pieces.map((p) => p.text).join(""))) {
			const next = current + cluster;
			if (current && sumWidth(pieces(next, token.style, size)) > maxWidth) {
				const p = pieces(current, token.style, size);
				out.push({ ...token, pieces: p, width: sumWidth(p) });
				current = cluster;
			} else {
				current = next;
			}
		}
		if (current) {
			const p = pieces(current, token.style, size);
			out.push({ ...token, pieces: p, width: sumWidth(p) });
		}
		return out;
	}

	function layoutLines(tokens: Token[], maxWidth: number, format: BlockFormat): LineBox[] {
		const lineHeight = format.size * LINE;
		const lines: LineBox[] = [];
		let line: Token[] = [];
		let width = 0;
		const finish = () => {
			while (line.at(-1)?.kind === "space") width -= line.pop()!.width;
			const imageH = Math.max(0, ...line.map((t) => t.imageH ?? 0));
			const height = Math.max(lineHeight, imageH + format.size * 0.45);
			lines.push({ tokens: line, width, height, ascent: Math.max(format.size, imageH) });
			line = [];
			width = 0;
		};
		const queue = [...tokens];
		while (queue.length) {
			const token = queue.shift()!;
			if (token.kind === "break") {
				finish();
				continue;
			}
			if (token.kind === "space" && line.length === 0) continue;
			if (token.width > maxWidth && token.kind === "text") {
				const parts = splitLongToken(token, maxWidth, format.size);
				// A single character wider than the line cannot be split further: it overflows
				if (parts.length > 1) {
					queue.unshift(...parts);
					continue;
				}
			}
			if (token.kind !== "space" && line.length && width + token.width > maxWidth) finish();
			line.push(token);
			width += token.width;
		}
		if (line.length || lines.length === 0) finish();
		return lines;
	}

	// ---------- Pages ----------
	let page: PDFPage = pdf.addPage([PAGE_W, PAGE_H]);
	let y = PAGE_H - MARGIN_TOP;
	let pageHasContent = false;

	function newPage() {
		page = pdf.addPage([PAGE_W, PAGE_H]);
		y = PAGE_H - MARGIN_TOP;
		pageHasContent = false;
	}

	function ensureSpace(height: number) {
		if (y - height < MARGIN_BOTTOM && pageHasContent) newPage();
	}

	function addLink(x: number, yBottom: number, w: number, h: number, url: string) {
		const annots = page.node.lookup(PDFName.of("Annots")) as unknown as { push: (o: unknown) => void } | undefined;
		const link = pdf.context.register(pdf.context.obj({
			Type: "Annot",
			Subtype: "Link",
			Rect: [x, yBottom, x + w, yBottom + h],
			Border: [0, 0, 0],
			A: { Type: "Action", S: "URI", URI: PDFString.of(url) }
		}));
		if (annots) annots.push(link);
		else page.node.set(PDFName.of("Annots"), pdf.context.obj([link]));
	}

	function drawQuoteBars(depth: number, top: number, bottom: number) {
		for (let i = 0; i < depth; i++) {
			const x = MARGIN_X + i * 16 + 2;
			page.drawRectangle({ x, y: bottom, width: 2.5, height: top - bottom, color: rgb(...RULE_COLOR) });
		}
	}

	async function drawLine(line: LineBox, x0: number, format: BlockFormat) {
		const baseline = y - line.ascent;
		const lineTop = y;
		const lineBottom = y - line.height;
		const size = format.size;
		// Pass 1: backgrounds (highlights, inline code)
		let x = x0;
		for (const [i, token] of line.tokens.entries()) {
			const style = token.style;
			const bg = style.highlight ? cssColorToHex(style.highlight) : style.code ? "EEEEF2" : null;
			// Spaces between two highlighted words are highlighted too
			const neighbourBg = token.kind === "space" && line.tokens[i - 1]?.style.highlight && line.tokens[i + 1]?.style.highlight === style.highlight;
			if (bg && (token.kind !== "space" || neighbourBg)) {
				page.drawRectangle({ x, y: baseline - size * 0.28, width: token.width, height: size * 1.28, color: rgb(...hexToRgb(bg)) });
			}
			x += token.width;
		}
		// Pass 2: text, images, decorations
		x = x0;
		for (const token of line.tokens) {
			const style = token.style;
			const color: Rgb = style.link ? LINK_COLOR : format.color;
			if (token.kind === "image" && token.image) {
				page.drawImage(token.image, { x, y: baseline, width: token.width, height: token.imageH! });
				if (style.link) addLink(x, baseline, token.width, token.imageH!, style.link);
			} else if (token.kind === "text") {
				let px = x;
				for (const piece of token.pieces) {
					if (piece.fallback) {
						const { image, ratio } = await fallbackImage(piece.text, style, color);
						const h = piece.width * ratio;
						// The canvas baseline sits at 1/1.3 of its height
						page.drawImage(image, { x: px, y: baseline - h * (0.3 / 1.3), width: piece.width, height: h });
					} else {
						if (style.bold) {
							page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.FillAndOutline), setLineWidth(size * 0.035), setStrokingRgbColor(...color));
						}
						page.drawText(piece.text, { x: px, y: baseline, size, font, color: rgb(...color), ySkew: style.italic ? degrees(12) : undefined });
						if (style.bold) page.pushOperators(popGraphicsState());
					}
					px += piece.width;
				}
			}
			if (token.kind !== "image" && token.width > 0) {
				const lineW = Math.max(0.5, size * 0.06);
				if (style.underline || style.link) {
					page.drawLine({ start: { x, y: baseline - size * 0.14 }, end: { x: x + token.width, y: baseline - size * 0.14 }, thickness: lineW, color: rgb(...color) });
				}
				if (style.strike) {
					page.drawLine({ start: { x, y: baseline + size * 0.3 }, end: { x: x + token.width, y: baseline + size * 0.3 }, thickness: lineW, color: rgb(...color) });
				}
				if (style.link && token.kind === "text") addLink(x, lineBottom, token.width, lineTop - lineBottom, style.link);
			}
			x += token.width;
		}
	}

	async function drawFlow(inlines: Inline[], format: BlockFormat, options: { before: number, after: number, marker?: string, keepWithNext?: boolean }) {
		const x0 = MARGIN_X + format.indent;
		const tokens = await tokenize(inlines, format);
		const lines = layoutLines(tokens, CONTENT_W - format.indent, format);
		if (pageHasContent) y -= options.before;
		// Headings stay with at least two lines of what follows
		ensureSpace((lines[0]?.height ?? 0) + (options.keepWithNext ? format.size * 3 : 0));
		for (const [i, line] of lines.entries()) {
			ensureSpace(line.height);
			const top = y;
			if (i === 0 && options.marker) {
				const markerW = font.widthOfTextAtSize(options.marker, format.size);
				page.drawText(options.marker, { x: x0 - markerW - 5, y: y - line.ascent, size: format.size, font, color: rgb(...format.color) });
			}
			await drawLine(line, x0, format);
			y -= line.height;
			if (format.quote) drawQuoteBars(format.quote, top, y);
			pageHasContent = true;
		}
		y -= options.after;
	}

	const bulletFor = (level: number) => ["•", "–", "·"][level % 3]!;
	const numberFor = (n: number, level: number) => {
		if (level % 3 === 1) return `${String.fromCharCode(96 + ((n - 1) % 26) + 1)}.`;
		if (level % 3 === 2) {
			const romans: [number, string][] = [[10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
			let rest = n;
			let out = "";
			for (const [v, s] of romans) {
				while (rest >= v) {
					out += s;
					rest -= v;
				}
			}
			return `${out}.`;
		}
		return `${n}.`;
	};

	async function drawBlock(block: Block, next: Block | undefined) {
		switch (block.type) {
			case "heading": {
				const size = HEADING_SIZES[block.level]!;
				await drawFlow(block.inlines, { size, indent: 0, bold: true, italic: block.level === 6, color: TEXT_COLOR, quote: 0 }, { before: size * 0.9, after: size * 0.35, keepWithNext: true });
				return;
			}
			case "paragraph": {
				const indent = block.quote * 16;
				if (!block.inlines.length) {
					// Empty paragraph: keep the spacing of a script
					y -= BODY_SIZE * LINE;
					return;
				}
				await drawFlow(block.inlines, { size: BODY_SIZE, indent: indent ? indent + 8 : 0, italic: block.quote > 0, color: block.quote ? MUTED_COLOR : TEXT_COLOR, quote: block.quote }, { before: 0, after: BODY_SIZE * 0.55 });
				return;
			}
			case "listItem": {
				const indent = block.quote * 16 + (block.quote ? 8 : 0) + 20 * (block.level + 1);
				const tight = next?.type === "listItem";
				await drawFlow(block.inlines, { size: BODY_SIZE, indent, color: TEXT_COLOR, quote: block.quote }, {
					before: 0,
					after: tight ? BODY_SIZE * 0.2 : BODY_SIZE * 0.55,
					marker: block.ordered ? numberFor(block.number, block.level) : bulletFor(block.level)
				});
				return;
			}
			case "code": {
				const size = 9.5;
				const indent = block.quote * 16 + (block.quote ? 8 : 0);
				const lineH = size * 1.45;
				if (pageHasContent) y -= 2;
				for (const text of block.text.split("\n")) {
					ensureSpace(lineH);
					const top = y;
					page.drawRectangle({ x: MARGIN_X + indent, y: y - lineH, width: CONTENT_W - indent, height: lineH, color: rgb(0.957, 0.957, 0.965) });
					const tokens = await tokenize([{ kind: "text", text: text || " ", style: {} }], { size, indent, color: TEXT_COLOR, quote: 0 });
					const lines = layoutLines(tokens, CONTENT_W - indent - 12, { size, indent, color: TEXT_COLOR, quote: 0 });
					for (const [i, line] of lines.entries()) {
						if (i > 0) {
							ensureSpace(lineH);
							page.drawRectangle({ x: MARGIN_X + indent, y: y - lineH, width: CONTENT_W - indent, height: lineH, color: rgb(0.957, 0.957, 0.965) });
						}
						await drawLine({ ...line, ascent: size * 1.1, height: lineH }, MARGIN_X + indent + 6, { size, indent, color: TEXT_COLOR, quote: 0 });
						y -= lineH;
					}
					if (block.quote) drawQuoteBars(block.quote, top, y);
					pageHasContent = true;
				}
				y -= BODY_SIZE * 0.55;
				return;
			}
			case "rule":
				ensureSpace(14);
				y -= 6;
				page.drawLine({ start: { x: MARGIN_X, y }, end: { x: MARGIN_X + CONTENT_W, y }, thickness: 0.8, color: rgb(...RULE_COLOR) });
				y -= 10;
				pageHasContent = true;
		}
	}

	let deadline = performance.now() + 50;
	for (const [index, section] of doc.sections.entries()) {
		if (index > 0 && doc.pageBreaks && pageHasContent) newPage();
		const blocks = sectionBlocks(doc, section);
		for (const [i, block] of blocks.entries()) {
			await drawBlock(block, blocks[i + 1]);
			if (performance.now() >= deadline) {
				await yieldToMain();
				deadline = performance.now() + 50;
			}
		}
	}

	// Page numbers
	const pages = pdf.getPages();
	for (const [i, p] of pages.entries()) {
		const label = `${i + 1} / ${pages.length}`;
		const w = font.widthOfTextAtSize(label, 9);
		p.drawText(label, { x: (PAGE_W - w) / 2, y: MARGIN_BOTTOM / 2 - 4, size: 9, font, color: rgb(0.5, 0.5, 0.55) });
	}

	const bytes = await pdf.save();
	return new Blob([bytes as BlobPart], { type: "application/pdf" });
}
