import { projectDefaults, saveProjectDefaults } from "./projectDefaults";

/**
 * Which look, speed and sizes a window uses for a project:
 *  - "project": the values stored in the project, shared with everyone
 *  - "device":  the defaults of this device (dashboard → Settings); the project stays untouched
 * The direction always belongs to the project: it turns around at the end of a page.
 */
export type ProjectLook = "project" | "device";

const STORAGE_KEY = "telecat-project-look";

function remembered(): Record<string, ProjectLook> {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, ProjectLook> ?? {};
	} catch {
		return {};
	}
}

/** The choice remembered for a project on this device */
export function rememberedLook(projectId: string): ProjectLook | null {
	const look = remembered()[projectId];
	return look === "project" || look === "device" ? look : null;
}

/** null = ask again next time */
export function rememberLook(projectId: string, look: ProjectLook | null) {
	const { [projectId]: _, ...others } = remembered();
	localStorage.setItem(STORAGE_KEY, JSON.stringify(look ? { ...others, [projectId]: look } : others));
}

/** Values of this device without those that stay with the project */
export function deviceLook(): Record<string, unknown> {
	const { direction: _, ...look } = projectDefaults();
	return look;
}

export function saveDeviceLook(values: Record<string, unknown>) {
	const { direction: _, ...look } = values;
	saveProjectDefaults({ ...projectDefaults(), ...look });
}
