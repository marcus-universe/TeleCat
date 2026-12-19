import type { OwnStyle, StyleValues } from "@/composables/project/ownStyle";
import type { Rotation } from "@/composables/useRotation";
import type { ProjectTheme } from "@/composables/useThemes";

/**
 * Remote control over the session channel (`/ws`), shared by the remote page
 * and external controllers (Bitfocus Companion module).
 *
 * control:command  { command, value?, scroll?, projectId?, pageId?, projectorId? } + routing
 * control:page     { pageId, projectId?, projectorId? }                   + routing
 * control:style    { payload: OwnStyle | null } look of this window only, null = as in the project
 * control:projector { assignment: Partial<ProjectorAssignment> }         to a browser projector (pages/screen.vue)
 * session:status   { status: SessionStatus }   instance → server → remotes (in clients:list)
 *
 * `scroll` (see scrollGroups.ts) makes the windows a command is sent to scroll together; only its
 * lead runs the command. Without it the command counts for whatever scrolls with the window now.
 *
 * Routing: `targetInstanceId`, `targetInstanceIds: []` or `sendToAll: true`.
 */

export type RemoteCommand
	= | "play"
		| "stop"
		| "togglePlay"
		| "scrollUp"
		| "scrollDown"
		| "jumpStart"
		| "jumpEnd"
		| "toggleDirection"
		/** value: true = forwards */
		| "setDirection"
		/** Only joins the windows in `scroll` */
		| "joinScroll"
		/** Main window, value: scrolls along with the projectors on its page */
		| "setFollow"
		| "speedUp"
		| "speedDown"
		/** value: 1…150 */
		| "setSpeed"
		| "nextPage"
		| "prevPage"
		| "togglePreview"
		| "toggleMirrorX"
		| "toggleMirrorY"
		/** value: true | false */
		| "setMirrorX"
		| "setMirrorY"
		/** value: 0 | 90 | 180 | 270 */
		| "setRotation"
		/** Projectors only: follow the project again (value false: keep own values) */
		| "inheritMirror"
		/** value: bookmark id */
		| "gotoBookmark";

/** With a projectorId these change that projector, else the project */
export const MIRROR_COMMANDS: RemoteCommand[] = ["toggleMirrorX", "toggleMirrorY", "setMirrorX", "setMirrorY", "setRotation", "inheritMirror"];

/** One instance id, several, or every instance */
export type RemoteTarget = string | string[] | "all";

export interface StatusPage {
	id: string
	name: string
	playing: boolean
	speed: number
	/** true = forwards */
	direction: boolean
}

interface StatusProjector {
	id: string
	name: string
	/** Page it shows (already resolved when it follows the main window) */
	pageId: string | null
	/** true = follows the page of the main window */
	followsMain: boolean
	open: boolean
	/** Own mirroring and rotation */
	mirroring?: Mirroring
	/** Of the window itself; only while it is open */
	playing?: boolean
	speed?: number
	direction?: boolean
}

export interface Mirroring {
	/** true = use mirroring and rotation from the project settings */
	inheritMirror: boolean
	mirrorX: boolean
	mirrorY: boolean
	rotation: Rotation
}

/** What a projector shows and how (it keeps this itself and reports it) */
export interface ProjectorAssignment extends Mirroring {
	/** Instance it belongs to; null = on its own (assigned by a remote, or waiting) */
	controller: string | null
	projectId: string | null
	/** null = same page as the controller's main window */
	pageId: string | null
	/** Look of the controller when it does not use the one of the project */
	look?: Record<string, unknown> | null
	/** Look of this projector only */
	style?: OwnStyle | null
	/** ProjectorConfig of a window on a monitor of the controller; browsers have none */
	window?: string
}

export interface SessionStatus {
	pageId: string | null
	playing: boolean
	speed: number
	direction: boolean
	preview: boolean
	rotation: number
	mirroredX: boolean
	mirroredY: boolean
	pages: StatusPage[]
	bookmarks: { id: string, name: string, pageId: string }[]
	projectors: StatusProjector[]
	/** Scroll group (see scrollGroups.ts), null = the common one of the page */
	group?: string | null
	/** Colours and sizes it shows */
	style?: StyleValues
	/** Some of them belong to this window only */
	ownStyle?: boolean
	theme?: ProjectTheme
	/** Main window that scrolls along with the projectors on its page */
	follows?: boolean
	/** Only reported by projectors */
	projector?: ProjectorAssignment
}
