<template>
	<ProjectorView :view="assignment" @dblclick="closeSelf">
		<div class="projector-waiting">
			{{ t("projector.waiting") }}
		</div>
	</ProjectorView>
</template>

<script lang="ts" setup>
	import type { UnlistenFn } from "@tauri-apps/api/event";
	import type { ProjectLook } from "@/composables/project/projectLook";
	import type { ProjectorAssignment } from "@/composables/project/remoteProtocol";
	import type { ProjectorBroadcast, ProjectorConfig } from "@/composables/useProjector";
	import { emit, listen } from "@tauri-apps/api/event";
	import { getCurrentWindow } from "@tauri-apps/api/window";
	import { initServerTarget } from "@/composables/project/serverTarget";
	import { useProjectorOutput } from "@/composables/project/useProjectorOutput";
	import { useNetworkStore } from "@/stores/network";

	/**
	 * A projector window on a monitor of this computer. The main window says what
	 * to show; with that it is a projector like any other (see useProjectorOutput),
	 * also while the main window shows the dashboard or the remote control.
	 */
	definePageMeta({ layout: false });

	const { t } = useI18n();
	const route = useRoute();
	const network = useNetworkStore();
	const { onWsMessage } = useTelecatServer();

	const projectorId = route.query.id as string;
	const CONFIG_KEYS = ["pageId", "inheritMirror", "mirrorX", "mirrorY", "rotation", "style"] as const satisfies (keyof ProjectorConfig)[];
	const mainPage = ref<string | null>(null);
	const look = ref<ProjectLook>("project");
	let started = false;
	/** Project of the main window when it last said something; a remote may have chosen another one since */
	let mainProject: string | null = null;

	const { assignment, start } = useProjectorOutput({
		mainPage: () => mainPage.value,
		look: () => look.value,
		onChange: (changes) => {
			const patch = Object.fromEntries(CONFIG_KEYS.filter((key) => key in changes).map((key) => [key, changes[key]]));
			if (Object.keys(patch).length) emit("projector:config", { id: projectorId, patch: JSON.parse(JSON.stringify(patch)) }).catch(() => {});
		}
	});

	function applyState(state: ProjectorBroadcast) {
		const index = state.projectors.findIndex((p) => p.id === projectorId);
		const own = state.projectors[index];
		if (!own || !state.projectId) return;
		// Not with the store's actions: they would save it for the main window too
		network.serverUrl = state.serverUrl;
		network.instanceName = `${state.instanceName} – ${t("projector.numbered", { n: index + 1 })}`;
		mainPage.value = state.mainPageId;
		look.value = state.look;
		const changes: Partial<ProjectorAssignment> = { window: projectorId };
		if (state.projectId !== mainProject) changes.projectId = state.projectId;
		if ((changes.projectId ?? assignment.projectId) === state.projectId) changes.controller = state.instanceId;
		mainProject = state.projectId;
		for (const key of CONFIG_KEYS) {
			if (JSON.stringify(assignment[key]) !== JSON.stringify(own[key])) Object.assign(changes, { [key]: own[key] });
		}
		Object.assign(assignment, changes);
		if (!started) start();
		started = true;
	}

	const unlisteners: UnlistenFn[] = [];

	async function closeSelf() {
		await emit("projector:closed", { id: projectorId }).catch(() => {});
		await getCurrentWindow().destroy().catch(() => window.close());
	}

	onWsMessage("session:kicked", () => {
		closeSelf();
	});

	useEventListener(window, "keydown", (event) => {
		if (event.key === "Escape") closeSelf();
	});

	onMounted(async () => {
		// The server has to be known before the window can join
		await initServerTarget();
		unlisteners.push(await listen<ProjectorBroadcast>("projector:state", (event) => applyState(event.payload)));
		await emit("projector:ready", { id: projectorId });
	});

	onUnmounted(() => {
		unlisteners.forEach((fn) => fn());
	});
</script>
