<template>
	<Html :lang="localeProperties.language" :dir="localeProperties.dir ?? 'ltr'">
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

	// <html lang/dir> follow the chosen UI language (fonts, hyphenation, screen readers). Not with
	// useLocaleHead(): it asks for a public base URL, which an app without SEO pages does not have.
	const { localeProperties } = useI18n();
</script>
