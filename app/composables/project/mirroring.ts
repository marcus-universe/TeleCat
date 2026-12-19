import type { Mirroring, RemoteCommand } from "@/composables/project/remoteProtocol";
import { normalizeRotation } from "@/composables/useRotation";

/** Mirroring of a project, as in the store and in the reported status */
interface ProjectMirroring {
	mirroredX: boolean
	mirroredY: boolean
	rotation: number
}

/** Mirroring a projector really shows */
export function shownMirroring(own: Mirroring | null | undefined, project: ProjectMirroring): Mirroring {
	if (own && !own.inheritMirror) return own;
	return { inheritMirror: !!own, mirrorX: project.mirroredX, mirrorY: project.mirroredY, rotation: normalizeRotation(project.rotation) };
}

/**
 * What a remote command changes in the mirroring of a projector, null for other
 * commands. The first own value keeps the rest as it was shown until then.
 */
export function changeMirroring(own: Mirroring, project: ProjectMirroring, command: RemoteCommand, value: unknown): Mirroring | null {
	if (command === "inheritMirror") return { ...own, inheritMirror: value !== false };
	const next: Mirroring = { ...shownMirroring(own, project), inheritMirror: false };
	switch (command) {
		case "toggleMirrorX":
			return { ...next, mirrorX: !next.mirrorX };
		case "toggleMirrorY":
			return { ...next, mirrorY: !next.mirrorY };
		case "setMirrorX":
			return { ...next, mirrorX: !!value };
		case "setMirrorY":
			return { ...next, mirrorY: !!value };
		case "setRotation":
			return { ...next, rotation: normalizeRotation(value) };
		default:
			return null;
	}
}
