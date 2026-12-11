<template>
	<Html class="overflow-x-hidden">
		<Body>
			<NuxtLayout>
				<NuxtPage />
			</NuxtLayout>
		</Body>
	</Html>
</template>

<script lang="ts" setup>
	import { initThemes } from "~/composables/useThemes";

	// Applies the persisted theme (UI colours on <html>) as early as possible
	initThemes();
</script>
