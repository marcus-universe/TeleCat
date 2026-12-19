import type { Ref } from "vue";
import type { OwnStyle } from "@/composables/project/ownStyle";
import type { Mirroring, RemoteCommand } from "@/composables/project/remoteProtocol";
import { deviceLook } from "@/composables/project/projectLook";
import { MIRROR_COMMANDS } from "@/composables/project/remoteProtocol";
import { useLiveStatus } from "@/composables/project/useLiveStatus";
import { stepPage, useProjectSession } from "@/composables/project/useProjectSession";
import { useScrollCommand } from "@/composables/project/useScrollCommand";
import { useScrollTogether } from "@/composables/project/useScrollTogether";
import { useNetworkProjectors } from "@/composables/useNetworkProjectors";
import { useProjector } from "@/composables/useProjector";
import { normalizeRotation } from "@/composables/useRotation";
import { useTelecatServer } from "@/composables/useTelecatServer";
import { useStore } from "@/stores/store";

/**
 * Instance side of the remote control, used by the project page: executes
 * commands from remotes and reports the live state they display. Commands with
 * a `projectorId` (Companion, OSC) are passed on to that projector.
 */
export function useRemoteHost(projectId: Ref<string>) {
	const { t } = useI18n();
	const store = useStore();
	const session = useProjectSession();
	const { projectors, isOpen } = useProjector();
	const { ownDevices, ownProjector, assign } = useNetworkProjectors();
	const scrollCommand = useScrollCommand();
	const { follows, groupsFor, join, setFollows } = useScrollTogether();
	const { onWsMessage, sendControlCommand } = useTelecatServer();

	// Browser projectors show the same look as this window, without what belongs to this window only
	const ownLook = computed(() => {
		if (!session.state.synced || session.state.look !== "device") return null;
		const { direction: _, ...look } = store.exportSettings() as Record<string, unknown>;
		const { ownStyle, group } = session.state;
		if (!ownStyle && !group) return look;
		const device = deviceLook();
		for (const key of [...Object.keys(ownStyle ?? {}), ...(group ? ["speed"] : [])]) {
			if (key in look) look[key] = device[key];
		}
		return look;
	});
	watch(
		() => [JSON.stringify(ownLook.value), session.state.synced, ownDevices.value.map((device) => device.instanceId).join()] as const,
		([look, synced]) => {
			if (!synced) return;
			for (const { instanceId, status } of ownDevices.value) {
				if (JSON.stringify(status?.projector?.look ?? null) !== look) assign(instanceId, { look: ownLook.value });
			}
		},
		{ immediate: true }
	);

	function isForThisProject(data: Record<string, unknown>) {
		return !data.projectId || data.projectId === projectId.value;
	}

	/** Mirroring belongs to the project; a follower cannot change that, it keeps its own */
	function mirror(values: OwnStyle) {
		if (store.isClientMode) session.setOwnStyle({ ...session.state.ownStyle, ...values });
		else store.importSettings(values);
	}

	function mainCommand(command: RemoteCommand, value: unknown, scroll: unknown) {
		const { mirroredX, mirroredY } = store.settings;
		switch (command) {
			case "nextPage":
				stepPage(1);
				break;
			case "prevPage":
				stepPage(-1);
				break;
			case "togglePreview":
				store.switchPreviewState();
				break;
			case "setFollow":
				setFollows(value !== false);
				break;
			case "toggleMirrorX":
				mirror({ mirroredX: !mirroredX });
				break;
			case "toggleMirrorY":
				mirror({ mirroredY: !mirroredY });
				break;
			case "setMirrorX":
				mirror({ mirroredX: !!value });
				break;
			case "setMirrorY":
				mirror({ mirroredY: !!value });
				break;
			case "setRotation":
				mirror({ rotation: normalizeRotation(value) });
				break;
			case "inheritMirror":
				break;
			default:
				scrollCommand(command, value, scroll);
		}
	}

	/** To one projector alone (and this window, if it scrolls along) */
	function projectorCommand(projectorId: unknown, command: RemoteCommand, value: unknown) {
		const target = ownProjector(projectorId)?.instanceId;
		if (!target) return;
		const options = { target, value: value as string | number | boolean | undefined };
		if (MIRROR_COMMANDS.includes(command) || command === "nextPage" || command === "prevPage") {
			sendControlCommand(command, options);
			return;
		}
		for (const group of groupsFor([target])) {
			// The projector decides what happens, whoever it scrolls with
			const scroll = { ...group, lead: target };
			join(scroll, [target]);
			sendControlCommand(command, { ...options, scroll });
		}
	}

	onWsMessage("control:command", async (data) => {
		if (!isForThisProject(data) || typeof data.command !== "string") return;
		const command = data.command as RemoteCommand;
		if (data.projectorId !== undefined) {
			projectorCommand(data.projectorId, command, data.value);
			return;
		}
		if (typeof data.pageId === "string" && data.pageId !== session.state.pageId) {
			if (!session.state.pages.some((p) => p.id === data.pageId)) return;
			session.setPage(data.pageId);
			await nextTick();
		}
		mainCommand(command, data.value, data.scroll);
	});

	onWsMessage("control:page", (data) => {
		if (!isForThisProject(data)) return;
		const known = typeof data.pageId === "string" && session.state.pages.some((p) => p.id === data.pageId);
		if (data.projectorId !== undefined) {
			// null = follow the main window again
			if (!known && data.pageId !== null) return;
			const pageId = data.pageId as string | null;
			const projector = projectors.find((p) => p.id === data.projectorId);
			const device = ownDevices.value.find((d) => d.instanceId === data.projectorId);
			if (projector) projector.pageId = pageId;
			else if (device) assign(device.instanceId, { pageId });
			return;
		}
		if (known) session.setPage(data.pageId as string);
	});

	/** What a projector of this window shows: `id` as in ownProjector() */
	function projectorStatus(id: string, { pageId, inheritMirror, mirrorX, mirrorY, rotation }: Mirroring & { pageId: string | null }) {
		const status = ownProjector(id)?.status;
		const own = session.state.pages.some((p) => p.id === pageId) ? pageId : null;
		return {
			id,
			pageId: own ?? session.state.pageId,
			followsMain: !pageId,
			mirroring: { inheritMirror, mirrorX, mirrorY, rotation },
			...(status && { playing: status.playing, speed: status.speed, direction: status.direction })
		};
	}

	useLiveStatus(() => ({
		follows: follows.value,
		projectors: [
			...projectors.map((p, index) => ({
				...projectorStatus(p.id, p),
				name: t("projector.numbered", { n: index + 1 }),
				open: isOpen(p.id)
			})),
			...ownDevices.value.filter((device) => device.status?.projector).map((device) => ({
				...projectorStatus(device.instanceId, device.status!.projector!),
				name: device.instanceName,
				open: true
			}))
		]
	}));
}
