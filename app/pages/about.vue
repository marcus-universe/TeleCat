<template>
	<section class="aboutSection">
		<img src="/SVG/logo_wide.svg" alt="TeleCat">
		<p>{{ t("about.version") }}: <b>v{{ appVersion }}</b></p>
		<p>
			{{ t("about.createdBy") }} <a href="https://github.com/marcus-universe" target="_blank" rel="noopener">Marcus Universe</a>
		</p>
		<p class="linksAbout">
			<a href="https://github.com/marcus-universe/TeleCat" target="_blank" rel="noopener" aria-label="GitHub" title="GitHub"><DesignIcons icon="github" /></a>
			<a href="https://www.youtube.com/@marcusunivers" target="_blank" rel="noopener" aria-label="YouTube" title="YouTube"><DesignIcons icon="youtube" /></a>
			<a href="https://marcus-universe.de" target="_blank" rel="noopener" :aria-label="t('about.website')" :title="t('about.website')"><DesignIcons icon="web" /></a>
		</p>
		<LayoutUpdatePanel />
		<NuxtLink to="/" class="ui-btn">
			{{ t("about.back") }}
		</NuxtLink>
		<p class="lighttext">
			MIT License © 2025-PRESENT MarcusUniverse
		</p>
	</section>
</template>

<script lang="ts" setup>
	definePageMeta({ layout: "home" });

	const { t } = useI18n();
	const config = useRuntimeConfig();
	const appVersion = config.public.appVersion;
</script>
