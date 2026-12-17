import type { Block, ExportDocument, Inline, TextStyle } from "./exportModel";
import { sectionBlocks } from "./exportModel";

/**
 * GitHub-flavoured Markdown. Highlights have no Markdown syntax and become
 * `<mark>` (valid inline HTML in CommonMark), underline becomes `<u>`.
 */

function escapeText(text: string) {
	return text
		.replace(/\\/g, "\\\\")
		.replace(/([*_`~[\]<>|])/g, "\\$1");
}

function escapeLineStart(line: string) {
	// Characters that would turn the line into a heading, list, quote or rule
	return line.replace(/^(\s*)([#>+-]|\d+[.)])(?=\s|$)/, "$1\\$2");
}

function wrap(text: string, style: TextStyle) {
	if (style.code) {
		const ticks = text.includes("`") ? "``" : "`";
		let out = `${ticks}${ticks === "``" ? ` ${text} ` : text}${ticks}`;
		if (style.link) out = `[${out}](${style.link})`;
		return out;
	}
	// Markers must hug the text: keep surrounding spaces outside
	const lead = text.match(/^\s*/)![0];
	const trail = text.slice(lead.length).match(/\s*$/)![0];
	let core = escapeText(text.slice(lead.length, text.length - trail.length));
	if (!core) return text;
	if (style.strike) core = `~~${core}~~`;
	if (style.italic) core = `*${core}*`;
	if (style.bold) core = `**${core}**`;
	if (style.underline) core = `<u>${core}</u>`;
	if (style.highlight) core = `<mark>${core}</mark>`;
	if (style.link) core = `[${core}](${style.link.replace(/\)/g, "%29").replace(/ /g, "%20")})`;
	return `${lead}${core}${trail}`;
}

function inlinesToMd(inlines: Inline[], linePrefix: string) {
	let out = "";
	for (const item of inlines) {
		if (item.kind === "text") out += wrap(item.text, item.style);
		else if (item.kind === "break") out += `\\\n${linePrefix}`;
		else out += `![${escapeText(item.alt)}](${item.src})`;
	}
	return out;
}

function quotePrefix(depth: number) {
	return depth > 0 ? `${"> ".repeat(depth)}` : "";
}

function blockToMd(block: Block): string {
	switch (block.type) {
		case "heading":
			return `${"#".repeat(block.level)} ${inlinesToMd(block.inlines, "")}`;
		case "paragraph": {
			const prefix = quotePrefix(block.quote);
			const text = inlinesToMd(block.inlines, prefix);
			// Empty paragraphs are intentional spacing in a script
			return text ? `${prefix}${escapeLineStart(text)}` : `${prefix}&nbsp;`;
		}
		case "listItem": {
			const prefix = quotePrefix(block.quote);
			const indent = "   ".repeat(block.level);
			const marker = block.ordered ? `${block.number}.` : "-";
			const continuation = `${prefix}${indent}${" ".repeat(marker.length + 1)}`;
			return `${prefix}${indent}${marker} ${inlinesToMd(block.inlines, continuation)}`;
		}
		case "code": {
			const prefix = quotePrefix(block.quote);
			const fence = block.text.includes("```") ? "~~~~" : "```";
			return [fence, ...block.text.split("\n"), fence].map((l) => `${prefix}${l}`).join("\n");
		}
		case "rule":
			return "---";
	}
}

function blocksToMd(blocks: Block[]) {
	const parts: string[] = [];
	blocks.forEach((block, i) => {
		const prev = blocks[i - 1];
		// Consecutive items of the same list stay together
		const tight = block.type === "listItem" && prev?.type === "listItem" && (prev.list === block.list || prev.level !== block.level);
		if (i > 0) parts.push(tight ? "\n" : "\n\n");
		parts.push(blockToMd(block));
	});
	return parts.join("");
}

export function documentToMarkdown(doc: ExportDocument): string {
	const sections = doc.sections.map((section) => blocksToMd(sectionBlocks(doc, section)));
	return `${sections.filter(Boolean).join("\n\n---\n\n").trim()}\n`;
}
