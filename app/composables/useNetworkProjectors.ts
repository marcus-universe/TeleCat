import type { ProjectorAssignment } from "@/composables/project/remoteProtocol";
import { useTelecatServer } from "@/composables/useTelecatServer";
import { useNetworkStore } from "@/stores/network";

/**
 * Browsers on the network that offer themselves as projector (pages/screen.vue).
 * A window takes one over by assigning it to itself; the projector then follows
 * the project and page of that window on its own.
 */
export function useNetworkProjectors() {
	const network = useNetworkStore();
	const { sendProjectorAssignment: assign } = useTelecatServer();

	const projectors = computed(() => network.networkSessions.filter((session) => session.role === "projector"));
	/** Without the windows on the monitors of a desktop app: those belong to it (see useProjector) */
	const devices = computed(() => projectors.value.filter((session) => !session.status?.projector?.window));
	const ownDevices = computed(() => devices.value.filter((device) => isOwn(device.status?.projector)));

	function isOwn(assignment?: ProjectorAssignment) {
		return assignment?.controller === network.instanceId;
	}

	/** Session of a projector of this window, by its instance id or the id of its ProjectorConfig */
	function ownProjector(id: unknown) {
		return projectors.value.find(({ instanceId, status }) => isOwn(status?.projector) && (instanceId === id || status?.projector?.window === id));
	}

	/** Name of the other window that controls a projector right now */
	function usedBy(assignment?: ProjectorAssignment) {
		if (!assignment?.controller || isOwn(assignment)) return "";
		return network.networkSessions.find((s) => s.instanceId === assignment.controller && s.projectId)?.instanceName ?? "";
	}

	function take(instanceId: string, projectId: string | null) {
		assign(instanceId, { controller: network.instanceId, projectId, pageId: null });
	}

	function release(instanceId: string) {
		assign(instanceId, { controller: null, projectId: null, pageId: null, look: null, style: null });
	}

	return { devices, ownDevices, ownProjector, isOwn, usedBy, assign, take, release };
}
