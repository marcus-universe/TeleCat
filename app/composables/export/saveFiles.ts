import { isTauri } from "@tauri-apps/api/core";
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

/** The app's own webviews on macOS, Linux and mobile have no file picker, and some ignore download links */
async function saveNative(file: OutputFile, description: string): Promise<SaveResult> {
	const [{ save }, { writeFile }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/plugin-fs")]);
	const path = await save({ defaultPath: file.name, filters: [{ name: description, extensions: [file.name.split(".").pop()!] }] });
	if (!path) return "cancelled";
	await writeFile(path, new Uint8Array(await file.blob.arrayBuffer()));
	return "saved";
}

/** One file: save dialog where available (app, Chromium), else a download */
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
	if (isTauri()) return saveNative(file, description);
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
	const mime = "application/zip";
	const blob = new Blob([zipSync(entries, { level: 6 }) as BlobPart], { type: mime });
	if (isTauri()) return saveNative({ name: zipName, blob, mime }, "ZIP");
	download(blob, zipName);
	return "downloaded";
}
