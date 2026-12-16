import { isTauri } from "@tauri-apps/api/core";
import { getDefaultProjectData } from "../../shared/defaultProjectData";

/**
 * Local projects are stored on this machine only (no server needed).
 * - Tauri desktop app: `local-projects.json` in the app data dir (plugin-store)
 * - Browser: localStorage
 *
 * Layout: an index with summaries (`projects`) plus one entry per project
 * (`project:<id>`) so autosaving one project doesn't rewrite all others.
 */

export interface LocalProjectSummary {
	id: string
	name: string
	created_at: string
	updated_at: string
}

const STORE_FILE = "local-projects.json";
const INDEX_KEY = "projects";
const LS_PREFIX = "telecat-local:";
export const LOCAL_PROJECT_PREFIX = "local-";

interface Backend {
	get: <T>(key: string) => Promise<T | undefined>
	set: (key: string, value: unknown) => Promise<void>
	delete: (key: string) => Promise<void>
	save: () => Promise<void>
}

let backendPromise: Promise<Backend> | null = null;

function createLocalStorageBackend(): Backend {
	return {
		async get<T>(key: string) {
			const raw = localStorage.getItem(LS_PREFIX + key);
			return raw ? JSON.parse(raw) as T : undefined;
		},
		async set(key, value) {
			localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
		},
		async delete(key) {
			localStorage.removeItem(LS_PREFIX + key);
		},
		async save() {}
	};
}

async function createTauriBackend(): Promise<Backend> {
	const { load } = await import("@tauri-apps/plugin-store");
	const store = await load(STORE_FILE, { autoSave: false, defaults: {} });
	return {
		get: <T>(key: string) => store.get<T>(key),
		set: (key, value) => store.set(key, value),
		async delete(key) {
			await store.delete(key);
		},
		save: () => store.save()
	};
}

function getBackend() {
	if (!backendPromise) {
		backendPromise = (isTauri() ? createTauriBackend() : Promise.resolve(createLocalStorageBackend()))
			.catch((e) => {
				console.warn("Local project store unavailable, falling back to localStorage:", e);
				return createLocalStorageBackend();
			});
	}
	return backendPromise;
}

const localProjects = ref<LocalProjectSummary[]>([]);

export function isLocalProjectId(id: string | undefined | null) {
	return !!id && id.startsWith(LOCAL_PROJECT_PREFIX);
}

export function useLocalProjects() {
	async function readIndex() {
		const backend = await getBackend();
		return (await backend.get<LocalProjectSummary[]>(INDEX_KEY)) ?? [];
	}

	async function writeIndex(list: LocalProjectSummary[]) {
		const backend = await getBackend();
		list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
		await backend.set(INDEX_KEY, list);
		localProjects.value = [...list];
	}

	async function fetchLocalProjects() {
		const list = await readIndex();
		list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
		localProjects.value = list;
		return list;
	}

	async function createLocalProject(name?: string, data?: Record<string, unknown>) {
		const backend = await getBackend();
		const now = new Date().toISOString();
		const summary: LocalProjectSummary = {
			id: `${LOCAL_PROJECT_PREFIX}${crypto.randomUUID()}`,
			name: name?.trim() || `${useNuxtApp().$i18n.t("dashboard.localProjectDefaultName")} ${new Date().toLocaleString(useNuxtApp().$i18n.locale.value)}`,
			created_at: now,
			updated_at: now
		};
		await backend.set(`project:${summary.id}`, data ?? getDefaultProjectData());
		await writeIndex([summary, ...(await readIndex())]);
		await backend.save();
		return summary;
	}

	async function getLocalProject(id: string) {
		const backend = await getBackend();
		const [data, index] = await Promise.all([
			backend.get<Record<string, unknown>>(`project:${id}`),
			readIndex()
		]);
		const summary = index.find((p) => p.id === id);
		if (!summary || !data) return null;
		return { ...summary, data };
	}

	async function saveLocalProject(id: string, data: Record<string, unknown>) {
		const backend = await getBackend();
		const index = await readIndex();
		const summary = index.find((p) => p.id === id);
		if (!summary) return;
		summary.updated_at = new Date().toISOString();
		await backend.set(`project:${id}`, data);
		await writeIndex(index);
		await backend.save();
	}

	async function renameLocalProject(id: string, name: string) {
		const backend = await getBackend();
		const index = await readIndex();
		const summary = index.find((p) => p.id === id);
		if (!summary) return;
		summary.name = name.trim() || summary.name;
		summary.updated_at = new Date().toISOString();
		await writeIndex(index);
		await backend.save();
	}

	async function deleteLocalProject(id: string) {
		const backend = await getBackend();
		await backend.delete(`project:${id}`);
		await writeIndex((await readIndex()).filter((p) => p.id !== id));
		await backend.save();
	}

	return {
		localProjects,
		fetchLocalProjects,
		createLocalProject,
		getLocalProject,
		saveLocalProject,
		renameLocalProject,
		deleteLocalProject
	};
}
