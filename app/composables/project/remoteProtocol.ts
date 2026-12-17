/**
 * Remote control over the session channel (`/ws`), shared by the remote page
 * and external controllers (Bitfocus Companion module).
 *
 * control:command  { command, value?, projectId?, pageId?, projectorId? } + routing
 * control:page     { pageId, projectId?, projectorId? }                   + routing
 * session:status   { status: SessionStatus }   instance → server → remotes (in clients:list)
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
		| "speedUp"
		| "speedDown"
		/** value: 1…150 */
		| "setSpeed"
		| "nextPage"
		| "prevPage"
		| "togglePreview"
		| "toggleMirrorX"
		| "toggleMirrorY"
		/** value: 0 | 90 | 180 | 270 */
		| "setRotation"
		/** value: bookmark id */
		| "gotoBookmark";

/** Commands that also work for a page shown only on a projector (no pixel layout needed) */
export const PAGE_LEVEL_COMMANDS: RemoteCommand[] = [
	"play",
	"stop",
	"togglePlay",
	"jumpStart",
	"jumpEnd",
	"toggleDirection",
	"speedUp",
	"speedDown",
	"setSpeed",
	"gotoBookmark"
];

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

export interface StatusProjector {
	id: string
	name: string
	/** Page it shows (already resolved when it follows the main window) */
	pageId: string | null
	/** true = follows the page of the main window */
	followsMain: boolean
	open: boolean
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
}
