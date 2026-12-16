import type { Block, ExportDocument, Inline } from "./exportModel";
import { cssColorToHex, imageDisplaySize, loadImage, sectionBlocks, yieldToMain } from "./exportModel";

/**
 * Word (.docx) with real Word structure: heading styles (navigation pane / TOC),
 * numbered and bulleted lists (numbering restarts per list), character formatting,
 * coloured highlights (shading), hyperlinks, quotes, code blocks, embedded images
 * and page numbers in the footer.
 */

const FONT = "Calibri";
const MONO = "Consolas";
/** A4 text width at 2.5 cm margins, in CSS px (images) */
const TEXT_WIDTH_PX = 604;

export async function documentToDocx(doc: ExportDocument): Promise<Blob> {
	const docx = await import("docx");
	const {
		AlignmentType,
		BorderStyle,
		Document,
		ExternalHyperlink,
		Footer,
		ImageRun,
		LevelFormat,
		Packer,
		PageNumber,
		Paragraph,
		ShadingType,
		TextRun
	} = docx;
	type ParagraphChild = InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink> | InstanceType<typeof ImageRun>;

	async function runs(inlines: Inline[], base: { mono?: boolean } = {}): Promise<ParagraphChild[]> {
		const out: ParagraphChild[] = [];
		for (const item of inlines) {
			if (item.kind === "break") {
				out.push(new TextRun({ text: "", break: 1 }));
				continue;
			}
			if (item.kind === "image") {
				const image = await loadImage(item.src);
				if (!image) {
					if (item.alt) out.push(new TextRun({ text: `[${item.alt}]`, italics: true }));
					continue;
				}
				const size = imageDisplaySize(item, image, TEXT_WIDTH_PX);
				out.push(new ImageRun({
					type: image.type,
					data: image.bytes,
					transformation: { width: Math.round(size.width), height: Math.round(size.height) },
					altText: { name: item.alt || "Bild", description: item.alt, title: item.alt }
				}));
				continue;
			}
			const { style } = item;
			const highlight = style.highlight ? cssColorToHex(style.highlight) : null;
			const code = style.code || base.mono;
			const run = new TextRun({
				text: item.text,
				bold: style.bold,
				italics: style.italic,
				strike: style.strike,
				underline: style.underline || style.link ? {} : undefined,
				color: style.link ? "0563C1" : undefined,
				font: code ? MONO : undefined,
				shading: highlight
					? { type: ShadingType.CLEAR, color: "auto", fill: highlight }
					: style.code ? { type: ShadingType.CLEAR, color: "auto", fill: "F1F1F1" } : undefined
			});
			out.push(style.link ? new ExternalHyperlink({ link: style.link, children: [run] }) : run);
		}
		return out;
	}

	const quoteBorder = (depth: number) => depth > 0
		? {
			indent: { left: 567 * depth },
			border: { left: { style: BorderStyle.SINGLE, size: 18, color: "B4B4C8", space: 10 } }
		}
		: {};

	async function paragraphs(block: Block, pageBreakBefore: boolean) {
		const common = { pageBreakBefore: pageBreakBefore || undefined };
		switch (block.type) {
			case "heading":
				return [new Paragraph({ ...common, style: `Heading${block.level}`, children: await runs(block.inlines) })];
			case "paragraph":
				return [new Paragraph({
					...common,
					...quoteBorder(block.quote),
					style: block.quote ? "Quote" : undefined,
					children: await runs(block.inlines)
				})];
			case "listItem":
				return [new Paragraph({
					...common,
					...(block.quote ? { border: quoteBorder(block.quote).border } : {}),
					numbering: block.ordered
						? { reference: "tc-ordered", level: Math.min(block.level, 8), instance: block.list }
						: { reference: "tc-bullets", level: Math.min(block.level, 8) },
					children: await runs(block.inlines)
				})];
			case "code": {
				const lines = block.text.split("\n");
				return lines.map((line, i) => new Paragraph({
					...(i === 0 ? common : {}),
					...quoteBorder(block.quote),
					style: "CodeBlock",
					children: [new TextRun({ text: line.replace(/\t/g, "    ") || " " })]
				}));
			}
			case "rule":
				return [new Paragraph({
					...common,
					border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "B4B4C8", space: 1 } },
					children: []
				})];
		}
	}

	const children: InstanceType<typeof Paragraph>[] = [];
	let deadline = performance.now() + 50;
	for (const [index, section] of doc.sections.entries()) {
		const blocks = sectionBlocks(doc, section);
		for (const [i, block] of blocks.entries()) {
			const pageBreak = doc.pageBreaks && index > 0 && i === 0;
			children.push(...await paragraphs(block, pageBreak));
			if (performance.now() >= deadline) {
				await yieldToMain();
				deadline = performance.now() + 50;
			}
		}
		if (!blocks.length && doc.pageBreaks && index > 0) children.push(new Paragraph({ pageBreakBefore: true, children: [] }));
	}
	if (!children.length) children.push(new Paragraph({ children: [] }));

	const bulletSymbols = ["•", "◦", "▪"];
	const word = new Document({
		title: doc.title,
		creator: "TeleCat",
		description: doc.sections.map((s) => s.title).join(", "),
		styles: {
			default: {
				document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { after: 160, line: 288 } } },
				heading1: { run: { font: FONT, size: 40, bold: true, color: "1F1F2E" }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true } },
				heading2: { run: { font: FONT, size: 32, bold: true, color: "1F1F2E" }, paragraph: { spacing: { before: 320, after: 120 }, keepNext: true } },
				heading3: { run: { font: FONT, size: 28, bold: true, color: "2E2E40" }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true } },
				heading4: { run: { font: FONT, size: 26, bold: true, color: "2E2E40" }, paragraph: { spacing: { before: 240, after: 80 }, keepNext: true } },
				heading5: { run: { font: FONT, size: 24, bold: true, color: "2E2E40" }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } },
				heading6: { run: { font: FONT, size: 24, bold: true, italics: true, color: "2E2E40" }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } },
				hyperlink: { run: { color: "0563C1", underline: {} } }
			},
			paragraphStyles: [
				{ id: "Quote", name: "Quote", basedOn: "Normal", next: "Normal", run: { italics: true, color: "4A4A5A" } },
				{
					id: "CodeBlock",
					name: "Code Block",
					basedOn: "Normal",
					run: { font: MONO, size: 20 },
					paragraph: { spacing: { after: 0, line: 260 }, shading: { type: ShadingType.CLEAR, color: "auto", fill: "F4F4F6" } }
				}
			]
		},
		numbering: {
			config: [
				{
					reference: "tc-bullets",
					levels: Array.from({ length: 9 }, (_, level) => ({
						level,
						format: LevelFormat.BULLET,
						text: bulletSymbols[level % 3]!,
						alignment: AlignmentType.LEFT,
						style: { paragraph: { indent: { left: 567 * (level + 1), hanging: 283 } } }
					}))
				},
				{
					reference: "tc-ordered",
					levels: Array.from({ length: 9 }, (_, level) => ({
						level,
						format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3]!,
						text: `%${level + 1}.`,
						alignment: AlignmentType.LEFT,
						style: { paragraph: { indent: { left: 567 * (level + 1), hanging: 397 } } }
					}))
				}
			]
		},
		sections: [{
			properties: {
				page: {
					size: { width: 11906, height: 16838 },
					margin: { top: 1418, bottom: 1418, left: 1418, right: 1418 }
				}
			},
			footers: {
				default: new Footer({
					children: [new Paragraph({
						alignment: AlignmentType.CENTER,
						children: [new TextRun({ children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], size: 18, color: "80808C" })]
					})]
				})
			},
			children
		}]
	});

	return Packer.toBlob(word);
}
