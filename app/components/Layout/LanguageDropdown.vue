<template>
	<label class="lang-dropdown" :class="{ 'lang-dropdown--labelled': showLabel }">
		<span :class="showLabel ? 'ui-field-label' : 'visually-hidden'">{{ t("language.label") }}</span>
		<select :value="locale" class="ui-select" @change="onChange">
			<!-- Each language in its own name and script, tagged so screen readers pronounce it correctly -->
			<option v-for="item in options" :key="item.code" :value="item.code" :lang="item.language">
				{{ item.name }}
			</option>
		</select>
	</label>
</template>

<script lang="ts" setup>
	withDefaults(defineProps<{ showLabel?: boolean }>(), { showLabel: false });

	const { locale, locales, setLocale, t } = useI18n();
	type LocaleCode = typeof locale.value;

	const options = computed(() => locales.value.map((item) => ({
		code: item.code as LocaleCode,
		name: item.name ?? item.code,
		language: item.language ?? item.code
	})));

	function isKnown(code: string | null): code is LocaleCode {
		return !!code && options.value.some((item) => item.code === code);
	}

	function onChange(event: Event) {
		const value = (event.target as HTMLSelectElement).value;
		if (!isKnown(value)) return;
		setLocale(value);
		localStorage.setItem("telecat-locale", value);
	}

	onMounted(() => {
		const stored = localStorage.getItem("telecat-locale");
		if (isKnown(stored) && stored !== locale.value) setLocale(stored);
	});
</script>

<style>
.lang-dropdown {
	display: inline-flex;
	-webkit-app-region: no-drag;
}

.lang-dropdown--labelled {
	flex-direction: column;
	gap: var(--space-1);
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
}
</style>
