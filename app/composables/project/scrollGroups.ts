import type { NetworkSession } from "@/stores/network";

/**
 * Windows showing the same page scroll together as long as they are in the same
 * scroll group (null = the common one of the page, where every window starts).
 * A command for only some of them puts those into a group of their own: they get
 * their own position, speed and direction, the others stay as they are.
 */
export interface ScrollWindow {
	/** Instance id */
	id: string
	projectId: string | null
	pageId: string | null
	group: string | null
	role: string
	playing: boolean
	/** Main window that scrolls along with the projectors on its page */
	follows: boolean
}

export interface ScrollGroup {
	id: string | null
	/** The window that runs the command; the others join it where it is */
	lead: string
	members: string[]
}

/** Part of a command: which group the window has to be in for it */
export type ScrollTarget = Pick<ScrollGroup, "id" | "lead">;

export function toScrollWindow(session: NetworkSession): ScrollWindow {
	const { status } = session;
	return {
		id: session.instanceId,
		projectId: session.projectId,
		pageId: status?.pageId ?? session.pageId,
		group: status?.group ?? null,
		role: session.role,
		playing: !!status?.playing,
		follows: !!status?.follows
	};
}

/** Short and the same on every device, whatever the order */
function groupId(members: string[]) {
	let hash = 0xCBF29CE484222325n;
	for (const char of [...members].sort().join()) {
		hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0)!)) * 0x100000001B3n);
	}
	return hash.toString(36);
}

/** The groups (one per page) that make exactly the chosen windows scroll together */
export function scrollGroups(windows: ScrollWindow[], chosen: string[], withFollowers = true): ScrollGroup[] {
	const pages = new Map<string, ScrollWindow[]>();
	for (const window of windows) {
		if (window.role === "control" || !window.projectId || !window.pageId) continue;
		const key = `${window.projectId}:${window.pageId}`;
		pages.set(key, [...pages.get(key) ?? [], window]);
	}
	const groups: ScrollGroup[] = [];
	for (const all of pages.values()) {
		const picked = all.filter((w) => chosen.includes(w.id));
		if (!picked.length) continue;
		const hasProjector = picked.some((w) => w.role === "projector");
		const members = all.filter((w) => picked.includes(w) || (withFollowers && hasProjector && w.follows));
		const ids = members.map((w) => w.id);
		const { group } = members[0]!;
		const unchanged = all.every((w) => members.includes(w) === (w.group === group));
		// What people are reading must not jump: a running window leads, then a projector
		const rank = (w: ScrollWindow) => (w.playing ? 2 : 0) + (w.role === "projector" ? 1 : 0);
		const lead = members.reduce((best, w) => (rank(w) > rank(best) ? w : best));
		groups.push({
			id: unchanged ? group : members.length === all.length ? null : groupId(ids),
			lead: lead.id,
			members: ids
		});
	}
	return groups;
}
