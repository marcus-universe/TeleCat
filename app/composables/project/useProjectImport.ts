import { importDocument, UnsupportedImportError } from "@/composables/useDocumentImport";
import { createProjectFromData, createProjectFromState, listProjectNames, readProjectFile } from "./projectFiles";
import { AuthRequiredError } from "./serverTarget";

/**
 * Import of files as new projects: .telecat/.json project files, and documents
 * (Word, PDF, Markdown, text). Names that exist already are asked for in
 * ProjectImportDialog.vue before anything is created.
 */
export const PROJECT_ACCEPT = ".telecat,.json,application/json";

export interface PendingImport {
	key: number
	fileName: string
	name: string
	/** The name is taken, the user picks another one */
	conflict: boolean
	create: (name: string) => Promise<string>
}

interface ImportRequest {
	server: string | null | undefined
	onDone?: (projects: { id: string, name: string }[]) => void
}

const pending = ref<PendingImport[]>([]);
const errors = ref<string[]>([]);
const busy = ref(false);
/** Names on the target server, lower case */
let taken = new Set<string>();
let request: ImportRequest = { server: null };
let nextKey = 0;

function normalized(name: string) {
	return name.trim().toLocaleLowerCase();
}

/** "Name", "Name (2)", "Name (3)" … */
function freeName(name: string, used: Set<string>) {
	const base = name.trim().replace(/ \(\d+\)$/, "");
	let candidate = name.trim();
	for (let n = 2; used.has(normalized(candidate)); n++) candidate = `${base} (${n})`;
	return candidate;
}

export function useProjectImport() {
	const t = useNuxtApp().$i18n.t;

	/** Empty, on the server already, or given to another file of this import */
	function isTaken(item: PendingImport) {
		const name = normalized(item.name);
		return !name || taken.has(name) || pending.value.some((other) => other !== item && normalized(other.name) === name);
	}

	const isProjectFile = (file: File) => /\.(?:telecat|json)$/i.test(file.name);

	async function read(file: File, server: string | null | undefined) {
		if (isProjectFile(file)) {
			const { name, state } = await readProjectFile(file);
			return { name, create: (final: string) => createProjectFromState(final, state, server) };
		}
		const { name, html } = await importDocument(file);
		if (!html.trim()) throw new Error("empty");
		return { name, create: (final: string) => createProjectFromData(final, { textContent: html }, server) };
	}

	function describe(file: File, error: unknown) {
		if (isProjectFile(file)) return t("projectImport.notTelecat", { name: file.name });
		if (error instanceof UnsupportedImportError) return `${file.name}: ${t("projectImport.unsupported")}`;
		return t((error as Error)?.message === "empty" ? "import.empty" : "import.failed", { name: file.name });
	}

	async function importFiles(files: File[], options: ImportRequest) {
		if (busy.value || !files.length) return;
		busy.value = true;
		errors.value = [];
		pending.value = [];
		request = options;
		const items: PendingImport[] = [];
		try {
			taken = new Set((await listProjectNames(options.server)).map(normalized));
			const used = new Set(taken);
			for (const file of files) {
				try {
					const { name, create } = await read(file, options.server);
					const free = freeName(name, used);
					used.add(normalized(free));
					items.push({ key: nextKey++, fileName: file.name, name: free, conflict: free !== name.trim(), create });
				} catch (error) {
					console.error("Import failed:", file.name, error);
					errors.value.push(describe(file, error));
				}
			}
		} catch (error) {
			errors.value = [error instanceof AuthRequiredError ? t("auth.required") : String((error as Error).message ?? error)];
		} finally {
			busy.value = false;
		}
		pending.value = items;
		if (!items.some((item) => item.conflict)) await confirmImport();
	}

	/** Creates the projects; failures are listed in the dialog */
	async function confirmImport() {
		if (busy.value || pending.value.some(isTaken)) return;
		busy.value = true;
		const done: { id: string, name: string }[] = [];
		try {
			for (const item of pending.value) {
				const name = item.name.trim();
				try {
					done.push({ id: await item.create(name), name });
				} catch (error) {
					console.error("Import failed:", item.fileName, error);
					errors.value.push(`${item.fileName}: ${String((error as Error).message ?? error)}`);
				}
			}
		} finally {
			pending.value = [];
			busy.value = false;
		}
		if (done.length) request.onDone?.(done);
	}

	function cancelImport() {
		pending.value = [];
		errors.value = [];
	}

	return { pending, errors, busy, isTaken, importFiles, confirmImport, cancelImport };
}

/** File picker; an empty list when cancelled */
export function pickProjectFiles(accept: string, multiple: boolean) {
	return new Promise<File[]>((resolve) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = accept;
		input.multiple = multiple;
		input.addEventListener("change", () => resolve([...(input.files ?? [])]));
		input.addEventListener("cancel", () => resolve([]));
		input.click();
	});
}
