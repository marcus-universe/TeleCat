<template>
	<UiDialog :open="open" :title="t('exportDialog.title')" @close="emit('close')">
		<form :id="formId" class="export-form" @submit.prevent="onSubmit">
			<!-- 1. Pages -->
			<fieldset class="export-form__group">
				<legend class="export-form__legend">
					{{ t("exportDialog.pages") }}
				</legend>
				<div class="export-pages__head">
					<input
						:id="`${formId}-all`"
						ref="allBox"
						type="checkbox"
						class="export-check"
						:checked="allSelected"
						@change="toggleAll"
					>
					<label :for="`${formId}-all`" class="export-pages__all">{{ t("exportDialog.selectAll") }}</label>
					<span class="export-pages__count" aria-live="polite">{{ t("exportDialog.selectedCount", { n: selected.length, total: pages.length }) }}</span>
				</div>
				<ul class="export-pages">
					<li v-for="(page, index) in pages" :key="page.id" class="export-page" :class="{ 'is-selected': isSelected(page.id) }">
						<input
							:id="`${formId}-p-${page.id}`"
							v-model="selectedIds"
							type="checkbox"
							class="export-check"
							name="pages"
							:value="page.id"
						>
						<label :for="`${formId}-p-${page.id}`" class="export-page__name">
							<span class="export-page__index">{{ index + 1 }}</span>
							<span class="export-page__title">{{ page.name }}</span>
						</label>
						<fieldset v-if="!merge" class="export-segmented" :disabled="!isSelected(page.id)">
							<legend class="visually-hidden">
								{{ t("exportDialog.formatFor", { name: page.name }) }}
							</legend>
							<template v-for="fmt in EXPORT_FORMATS" :key="fmt.id">
								<input
									:id="`${formId}-f-${page.id}-${fmt.id}`"
									v-model="pageFormats[page.id]"
									type="radio"
									class="visually-hidden export-segmented__input"
									:name="`format-${page.id}`"
									:value="fmt.id"
								>
								<label :for="`${formId}-f-${page.id}-${fmt.id}`" class="export-segmented__option">{{ fmt.label }}</label>
							</template>
						</fieldset>
					</li>
				</ul>
				<div v-if="!merge && selected.length > 1" class="export-apply">
					<span class="export-apply__label">{{ t("exportDialog.applyToAll") }}</span>
					<button v-for="fmt in EXPORT_FORMATS" :key="fmt.id" type="button" class="ui-btn ui-btn--ghost export-apply__btn" @click="applyFormat(fmt.id)">
						{{ fmt.label }}
					</button>
				</div>
			</fieldset>

			<!-- 2. Output -->
			<fieldset class="export-form__group">
				<legend class="export-form__legend">
					{{ t("exportDialog.output") }}
				</legend>
				<div class="export-cards export-cards--2">
					<input :id="`${formId}-sep`" v-model="mergeChoice" type="radio" class="visually-hidden export-card__input" name="output" value="separate">
					<label :for="`${formId}-sep`" class="export-card">
						<span class="export-card__title"><DesignIcons icon="pages" />{{ t("exportDialog.separate") }}</span>
						<span class="export-card__text">{{ t("exportDialog.separateHint") }}</span>
					</label>
					<input :id="`${formId}-merge`" v-model="mergeChoice" type="radio" class="visually-hidden export-card__input" name="output" value="merge">
					<label :for="`${formId}-merge`" class="export-card">
						<span class="export-card__title"><DesignIcons icon="copy" />{{ t("exportDialog.merge") }}</span>
						<span class="export-card__text">{{ t("exportDialog.mergeHint") }}</span>
					</label>
				</div>

				<template v-if="merge">
					<p :id="`${formId}-mf`" class="export-form__sublabel">
						{{ t("exportDialog.mergeFormat") }}
					</p>
					<div class="export-cards export-cards--4" role="radiogroup" :aria-labelledby="`${formId}-mf`">
						<template v-for="fmt in EXPORT_FORMATS" :key="fmt.id">
							<input :id="`${formId}-mf-${fmt.id}`" v-model="mergeFormat" type="radio" class="visually-hidden export-card__input" name="mergeFormat" :value="fmt.id">
							<label :for="`${formId}-mf-${fmt.id}`" class="export-card export-card--format">
								<span class="export-card__title">{{ fmt.label }}</span>
								<span class="export-card__ext">.{{ fmt.extension }}</span>
							</label>
						</template>
					</div>
				</template>

				<div class="export-option">
					<input :id="`${formId}-titles`" v-model="pageTitles" type="checkbox" class="export-check" name="pageTitles">
					<label :for="`${formId}-titles`">{{ t("exportDialog.pageTitles") }}</label>
				</div>
			</fieldset>

			<!-- 3. Summary + status -->
			<p class="export-summary">
				<DesignIcons icon="export" />
				<span>{{ summary }}</span>
			</p>
			<p v-if="formatNote" class="export-note">
				{{ formatNote }}
			</p>
			<p :id="`${formId}-status`" class="export-status" :class="`is-${status}`" role="status" aria-live="polite">
				{{ statusText }}
			</p>
		</form>

		<template #actions>
			<button type="button" class="ui-btn" @click="emit('close')">
				{{ status === "done" ? t("common.close") : t("common.cancel") }}
			</button>
			<button type="submit" :form="formId" class="ui-btn ui-btn--primary" :disabled="busy" :aria-describedby="`${formId}-status`">
				<DesignIcons icon="export" />{{ busy ? t("exportDialog.exporting") : t("exportDialog.submit") }}
			</button>
		</template>
	</UiDialog>
</template>

<script lang="ts" setup>
	import type { ExportFormat } from "~/composables/export/useExport";
	import { fileSafeName } from "~/composables/export/exportModel";
	import { saveFile, saveFiles } from "~/composables/export/saveFiles";
	import { buildExport, EXPORT_FORMATS, formatInfo } from "~/composables/export/useExport";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { useNetworkStore } from "~/stores/network";

	/**
	 * Export dialog (File → Export…): pick pages, give each its own format or merge
	 * them into one file with a single format. Separate files go into a chosen
	 * folder (desktop app / Chromium) or a ZIP download.
	 */
	const props = defineProps<{ open: boolean }>();
	const emit = defineEmits<{ close: [] }>();

	const PREFS_KEY = "telecat-export-prefs";

	const { t } = useI18n();
	const network = useNetworkStore();
	const route = useRoute();
	const routeProjectId = computed(() => ("id" in route.params ? route.params.id : undefined));
	const { state: session, doc } = useProjectSession();
	const formId = useId();
	const allBox = ref<HTMLInputElement | null>(null);

	const pages = computed(() => session.pages);
	const selectedIds = ref<string[]>([]);
	const pageFormats = reactive<Record<string, ExportFormat>>({});
	const mergeChoice = ref<"separate" | "merge">("separate");
	const mergeFormat = ref<ExportFormat>("pdf");
	const pageTitles = ref(false);
	const status = ref<"idle" | "working" | "done" | "cancelled" | "error">("idle");
	const progress = ref({ done: 0, total: 0 });
	const resultCount = ref(0);
	const resultMode = ref<"saved" | "downloaded">("saved");

	const merge = computed(() => mergeChoice.value === "merge");
	const busy = computed(() => status.value === "working");
	/** Selected pages in page order */
	const selected = computed(() => pages.value.filter((p) => selectedIds.value.includes(p.id)));
	const allSelected = computed(() => pages.value.length > 0 && selected.value.length === pages.value.length);

	function isSelected(id: string) {
		return selectedIds.value.includes(id);
	}

	const { fetchProjects } = useTelecatServer();
	const fetchedName = ref<string | null>(null);
	const projectName = computed(() => network.projects.find((p) => p.id === routeProjectId.value)?.name ?? fetchedName.value ?? "TeleCat");

	/** Project opened directly from another server: look its name up there (for file names) */
	async function resolveProjectName() {
		if (network.projects.some((p) => p.id === routeProjectId.value)) return;
		try {
			const server = (route.query.server as string | undefined) ?? network.serverUrl;
			fetchedName.value = (await fetchProjects(server)).find((p) => p.id === routeProjectId.value)?.name ?? null;
		} catch {
			// Offline / no server: keep the generic name
		}
	}

	interface Prefs { format: ExportFormat, merge: boolean, mergeFormat: ExportFormat, pageTitles: boolean, mergeTitles: boolean }
	function loadPrefs(): Partial<Prefs> {
		try {
			return JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
		} catch {
			return {};
		}
	}
	let prefs = loadPrefs();

	// Fresh state on every open: current page selected, remembered formats
	watch(() => props.open, (open) => {
		if (!open) return;
		void resolveProjectName();
		prefs = loadPrefs();
		status.value = "idle";
		selectedIds.value = session.pageId ? [session.pageId] : pages.value.slice(0, 1).map((p) => p.id);
		for (const page of pages.value) pageFormats[page.id] = pageFormats[page.id] ?? prefs.format ?? "pdf";
		mergeChoice.value = prefs.merge ? "merge" : "separate";
		mergeFormat.value = prefs.mergeFormat ?? "pdf";
		pageTitles.value = merge.value ? (prefs.mergeTitles ?? true) : (prefs.pageTitles ?? false);
	}, { immediate: true });

	// Page names as headings make sense by default when merging
	watch(merge, (isMerge) => {
		pageTitles.value = isMerge ? (prefs.mergeTitles ?? true) : (prefs.pageTitles ?? false);
	});

	// "Select all" shows a mixed state when only some pages are selected
	watchEffect(() => {
		if (allBox.value) allBox.value.indeterminate = selected.value.length > 0 && !allSelected.value;
	});

	function toggleAll() {
		selectedIds.value = allSelected.value ? [] : pages.value.map((p) => p.id);
	}

	function applyFormat(format: ExportFormat) {
		for (const page of selected.value) pageFormats[page.id] = format;
	}

	const summary = computed(() => {
		const n = selected.value.length;
		if (n === 0) return t("exportDialog.summaryNone");
		if (merge.value) return t("exportDialog.summaryMerged", { n, format: formatInfo(mergeFormat.value).label });
		const counts = new Map<string, number>();
		for (const page of selected.value) {
			const label = formatInfo(pageFormats[page.id] ?? "pdf").label;
			counts.set(label, (counts.get(label) ?? 0) + 1);
		}
		const parts = [...counts].map(([label, count]) => `${count} × ${label}`).join(", ");
		return n === 1
			? t("exportDialog.summaryOne", { format: parts.replace(/^1 × /, "") })
			: t("exportDialog.summaryMany", { n, parts });
	});

	/** Formats with known limits get a short note */
	const formatNote = computed(() => {
		const formats = merge.value ? [mergeFormat.value] : selected.value.map((p) => pageFormats[p.id]);
		return formats.includes("md") ? t("exportDialog.noteMarkdown") : "";
	});

	const statusText = computed(() => {
		switch (status.value) {
		case "working":
			return progress.value.total > 1
				? t("exportDialog.progress", { done: progress.value.done, total: progress.value.total })
				: t("exportDialog.exporting");
		case "done":
			return resultMode.value === "saved"
				? t("exportDialog.doneSaved", { n: resultCount.value })
				: t("exportDialog.doneDownloaded", { n: resultCount.value });
		case "cancelled":
			return t("exportDialog.cancelled");
		case "error":
			return t("exportDialog.failed");
		default:
			return "";
		}
	});

	function savePrefs() {
		const first = selected.value[0];
		const next: Prefs = {
			format: first ? (pageFormats[first.id] ?? "pdf") : (prefs.format ?? "pdf"),
			merge: merge.value,
			mergeFormat: mergeFormat.value,
			pageTitles: merge.value ? (prefs.pageTitles ?? false) : pageTitles.value,
			mergeTitles: merge.value ? pageTitles.value : (prefs.mergeTitles ?? true)
		};
		prefs = next;
		localStorage.setItem(PREFS_KEY, JSON.stringify(next));
	}

	async function onSubmit() {
		if (busy.value || !doc.value) return;
		if (!selected.value.length) {
			status.value = "idle";
			allBox.value?.focus();
			return;
		}
		savePrefs();
		status.value = "working";
		progress.value = { done: 0, total: merge.value ? 1 : selected.value.length };
		try {
			const files = await buildExport(doc.value, {
				projectName: projectName.value,
				pages: selected.value.map((p) => ({ id: p.id, format: pageFormats[p.id] ?? "pdf" })),
				merge: merge.value,
				mergeFormat: mergeFormat.value,
				pageTitles: pageTitles.value
			}, (done, total) => {
				progress.value = { done, total };
			});
			const result = files.length === 1
				? await saveFile(files[0]!, formatInfo(merge.value ? mergeFormat.value : (pageFormats[selected.value[0]!.id] ?? "pdf")).label)
				: await saveFiles(files, `${fileSafeName(projectName.value)}.zip`);
			if (result === "cancelled") {
				status.value = "cancelled";
				return;
			}
			resultCount.value = files.length;
			resultMode.value = result;
			status.value = "done";
		} catch (error) {
			console.error("Export failed:", error);
			status.value = "error";
		}
	}
</script>

<style>
.ui-dialog:has(.export-form) {
	inline-size: min(60rem, calc(100vw - var(--space-5)));
}

.export-form {
	display: flex;
	flex-direction: column;
	gap: var(--space-4);
}

.export-form__group {
	display: flex;
	flex-direction: column;
	gap: var(--space-2);
	margin: 0;
	padding: 0;
	border: 0;
	min-inline-size: 0;
}

.export-form__legend {
	margin-block-end: var(--space-2);
	padding: 0;
	font-size: var(--fs-sm);
	font-weight: 700;
	letter-spacing: 0.02em;
	color: var(--ui-text-muted);
}

.export-form__sublabel {
	margin: var(--space-2) 0 0;
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
}

.export-check {
	inline-size: 1.8rem;
	block-size: 1.8rem;
	margin: 0;
	flex: none;
	accent-color: var(--ui-accent);
	cursor: pointer;
}

.export-pages__head {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	padding: 0 var(--space-3);
}

.export-pages__all {
	font-weight: 600;
	cursor: pointer;
}

.export-pages__count {
	margin-inline-start: auto;
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
	font-variant-numeric: tabular-nums;
}

.export-pages {
	display: flex;
	flex-direction: column;
	gap: 0.3rem;
	max-block-size: min(34rem, 40dvh);
	margin: 0;
	padding: var(--space-1);
	overflow-y: auto;
	overscroll-behavior: contain;
	list-style: none;
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
}

.export-page {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	min-block-size: var(--control-min);
	padding: 0.4rem var(--space-2);
	border-radius: var(--radius-s);
	transition: background-color var(--ui-duration) ease;
}

.export-page.is-selected {
	background: color-mix(in srgb, var(--ui-accent) 12%, transparent);
}

.export-page__name {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	flex: 1;
	min-inline-size: 0;
	cursor: pointer;
}

.export-page__index {
	min-inline-size: 2ch;
	color: var(--ui-text-muted);
	font-variant-numeric: tabular-nums;
}

.export-page__title {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

/* Segmented format picker (radio group) */
.export-segmented {
	display: inline-flex;
	flex: none;
	margin: 0;
	padding: 0.2rem;
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-s);
	background: var(--ui-bg);
}

.export-segmented:disabled {
	opacity: 0.4;
}

.export-segmented__option {
	padding: 0.3rem 0.8rem;
	border-radius: calc(var(--radius-s) - 0.2rem);
	font-size: var(--fs-sm);
	font-weight: 600;
	color: var(--ui-text-muted);
	cursor: pointer;
	user-select: none;
}

.export-segmented:disabled .export-segmented__option {
	cursor: default;
}

.export-segmented__input:checked + .export-segmented__option {
	background: var(--ui-accent);
	color: var(--ui-accent-text);
}

.export-segmented__input:focus-visible + .export-segmented__option,
.export-card__input:focus-visible + .export-card {
	outline: 0.2rem solid var(--ui-focus, var(--ui-accent));
	outline-offset: 0.2rem;
}

.export-apply {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-1);
	font-size: var(--fs-sm);
}

.export-apply__label {
	margin-inline-end: var(--space-1);
	color: var(--ui-text-muted);
}

.export-apply__btn {
	min-block-size: 3.2rem;
	padding-inline: var(--space-2);
	font-size: var(--fs-sm);
}

/* Option cards (radio) */
.export-cards {
	display: grid;
	gap: var(--space-2);
}

.export-cards--2 {
	grid-template-columns: repeat(auto-fit, minmax(22rem, 1fr));
}

.export-cards--4 {
	grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
}

.export-card {
	display: flex;
	flex-direction: column;
	gap: 0.3rem;
	padding: var(--space-3);
	border: 0.1rem solid var(--ui-border-subtle);
	border-radius: var(--radius-m);
	background: var(--ui-bg);
	cursor: pointer;
	transition: border-color var(--ui-duration) ease, background-color var(--ui-duration) ease;
}

@media (hover: hover) {
	.export-card:hover {
		border-color: color-mix(in srgb, var(--ui-accent) 55%, var(--ui-border-subtle));
	}
}

.export-card__input:checked + .export-card {
	border-color: var(--ui-accent);
	background: color-mix(in srgb, var(--ui-accent) 14%, var(--ui-bg));
	box-shadow: inset 0 0 0 0.1rem var(--ui-accent);
}

.export-card__title {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	font-weight: 700;
}

.export-card__title .tc-icon {
	--icon-size: 1.8rem;
	color: var(--ui-accent);
}

.export-card__text {
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
	text-wrap: pretty;
}

.export-card--format {
	align-items: center;
	text-align: center;
}

.export-card__ext {
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
	font-family: ui-monospace, monospace;
}

.export-option {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	margin-block-start: var(--space-1);
}

.export-option label {
	cursor: pointer;
}

.export-summary {
	display: flex;
	align-items: center;
	gap: var(--space-2);
	margin: 0;
	padding: var(--space-3);
	border-radius: var(--radius-m);
	background: color-mix(in srgb, var(--ui-accent) 8%, var(--ui-bg));
	font-weight: 600;
}

.export-summary .tc-icon {
	--icon-size: 2rem;
	flex: none;
	color: var(--ui-accent);
}

.export-note {
	margin: 0;
	font-size: var(--fs-sm);
	color: var(--ui-text-muted);
}

.export-status {
	min-block-size: 1.5em;
	margin: 0;
	font-size: var(--fs-sm);
}

.export-status.is-done {
	color: var(--ui-success, #2ecc71);
}

.export-status.is-error {
	color: var(--ui-danger, #e5484d);
}

@media (max-width: 739.98px) {
	.export-page {
		flex-wrap: wrap;
	}

	.export-segmented {
		margin-inline-start: 3.6rem;
	}
}
</style>
