import type * as Y from "yjs";
import type { ExportDocument, ExportSection } from "./exportModel";
import type { OutputFile } from "./saveFiles";
import { listPages, pageToHtml } from "~/composables/project/projectDoc";
import { clearImageCache, fileSafeName, htmlToBlocks } from "./exportModel";

export type ExportFormat = "docx" | "pdf" | "odt" | "md";

export interface FormatInfo {
	id: ExportFormat
	extension: string
	mime: string
	/** Short name shown on the format buttons */
	label: string
}

export const EXPORT_FORMATS: FormatInfo[] = [
	{ id: "docx", extension: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", label: "Word" },
	{ id: "pdf", extension: "pdf", mime: "application/pdf", label: "PDF" },
	{ id: "odt", extension: "odt", mime: "application/vnd.oasis.opendocument.text", label: "ODT" },
	{ id: "md", extension: "md", mime: "text/markdown", label: "Markdown" }
];

export function formatInfo(id: ExportFormat) {
	return EXPORT_FORMATS.find((f) => f.id === id)!;
}

/** Renders the document in one format (writers are loaded on demand) */
export async function renderDocument(doc: ExportDocument, format: ExportFormat): Promise<Blob> {
	switch (format) {
		case "docx":
			return (await import("./toDocx")).documentToDocx(doc);
		case "pdf":
			return (await import("./toPdf")).documentToPdf(doc);
		case "odt":
			return (await import("./toOdt")).documentToOdt(doc);
		case "md": {
			const text = (await import("./toMarkdown")).documentToMarkdown(doc);
			return new Blob([text], { type: "text/markdown;charset=utf-8" });
		}
	}
}

export function pageSection(ydoc: Y.Doc, pageId: string, highlight?: string): ExportSection {
	const page = listPages(ydoc).find((p) => p.id === pageId);
	return { title: page?.name ?? "", blocks: htmlToBlocks(pageToHtml(ydoc, pageId), highlight) };
}

export interface ExportRequest {
	projectName: string
	/** Pages in export order with the format each one should get (ignored when merging) */
	pages: { id: string, format: ExportFormat }[]
	merge: boolean
	mergeFormat: ExportFormat
	/** Page names as headings */
	pageTitles: boolean
	highlight?: string
}

type ProgressHandler = (done: number, total: number) => void;

/** Builds the output files for an export request */
export async function buildExport(ydoc: Y.Doc, request: ExportRequest, onProgress?: ProgressHandler): Promise<OutputFile[]> {
	try {
		return await renderFiles(ydoc, request, onProgress);
	} finally {
		clearImageCache();
	}
}

async function renderFiles(ydoc: Y.Doc, request: ExportRequest, onProgress?: ProgressHandler): Promise<OutputFile[]> {
	const projectName = fileSafeName(request.projectName);
	if (request.merge) {
		onProgress?.(0, 1);
		const doc: ExportDocument = {
			title: request.projectName,
			sections: request.pages.map((p) => pageSection(ydoc, p.id, request.highlight)),
			sectionTitles: request.pageTitles,
			pageBreaks: true
		};
		const info = formatInfo(request.mergeFormat);
		const blob = await renderDocument(doc, request.mergeFormat);
		onProgress?.(1, 1);
		return [{ name: `${projectName}.${info.extension}`, blob, mime: info.mime }];
	}
	const files: OutputFile[] = [];
	for (const [i, page] of request.pages.entries()) {
		onProgress?.(i, request.pages.length);
		const section = pageSection(ydoc, page.id, request.highlight);
		const doc: ExportDocument = {
			title: section.title || request.projectName,
			sections: [section],
			sectionTitles: request.pageTitles,
			pageBreaks: false
		};
		const info = formatInfo(page.format);
		const blob = await renderDocument(doc, page.format);
		const name = request.pages.length > 1 ? `${projectName} – ${fileSafeName(section.title, `${i + 1}`)}` : fileSafeName(section.title, projectName);
		files.push({ name: `${name}.${info.extension}`, blob, mime: info.mime });
	}
	onProgress?.(request.pages.length, request.pages.length);
	return files;
}
