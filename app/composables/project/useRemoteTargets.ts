import type { OwnStyle, StyleValues } from "@/composables/project/ownStyle";
import type { Mirroring, RemoteCommand, StatusPage } from "@/composables/project/remoteProtocol";
import type { ProjectTheme } from "@/composables/useThemes";
import type { NetworkSession } from "@/stores/network";
import { shownMirroring } from "@/composables/project/mirroring";
import { scrollGroups, toScrollWindow } from "@/composables/project/scrollGroups";
import { clampSpeed } from "@/composables/project/useScrollCommand";
import { useTelecatServer } from "@/composables/useTelecatServer";
import { useNetworkStore } from "@/stores/network";

/** Page select value of a projector that follows the main window */
export const FOLLOW = "";
/** How long a control shows what was chosen while the answer is on its way */
const ASSUME_MS = 2000;

/** One window that shows the prompter: the main window of an instance or a projector */
export interface RemoteOutput {
	/** Instance id */
	id: string
	isProjector: boolean
	projectId: string | null
	projectName: string | null
	/** Main window a projector belongs to, if that is connected */
	mainId: string | null
	/** Name to tell it apart from every other output */
	name: string
	/** Role of the instance; "client" = follower */
	role: string
	pageId: string | null
	pageValue: string
	pages: StatusPage[]
	bookmarks: { id: string, name: string, pageId: string }[]
	playing: boolean
	speed: number
	/** true = forwards */
	direction: boolean
	mirroring: Mirroring
	style: StyleValues | null
	/** Has a look of its own instead of the one of the project */
	ownStyle: boolean
	theme: ProjectTheme | null
	/** Main window that scrolls along with the projectors */
	follows: boolean
}

/** Shows a choice at once and forgets it when the outputs report the same (or never do) */
function useAssumed<T>(reported: () => T) {
	const assumed = shallowRef<{ value: T } | null>(null);
	const { start, stop } = useTimeoutFn(() => {
		assumed.value = null;
	}, ASSUME_MS, { immediate: false });

	function reset() {
		stop();
		assumed.value = null;
	}

	watch(reported, (value) => {
		if (assumed.value && Object.is(assumed.value.value, value)) reset();
	});

	return {
		value: computed(() => (assumed.value ? assumed.value.value : reported())),
		assume(value: T) {
			assumed.value = { value };
			start();
		},
		reset
	};
}

/**
 * State of the remote control, shared by the page and its tabs. Every window
 * that shows the prompter is an output of its own; commands go to the active ones.
 */
export const useRemoteTargets = createSharedComposable(() => {
	const { n } = useNuxtApp().$i18n;
	const network = useNetworkStore();
	const { sendControlCommand, sendControlStyle, sendSwitchProject, sendControlPage } = useTelecatServer();

	/** Every window; the list for remotes is the newer one, but leaves out projectors that belong to a main window */
	const sessions = computed(() => {
		const all = new Map(network.networkSessions.map((s) => [s.instanceId, s]));
		for (const client of network.connectedClients) all.set(client.instanceId, client);
		return [...all.values()].filter((s) => s.role !== "control");
	});

	const outputs = computed<RemoteOutput[]>(() => {
		const mains = sessions.value.filter((s) => s.role !== "projector");
		const list = sessions.value.map((session): RemoteOutput => {
			const { status } = session;
			const assignment = session.role === "projector" ? status?.projector : undefined;
			const pageId = status?.pageId ?? session.pageId;
			const project = { mirroredX: !!status?.mirroredX, mirroredY: !!status?.mirroredY, rotation: status?.rotation ?? 0 };
			return {
				id: session.instanceId,
				isProjector: session.role === "projector",
				projectId: session.projectId,
				projectName: session.projectName,
				mainId: mains.find((m) => m.instanceId === assignment?.controller)?.instanceId ?? null,
				name: shortName(session, mains.length),
				role: session.role,
				pageId,
				pageValue: assignment && !assignment.pageId ? FOLLOW : pageId ?? FOLLOW,
				pages: status?.pages ?? [],
				bookmarks: status?.bookmarks ?? [],
				playing: status?.playing ?? false,
				speed: status?.speed ?? 0,
				direction: status?.direction !== false,
				mirroring: shownMirroring(assignment, project),
				style: status?.style ?? null,
				ownStyle: !!status?.ownStyle,
				theme: status?.theme ?? null,
				follows: !!status?.follows
			};
		});
		// Main windows first, each with its projectors behind it, always in the same order
		const mainOf = (o: RemoteOutput) => (o.isProjector ? o.mainId : o.id);
		const order = [...mains.map((m) => m.instanceId), null];
		return list.sort((a, b) => order.indexOf(mainOf(a)) - order.indexOf(mainOf(b)) || Number(a.isProjector) - Number(b.isProjector)
			|| a.name.localeCompare(b.name, undefined, { numeric: true }));
	});

	/** "Studio – Projector 1" is just "Projector 1" while there is only one studio */
	function shortName(session: NetworkSession, mains: number) {
		const { controller, window: monitor } = session.status?.projector ?? {};
		if (!monitor || mains > 1) return session.instanceName;
		const main = network.networkSessions.find((s) => s.instanceId === controller)?.instanceName;
		const prefix = `${main} – `;
		return main && session.instanceName.startsWith(prefix) ? session.instanceName.slice(prefix.length) : session.instanceName;
	}

	// ---------- active outputs ----------

	/** Also keeps outputs that are gone for a moment (reload, lost connection), so they are active again when they return */
	const saved = useSessionStorage<string[]>("telecat-remote-active", []);
	const selected = computed(() => new Set(saved.value));
	const selectedOutputs = computed(() => outputs.value.filter((o) => selected.value.has(o.id)));
	const allSelected = computed(() => outputs.value.length > 0 && outputs.value.every((o) => selected.value.has(o.id)));
	const noSelection = computed(() => selectedOutputs.value.length === 0);

	function toggle(id: string, on: boolean) {
		// Forgets the ones that are gone: the choice just made is about what is there
		const rest = selectedOutputs.value.map((o) => o.id).filter((other) => other !== id);
		saved.value = on ? [...rest, id] : rest;
	}

	function toggleAll(on: boolean) {
		saved.value = on ? outputs.value.map((o) => o.id) : [];
	}

	// Everything is active until somebody chooses: a new output joins as long as all others are active
	watch(() => outputs.value.map((o) => o.id), (ids, before = []) => {
		if (!ids.length) return;
		const known = before.filter((id) => ids.includes(id));
		const all = known.length ? known.every((id) => selected.value.has(id)) : !ids.some((id) => selected.value.has(id));
		if (all) saved.value = [...new Set([...saved.value, ...ids])];
	}, { immediate: true });

	/** The value all active outputs share, else undefined */
	function shared<T>(value: (output: RemoteOutput) => T): T | undefined {
		const values = new Set(selectedOutputs.value.map(value));
		return values.size === 1 ? [...values][0] : undefined;
	}

	// ---------- commands ----------

	/** Commands every window runs for itself */
	function sendEach(command: RemoteCommand, value?: string | number | boolean, list = selectedOutputs.value) {
		sendControlCommand(command, { target: list.map((o) => o.id), value });
	}

	/** Scrolls exactly these outputs, the ones on the same page together */
	function sendScroll(command: RemoteCommand, value?: string | number | boolean, list = selectedOutputs.value) {
		const ids = list.map((o) => o.id);
		for (const group of scrollGroups(sessions.value.map(toScrollWindow), ids)) {
			sendControlCommand(command, { target: group.members.filter((id) => ids.includes(id)), value, scroll: group });
			// Main windows that only scroll along
			sendControlCommand("joinScroll", { target: group.members.filter((id) => !ids.includes(id)), scroll: group });
		}
	}

	const playing = useAssumed(() => selectedOutputs.value.some((o) => o.playing));
	/** Forwards, unless every active output runs backwards */
	const direction = useAssumed(() => noSelection.value || selectedOutputs.value.some((o) => o.direction));
	/** null = they differ */
	const speed = useAssumed(() => shared((o) => o.speed) ?? null);

	/** Explicit values: "toggle" would do the opposite on outputs in another state */
	function togglePlay() {
		if (noSelection.value) return;
		const next = !playing.value.value;
		playing.assume(next);
		sendScroll(next ? "play" : "stop");
	}

	function toggleDirection() {
		if (noSelection.value) return;
		const next = !direction.value.value;
		direction.assume(next);
		sendScroll("setDirection", next);
	}

	const sendSpeed = useThrottleFn((value: number) => sendScroll("setSpeed", value), 80, true);

	function setSpeed(value: number) {
		if (noSelection.value) return;
		const next = Math.round(clampSpeed(value));
		speed.assume(next);
		sendSpeed(next);
	}

	/** Speed to start from when it is changed */
	const baseSpeed = computed(() => speed.value.value ?? selectedOutputs.value[0]?.speed ?? 0);

	/** Pages of the first active output; all of them move by one */
	const firstOutput = computed(() => selectedOutputs.value.find((o) => o.pages.length));
	const pageId = useAssumed(() => firstOutput.value?.pageId ?? null);
	const pageNav = computed(() => {
		const pages = firstOutput.value?.pages ?? [];
		const index = pages.findIndex((p) => p.id === pageId.value.value);
		return { index, count: pages.length, current: pages[index] ?? null, previous: pages[index - 1] ?? null, next: index < 0 ? null : pages[index + 1] ?? null };
	});

	watch(() => saved.value.join(), () => {
		playing.reset();
		direction.reset();
		speed.reset();
		pageId.reset();
	});

	/** Without the projectors that follow an active main window: they come along by themselves */
	function withoutFollowers(list: RemoteOutput[]) {
		return list.filter((o) => !(o.isProjector && o.pageValue === FOLLOW && list.some((m) => m.id === o.mainId)));
	}

	function stepPage(delta: 1 | -1) {
		const page = delta > 0 ? pageNav.value.next : pageNav.value.previous;
		if (page) pageId.assume(page.id);
		sendEach(delta > 0 ? "nextPage" : "prevPage", undefined, withoutFollowers(selectedOutputs.value));
	}

	/** Bookmarks of every active output with the outputs that know them */
	const bookmarks = computed(() => {
		const result = new Map<string, { id: string, name: string, page: string, pageId: string, outputs: RemoteOutput[] }>();
		for (const output of selectedOutputs.value) {
			for (const { id, name, pageId } of output.bookmarks) {
				const known = result.get(id);
				if (known) known.outputs.push(output);
				else result.set(id, { id, name, pageId, page: output.pages.find((p) => p.id === pageId)?.name ?? "", outputs: [output] });
			}
		}
		return [...result.values()];
	});

	function gotoBookmark(bookmark: typeof bookmarks.value[number]) {
		const here = bookmark.outputs.filter((o) => o.pageId === bookmark.pageId);
		const elsewhere = bookmark.outputs.filter((o) => o.pageId !== bookmark.pageId);
		if (here.length) sendScroll("gotoBookmark", bookmark.id, here);
		if (!elsewhere.length) return;
		// These change the page first, together with the ones that follow them
		sendScroll("joinScroll", undefined, elsewhere);
		sendEach("gotoBookmark", bookmark.id, withoutFollowers(elsewhere));
	}

	// ---------- look ----------

	/** Only for the active outputs, the project stays as it is; null = as in the project again */
	function setStyle(style: OwnStyle | null) {
		sendControlStyle(selectedOutputs.value.map((o) => o.id), style);
	}

	const MIRROR_STYLE = { setMirrorX: "mirroredX", setMirrorY: "mirroredY", setRotation: "rotation" } as const;

	function setMirroring(command: keyof typeof MIRROR_STYLE, value: boolean | number) {
		sendEach(command, value, selectedOutputs.value.filter((o) => o.isProjector));
		sendControlStyle(selectedOutputs.value.filter((o) => !o.isProjector).map((o) => o.id), { [MIRROR_STYLE[command]]: value });
	}

	function inheritMirroring(value: boolean) {
		sendEach("inheritMirror", value, selectedOutputs.value.filter((o) => o.isProjector));
	}

	// ---------- pages, projects ----------

	function switchPage(output: RemoteOutput, pageId: string) {
		sendControlPage(output.id, output.projectId, pageId === FOLLOW ? null : pageId);
	}

	function switchProject(output: RemoteOutput, projectId: string) {
		if (projectId && projectId !== output.projectId) sendSwitchProject(output.id, projectId);
	}

	function setFollow(output: RemoteOutput, on: boolean) {
		sendEach("setFollow", on, [output]);
	}

	function formatSpeed(value: number | null) {
		return value === null || value === undefined ? "–" : n(Math.round(value * 10) / 10);
	}

	return {
		outputs,
		selected,
		selectedOutputs,
		allSelected,
		noSelection,
		toggle,
		toggleAll,
		shared,
		playing: playing.value,
		direction: direction.value,
		speed: speed.value,
		baseSpeed,
		formatSpeed,
		pageNav,
		bookmarks,
		sendScroll,
		togglePlay,
		toggleDirection,
		setSpeed,
		stepPage,
		gotoBookmark,
		setStyle,
		setMirroring,
		inheritMirroring,
		switchPage,
		switchProject,
		setFollow
	};
});
