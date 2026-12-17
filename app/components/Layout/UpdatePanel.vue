<template>
	<!-- Banner variant: only takes space once an update was found -->
	<section v-if="!banner || showBanner" class="update-panel" :class="{ 'update-panel--banner': banner }" :aria-labelledby="headingId">
		<header class="update-panel__head">
			<h2 :id="headingId" class="update-panel__title">
				<DesignIcons icon="download" />{{ t("update.title") }}
			</h2>
			<span class="update-panel__version">{{ t("update.installed", { version: current }) }}</span>
		</header>

		<!-- Always in the DOM so screen readers announce every change -->
		<p class="update-panel__status" :class="{ 'is-error': state.status === 'error' }" role="status">
			{{ statusText }}
		</p>

		<progress
			v-if="busy"
			class="update-panel__progress"
			:value="state.progress ?? undefined"
			max="1"
			:aria-label="t('update.downloading')"
		/>

		<details v-if="hasUpdate && state.notes" class="update-panel__notes">
			<summary>{{ t("update.notes") }}</summary>
			<p>{{ state.notes }}</p>
		</details>

		<p v-if="hasUpdate && hint" class="ui-hint">
			{{ hint }}
		</p>

		<div class="update-panel__actions">
			<button v-if="hasUpdate && state.mode === 'auto'" type="button" class="ui-btn ui-btn--primary" :disabled="busy" @click="install()">
				<DesignIcons icon="download" />{{ t("update.install") }}
			</button>
			<a v-else-if="hasUpdate" class="ui-btn ui-btn--primary" :href="state.url" target="_blank" rel="noopener">
				<DesignIcons icon="download" />{{ state.direct ? t("update.download") : t("update.openRelease") }}
			</a>
			<button type="button" class="ui-btn" :disabled="busy || state.status === 'checking'" @click="check()">
				<DesignIcons icon="refresh" />{{ t("update.check") }}
			</button>
			<button v-if="banner" type="button" class="ui-btn" @click="dismissed = true">
				{{ t("update.later") }}
			</button>
		</div>
	</section>
</template>

<script lang="ts" setup>
	/**
	 * Update check and install. `banner` shows it only when an update exists (dashboard)
	 * and runs the daily background check; without it the panel is always visible.
	 */
	const props = defineProps<{ banner?: boolean }>();

	const { t } = useI18n();
	const headingId = useId();
	const { state, current, platform, check, checkIfDue, install } = useUpdater();
	const dismissed = ref(false);

	const busy = computed(() => state.status === "downloading" || state.status === "installing");
	const hasUpdate = computed(() => state.status === "available" || busy.value);
	const showBanner = computed(() => hasUpdate.value && !dismissed.value);

	const statusText = computed(() => {
		switch (state.status) {
		case "checking": return t("update.checking");
		case "current": return t("update.current");
		case "available": return t("update.available", { version: state.latest });
		case "downloading": return state.progress === null
			? t("update.downloading")
			: t("update.downloadingPercent", { percent: Math.round(state.progress * 100) });
		case "installing": return t("update.installing");
		case "error": return t("update.error", { message: state.error });
		default: return "";
		}
	});

	/** What happens after the download differs per platform */
	const hint = computed(() => {
		if (state.mode === "auto") return t("update.hintAuto");
		switch (platform) {
		case "android": return t("update.hintAndroid");
		case "ios": return t("update.hintIos");
		case "linux": return t("update.hintLinux");
		case "web": return t("update.hintWeb");
		default: return t("update.hintManual");
		}
	});

	onMounted(() => {
		if (props.banner) checkIfDue();
	});
</script>

<style>
.update-panel {
	container: update / inline-size;
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	inline-size: 100%;
	max-inline-size: 36rem;
	padding: var(--space-4);
	border: 1px solid var(--ui-border);
	border-radius: var(--radius-m);
	background: var(--ui-surface);
	color: var(--ui-text);
	font-size: var(--fs-md);
	text-align: start;
}

.update-panel--banner {
	max-inline-size: none;
	border-color: var(--ui-accent);
}

.update-panel__head {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	justify-content: space-between;
	gap: var(--space-1) var(--space-3);
}

.update-panel__title {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	margin: 0;
	font-size: var(--fs-lg);
}

.update-panel__title .tc-icon {
	flex: none;
	inline-size: 1.2em;
	block-size: 1.2em;
}

.update-panel__version {
	color: var(--ui-text-muted);
	font-size: var(--fs-sm);
}

.update-panel__status {
	margin: 0;
	min-block-size: 1.4em;
	overflow-wrap: anywhere;
}

.update-panel__status.is-error {
	color: var(--ui-danger);
}

.update-panel__progress {
	inline-size: 100%;
	accent-color: var(--ui-accent);
}

.update-panel__notes summary {
	cursor: pointer;
	color: var(--ui-text-muted);
}

.update-panel__notes p {
	margin: var(--space-2) 0 0;
	max-block-size: 12rem;
	overflow-y: auto;
	white-space: pre-wrap;
	overflow-wrap: anywhere;
	font-size: var(--fs-sm);
}

.update-panel__actions {
	display: flex;
	flex-wrap: wrap;
	gap: var(--space-2);
}

.update-panel__actions .ui-btn {
	min-block-size: 2.75rem;
}

/* The download button is a link: keep the button colours where the page styles links */
.update-panel a.ui-btn--primary {
	color: var(--ui-accent-text);
	text-decoration: none;
}

/* Narrow panel (phone, settings sheet): full-width buttons, easier to hit */
@container update (inline-size < 22rem) {
	.update-panel__actions .ui-btn {
		flex: 1 1 100%;
		justify-content: center;
	}
}
</style>
