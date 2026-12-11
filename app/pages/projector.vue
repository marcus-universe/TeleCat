<template>
	<div ref="root" class="projector" @dblclick="closeSelf">
		<div class="projector-frame" :style="frameStyle">
			<div v-if="view" class="projector-stage" :style="stageStyle">
				<!-- eslint-disable-next-line vue/no-v-html -->
				<!-- Same nesting as the editor: EditorContent wrapper (.tiptap) > ProseMirror (.tiptap) -->
				<div class="projector-content" :style="contentStyle">
					<div class="tiptap">
						<div class="tiptap ProseMirror projector-prose" v-html="textContent" />
					</div>
				</div>
			</div>
			<div v-else class="projector-waiting">
				{{ t("projector.waiting") }}
			</div>
		</div>
	</div>
</template>

<script lang="ts" setup>
	import type { UnlistenFn } from "@tauri-apps/api/event";
	import type { ProjectorContent, ProjectorView } from "@/composables/useProjector";
	import { emit, listen } from "@tauri-apps/api/event";
	import { getCurrentWindow } from "@tauri-apps/api/window";
	import { applyThemeFromStore } from "@/composables/applyThemeFromStore";
	import { useStore } from "@/stores/store";

	definePageMeta({ layout: false });

	const store = useStore();
	const { t } = useI18n();
	const root = ref<HTMLElement | null>(null);
	const view = ref<ProjectorView | null>(null);
	const textContent = ref("");
	const screen = reactive({ width: 0, height: 0 });
	const unlisteners: UnlistenFn[] = [];

	function updateScreenSize() {
		screen.width = window.innerWidth;
		screen.height = window.innerHeight;
	}

	// Fit the main window's viewport into the projector (like OBS "fit"),
	// centered. Content outside the main viewport stays visible above/below.
	const scale = computed(() => {
		const v = view.value;
		if (!v || !v.viewportWidth || !v.viewportHeight) return 1;
		return Math.min(screen.width / v.viewportWidth, screen.height / v.viewportHeight);
	});

	const stageStyle = computed(() => {
		const v = view.value;
		if (!v) return {};
		const s = scale.value;
		const left = (screen.width - v.viewportWidth * s) / 2;
		const top = (screen.height - v.viewportHeight * s) / 2;
		return {
			width: `${v.viewportWidth}px`,
			height: `${v.viewportHeight}px`,
			transform: `translate(${left}px, ${top}px) scale(${s})`
		};
	});

	const contentStyle = computed(() => {
		const v = view.value;
		if (!v) return {};
		return {
			width: `${v.contentWidth}px`,
			transform: `translate(${v.contentLeft}px, ${v.contentTop - v.scrollY}px)`
		};
	});

	const frameStyle = computed(() => {
		const v = view.value;
		const x = v?.mirrorX ? -1 : 1;
		const y = v?.mirrorY ? -1 : 1;
		return { transform: `scale(${x}, ${y})` };
	});

	async function closeSelf() {
		await emit("projector:closed").catch(() => {});
		await getCurrentWindow().destroy().catch(() => window.close());
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === "Escape") closeSelf();
	}

	onMounted(async () => {
		document.documentElement.classList.add("projector-mode");
		updateScreenSize();
		window.addEventListener("resize", updateScreenSize);
		window.addEventListener("keydown", onKeydown);

		unlisteners.push(await listen<ProjectorContent>("projector:content", (event) => {
			store.importSettings(event.payload.settings);
			textContent.value = event.payload.textContent;
			applyThemeFromStore(store);
		}));
		unlisteners.push(await listen<ProjectorView>("projector:view", (event) => {
			view.value = event.payload;
		}));

		await emit("projector:ready");
	});

	onUnmounted(() => {
		document.documentElement.classList.remove("projector-mode");
		window.removeEventListener("resize", updateScreenSize);
		window.removeEventListener("keydown", onKeydown);
		unlisteners.forEach((fn) => fn());
	});
</script>

<style>
html.projector-mode,
html.projector-mode body {
	overflow: hidden !important;
	scrollbar-gutter: auto !important;
	cursor: none;
}

html.projector-mode ::-webkit-scrollbar {
	display: none;
}

.projector {
	position: fixed;
	inset: 0;
	overflow: hidden;
	background: rgba(var(--prompt_bg), 1);
}

.projector-frame {
	position: absolute;
	inset: 0;
	transform-origin: center center;
}

.projector-stage {
	position: absolute;
	top: 0;
	left: 0;
	transform-origin: top left;
}

.projector-content {
	position: absolute;
	top: 0;
	left: 0;
	will-change: transform;
}

/* Mirrors ProseMirror's base styles so line breaks match the editor exactly */
.projector-prose {
	position: relative;
	white-space: pre-wrap;
	word-wrap: break-word;
	white-space: break-spaces;
	font-variant-ligatures: none;
	font-feature-settings: "liga" 0;
}

.projector-waiting {
	position: absolute;
	inset: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	color: var(--ui-text-muted);
	font-size: 2rem;
	font-family: var(--ui-font);
}
</style>
