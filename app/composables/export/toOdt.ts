import type { ExportDocument, Inline, TextStyle } from "./exportModel";
import { strToU8, zipSync } from "fflate";
import { cssColorToHex, imageDisplaySize, loadImage, sectionBlocks, yieldToMain } from "./exportModel";

/**
 * OpenDocument Text (.odt, LibreOffice/OpenOffice/Word): named paragraph styles
 * (headings with outline levels → navigator/TOC), automatic text styles for every
 * formatting combination, real nested lists, links, embedded images and page numbers.
 */

const NS = [
	"xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\"",
	"xmlns:style=\"urn:oasis:names:tc:opendocument:xmlns:style:1.0\"",
	"xmlns:text=\"urn:oasis:names:tc:opendocument:xmlns:text:1.0\"",
	"xmlns:table=\"urn:oasis:names:tc:opendocument:xmlns:table:1.0\"",
	"xmlns:draw=\"urn:oasis:names:tc:opendocument:xmlns:drawing:1.0\"",
	"xmlns:fo=\"urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0\"",
	"xmlns:xlink=\"http://www.w3.org/1999/xlink\"",
	"xmlns:dc=\"http://purl.org/dc/elements/1.1/\"",
	"xmlns:meta=\"urn:oasis:names:tc:opendocument:xmlns:meta:1.0\"",
	"xmlns:svg=\"urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0\"",
	"xmlns:loext=\"urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0\""
].join(" ");

/** A4 text width at 2.5 cm margins, in CSS px */
const TEXT_WIDTH_PX = 604;
const PX_TO_CM = 2.54 / 96;

function xml(text: string) {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		// Characters that are invalid in XML 1.0
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u0008\v\f\u000E-\u001F]/g, "");
}

/** Spaces/tabs need ODF elements, otherwise they collapse */
function textContent(text: string) {
	return xml(text)
		.replace(/\t/g, "<text:tab/>")
		.replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`)
		.replace(/^ /, "<text:s/>");
}

export async function documentToOdt(doc: ExportDocument): Promise<Blob> {
	const textStyles = new Map<string, string>(); // key → style name
	const textStyleXml: string[] = [];
	const paragraphStyleXml: string[] = [];
	const quoteStyles = new Map<number, string>();
	const pictures: Record<string, Uint8Array> = {};
	const manifestPictures: string[] = [];
	let pictureCount = 0;

	function textStyleName(style: TextStyle) {
		const highlight = style.highlight ? cssColorToHex(style.highlight) : null;
		const key = JSON.stringify([style.bold, style.italic, style.underline || !!style.link, style.strike, style.code, highlight, !!style.link]);
		let name = textStyles.get(key);
		if (name) return name;
		name = `T${textStyles.size + 1}`;
		textStyles.set(key, name);
		const props = [
			style.bold ? "fo:font-weight=\"bold\" style:font-weight-asian=\"bold\" style:font-weight-complex=\"bold\"" : "",
			style.italic ? "fo:font-style=\"italic\" style:font-style-asian=\"italic\" style:font-style-complex=\"italic\"" : "",
			style.underline || style.link ? "style:text-underline-style=\"solid\" style:text-underline-width=\"auto\" style:text-underline-color=\"font-color\"" : "",
			style.strike ? "style:text-line-through-style=\"solid\" style:text-line-through-type=\"single\"" : "",
			style.code ? "style:font-name=\"Mono\"" : "",
			style.link ? "fo:color=\"#0563c1\"" : "",
			highlight ? `fo:background-color="#${highlight.toLowerCase()}"` : style.code ? "fo:background-color=\"#f1f1f1\"" : ""
		].filter(Boolean).join(" ");
		textStyleXml.push(`<style:style style:name="${name}" style:family="text"><style:text-properties ${props}/></style:style>`);
		return name;
	}

	/** Paragraph style for quote depth n (indented, left rule) */
	function quoteStyle(depth: number, parent: string) {
		const key = depth * 100 + (parent === "Preformatted_20_Text" ? 1 : 0);
		let name = quoteStyles.get(key);
		if (name) return name;
		name = `PQ${quoteStyles.size + 1}`;
		quoteStyles.set(key, name);
		paragraphStyleXml.push(`<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}"><style:paragraph-properties fo:margin-left="${(depth * 1).toFixed(2)}cm" fo:padding-left="0.3cm" fo:border-left="0.06cm solid #b4b4c8"/>${parent === "Quotations" ? "" : ""}</style:style>`);
		return name;
	}

	let pageBreakStyle = false;
	function withPageBreak(styleName: string) {
		pageBreakStyle = true;
		const name = `PB_${styleName}`;
		if (!paragraphStyleXml.some((x) => x.includes(`style:name="${name}"`))) {
			paragraphStyleXml.push(`<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${styleName}"><style:paragraph-properties fo:break-before="page"/></style:style>`);
		}
		return name;
	}

	async function inlinesXml(inlines: Inline[]): Promise<string> {
		let out = "";
		for (const item of inlines) {
			if (item.kind === "break") {
				out += "<text:line-break/>";
			} else if (item.kind === "image") {
				const image = await loadImage(item.src);
				if (!image) {
					if (item.alt) out += `[${xml(item.alt)}]`;
					continue;
				}
				const size = imageDisplaySize(item, image, TEXT_WIDTH_PX);
				const file = `Pictures/image${++pictureCount}.${image.type === "png" ? "png" : "jpg"}`;
				pictures[file] = image.bytes;
				manifestPictures.push(`<manifest:file-entry manifest:full-path="${file}" manifest:media-type="image/${image.type === "png" ? "png" : "jpeg"}"/>`);
				out += `<draw:frame draw:name="Image${pictureCount}" text:anchor-type="as-char" svg:width="${(size.width * PX_TO_CM).toFixed(3)}cm" svg:height="${(size.height * PX_TO_CM).toFixed(3)}cm" draw:z-index="0">`
					+ `<draw:image xlink:href="${file}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${
						item.alt ? `<svg:title>${xml(item.alt)}</svg:title>` : ""
					}</draw:frame>`;
			} else {
				const hasStyle = Object.values(item.style).some(Boolean);
				let span = hasStyle ? `<text:span text:style-name="${textStyleName(item.style)}">${textContent(item.text)}</text:span>` : textContent(item.text);
				if (item.style.link) span = `<text:a xlink:type="simple" xlink:href="${xml(item.style.link)}">${span}</text:a>`;
				out += span;
			}
		}
		return out;
	}

	const body: string[] = [];
	/** Open <text:list> elements: [level, ordered, listId] */
	let openLists: { ordered: boolean, list: number }[] = [];
	const closeListsTo = (depth: number) => {
		while (openLists.length > depth) {
			body.push("</text:list-item></text:list>");
			openLists.pop();
		}
	};

	let deadline = performance.now() + 50;
	for (const [index, section] of doc.sections.entries()) {
		const blocks = sectionBlocks(doc, section);
		let first = doc.pageBreaks && index > 0;
		const style = (name: string) => {
			if (!first) return name;
			first = false;
			return withPageBreak(name);
		};
		if (!blocks.length && first) body.push(`<text:p text:style-name="${style("Standard")}"/>`);
		for (const block of blocks) {
			if (block.type !== "listItem") closeListsTo(0);
			switch (block.type) {
				case "heading":
					body.push(`<text:h text:style-name="${style(`Heading_20_${block.level}`)}" text:outline-level="${block.level}">${await inlinesXml(block.inlines)}</text:h>`);
					break;
				case "paragraph": {
					const base = block.quote ? quoteStyle(block.quote, "Quotations") : "Text_20_body";
					body.push(`<text:p text:style-name="${style(base)}">${await inlinesXml(block.inlines)}</text:p>`);
					break;
				}
				case "code": {
					const base = block.quote ? quoteStyle(block.quote, "Preformatted_20_Text") : "Preformatted_20_Text";
					for (const [i, line] of block.text.split("\n").entries()) {
						body.push(`<text:p text:style-name="${i === 0 ? style(base) : base}">${textContent(line)}</text:p>`);
					}
					break;
				}
				case "rule":
					body.push(`<text:p text:style-name="${style("Horizontal_20_Line")}"/>`);
					break;
				case "listItem": {
					const depth = block.level + 1;
					// Same level, other list (e.g. bullets → numbers): close it first
					const current = openLists[depth - 1];
					if (current && (current.ordered !== block.ordered || current.list !== block.list)) closeListsTo(depth - 1);
					if (openLists.length >= depth) {
						closeListsTo(depth);
						body.push("</text:list-item><text:list-item>");
					} else {
						while (openLists.length < depth) {
							const isTarget = openLists.length === depth - 1;
							const ordered = isTarget ? block.ordered : false;
							const listStyle = ordered ? "LNumbers" : "LBullets";
							if (openLists.length === 0) body.push(`<text:list text:style-name="${listStyle}"><text:list-item>`);
							else body.push(`<text:list${isTarget ? ` text:style-name="${listStyle}"` : ""}><text:list-item>`);
							openLists.push({ ordered, list: isTarget ? block.list : -1 });
						}
					}
					body.push(`<text:p text:style-name="${style("List_20_Contents")}">${await inlinesXml(block.inlines)}</text:p>`);
					break;
				}
			}
			if (performance.now() >= deadline) {
				await yieldToMain();
				deadline = performance.now() + 50;
			}
		}
		closeListsTo(0);
	}
	openLists = [];
	void pageBreakStyle;

	const listLevels = (ordered: boolean) => Array.from({ length: 10 }, (_, i) => {
		const level = i + 1;
		const props = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${(level * 0.9).toFixed(2)}cm" fo:text-indent="-0.5cm" fo:margin-left="${(level * 0.9).toFixed(2)}cm"/></style:list-level-properties>`;
		return ordered
			? `<text:list-level-style-number text:level="${level}" style:num-suffix="." style:num-format="${["1", "a", "i"][i % 3]}">${props}</text:list-level-style-number>`
			: `<text:list-level-style-bullet text:level="${level}" text:bullet-char="${["•", "◦", "▪"][i % 3]}">${props}</text:list-level-style-bullet>`;
	}).join("");

	const fontDecls = `<office:font-face-decls>
		<style:font-face style:name="Sans" svg:font-family="'Liberation Sans', Arial, Helvetica, sans-serif" style:font-family-generic="swiss"/>
		<style:font-face style:name="Mono" svg:font-family="'Liberation Mono', Consolas, 'Courier New', monospace" style:font-family-generic="modern" style:font-pitch="fixed"/>
	</office:font-face-decls>`;

	const heading = (level: number, size: string) => `<style:style style:name="Heading_20_${level}" style:display-name="Heading ${level}" style:family="paragraph" style:parent-style-name="Heading" style:next-style-name="Text_20_body" style:default-outline-level="${level}" style:class="text"><style:text-properties fo:font-size="${size}" fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"${level === 6 ? " fo:font-style=\"italic\"" : ""}/></style:style>`;

	const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${NS} office:version="1.3">
	${fontDecls}
	<office:styles>
		<style:default-style style:family="paragraph">
			<style:paragraph-properties fo:hyphenation-ladder-count="no-limit" style:writing-mode="page"/>
			<style:text-properties style:font-name="Sans" fo:font-size="12pt" fo:language="de" fo:country="DE" fo:hyphenate="false"/>
		</style:default-style>
		<style:style style:name="Standard" style:family="paragraph" style:class="text"/>
		<style:style style:name="Text_20_body" style:display-name="Text body" style:family="paragraph" style:parent-style-name="Standard" style:class="text">
			<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.25cm" fo:line-height="120%"/>
		</style:style>
		<style:style style:name="Heading" style:family="paragraph" style:parent-style-name="Standard" style:next-style-name="Text_20_body" style:class="text">
			<style:paragraph-properties fo:margin-top="0.6cm" fo:margin-bottom="0.25cm" fo:keep-with-next="always"/>
			<style:text-properties fo:color="#1f1f2e"/>
		</style:style>
		${heading(1, "20pt")}${heading(2, "16pt")}${heading(3, "14pt")}${heading(4, "13pt")}${heading(5, "12pt")}${heading(6, "12pt")}
		<style:style style:name="Quotations" style:family="paragraph" style:parent-style-name="Text_20_body" style:class="html">
			<style:text-properties fo:font-style="italic" fo:color="#4a4a5a"/>
		</style:style>
		<style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph" style:parent-style-name="Standard" style:class="html">
			<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0cm" fo:background-color="#f4f4f6" fo:padding-left="0.2cm"/>
			<style:text-properties style:font-name="Mono" fo:font-size="10pt"/>
		</style:style>
		<style:style style:name="List_20_Contents" style:display-name="List Contents" style:family="paragraph" style:parent-style-name="Text_20_body" style:class="html">
			<style:paragraph-properties fo:margin-bottom="0.1cm"/>
		</style:style>
		<style:style style:name="Horizontal_20_Line" style:display-name="Horizontal Line" style:family="paragraph" style:parent-style-name="Standard" style:class="html">
			<style:paragraph-properties fo:margin-top="0.2cm" fo:margin-bottom="0.4cm" fo:border-bottom="0.03cm solid #b4b4c8" fo:padding="0cm"/>
			<style:text-properties fo:font-size="6pt"/>
		</style:style>
		<style:style style:name="Footer" style:family="paragraph" style:parent-style-name="Standard" style:class="extra">
			<style:paragraph-properties fo:text-align="center"/>
			<style:text-properties fo:font-size="9pt" fo:color="#80808c"/>
		</style:style>
		<text:list-style style:name="LBullets">${listLevels(false)}</text:list-style>
		<text:list-style style:name="LNumbers">${listLevels(true)}</text:list-style>
	</office:styles>
	<office:automatic-styles>
		<style:page-layout style:name="pm1">
			<style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="2cm" fo:margin-bottom="1.5cm" fo:margin-left="2.5cm" fo:margin-right="2.5cm" style:print-orientation="portrait"/>
			<style:footer-style><style:header-footer-properties fo:min-height="0.6cm" fo:margin-top="0.4cm"/></style:footer-style>
		</style:page-layout>
	</office:automatic-styles>
	<office:master-styles>
		<style:master-page style:name="Standard" style:page-layout-name="pm1">
			<style:footer><text:p text:style-name="Footer"><text:page-number text:select-page="current">1</text:page-number> / <text:page-count>1</text:page-count></text:p></style:footer>
		</style:master-page>
	</office:master-styles>
</office:document-styles>`;

	const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${NS} office:version="1.3">
	${fontDecls}
	<office:automatic-styles>
		${textStyleXml.join("\n\t\t")}
		${paragraphStyleXml.join("\n\t\t")}
	</office:automatic-styles>
	<office:body>
		<office:text>
			${body.join("\n\t\t\t") || "<text:p/>"}
		</office:text>
	</office:body>
</office:document-content>`;

	const metaXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta ${NS} office:version="1.3">
	<office:meta>
		<dc:title>${xml(doc.title)}</dc:title>
		<meta:generator>TeleCat</meta:generator>
		<meta:creation-date>${new Date().toISOString().slice(0, 19)}</meta:creation-date>
	</office:meta>
</office:document-meta>`;

	const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
	<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>
	<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
	<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
	<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
	${manifestPictures.join("\n\t")}
</manifest:manifest>`;

	// "mimetype" must be the first entry and stored uncompressed
	const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
		mimetype: [strToU8("application/vnd.oasis.opendocument.text"), { level: 0 }],
		"content.xml": strToU8(contentXml),
		"styles.xml": strToU8(stylesXml),
		"meta.xml": strToU8(metaXml),
		"META-INF/manifest.xml": strToU8(manifestXml)
	};
	for (const [path, bytes] of Object.entries(pictures)) files[path] = [bytes, { level: 0 }];
	const zip = zipSync(files as Parameters<typeof zipSync>[0], { level: 6 });
	return new Blob([zip as BlobPart], { type: "application/vnd.oasis.opendocument.text" });
}
