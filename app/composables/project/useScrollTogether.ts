import type { ScrollGroup, ScrollWindow } from "@/composables/project/scrollGroups";
import { scrollGroups, toScrollWindow } from "@/composables/project/scrollGroups";
import { useProjectSession } from "@/composables/project/useProjectSession";
import { useScrollEngine } from "@/composables/useScrollEngine";
import { useTelecatServer } from "@/composables/useTelecatServer";
import { useNetworkStore } from "@/stores/network";
import { useStore } from "@/stores/store";

/** The main window of this device scrolls along when only projectors are controlled */
const useMainFollows = createSharedComposable(() => useLocalStorage("telecat-main-follows", false));

/** Main window side of the scroll groups: which windows move with this one */
export function useScrollTogether() {
	const store = useStore();
	const network = useNetworkStore();
	const { state: session } = useProjectSession();
	const engine = useScrollEngine();
	const { sendControlCommand } = useTelecatServer();
	const follows = useMainFollows();

	/** The server tells about the other windows; about this one nobody knows better */
	const windows = computed<ScrollWindow[]>(() => network.networkSessions.map((other) => (other.instanceId === network.instanceId
		? {
			id: other.instanceId,
			projectId: session.projectId,
			pageId: session.pageId,
			group: session.group,
			role: other.role,
			playing: store.playState,
			follows: follows.value
		}
		: toScrollWindow(other))));

	const onMyPage = computed(() => windows.value.filter((w) => w.role !== "control" && w.projectId === session.projectId && w.pageId === session.pageId));
	const together = computed(() => onMyPage.value.filter((w) => w.group === session.group).map((w) => w.id));

	/** The groups for a command to these windows */
	function groupsFor(ids: string[], withFollowers = true) {
		return scrollGroups(windows.value, ids, withFollowers);
	}

	/** Makes the windows of a group join it, except the ones in `skip` */
	function join(group: ScrollGroup, skip: string[] = []) {
		const others = group.members.filter((id) => id !== network.instanceId && !skip.includes(id));
		sendControlCommand("joinScroll", { target: others, scroll: group });
		if (group.members.includes(network.instanceId)) engine.joinScrollGroup(group.id, group.lead);
	}

	function isTogether(id: string) {
		return together.value.includes(id);
	}

	/** A projector on the page of this window moves with it or on its own */
	function setTogether(id: string, on: boolean) {
		for (const group of groupsFor(on ? [...together.value, network.instanceId, id] : [id], false)) join(group);
	}

	function setFollows(on: boolean) {
		follows.value = on;
		const projectors = onMyPage.value.filter((w) => w.role === "projector");
		if (on) {
			const running = projectors.find((w) => w.playing) ?? projectors[0];
			if (running && !isTogether(running.id)) groupsFor([running.id]).forEach((group) => join(group));
		} else if (store.playState && projectors.some((w) => isTogether(w.id))) {
			// The projectors go on, this window stays where it is
			groupsFor(together.value.filter((id) => id !== network.instanceId), false).forEach((group) => join(group));
			store.playState = false;
		}
	}

	return { follows, groupsFor, join, isTogether, setTogether, setFollows };
}
