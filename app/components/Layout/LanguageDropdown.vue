<template>
	<label class="lang-dropdown" :class="{ 'lang-dropdown--labelled': showLabel }">
		<span :class="showLabel ? 'ui-field-label' : 'visually-hidden'">{{ t("language.label") }}</span>
		<select :value="locale" class="ui-select" @change="onChange">
			<option value="de">
				Deutsch
			</option>
			<option value="en">
				English
			</option>
		</select>
	</label>
</template>

<script lang="ts" setup>
	withDefaults(defineProps<{ showLabel?: boolean }>(), { showLabel: false });

	const { locale, setLocale, t } = useI18n();

	function onChange(event: Event) {
		const value = (event.target as HTMLSelectElement).value as "de" | "en";
		setLocale(value);
		if (import.meta.client) {
			localStorage.setItem("telecat-locale", value);
		}
	}

	onMounted(() => {
		if (import.meta.client) {
			const stored = localStorage.getItem("telecat-locale");
			if (stored === "en" || stored === "de") {
				setLocale(stored);
			}
		}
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
