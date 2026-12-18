import type { TelecatFileV2 } from "./projectDoc";
import type { ProjectSummary } from "@/stores/network";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { useLocalProjects } from "@/composables/useLocalProjects";
import { apiFetch, METADATA_TIMEOUT, useTelecatServer } from "@/composables/useTelecatServer";
import { useNetworkStore } from "@/stores/network";
import { newProjectData } from "./projectDefaults";
import { base64ToBytes, buildProjectState, encodeDoc, isDocEmpty, isTelecatFileV2 } from "./projectDoc";
import { resolveServerUrl } from "./serverTarget";
import { useProjectSession } from "./useProjectSession";

/**
 * Creating projects (empty, from a document, from a .telecat file) on the
 * selected server — or in IndexedDB when this browser has no server.
 */

function i18n() {
	return useNuxtApp().$i18n;
}

export function defaultPageName() {
	return i18n().t("pages.defaultName", { n: 1 });
}

/** Writes an initial Yjs state into the IndexedDB copy of an offline project */
async function seedOfflineProject(id: string, state: string) {
	const doc = new Y.Doc();
	const persistence = new IndexeddbPersistence(`telecat-${id}`, doc);
	await persistence.whenSynced;
	Y.applyUpdate(doc, base64ToBytes(state));
	// y-indexeddb stores updates asynchronously
	await new Promise((resolve) => setTimeout(resolve, 150));
	await persistence.destroy();
	doc.destroy();
}

/** Creates a project from an initial Yjs state (base64) and returns its id */
export async function createProjectFromState(name: string, state: string, serverUrl?: string | null): Promise<string> {
	const network = useNetworkStore();
	const selected = serverUrl ?? network.serverUrl;
	const base = resolveServerUrl(selected);
	if (base) {
		const project = await useTelecatServer().createProject(name, state, { base });
		return project.id;
	}
	const summary = await useLocalProjects().createLocalProject(name, {});
	await seedOfflineProject(summary.id, state);
	return summary.id;
}

/** Creates a project from flat (v1) data, e.g. defaults or an imported document */
export function createProjectFromData(name: string, data: Record<string, unknown> | null, serverUrl?: string | null) {
	return createProjectFromState(name, buildProjectState(newProjectData(data), defaultPageName()), serverUrl);
}

function isUsableState(state: string) {
	const doc = new Y.Doc();
	try {
		Y.applyUpdate(doc, base64ToBytes(state));
		return !isDocEmpty(doc);
	} catch {
		return false;
	} finally {
		doc.destroy();
	}
}

/** Reads a .telecat / .json file (v2 multi-page or v1 flat); throws if it is something else */
export async function readProjectFile(file: File): Promise<{ name: string, state: string }> {
	const data = JSON.parse(await file.text()) as unknown;
	const fallbackName = file.name.replace(/\.(?:telecat|json)$/i, "");
	if (isTelecatFileV2(data)) {
		if (!isUsableState(data.state)) throw new Error("Damaged TeleCat file");
		return { name: String(data.name || fallbackName), state: data.state };
	}
	// v1 files always contain the text; anything else is some other JSON file
	if (!data || typeof data !== "object" || typeof (data as Record<string, unknown>).textContent !== "string") throw new Error("Not a TeleCat file");
	return { name: fallbackName, state: buildProjectState(newProjectData(data as Record<string, unknown>), defaultPageName()) };
}

export function toProjectFile(name: string, state: string): TelecatFileV2 {
	return { format: "telecat", version: 2, name, state };
}

/** The open project as .telecat v2 file content */
export function currentProjectFile(name: string): TelecatFileV2 | null {
	const doc = useProjectSession().doc.value;
	return doc ? toProjectFile(name, encodeDoc(doc)) : null;
}

/** Names of the projects on a server (or in this browser) */
export async function listProjectNames(serverUrl: string | null | undefined): Promise<string[]> {
	const base = resolveServerUrl(serverUrl);
	const projects = base
		? await apiFetch<ProjectSummary[]>("/api/projects", { timeoutMs: METADATA_TIMEOUT }, base)
		: await useLocalProjects().fetchLocalProjects();
	return projects.map((project) => project.name);
}

/** Current Yjs state of a project (base64), from a server or the offline IndexedDB copy */
export async function loadProjectState(id: string, serverUrl: string | null | undefined): Promise<string> {
	const base = resolveServerUrl(serverUrl);
	if (base) return (await useTelecatServer().getProjectState(id, base)).state;
	const doc = new Y.Doc();
	const persistence = new IndexeddbPersistence(`telecat-${id}`, doc);
	await persistence.whenSynced;
	const state = encodeDoc(doc);
	await persistence.destroy();
	doc.destroy();
	return state;
}

/** Copies a project to another server (new id there) */
export async function copyProject(id: string, name: string, from: string, to: string) {
	const state = await loadProjectState(id, from);
	return createProjectFromState(name, state, to);
}

export async function deleteProjectOn(id: string, serverUrl: string | null | undefined) {
	const base = resolveServerUrl(serverUrl);
	if (base) {
		await apiFetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }, base);
		return;
	}
	await useLocalProjects().deleteLocalProject(id);
	indexedDB.deleteDatabase(`telecat-${id}`);
}

const MIGRATED_KEY = "telecat-migrated-local-projects";

/**
 * Desktop: moves projects of the former local store (local-projects.json) onto
 * the embedded sync server once. The old data stays untouched as a backup.
 */
export async function migrateLegacyLocalProjects(localUrl: string) {
	const done = new Set<string>(JSON.parse(localStorage.getItem(MIGRATED_KEY) ?? "[]") as string[]);
	const local = useLocalProjects();
	const legacy = (await local.fetchLocalProjects()).filter((p) => !done.has(p.id));
	let migrated = 0;
	for (const summary of legacy) {
		try {
			const project = await local.getLocalProject(summary.id);
			if (project) {
				await useTelecatServer().createProject(summary.name, buildProjectState(project.data, defaultPageName()), { id: summary.id, base: localUrl });
				migrated++;
			}
			done.add(summary.id);
		} catch (e) {
			// 409 = already on the server
			if ((e as Error).message.includes("exists")) done.add(summary.id);
			else console.error("Migrating local project failed:", summary.id, e);
		}
	}
	localStorage.setItem(MIGRATED_KEY, JSON.stringify([...done]));
	return migrated;
}
