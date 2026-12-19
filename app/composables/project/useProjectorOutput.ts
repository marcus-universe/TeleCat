import type { ProjectLook } from "@/composables/project/projectLook";
import type { ProjectorAssignment, RemoteCommand } from "@/composables/project/remoteProtocol";
import { changeMirroring } from "@/composables/project/mirroring";
import { cleanStyle } from "@/composables/project/ownStyle";
import { MIRROR_COMMANDS } from "@/composables/project/remoteProtocol";
import { useLiveStatus } from "@/composables/project/useLiveStatus";
import { useProjectSession } from "@/composables/project/useProjectSession";
import { useScrollCommand } from "@/composables/project/useScrollCommand";
import { normalizeRotation } from "@/composables/useRotation";
import { useTelecatServer } from "@/composables/useTelecatServer";
import { useNetworkStore } from "@/stores/network";
import { useStore } from "@/stores/store";

const STORAGE_KEY = "telecat-projector-assignment";
const GROUP_KEY = "telecat-projector-scroll-group";

/**
 * A window that only shows the prompter: a browser as projector (pages/screen.vue)
 * or a window on a monitor of the desktop app (pages/projector.vue). It is a
 * session of its own on the server, keeps its assignment itself and runs the
 * commands of remotes, whatever the main window is doing.
 */
export function useProjectorOutput(options: {
	/** Page of the main window if the server is not to be asked for it */
	mainPage?: () => string | null | undefined
	/** Whose look counts when the assignment brings none */
	look?: () => ProjectLook
	/** A remote changed something */
	onChange?: (patch: Partial<ProjectorAssignment>) => void
} = {}) {
	const network = useNetworkStore();
	const store = useStore();
	const session = useProjectSession();
	const { joinSession, updateSessionPage, leaveProjectorSession, onWsMessage } = useTelecatServer();

	// ---------- assignment ----------

	/** Settings with the same type as the own ones, so nothing else gets into the styles */
	function lookValues(look: Record<string, unknown>) {
		const known = store.exportSettings() as Record<string, unknown>;
		return Object.fromEntries(Object.entries(look).filter(([key, value]) => key in known && typeof value === typeof known[key]));
	}

	/** Only known fields with valid values (the assignment comes from the network) */
	function clean(value: Partial<ProjectorAssignment>): Partial<ProjectorAssignment> {
		const result: Partial<ProjectorAssignment> = {};
		for (const key of ["controller", "projectId", "pageId"] as const) {
			if (value[key] === null || typeof value[key] === "string") result[key] = value[key] || null;
		}
		for (const key of ["inheritMirror", "mirrorX", "mirrorY"] as const) {
			if (typeof value[key] === "boolean") result[key] = value[key];
		}
		if (value.rotation !== undefined) result.rotation = normalizeRotation(value.rotation);
		if (value.look !== undefined) result.look = value.look && typeof value.look === "object" ? lookValues(value.look) : null;
		if (value.style !== undefined) result.style = cleanStyle(value.style);
		return result;
	}

	function stored(): Partial<ProjectorAssignment> {
		try {
			return clean(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<ProjectorAssignment>);
		} catch {
			return {};
		}
	}

	const assignment = reactive<ProjectorAssignment>({
		controller: null,
		projectId: null,
		pageId: null,
		inheritMirror: true,
		mirrorX: false,
		mirrorY: false,
		rotation: 0,
		look: null,
		style: null,
		...stored()
	});

	watch(assignment, (value) => sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value)), { deep: true });

	/** The window this projector follows, while it has a project open */
	const controller = computed(() => {
		if (!assignment.controller) return null;
		return network.networkSessions.find((s) => s.instanceId === assignment.controller && s.role !== "control" && s.projectId) ?? null;
	});
	const mainPage = options.mainPage ?? (() => controller.value?.pageId);

	if (!options.mainPage) {
		watch(() => controller.value?.projectId, (projectId) => {
			if (projectId && projectId !== assignment.projectId) Object.assign(assignment, { projectId, pageId: null });
		});
	}

	// After a reload it goes on where it was, not where the others are
	watch(() => session.state.group, (group) => {
		if (!session.state.projectId) return;
		if (group) sessionStorage.setItem(GROUP_KEY, group);
		else sessionStorage.removeItem(GROUP_KEY);
	});

	/** Changes from a remote; the owner of the projector hears about them */
	function change(patch: Partial<ProjectorAssignment>) {
		Object.assign(assignment, patch);
		options.onChange?.(patch);
	}

	// ---------- showing it ----------

	const started = ref(false);
	let showing: Promise<void> = Promise.resolve();

	function look(): ProjectLook {
		return assignment.look ? "device" : options.look?.() ?? "project";
	}

	async function show() {
		const { projectId } = assignment;
		const { state } = session;
		if (!projectId) {
			if (state.projectId) {
				session.closeProject();
				joinSession("projector");
			}
			return;
		}
		if (state.projectId !== projectId || state.serverUrl !== network.serverUrl) {
			joinSession("projector", projectId);
			const opened = await session.openProject(projectId, {
				serverUrl: network.serverUrl,
				pageId: assignment.pageId ?? mainPage(),
				role: "projector",
				look: look(),
				ownStyle: assignment.style,
				group: sessionStorage.getItem(GROUP_KEY)
			});
			if (!opened) return;
		}
		// A page the document does not have yet shows up in state.pages later, which runs this again
		const wanted = [assignment.pageId, mainPage()].find((id) => id && state.pages.some((p) => p.id === id));
		if (wanted && wanted !== state.pageId) session.setPage(wanted);
		updateSessionPage(state.pageId);
	}

	watch(
		() => [started.value, network.serverUrl, assignment.projectId, assignment.pageId, mainPage(), session.state.pages] as const,
		() => {
			// One at a time: opening a project is async
			if (started.value) showing = showing.then(show).catch((e) => console.error("Projector:", e));
		}
	);

	watch(() => [assignment.look, look(), session.state.synced] as const, () => {
		if (session.state.synced) session.setLook(look(), assignment.look ? { ...assignment.look } : null);
	});

	watch(() => assignment.style, (style) => session.setOwnStyle(style ?? null));

	useLiveStatus(() => {
		const { style: _, ...projector } = assignment;
		return { preview: true, projector };
	}, true);

	// ---------- commands ----------

	const scrollCommand = useScrollCommand({
		openPage: (pageId) => change({ pageId }),
		// The look of the main window includes the speed
		setSpeed: (speed) => {
			if (!assignment.look) return false;
			assignment.look = { ...assignment.look, speed };
			return true;
		}
	});

	function command(name: RemoteCommand, value: unknown, scroll: unknown) {
		if (MIRROR_COMMANDS.includes(name)) {
			const { inheritMirror, mirrorX, mirrorY, rotation } = assignment;
			const changed = changeMirroring({ inheritMirror, mirrorX, mirrorY, rotation }, store.settings, name, value);
			if (changed) change(changed);
			return;
		}
		const { pageId, pages } = session.state;
		if (!pageId) return;
		if (name === "nextPage" || name === "prevPage") {
			const next = pages[pages.findIndex((p) => p.id === pageId) + (name === "nextPage" ? 1 : -1)];
			if (next) change({ pageId: next.id });
			return;
		}
		scrollCommand(name, value, scroll);
	}

	onWsMessage("control:command", (data) => {
		if (data.projectId && data.projectId !== session.state.projectId) return;
		command(data.command as RemoteCommand, data.value, data.scroll);
	});

	onWsMessage("control:page", (data) => {
		if (data.pageId === null || session.state.pages.some((p) => p.id === data.pageId)) change({ pageId: data.pageId as string | null });
	});

	onWsMessage("control:style", (data) => {
		const style = cleanStyle(data.payload);
		change({ style: style && { ...assignment.style, ...style } });
	});

	onWsMessage("control:projector", (data) => {
		if (data.assignment && typeof data.assignment === "object") change(clean(data.assignment as Partial<ProjectorAssignment>));
	});

	// A remote picks the project: the projector is on its own then
	onWsMessage("control:switchProject", (data) => {
		if (typeof data.projectId === "string") Object.assign(assignment, { controller: null, projectId: data.projectId, pageId: null, look: null });
	});

	onUnmounted(() => {
		started.value = false;
		if (session.state.role === "projector") session.closeProject();
		leaveProjectorSession();
	});

	function start() {
		joinSession("projector", assignment.projectId ?? undefined);
		started.value = true;
	}

	return { assignment, start };
}
