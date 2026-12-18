/**
 * Import of external documents (TXT, Markdown, Word .docx, PDF) as editor HTML.
 * Keeps paragraphs, headings, lists and bold/italic where the format carries them.
 * The heavy parsers (mammoth, pdf.js) are loaded only when such a file is imported.
 */

export const IMPORT_ACCEPT = ".txt,.text,.md,.markdown,.docx,.pdf,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type ImportKind = "txt" | "md" | "docx" | "pdf";

export interface ImportedDocument {
	html: string
	/** File name without extension, e.g. as project name */
	name: string
	kind: ImportKind
}

export class UnsupportedImportError extends Error {}

function escapeHtml(text: string) {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

/**
 * Plain text → paragraphs.
 * With blank lines in the text, blank lines separate paragraphs and single line breaks stay
 * line breaks inside the paragraph. Without any blank line, every line is its own paragraph.
 */
export function plainTextToHtml(text: string) {
	const normalized = text.replace(/\r\n?/g, "\n").replace(/\xA0/g, " ").trim();
	if (!normalized) return "";
	const hasBlankLines = /\n[\t ]*\n/.test(normalized);
	const blocks = hasBlankLines ? normalized.split(/\n[\t ]*\n+/) : normalized.split("\n");
	return blocks
		.map((block) => block.replace(/[\t ]+$/gm, "").trim())
		.filter(Boolean)
		.map((block) => `<p>${block.split("\n").map((line) => escapeHtml(line.trim())).join("<br>")}</p>`)
		.join("");
}

/**
 * Pasted/imported HTML: two or more consecutive <br> mean a paragraph break
 * (common in mail clients, web pages and chat apps). Splits such paragraphs into separate <p>.
 */
export function splitBreakParagraphs(html: string) {
	if (!/<br\s*\/?>(?:&nbsp;|\s)*<br/i.test(html)) return html;
	const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
	// Innermost blocks first, the body (loose inline content) last
	const blocks = [...Array.from(doc.body.querySelectorAll("p, div")).reverse(), doc.body];
	for (const block of blocks) {
		const inner = block.innerHTML;
		if (!/<br\s*\/?>(?:&nbsp;|\s)*<br/i.test(inner)) continue;
		const parts = inner.split(/(?:<br\s*\/?>(?:&nbsp;|\s)*){2,}/i).filter((part) => part.replace(/&nbsp;|\s/g, ""));
		if (parts.length < 2) continue;
		const html = parts.map((part) => `<p>${part}</p>`).join("");
		if (block === doc.body) {
			block.innerHTML = html;
		} else {
			const wrapper = doc.createElement("div");
			wrapper.innerHTML = html;
			block.replaceWith(...Array.from(wrapper.childNodes));
		}
	}
	return doc.body.innerHTML;
}

/** UTF-16 with byte order mark, UTF-8, or else Windows-1252 (older Windows text files) */
function decodeText(buffer: ArrayBuffer) {
	const [first, second] = new Uint8Array(buffer);
	if (first === 0xFF && second === 0xFE) return new TextDecoder("utf-16le").decode(buffer);
	if (first === 0xFE && second === 0xFF) return new TextDecoder("utf-16be").decode(buffer);
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
	} catch {
		return new TextDecoder("windows-1252").decode(buffer);
	}
}

async function markdownToHtml(markdown: string) {
	const { marked } = await import("marked");
	return marked.parse(markdown, { gfm: true, breaks: false, async: false });
}

async function docxToHtml(buffer: ArrayBuffer) {
	const mammoth = (await import("mammoth")).default;
	const result = await mammoth.convertToHtml({ arrayBuffer: buffer }, {
		styleMap: [
			"p[style-name='Title'] => h1:fresh",
			"p[style-name='Titel'] => h1:fresh",
			"p[style-name='Subtitle'] => h2:fresh",
			"p[style-name='Untertitel'] => h2:fresh",
			"p[style-name='Überschrift 1'] => h1:fresh",
			"p[style-name='Überschrift 2'] => h2:fresh",
			"p[style-name='Überschrift 3'] => h3:fresh",
			"highlight => mark"
		]
	});
	return result.value;
}

/* ---------- PDF: rebuild paragraphs, headings and emphasis from positioned text ---------- */

interface PdfRun {
	text: string
	x: number
	width: number
	size: number
	bold: boolean
	italic: boolean
}

interface PdfLine {
	y: number
	x: number
	right: number
	size: number
	runs: PdfRun[]
}

function median(values: number[]) {
	if (!values.length) return 0;
	const sorted = values.toSorted((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)]!;
}

function lineText(line: PdfLine) {
	return line.runs.map((run) => run.text).join("").trim();
}

function runsToHtml(runs: PdfRun[]) {
	let html = "";
	let open: { bold: boolean, italic: boolean } = { bold: false, italic: false };
	const close = () => (open.italic ? "</em>" : "") + (open.bold ? "</strong>" : "");
	for (const run of runs) {
		if (!run.text) continue;
		// Whitespace never changes emphasis, so "bold word" + " " + "bold word" stays one <strong>
		const isSpace = !run.text.trim();
		if (!isSpace && (run.bold !== open.bold || run.italic !== open.italic)) {
			html += close();
			open = { bold: run.bold, italic: run.italic };
			html += (open.bold ? "<strong>" : "") + (open.italic ? "<em>" : "");
		}
		html += escapeHtml(run.text);
	}
	// Keep spaces outside the emphasis tags
	return (html + close()).replace(/\s+/g, " ").replace(/ (<\/(?:strong|em)>)/g, "$1 ").replace(/(<(?:strong|em)>) /g, " $1").trim();
}

const BULLET = /^[•▪◦‣●○■□–—-]\s+/;
const NUMBERED = /^\d{1,3}[.)]\s+/;

async function pdfToHtml(buffer: ArrayBuffer) {
	// The legacy build brings polyfills for the older webviews the app runs in
	const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
	if (!pdfjs.GlobalWorkerOptions.workerSrc) {
		const { default: workerUrl } = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
		pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
	}
	const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
	const lines: PdfLine[] = [];
	const pageBreaks = new Set<number>();

	try {
		const pdf = await loadingTask.promise;
		for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
			const page = await pdf.getPage(pageNo);
			// Loads the fonts so their real names (…-Bold, …-Italic) are known
			await page.getOperatorList();
			const content = await page.getTextContent();
			const fontInfo = new Map<string, { bold: boolean, italic: boolean }>();
			const styleOf = (fontName: string) => {
				let info = fontInfo.get(fontName);
				if (!info) {
					let name = fontName;
					try {
						const font = page.commonObjs.get(fontName) as { name?: string, bold?: boolean, italic?: boolean } | undefined;
						name = `${font?.name ?? ""} ${font?.bold ? "bold" : ""} ${font?.italic ? "italic" : ""}`;
					} catch {}
					const family = (content.styles[fontName] as { fontFamily?: string } | undefined)?.fontFamily ?? "";
					info = {
						bold: /bold|black|heavy|semibold|demi/i.test(`${name} ${family}`),
						italic: /italic|oblique/i.test(`${name} ${family}`)
					};
					fontInfo.set(fontName, info);
				}
				return info;
			};

			const pageLines: PdfLine[] = [];
			for (const item of content.items) {
				if (!("str" in item)) continue;
				const [a, b, c, d, x, y] = item.transform as number[];
				const size = Math.hypot(c ?? 0, d ?? 0) || Math.hypot(a ?? 0, b ?? 0) || item.height;
				if (!item.str && !item.hasEOL) continue;
				const style = styleOf(item.fontName);
				const run: PdfRun = { text: item.str, x: x!, width: item.width, size, ...style };
				// Same baseline (within a third of the font size) = same line
				let line = pageLines.find((l) => Math.abs(l.y - y!) < Math.max(2, size / 3));
				if (!line) {
					line = { y: y!, x: x!, right: x! + item.width, size: 0, runs: [] };
					pageLines.push(line);
				}
				line.runs.push(run);
			}
			for (const line of pageLines) {
				line.runs.sort((r1, r2) => r1.x - r2.x);
				// Insert spaces where runs are visibly apart but the PDF has no space character
				const merged: PdfRun[] = [];
				for (const run of line.runs) {
					const prev = merged[merged.length - 1];
					if (prev && run.text && !/\s$/.test(prev.text) && !/^\s/.test(run.text) && run.x - (prev.x + prev.width) > run.size * 0.2) {
						merged.push({ ...run, text: " ", width: 0, bold: prev.bold, italic: prev.italic });
					}
					merged.push(run);
				}
				line.runs = merged;
				line.x = Math.min(...line.runs.map((r) => r.x));
				line.right = Math.max(...line.runs.map((r) => r.x + r.width));
				const textRuns = line.runs.filter((r) => r.text.trim());
				line.size = median(textRuns.map((r) => r.size)) || line.runs[0]!.size;
			}
			pageLines.sort((l1, l2) => l2.y - l1.y || l1.x - l2.x);
			// Drop bare page numbers
			const kept = pageLines.filter((l) => lineText(l) && !/^(?:-\s*)?\d{1,4}(?:\s*-)?$|^(?:Seite|Page)\s+\d+(?:\s*(?:von|of|\/)\s*\d+)?$/i.test(lineText(l)));
			if (kept.length) pageBreaks.add(lines.length);
			lines.push(...kept);
			page.cleanup();
		}
	} finally {
		await loadingTask.destroy();
	}

	if (!lines.length) return "";

	// Body text size = size used by most characters
	const sizeCount = new Map<number, number>();
	for (const line of lines) {
		const key = Math.round(line.size * 2) / 2;
		sizeCount.set(key, (sizeCount.get(key) ?? 0) + lineText(line).length);
	}
	const bodySize = [...sizeCount.entries()].sort((e1, e2) => e2[1] - e1[1])[0]![0];

	// Typical distance between lines of the same paragraph
	const gaps: number[] = [];
	for (let i = 1; i < lines.length; i++) {
		if (pageBreaks.has(i)) continue;
		const gap = lines[i - 1]!.y - lines[i]!.y;
		if (gap > 0 && Math.abs(lines[i]!.size - bodySize) < 0.6) gaps.push(gap);
	}
	// Most frequent gap = normal line spacing (a median is skewed by paragraph gaps in short texts)
	const gapCount = new Map<number, number>();
	for (const gap of gaps) {
		const key = Math.round(gap * 2) / 2;
		gapCount.set(key, (gapCount.get(key) ?? 0) + 1);
	}
	const lineGap = [...gapCount.entries()].sort((e1, e2) => e2[1] - e1[1] || e1[0] - e2[0])[0]?.[0] || bodySize * 1.2;
	const leftEdge = median(lines.map((l) => l.x));
	const rightEdge = Math.max(...lines.map((l) => l.right));

	const headingLevel = (line: PdfLine) => {
		const text = lineText(line);
		if (text.length > 140) return 0;
		const ratio = line.size / bodySize;
		if (ratio >= 1.6) return 1;
		if (ratio >= 1.3) return 2;
		if (ratio >= 1.12) return 3;
		// Short, fully bold line on its own = sub heading
		const allBold = line.runs.filter((r) => r.text.trim()).every((r) => r.bold);
		if (allBold && text.length < 80 && !/[.,;:]$/.test(text)) return 3;
		return 0;
	};

	interface Block { tag: "p" | "h1" | "h2" | "h3" | "li-ul" | "li-ol", runs: PdfRun[] }
	const blocks: Block[] = [];
	let current: Block | null = null;
	let prev: PdfLine | null = null;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		const text = lineText(line);
		const level = headingLevel(line);
		const bullet = BULLET.test(text);
		const numbered = !bullet && NUMBERED.test(text);
		const newPage = pageBreaks.has(i);
		const gap = prev && !newPage ? prev.y - line.y : 0;
		const prevText = prev ? lineText(prev) : "";
		const prevEndedShort = !!prev && prev.right < rightEdge - Math.max(bodySize * 4, (rightEdge - leftEdge) * 0.15);
		const indentedStart = line.x > leftEdge + bodySize * 1.5 && (!prev || prev.x <= leftEdge + bodySize);
		const continues = !!current
			&& !level
			&& !bullet && !numbered
			&& current.tag !== "h1" && current.tag !== "h2" && current.tag !== "h3"
			&& Math.abs(line.size - (prev?.size ?? line.size)) < 0.6
			&& (newPage ? !/[.!?:"“”»]$/.test(prevText) : gap < lineGap * 1.45)
			&& !(prevEndedShort && /[.!?:"“”»]$/.test(prevText))
			&& !indentedStart;
		const sameHeading = !!current && !!level && current.tag === `h${level}` && gap < lineGap * 1.8 && !newPage;

		let runs = line.runs;
		if (bullet || numbered) {
			// Remove the bullet/number glyph, the list itself carries it
			const pattern = bullet ? BULLET : NUMBERED;
			let removed = false;
			runs = runs.map((run) => {
				if (removed || !run.text.trim()) return run;
				removed = true;
				return { ...run, text: run.text.trimStart().replace(pattern, "") || "" };
			}).filter((run) => run.text !== "" || run.width === 0);
			if (pattern.test(runs.map((r) => r.text).join("").trimStart())) runs = runs.slice(1);
		}

		if ((continues || sameHeading) && current) {
			const last = current.runs[current.runs.length - 1];
			// Re-join words hyphenated at the line end
			if (last && /[a-zäöüß]-$/i.test(last.text) && /^[a-zäöüß]/.test(runs.find((r) => r.text.trim())?.text.trimStart() ?? "")) {
				last.text = last.text.slice(0, -1);
			} else {
				current.runs.push({ ...runs[0]!, text: " ", width: 0 });
			}
			current.runs.push(...runs);
		} else {
			current = { tag: level ? (`h${level}` as Block["tag"]) : bullet ? "li-ul" : numbered ? "li-ol" : "p", runs: [...runs] };
			blocks.push(current);
		}
		prev = line;
	}

	let html = "";
	let list: "ul" | "ol" | null = null;
	for (const block of blocks) {
		const inner = runsToHtml(block.runs);
		if (!inner) continue;
		const listTag = block.tag === "li-ul" ? "ul" : block.tag === "li-ol" ? "ol" : null;
		if (list && list !== listTag) {
			html += `</${list}>`;
			list = null;
		}
		if (listTag) {
			if (!list) {
				html += `<${listTag}>`;
				list = listTag;
			}
			html += `<li><p>${inner}</p></li>`;
		} else if (block.tag === "p") {
			html += `<p>${inner}</p>`;
		} else {
			// Headings carry their weight already
			html += `<${block.tag}>${inner.replace(/<\/?strong>/g, "")}</${block.tag}>`;
		}
	}
	if (list) html += `</${list}>`;
	return html;
}

export function importKindOf(fileName: string): ImportKind | null {
	const ext = fileName.toLowerCase().split(".").pop() ?? "";
	if (ext === "txt" || ext === "text") return "txt";
	if (ext === "md" || ext === "markdown") return "md";
	if (ext === "docx") return "docx";
	if (ext === "pdf") return "pdf";
	return null;
}

export async function importDocument(file: File): Promise<ImportedDocument> {
	const kind = importKindOf(file.name);
	if (!kind) throw new UnsupportedImportError(file.name);
	const buffer = await file.arrayBuffer();
	let html = "";
	if (kind === "txt") html = plainTextToHtml(decodeText(buffer));
	else if (kind === "md") html = await markdownToHtml(decodeText(buffer));
	else if (kind === "docx") html = await docxToHtml(buffer);
	else html = await pdfToHtml(buffer);
	return {
		html: splitBreakParagraphs(html),
		name: file.name.replace(/\.[^.]+$/, ""),
		kind
	};
}

/** Opens the system file picker for importable documents */
export function pickImportFile(): Promise<File | null> {
	return new Promise((resolve) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = IMPORT_ACCEPT;
		input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
		input.addEventListener("cancel", () => resolve(null), { once: true });
		input.click();
	});
}
