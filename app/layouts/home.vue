<template>
	<div>
		<LayoutNavTop v-if="!isControlPage" />
		<LayoutSettings v-if="!isClientMode && !isControlPage" />
		<LayoutProjectImportDialog />
		<main>
			<slot />
		</main>
	</div>
</template>

<script setup lang="ts">
	import { applyThemeFromStore } from "@/composables/applyThemeFromStore";
	import { useStore } from "@/stores/store";

	const route = useRoute();
	const store = useStore();

	const isClientMode = computed(() => store.isClientMode);
	// Opened directly, the server adds a slash at the end
	const isControlPage = computed(() => route.path.replace(/\/$/, "") === "/control");

	// Keep the teleprompter CSS variables in sync with the settings
	watch(() => store.settings, () => applyThemeFromStore(store), { deep: true, immediate: true });
</script>
