import type { UnlistenFn } from "@tauri-apps/api/event";
import type { Rotation } from "@/composables/useRotation";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { availableMonitors, currentMonitor, getCurrentWindow, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/window";
import { useProjectSession } from "@/composables/project/useProjectSession";
import { useStore } from "@/stores/store";
import { randomUUID } from "~/utils/uuid";

/**
 * Projectors: borderless fullscreen windows on other monitors (like the OBS
 * projector). Each one is its own TeleCat client: it opens the project itself,
 * shows the page chosen for it (or the page of the main window) and scrolls in
 * sync with every other window showing that page.
 *
 * The main window tells the projectors which project/page to show via the
 * Tauri event "projector:state"; a projector asks for it with "projector:ready".
 */

const CONFIG_KEY = "telecat-projectors";
const LEGACY_CONFIG_KEY = "telecat-projector-config";

export interface ProjectorConfig {
	id: string
	monitorName: string | null
	/** null = same page as the main window */
	pageId: string | null
	/** true = use mirroring and rotation from the project settings */
	inheritMirror: boolean
	mirrorX: boolean
	mirrorY: boolean
	rotation: Rotation
}

export interface ProjectorBroadcast {
	projectId: string | null
	serverUrl: string
	mainPageId: string | null
	mirroredX: boolean
	mirroredY: boolean
	projectors: ProjectorConfig[]
}

export interface ProjectorMonitor {
	name: string
	label: string
	isCurrent: boolean
}

function newProjector(partial: Partial<ProjectorConfig> = {}): ProjectorConfig {
	return {
		id: randomUUID().slice(0, 6),
		monitorName: null,
		pageId: null,
		inheritMirror: true,
		mirrorX: false,
		mirrorY: false,
		rotation: 0,
		...partial
	};
}

function loadConfigs(): ProjectorConfig[] {
	if (!import.meta.client) return [];
	try {
		const stored = localStorage.getItem(CONFIG_KEY);
		if (stored) return (JSON.parse(stored) as ProjectorConfig[]).map((p) => newProjector(p));
		const legacy = localStorage.getItem(LEGACY_CONFIG_KEY);
		return [newProjector(legacy ? JSON.parse(legacy) as Partial<ProjectorConfig> : {})];
	} catch {
		return [newProjector()];
	}
}

const projectors = reactive<ProjectorConfig[]>(loadConfigs());
const openIds = ref<string[]>([]);
let openStateInitialized = false;

watch(projectors, (value) => {
	if (import.meta.client) localStorage.setItem(CONFIG_KEY, JSON.stringify(value));
}, { deep: true });

export function projectorLabel(id: string) {
	return `projector-${id}`;
}

/** Projectors are separate OS windows: desktop app only, not Android/iOS */
export function projectorSupported() {
	return import.meta.client && isTauri() && !isMobileApp();
}

async function getWindow(id: string) {
	try {
		return await WebviewWindow.getByLabel(projectorLabel(id));
	} catch {
		return null;
	}
}

function monitorKey(m: { name: string | null, position: { x: number, y: number } }) {
	return m.name ?? `${m.position.x},${m.position.y}`;
}

async function placeOnMonitor(win: WebviewWindow, monitorName: string | null) {
	const monitors = await availableMonitors();
	const current = await currentMonitor();
	const target = monitors.find((m) => monitorKey(m) === monitorName)
		?? monitors.find((m) => !current || monitorKey(m) !== monitorKey(current))
		?? monitors[0];
	if (!target) return;

	// Leave fullscreen first, otherwise Windows keeps it on the old monitor
	await win.setFullscreen(false);
	await win.setPosition(new PhysicalPosition(target.position.x, target.position.y));
	await win.setSize(new PhysicalSize(target.size.width, target.size.height));
	await win.setFullscreen(true);
}

function markClosed(id: string) {
	openIds.value = openIds.value.filter((openId) => openId !== id);
}

export function useProjector() {
	const projectorOpen = computed(() => openIds.value.length > 0);

	async function initOpenState() {
		if (!projectorSupported() || openStateInitialized) return;
		openStateInitialized = true;
		const states = await Promise.all(projectors.map(async (p) => ((await getWindow(p.id)) ? p.id : null)));
		openIds.value = states.filter((id): id is string => !!id);
		await listen<{ id: string }>("projector:closed", (event) => markClosed(event.payload.id));
	}

	async function listMonitors(): Promise<ProjectorMonitor[]> {
		if (!projectorSupported()) return [];
		const [monitors, current] = await Promise.all([availableMonitors(), currentMonitor()]);
		return monitors.map((m, i) => {
			const name = monitorKey(m);
			const isCurrent = !!current && monitorKey(current) === name;
			return {
				name,
				isCurrent,
				label: `${i + 1}: ${(m.name ?? "Monitor").replace(/^\\\\\.\\/, "")} (${m.size.width}×${m.size.height})`
			};
		});
	}

	function isOpen(id: string) {
		return openIds.value.includes(id);
	}

	async function openProjector(config: ProjectorConfig) {
		if (!projectorSupported()) return;
		const existing = await getWindow(config.id);
		if (existing) {
			await placeOnMonitor(existing, config.monitorName);
			if (!isOpen(config.id)) openIds.value = [...openIds.value, config.id];
			return;
		}

		const win = new WebviewWindow(projectorLabel(config.id), {
			url: `projector?id=${encodeURIComponent(config.id)}`,
			title: "TeleCat Projector",
			decorations: false,
			resizable: true,
			visible: false,
			focus: false,
			skipTaskbar: false
		});

		await new Promise<void>((resolve, reject) => {
			win.once("tauri://created", () => resolve());
			win.once("tauri://error", (e) => reject(e.payload));
		});

		win.once("tauri://destroyed", () => markClosed(config.id));

		await placeOnMonitor(win, config.monitorName);
		await win.show();
		openIds.value = [...openIds.value.filter((id) => id !== config.id), config.id];
		// Keep keyboard shortcuts working in the main window
		await getCurrentWindow().setFocus().catch(() => {});
	}

	async function closeProjector(id: string) {
		const win = await getWindow(id);
		if (win) await win.destroy();
		markClosed(id);
	}

	async function closeAll() {
		await Promise.all([...openIds.value].map((id) => closeProjector(id)));
	}

	async function openAll() {
		if (projectors.length === 0) projectors.push(newProjector());
		for (const p of projectors) await openProjector(p);
	}

	async function toggleAll() {
		if (projectorOpen.value) await closeAll();
		else await openAll();
	}

	function addProjector() {
		const p = newProjector();
		projectors.push(p);
		return p;
	}

	async function removeProjector(id: string) {
		await closeProjector(id);
		const index = projectors.findIndex((p) => p.id === id);
		if (index >= 0) projectors.splice(index, 1);
	}

	return {
		projectors,
		openIds,
		projectorOpen,
		isOpen,
		initOpenState,
		listMonitors,
		openProjector,
		closeProjector,
		closeAll,
		toggleAll,
		addProjector,
		removeProjector
	};
}

/**
 * Main window side: tells all projectors which project and page to show.
 * Use inside the project page.
 */
export function useProjectorHost() {
	if (!projectorSupported()) return;

	const store = useStore();
	const session = useProjectSession();
	const { initOpenState } = useProjector();
	const unlisteners: UnlistenFn[] = [];

	function broadcast() {
		const payload: ProjectorBroadcast = {
			projectId: session.state.projectId,
			serverUrl: session.state.serverUrl,
			mainPageId: session.state.pageId,
			mirroredX: store.settings.mirroredX,
			mirroredY: store.settings.mirroredY,
			projectors: JSON.parse(JSON.stringify(projectors)) as ProjectorConfig[]
		};
		emit("projector:state", payload).catch(() => {});
	}

	onMounted(async () => {
		await initOpenState();
		unlisteners.push(await listen("projector:ready", () => broadcast()));
		broadcast();
	});

	watch(
		() => [session.state.projectId, session.state.serverUrl, session.state.pageId, store.settings.mirroredX, store.settings.mirroredY] as const,
		() => broadcast()
	);
	watch(projectors, () => broadcast(), { deep: true });

	onUnmounted(() => {
		unlisteners.forEach((fn) => fn());
	});
}
