<template>
	<div class="projector" @dblclick="closeSelf">
		<MarkdownEditor
			v-if="session.state.synced && session.state.pageId"
			:key="`${session.state.projectId}:${session.state.pageId}`"
			:page-id="session.state.pageId"
			readonly
			:mirror="mirror"
			:rotation="rotation"
		/>
		<div v-else class="projector-waiting">
			{{ t("projector.waiting") }}
		</div>
	</div>
</template>

<script lang="ts" setup>
	import type { UnlistenFn } from "@tauri-apps/api/event";
	import type { ProjectorBroadcast, ProjectorConfig } from "@/composables/useProjector";
	import { emit, listen } from "@tauri-apps/api/event";
	import { getCurrentWindow } from "@tauri-apps/api/window";
	import { useProjectSession } from "@/composables/project/useProjectSession";
	import { useStore } from "@/stores/store";

	/**
	 * A projector window: an independent client showing one page of the project
	 * the main window has open. It scrolls in sync with every other window on the
	 * same page (see useScrollEngine).
	 */
	definePageMeta({ layout: false });

	const { t } = useI18n();
	const route = useRoute();
	const store = useStore();
	const session = useProjectSession();
	useScrollEngine();

	const projectorId = route.query.id as string;
	const config = ref<ProjectorConfig | null>(null);
	const unlisteners: UnlistenFn[] = [];

	const mirror = computed(() => {
		const c = config.value;
		if (!c || c.inheritMirror) return { x: store.settings.mirroredX, y: store.settings.mirroredY };
		return { x: c.mirrorX, y: c.mirrorY };
	});

	const rotation = computed(() => {
		const c = config.value;
		return !c || c.inheritMirror ? store.settings.rotation : normalizeRotation(c.rotation);
	});

	function wantedPage(state: ProjectorBroadcast, c: ProjectorConfig) {
		const pages = session.state.pages;
		if (c.pageId && pages.some((p) => p.id === c.pageId)) return c.pageId;
		return state.mainPageId;
	}

	let applying: Promise<void> = Promise.resolve();

	async function applyState(state: ProjectorBroadcast) {
		const own = state.projectors.find((p) => p.id === projectorId) ?? null;
		config.value = own;
		if (!own || !state.projectId) return;
		const sameProject = session.state.projectId === state.projectId && session.state.serverUrl === state.serverUrl;
		if (!sameProject) {
			await session.openProject(state.projectId, {
				serverUrl: state.serverUrl,
				pageId: own.pageId ?? state.mainPageId,
				role: "projector"
			});
		}
		const page = wantedPage(state, own);
		if (page && page !== session.state.pageId) session.setPage(page);
	}

	async function closeSelf() {
		await emit("projector:closed", { id: projectorId }).catch(() => {});
		await getCurrentWindow().destroy().catch(() => window.close());
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === "Escape") closeSelf();
	}

	onMounted(async () => {
		store.previewState = true;
		document.documentElement.classList.add("projector-mode");
		window.addEventListener("keydown", onKeydown);
		unlisteners.push(await listen<ProjectorBroadcast>("projector:state", (event) => {
			// Serialize: opening a project is async
			applying = applying.then(() => applyState(event.payload)).catch((e) => console.error("Projector:", e));
		}));
		await emit("projector:ready", { id: projectorId });
	});

	onUnmounted(() => {
		document.documentElement.classList.remove("projector-mode");
		window.removeEventListener("keydown", onKeydown);
		unlisteners.forEach((fn) => fn());
		session.closeProject();
	});
</script>

<style>
html.projector-mode,
html.projector-mode body {
	scrollbar-width: none;
	scrollbar-gutter: auto !important;
	cursor: none;
	background: rgb(var(--prompt_bg));
}

html.projector-mode ::-webkit-scrollbar {
	display: none;
}

.projector {
	min-height: 100vh;
	background: rgb(var(--prompt_bg));
}

.projector-waiting {
	position: fixed;
	inset: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	color: var(--ui-text-muted);
	font-size: 2rem;
	font-family: var(--ui-font);
}
</style>
