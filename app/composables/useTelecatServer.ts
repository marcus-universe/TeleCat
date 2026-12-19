import type { OwnStyle } from "@/composables/project/ownStyle";
import type { ProjectorAssignment, RemoteCommand, RemoteTarget, SessionStatus } from "@/composables/project/remoteProtocol";
import type { ScrollTarget } from "@/composables/project/scrollGroups";
import type { NetworkSession, ProjectSummary } from "@/stores/network";
import { AuthRequiredError, getServerToken, resolveServerUrl, toWsUrl } from "@/composables/project/serverTarget";
import { useNetworkStore } from "@/stores/network";
import { useStore } from "@/stores/store";

type WsHandler = (data: Record<string, unknown>) => void;
type SessionRole = "host" | "client" | "projector" | "control";

/**
 * REST + session/remote-control channel (`/ws`) of the selected sync server.
 * Document content is synced separately per project (see useProjectSession).
 */

let ws: WebSocket | null = null;
let wsUrlInUse = "";
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wantConnected = false;
let wsSessionReady = false;
/** When the server last sent anything */
let lastMessageAt = 0;
let watchesVisibility = false;
let lastJoin: { role?: SessionRole, projectId?: string, pageId?: string | null } = {};
const WS_QUEUE_MAX = 50;
/** Queued remote commands expire: they are only meaningful right away (covers connecting and joining) */
const WS_COMMAND_TTL = 3000;
const wsQueue: { message: Record<string, unknown>, at: number }[] = [];
/** Last reported status; sent again after every (re)join, since the server keeps it per connection */
let lastStatus: SessionStatus | null = null;
const wsHandlers = new Map<string, WsHandler[]>();

function currentBase(): string | null {
	const network = useNetworkStore();
	return resolveServerUrl(network.serverUrl);
}

/** Limit for small requests, so an unreachable server does not block the UI until the OS gives up */
export const METADATA_TIMEOUT = 8000;

export interface ApiOptions {
	method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"
	/** JSON text */
	body?: string
	/** Not for project content, which can take long on a slow network */
	timeoutMs?: number
}

export async function apiFetch<T>(path: string, options: ApiOptions = {}, baseOverride?: string | null): Promise<T> {
	const base = baseOverride ?? currentBase();
	if (!base) throw new Error("No sync server available");
	const { method, body, timeoutMs } = options;
	// Without a body there is no extra header, which saves cross-origin GETs the CORS preflight
	const headers: Record<string, string> = body === undefined ? {} : { "Content-Type": "application/json" };
	const token = getServerToken(base);
	if (token) headers.Authorization = `Bearer ${token}`;
	const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
	const res = await fetch(`${base}${path}`, { method, body, headers, signal });
	if (res.status === 401) throw new AuthRequiredError(base);
	if (!res.ok) {
		const err = await res.json().catch(() => ({ error: res.statusText }));
		throw new Error((err as { error?: string }).error ?? res.statusText);
	}
	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}

function dispatchWs(type: string, data: Record<string, unknown>) {
	for (const handler of wsHandlers.get(type) ?? []) handler(data);
}

function flushWsQueue() {
	if (!ws || ws.readyState !== WebSocket.OPEN || !wsSessionReady) return;
	const oldestCommand = Date.now() - WS_COMMAND_TTL;
	for (const { message, at } of wsQueue.splice(0)) {
		if (at < oldestCommand && String(message.type).startsWith("control:")) continue;
		ws.send(JSON.stringify(message));
	}
}

function sendSessionJoin() {
	const network = useNetworkStore();
	wsSessionReady = false;
	ws?.send(JSON.stringify({
		type: "session:join",
		instanceId: network.instanceId,
		instanceName: network.instanceName,
		projectId: lastJoin.projectId,
		pageId: lastJoin.pageId ?? undefined,
		role: lastJoin.role ?? "control",
		userAgent: navigator.userAgent
	}));
}

function buildWsUrl(): string | null {
	const base = currentBase();
	if (!base) return null;
	const url = new URL(toWsUrl(base, "/ws"));
	const token = getServerToken(base);
	if (token) url.searchParams.set("token", token);
	return url.toString();
}

function openSocket() {
	const network = useNetworkStore();
	const url = buildWsUrl();
	if (!url) return;
	if (reconnectTimer) {
		clearTimeout(reconnectTimer);
		reconnectTimer = null;
	}
	if (ws && wsUrlInUse === url && ws.readyState <= WebSocket.OPEN) {
		if (ws.readyState === WebSocket.OPEN) sendSessionJoin();
		return;
	}
	if (ws) {
		const old = ws;
		ws = null;
		old.onclose = null;
		old.close();
	}

	wsSessionReady = false;
	wsUrlInUse = url;
	const socket = new WebSocket(url);
	ws = socket;

	socket.onopen = () => {
		network.setConnected(true);
		sendSessionJoin();
	};

	socket.onmessage = (event) => {
		lastMessageAt = Date.now();
		try {
			const data = JSON.parse(event.data as string) as Record<string, unknown>;
			if (typeof data.type !== "string") return;
			if (data.type === "session:joined") {
				wsSessionReady = true;
				if (Array.isArray(data.clients)) network.setConnectedClients(data.clients as NetworkSession[]);
				if (lastStatus && lastJoin.role !== "control") socket.send(JSON.stringify({ type: "session:status", status: lastStatus }));
				flushWsQueue();
			}
			if (data.type === "clients:list" && Array.isArray(data.clients)) {
				network.setConnectedClients(data.clients as NetworkSession[]);
			}
			if (data.type === "network:update" && Array.isArray(data.sessions)) {
				network.setNetworkSessions(data.sessions as NetworkSession[]);
			}
			dispatchWs(data.type, data);
		} catch {}
	};

	socket.onclose = () => {
		if (ws !== socket) return;
		network.setConnected(false);
		ws = null;
		wsSessionReady = false;
		if (wantConnected) {
			reconnectTimer = setTimeout(openSocket, 3000);
		}
	};

	socket.onerror = () => {
		if (ws === socket) network.setConnected(false);
	};
}

/** A phone that was locked can keep a dead connection that still looks open: ask, and reconnect without an answer */
function checkConnection() {
	if (document.hidden || !wantConnected || ws?.readyState !== WebSocket.OPEN) return;
	const socket = ws;
	const askedAt = Date.now();
	socket.send(JSON.stringify({ type: "clients:list" }));
	setTimeout(() => {
		if (ws !== socket || lastMessageAt >= askedAt) return;
		socket.onclose = null;
		socket.close();
		ws = null;
		useNetworkStore().setConnected(false);
		openSocket();
	}, 2000);
}

/** Connects (or re-joins) the session channel */
function joinSession(role: SessionRole, projectId?: string, pageId?: string | null) {
	lastJoin = { role, projectId, pageId };
	wantConnected = true;
	if (!watchesVisibility) {
		watchesVisibility = true;
		document.addEventListener("visibilitychange", checkConnection);
	}
	openSocket();
}

function disconnectWebSocket() {
	wantConnected = false;
	if (reconnectTimer) {
		clearTimeout(reconnectTimer);
		reconnectTimer = null;
	}
	const network = useNetworkStore();
	if (ws?.readyState === WebSocket.OPEN) {
		ws.send(JSON.stringify({ type: "session:leave", instanceId: network.instanceId }));
	}
	if (ws) {
		ws.onclose = null;
		ws.close();
	}
	ws = null;
	wsSessionReady = false;
	wsQueue.length = 0;
	network.setConnected(false);
}

function sendWs(message: Record<string, unknown>) {
	if (ws?.readyState === WebSocket.OPEN && wsSessionReady) {
		ws.send(JSON.stringify(message));
		return;
	}
	if (wsQueue.length >= WS_QUEUE_MAX) wsQueue.shift();
	wsQueue.push({ message, at: Date.now() });
}

export function useTelecatServer() {
	const network = useNetworkStore();

	function initServerUrl() {
		const config = useRuntimeConfig();
		network.loadServerUrlFromStorage(config.public.apiBase as string);
	}

	async function fetchProjects(base?: string | null) {
		const requested = base ?? currentBase();
		const projects = await apiFetch<ProjectSummary[]>("/api/projects", { timeoutMs: METADATA_TIMEOUT }, requested);
		// Ignore a late answer of the previously selected server
		if (base === undefined && requested === currentBase()) network.setProjects(projects);
		return projects;
	}

	async function fetchNetworkSessions() {
		const requested = currentBase();
		const sessions = await apiFetch<NetworkSession[]>("/api/network/sessions", { timeoutMs: METADATA_TIMEOUT }, requested);
		if (requested === currentBase()) network.setNetworkSessions(sessions);
		return sessions;
	}

	async function kickSession(instanceId: string) {
		await apiFetch(`/api/network/sessions/${encodeURIComponent(instanceId)}`, { method: "DELETE" });
		await Promise.all([fetchNetworkSessions(), fetchProjects()]);
	}

	/** Creates a project; `state` is the initial Yjs document (base64 update) */
	async function createProject(name: string, state?: string, options: { id?: string, base?: string | null } = {}) {
		return apiFetch<ProjectSummary>("/api/projects", {
			method: "POST",
			body: JSON.stringify({ id: options.id, name, state })
		}, options.base);
	}

	async function getProjectState(id: string, base?: string | null) {
		return apiFetch<{ project: ProjectSummary, state: string }>(`/api/projects/${encodeURIComponent(id)}/state`, {}, base);
	}

	async function deleteProject(id: string) {
		await apiFetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
		network.setProjects(network.projects.filter((p) => p.id !== id));
	}

	async function renameProject(id: string, name: string) {
		await apiFetch(`/api/projects/${encodeURIComponent(id)}`, {
			method: "PATCH",
			body: JSON.stringify({ name })
		});
		network.setProjects(network.projects.map((p) => p.id === id ? { ...p, name } : p));
	}

	/** Reports the page shown by this instance (visible in session lists / control page) */
	function updateSessionPage(pageId: string | null) {
		if (lastJoin.pageId === pageId) return;
		lastJoin = { ...lastJoin, pageId };
		if (!ws) return;
		sendWs({
			type: "session:update",
			instanceId: network.instanceId,
			instanceName: network.instanceName,
			projectId: lastJoin.projectId,
			role: lastJoin.role,
			pageId
		});
	}

	/**
	 * Leaves the session of a project page. With page transitions the next page is
	 * mounted before the old one unmounts: a channel it has already joined stays open.
	 */
	function leaveSession(projectId: string) {
		if (network.projectId === projectId) network.setProjectId(null);
		if (lastJoin.projectId !== projectId) return;
		lastStatus = null;
		disconnectWebSocket();
	}

	/** Leaves the projector role, unless the next page has already joined with another one */
	function leaveProjectorSession() {
		if (lastJoin.role !== "projector") return;
		lastStatus = null;
		disconnectWebSocket();
	}

	/** Reconnects the session channel after the selected server changed */
	function reconnect() {
		if (!wantConnected) return;
		if (ws) {
			ws.onclose = null;
			ws.close();
			ws = null;
		}
		openSocket();
	}

	async function goToDashboard() {
		const store = useStore();
		store.setClientMode(false);
		store.setSettingsClosed();
		await navigateTo("/");
	}

	/** Routing fields for one instance, several, or every instance (of a project) */
	function routing(target: RemoteTarget) {
		if (target === "all") return { sendToAll: true };
		if (Array.isArray(target)) return target.length === 1 ? { targetInstanceId: target[0] } : { targetInstanceIds: target };
		return { targetInstanceId: target };
	}

	/** Look of single windows; null = as in the project again */
	function sendControlStyle(target: string[], payload: OwnStyle | null) {
		if (target.length) sendWs({ type: "control:style", payload, ...routing(target) });
	}

	/**
	 * Remote command; `value` belongs to commands like setSpeed, setRotation or
	 * gotoBookmark, `scroll` says which windows scroll together for it.
	 */
	function sendControlCommand(
		command: RemoteCommand,
		options: { target: RemoteTarget, scroll?: ScrollTarget, value?: string | number | boolean }
	) {
		if (Array.isArray(options.target) && options.target.length === 0) return;
		sendWs({
			type: "control:command",
			command,
			value: options.value,
			scroll: options.scroll && { id: options.scroll.id, lead: options.scroll.lead },
			...routing(options.target)
		});
	}

	/** Shows a page; null lets a projector follow its main window again */
	function sendControlPage(targetInstanceId: string, projectId: string | null, pageId: string | null) {
		sendWs({ type: "control:page", targetInstanceId, projectId: projectId ?? undefined, pageId });
	}

	/** Tells a browser projector what to show and how; only the given fields change */
	function sendProjectorAssignment(targetInstanceId: string, assignment: Partial<ProjectorAssignment>) {
		sendWs({ type: "control:projector", targetInstanceId, assignment });
	}

	/** Reports this instance's live state to remotes (kept and re-sent on reconnect) */
	function sendSessionStatus(status: SessionStatus) {
		lastStatus = status;
		if (ws?.readyState === WebSocket.OPEN && wsSessionReady) ws.send(JSON.stringify({ type: "session:status", status }));
	}

	function requestClientsList(projectId?: string) {
		sendWs({ type: "clients:list", projectId });
	}

	function sendSwitchProject(targetInstanceId: string, projectId: string) {
		sendWs({ type: "control:switchProject", targetInstanceId, projectId });
	}

	function onWsMessage(type: string, handler: WsHandler) {
		const list = wsHandlers.get(type) ?? [];
		list.push(handler);
		wsHandlers.set(type, list);
		if (getCurrentInstance()) {
			onUnmounted(() => {
				wsHandlers.set(type, (wsHandlers.get(type) ?? []).filter((h) => h !== handler));
			});
		}
	}

	return {
		initServerUrl,
		fetchProjects,
		fetchNetworkSessions,
		kickSession,
		createProject,
		getProjectState,
		deleteProject,
		renameProject,
		joinSession,
		updateSessionPage,
		leaveSession,
		leaveProjectorSession,
		reconnect,
		goToDashboard,
		sendControlCommand,
		sendControlStyle,
		sendControlPage,
		sendProjectorAssignment,
		sendSessionStatus,
		requestClientsList,
		sendSwitchProject,
		onWsMessage,
		disconnectWebSocket
	};
}
