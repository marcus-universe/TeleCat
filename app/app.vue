<template>
	<Html class="overflow-x-hidden" :lang="head.htmlAttrs?.lang" :dir="head.htmlAttrs?.dir">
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

	// <html lang/dir> follow the chosen UI language (fonts, hyphenation, screen readers)
	const head = useLocaleHead();
</script>
