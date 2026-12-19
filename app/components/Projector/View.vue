<template>
	<div class="projector">
		<MarkdownEditor
			v-if="session.state.synced && session.state.pageId"
			:key="`${session.state.projectId}:${session.state.pageId}`"
			:page-id="session.state.pageId"
			readonly
			:mirror="mirror"
			:rotation="rotation"
		/>
		<slot v-else />
	</div>
</template>

<script lang="ts" setup>
	import type { Mirroring } from "~/composables/project/remoteProtocol";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { useStore } from "~/stores/store";

	/** The prompter without any controls, shared by projector windows and browsers acting as projector */
	const props = defineProps<{
		/** null = mirroring and rotation of the project */
		view: Mirroring | null
	}>();

	const store = useStore();
	const session = useProjectSession();
	useScrollEngine();

	const mirror = computed(() => !props.view || props.view.inheritMirror
		? { x: store.settings.mirroredX, y: store.settings.mirroredY }
		: { x: props.view.mirrorX, y: props.view.mirrorY });

	const rotation = computed(() => !props.view || props.view.inheritMirror
		? store.settings.rotation
		: normalizeRotation(props.view.rotation));

	onMounted(() => {
		store.previewState = true;
		document.documentElement.classList.add("projector-mode");
	});

	onUnmounted(() => {
		document.documentElement.classList.remove("projector-mode");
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
