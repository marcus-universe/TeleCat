import type { UnlistenFn } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { availableMonitors, currentMonitor, getCurrentWindow, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/window";
import { useStore } from "@/stores/store";

/**
 * Projector (similar to the OBS scene projector):
 * a second borderless fullscreen window on another monitor that shows exactly
 * what the teleprompter in the main window shows — same text, styling, scroll
 * position — plus its own mirror settings for teleprompter glass.
 *
 * The main window sends two Tauri events:
 *  - "projector:content": text + styling (on change)
 *  - "projector:view": scroll position, layout and mirroring (every scroll frame)
 * The projector window answers with "projector:ready" once it can receive.
 */

export const PROJECTOR_LABEL = "projector";
const CONFIG_KEY = "telecat-projector-config";

export interface ProjectorConfig {
	monitorName: string | null
	/** true = use mirroredX/Y from the teleprompter settings */
	inheritMirror: boolean
	mirrorX: boolean
	mirrorY: boolean
}

export interface ProjectorView {
	scrollY: number
	contentTop: number
	contentLeft: number
	contentWidth: number
	viewportWidth: number
	viewportHeight: number
	mirrorX: boolean
	mirrorY: boolean
}

export interface ProjectorContent {
	settings: Record<string, unknown>
	textContent: string
}

export interface ProjectorMonitor {
	name: string
	label: string
	isCurrent: boolean
}

function loadConfig(): ProjectorConfig {
	const defaults: ProjectorConfig = { monitorName: null, inheritMirror: true, mirrorX: false, mirrorY: false };
	if (!import.meta.client) return defaults;
	try {
		return { ...defaults, ...JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "{}") };
	} catch {
		return defaults;
	}
}

const config = reactive<ProjectorConfig>(loadConfig());
const projectorOpen = ref(false);
let openStateInitialized = false;

watch(config, (value) => {
	if (import.meta.client) localStorage.setItem(CONFIG_KEY, JSON.stringify(value));
}, { deep: true });

export function projectorSupported() {
	return import.meta.client && isTauri();
}

async function getProjectorWindow() {
	try {
		return await WebviewWindow.getByLabel(PROJECTOR_LABEL);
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

export function useProjector() {
	async function initOpenState() {
		if (!projectorSupported() || openStateInitialized) return;
		openStateInitialized = true;
		projectorOpen.value = !!(await getProjectorWindow());
		await listen("projector:closed", () => {
			projectorOpen.value = false;
		});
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

	async function openProjector() {
		if (!projectorSupported()) return;
		const existing = await getProjectorWindow();
		if (existing) {
			await placeOnMonitor(existing, config.monitorName);
			projectorOpen.value = true;
			return;
		}

		const win = new WebviewWindow(PROJECTOR_LABEL, {
			url: "projector",
			title: "TeleCat Projektor",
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

		win.once("tauri://destroyed", () => {
			projectorOpen.value = false;
		});

		await placeOnMonitor(win, config.monitorName);
		await win.show();
		projectorOpen.value = true;
		// Keep keyboard shortcuts working in the main window
		await getCurrentWindow().setFocus().catch(() => {});
	}

	async function closeProjector() {
		const win = await getProjectorWindow();
		if (win) await win.destroy();
		projectorOpen.value = false;
	}

	return {
		config,
		projectorOpen,
		initOpenState,
		listMonitors,
		openProjector,
		closeProjector
	};
}

/**
 * Main window side: streams teleprompter state to the projector window.
 * Use inside the project page.
 */
export function useProjectorSync() {
	if (!projectorSupported()) return;

	const store = useStore();
	const { projectorOpen, initOpenState } = useProjector();
	const unlisteners: UnlistenFn[] = [];
	let rafId: number | null = null;
	let contentTimer: ReturnType<typeof setTimeout> | null = null;
	let resizeObserver: ResizeObserver | null = null;

	function buildView(): ProjectorView | null {
		const el = document.querySelector(".markdown-editor .tiptap") as HTMLElement | null;
		if (!el) return null;
		const rect = el.getBoundingClientRect();
		const parentWidth = el.parentElement?.getBoundingClientRect().width ?? rect.width;
		return {
			scrollY: window.scrollY,
			contentTop: rect.top + window.scrollY,
			contentLeft: rect.left + window.scrollX,
			contentWidth: parentWidth,
			viewportWidth: document.documentElement.clientWidth,
			viewportHeight: window.innerHeight,
			mirrorX: config.inheritMirror ? store.settings.mirroredX : config.mirrorX,
			mirrorY: config.inheritMirror ? store.settings.mirroredY : config.mirrorY
		};
	}

	function sendView() {
		if (!projectorOpen.value) return;
		if (rafId !== null) return;
		rafId = requestAnimationFrame(() => {
			rafId = null;
			const view = buildView();
			if (view) emit("projector:view", view).catch(() => {});
		});
	}

	function sendContent() {
		if (!projectorOpen.value) return;
		const payload: ProjectorContent = {
			settings: { ...store.exportSettings() },
			textContent: store.textContent
		};
		emit("projector:content", payload).catch(() => {});
	}

	function scheduleContent() {
		if (contentTimer) clearTimeout(contentTimer);
		contentTimer = setTimeout(() => {
			sendContent();
			// Text/styling changes can move the layout
			nextTick(sendView);
		}, 50);
	}

	function sendAll() {
		sendContent();
		nextTick(sendView);
	}

	onMounted(async () => {
		await initOpenState();
		window.addEventListener("scroll", sendView, { passive: true });
		window.addEventListener("resize", sendView);
		resizeObserver = new ResizeObserver(() => sendView());
		resizeObserver.observe(document.documentElement);
		unlisteners.push(await listen("projector:ready", () => sendAll()));
		if (projectorOpen.value) sendAll();
	});

	watch(() => store.textContent, scheduleContent);
	watch(() => store.settings, scheduleContent, { deep: true });
	watch(() => store.previewState, () => nextTick(sendView));
	watch(config, () => sendView(), { deep: true });
	watch(projectorOpen, (open) => {
		if (open) sendAll();
	});

	onUnmounted(() => {
		window.removeEventListener("scroll", sendView);
		window.removeEventListener("resize", sendView);
		resizeObserver?.disconnect();
		if (rafId !== null) cancelAnimationFrame(rafId);
		if (contentTimer) clearTimeout(contentTimer);
		unlisteners.forEach((fn) => fn());
	});
}
