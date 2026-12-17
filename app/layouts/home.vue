<template>
	<div :class="{ 'is-control-page': isControlPage }">
		<LayoutNavTop v-if="!isControlPage" />
		<LayoutSettings v-if="!isClientMode && !isControlPage" />
		<LayoutNavBottom v-if="!isDashboard && !isControlPage" />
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
	const isDashboard = computed(() => route.path === "/");
	const isControlPage = computed(() => route.path === "/control");

	// Keep the teleprompter CSS variables in sync with the settings
	watch(() => store.settings, () => applyThemeFromStore(store), { deep: true, immediate: true });
</script>
