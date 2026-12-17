import { zipSync } from "fflate";

export interface OutputFile {
	name: string
	blob: Blob
	mime: string
}

export type SaveResult = "saved" | "downloaded" | "cancelled";

type PickerWindow = Window & {
	showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>
	showDirectoryPicker?: (options?: unknown) => Promise<FileSystemDirectoryHandle>
};

function isAbort(error: unknown) {
	return error instanceof DOMException && error.name === "AbortError";
}

function download(blob: Blob, name: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One file: native save dialog where available (desktop app, Chromium), else a download */
export async function saveFile(file: OutputFile, description: string): Promise<SaveResult> {
	const win = window as PickerWindow;
	if (win.showSaveFilePicker) {
		try {
			const extension = `.${file.name.split(".").pop()}`;
			const handle = await win.showSaveFilePicker({
				suggestedName: file.name,
				types: [{ description, accept: { [file.mime]: [extension] } }]
			});
			const writable = await handle.createWritable();
			await writable.write(file.blob);
			await writable.close();
			return "saved";
		} catch (error) {
			if (isAbort(error)) return "cancelled";
			console.warn("Save dialog failed, downloading instead", error);
		}
	}
	download(file.blob, file.name);
	return "downloaded";
}

/** Makes names unique inside one folder/ZIP ("Name.pdf", "Name (2).pdf") */
function uniqueNames(files: OutputFile[]) {
	const used = new Set<string>();
	return files.map((file) => {
		let name = file.name;
		const dot = name.lastIndexOf(".");
		const base = dot > 0 ? name.slice(0, dot) : name;
		const ext = dot > 0 ? name.slice(dot) : "";
		for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})${ext}`;
		used.add(name.toLowerCase());
		return { ...file, name };
	});
}

/**
 * Several files: into a folder the user picks (desktop app, Chromium);
 * otherwise as one ZIP download.
 */
export async function saveFiles(files: OutputFile[], zipName: string): Promise<SaveResult> {
	const named = uniqueNames(files);
	const win = window as PickerWindow;
	if (win.showDirectoryPicker) {
		try {
			const dir = await win.showDirectoryPicker({ id: "telecat-export", mode: "readwrite" });
			for (const file of named) {
				const handle = await dir.getFileHandle(file.name, { create: true });
				const writable = await handle.createWritable();
				await writable.write(file.blob);
				await writable.close();
			}
			return "saved";
		} catch (error) {
			if (isAbort(error)) return "cancelled";
			console.warn("Folder picker failed, downloading a ZIP instead", error);
		}
	}
	const entries: Record<string, Uint8Array> = {};
	for (const file of named) entries[file.name] = new Uint8Array(await file.blob.arrayBuffer());
	const zip = zipSync(entries, { level: 6 });
	download(new Blob([zip as BlobPart], { type: "application/zip" }), zipName);
	return "downloaded";
}
