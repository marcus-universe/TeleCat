import type { SessionStatus } from "@/composables/project/remoteProtocol";
import { acceptHMRUpdate, defineStore } from "pinia";

/** Live session as reported by the sync server (`/ws`, `/api/network/sessions`) */
export interface NetworkSession {
	online?: boolean
	connectionId: number
	instanceId: string
	instanceName: string
	/** "host" edits, "client" follows (with overrides), "control" = dashboard/remote */
	role: string
	projectId: string | null
	projectName: string | null
	pageId: string | null
	ip: string
	openedAt: number
	/** Kind of client, if it says so (e.g. "companion") */
	client?: string
	/** Live state the instance reports (see remoteProtocol.ts) */
	status?: SessionStatus
}

export type ClientSession = NetworkSession;

export interface ProjectSummary {
	id: string
	name: string
	createdAt: number
	updatedAt: number
	/** Open document connections (windows) */
	connections: number
	sessions: number
}

const TAB_INSTANCE_KEY = "telecat-tab-instance-id";

function getOrCreateInstanceId() {
	if (import.meta.client) {
		let id = sessionStorage.getItem(TAB_INSTANCE_KEY);
		if (!id) {
			id = crypto.randomUUID();
			sessionStorage.setItem(TAB_INSTANCE_KEY, id);
		}
		return id;
	}
	return "";
}

const INSTANCE_NAME_KEY = "telecat-instance-name";

function getInstanceName() {
	if (!import.meta.client) return "Browser";
	const stored = localStorage.getItem(INSTANCE_NAME_KEY);
	if (stored) return stored;
	const short = getOrCreateInstanceId().slice(0, 4);
	const isApp = "__TAURI_INTERNALS__" in window;
	const label = isMobileApp() ? "TeleCat Mobile" : isApp ? "TeleCat Desktop" : "Browser";
	return `${label} (${short})`;
}

export const useNetworkStore = defineStore("network", {
	state: () => ({
		serverUrl: "",
		instanceId: getOrCreateInstanceId(),
		instanceName: getInstanceName(),
		projectId: null as string | null,
		projectRole: null as "host" | "client" | null,
		connected: false,
		projects: [] as ProjectSummary[],
		networkSessions: [] as NetworkSession[],
		connectedClients: [] as ClientSession[],
		serverUrlInput: ""
	}),
	actions: {
		setServerUrl(url: string) {
			this.serverUrl = url.replace(/\/$/, "");
			if (import.meta.client) {
				localStorage.setItem("telecat-server-url", this.serverUrl);
			}
		},
		loadServerUrlFromStorage(fallback: string) {
			if (import.meta.client) {
				const stored = localStorage.getItem("telecat-server-url");
				this.serverUrl = (stored ?? fallback).replace(/\/$/, "");
				this.serverUrlInput = this.serverUrl;
			} else {
				this.serverUrl = fallback.replace(/\/$/, "");
			}
		},
		setProjectContext(projectId: string | null, role: "host" | "client" | null) {
			this.projectId = projectId;
			this.projectRole = role;
		},
		setConnected(value: boolean) {
			this.connected = value;
		},
		setProjects(projects: ProjectSummary[]) {
			this.projects = projects;
		},
		setNetworkSessions(sessions: NetworkSession[]) {
			this.networkSessions = sessions;
		},
		setConnectedClients(clients: ClientSession[]) {
			this.connectedClients = clients;
		},
		setInstanceName(name: string) {
			this.instanceName = name.trim() || this.instanceName;
			if (import.meta.client) localStorage.setItem(INSTANCE_NAME_KEY, this.instanceName);
		}
	}
});

if (import.meta.hot) {
	import.meta.hot.accept(acceptHMRUpdate(useNetworkStore, import.meta.hot));
}
