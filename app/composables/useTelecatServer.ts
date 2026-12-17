import type { RemoteCommand, RemoteTarget, SessionStatus } from "@/composables/project/remoteProtocol";
import type { NetworkSession, ProjectSummary } from "@/stores/network";
import { AuthRequiredError, getServerToken, resolveServerUrl, toWsUrl } from "@/composables/project/serverTarget";
import { useNetworkStore } from "@/stores/network";
import { useStore } from "@/stores/store";

type WsHandler = (data: Record<string, unknown>) => void;
type SessionRole = "host" | "client" | "control";

/**
 * REST + session/remote-control channel (`/ws`) of the selected sync server.
 * Document content is synced separately per project (see useProjectSession).
 */

let ws: WebSocket | null = null;
let wsUrlInUse = "";
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wantConnected = false;
let wsSessionReady = false;
let lastJoin: { role?: SessionRole, projectId?: string, pageId?: string | null } = {};
const wsQueue: Record<string, unknown>[] = [];
/** Last reported status; sent again after every (re)join, since the server keeps it per connection */
let lastStatus: SessionStatus | null = null;
const wsHandlers = new Map<string, WsHandler[]>();

function currentBase(): string | null {
	const network = useNetworkStore();
	return resolveServerUrl(network.serverUrl);
}

export async function apiFetch<T>(path: string, options: RequestInit = {}, baseOverride?: string | null): Promise<T> {
	const network = useNetworkStore();
	const base = baseOverride ?? currentBase();
	if (!base) throw new Error("No sync server available");
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
		...(options.headers as Record<string, string> ?? {})
	};
	if (network.instanceId) headers["X-Instance-Id"] = network.instanceId;
	const token = getServerToken(base);
	if (token) headers.Authorization = `Bearer ${token}`;
	const res = await fetch(`${base}${path}`, { ...options, headers });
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
	for (const message of wsQueue.splice(0)) ws.send(JSON.stringify(message));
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
		network.setConnected(false);
	};
}

function connectWebSocket(role?: SessionRole, projectId?: string, pageId?: string | null) {
	lastJoin = { role, projectId, pageId };
	wantConnected = true;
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
	} else {
		wsQueue.push(message);
	}
}

export function useTelecatServer() {
	const network = useNetworkStore();

	function initServerUrl() {
		const config = useRuntimeConfig();
		network.loadServerUrlFromStorage(config.public.apiBase as string);
	}

	async function fetchProjects(base?: string | null) {
		const projects = await apiFetch<ProjectSummary[]>("/api/projects", {}, base);
		if (base === undefined) network.setProjects(projects);
		return projects;
	}

	async function fetchNetworkSessions() {
		const sessions = await apiFetch<NetworkSession[]>("/api/network/sessions");
		network.setNetworkSessions(sessions);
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

	function joinSession(role: SessionRole, projectId?: string, pageId?: string | null) {
		connectWebSocket(role, projectId, pageId);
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

	function leaveSession() {
		lastStatus = null;
		disconnectWebSocket();
		network.setProjectContext(null, null);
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

	function sendControlStyle(
		payload: Record<string, unknown>,
		options?: { projectId?: string, targetInstanceId?: string }
	) {
		if (!options?.targetInstanceId) return;
		sendWs({
			type: "control:style",
			payload,
			projectId: options?.projectId,
			targetInstanceId: options.targetInstanceId
		});
	}

	/**
	 * Remote command. `projectorId` addresses the page of that projector of the
	 * target instance instead of its main window; `value` belongs to commands
	 * like setSpeed, setRotation or gotoBookmark.
	 */
	function sendControlCommand(
		command: RemoteCommand,
		options: { target: RemoteTarget, projectId?: string | null, pageId?: string | null, projectorId?: string | null, value?: string | number }
	) {
		if (Array.isArray(options.target) && options.target.length === 0) return;
		sendWs({
			type: "control:command",
			command,
			value: options.value,
			projectId: options.projectId ?? undefined,
			pageId: options.pageId ?? undefined,
			projectorId: options.projectorId ?? undefined,
			...routing(options.target)
		});
	}

	/** Shows a page in the main window of an instance, or on one of its projectors */
	function sendControlPage(targetInstanceId: string, projectId: string | null, pageId: string | null, projectorId?: string | null) {
		sendWs({ type: "control:page", targetInstanceId, projectId: projectId ?? undefined, pageId, projectorId: projectorId ?? undefined });
	}

	/** Reports this instance's live state to remotes (kept and re-sent on reconnect) */
	function sendSessionStatus(status: SessionStatus) {
		lastStatus = status;
		if (ws?.readyState === WebSocket.OPEN && wsSessionReady) ws.send(JSON.stringify({ type: "session:status", status }));
	}

	function requestClientsList(projectId?: string) {
		sendWs({ type: "clients:list", projectId });
	}

	function requestClientState(targetInstanceId: string) {
		sendWs({ type: "client:state:request", targetInstanceId });
	}

	function sendClientStateResponse(payload: {
		instanceId: string
		projectId: string
		payload: Record<string, unknown>
	}) {
		sendWs({ type: "client:state:response", ...payload });
	}

	function sendSwitchProject(targetInstanceId: string, projectId: string) {
		sendWs({ type: "control:switchProject", targetInstanceId, projectId });
	}

	function onSessionJoined(handler: WsHandler) {
		onWsMessage("session:joined", handler);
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
		reconnect,
		goToDashboard,
		sendControlCommand,
		sendControlStyle,
		sendControlPage,
		sendSessionStatus,
		requestClientsList,
		requestClientState,
		sendClientStateResponse,
		sendSwitchProject,
		onSessionJoined,
		onWsMessage,
		connectWebSocket,
		disconnectWebSocket
	};
}
