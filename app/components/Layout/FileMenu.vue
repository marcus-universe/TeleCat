<template>
	<div class="file-menu">
		<button
			type="button"
			class="ui-btn ui-btn--ghost nav-text-btn file-menu__trigger"
			v-bind="triggerAttrs"
			:aria-label="t('nav.file')"
			:title="t('nav.file')"
			@click="onTriggerClick"
		>
			<DesignIcons icon="folder" customclass="file-menu__icon" />
			<span class="file-menu__label">{{ t("nav.file") }}</span>
			<DesignIcons icon="chevron" customclass="file-menu__chevron" />
		</button>
		<div
			:id="popoverId"
			ref="popoverEl"
			popover
			class="ui-popover"
			focusgroup="menu nomemory"
			:aria-labelledby="triggerId"
			@toggle="onToggle"
		>
			<button type="button" class="ui-menu-item" @click="run(onNew)">
				<DesignIcons icon="plus" />{{ t("fileMenu.new") }}
			</button>
			<button type="button" class="ui-menu-item" @click="run(onOpen)">
				<DesignIcons icon="folder" />{{ t("fileMenu.open") }}
			</button>
			<button type="button" class="ui-menu-item" @click="run(onImport)">
				<DesignIcons icon="download" />{{ t("fileMenu.import") }}
			</button>
			<button v-if="canExport" type="button" class="ui-menu-item" aria-haspopup="dialog" @click="run(openExport)">
				<DesignIcons icon="export" />{{ t("fileMenu.exportEllipsis") }}
			</button>
			<template v-if="canExport">
				<hr>
				<button type="button" class="ui-menu-item" @click="run(onSaveAs)">
					<DesignIcons icon="save" />{{ t("fileMenu.saveAs") }}
				</button>
			</template>
		</div>

		<ExportDialog v-if="canExport" :open="exportOpen" @close="exportOpen = false" />
		<ImportDialog
			:state="importState"
			:file-name="importFileName"
			:error="importError"
			@cancel="resetImport"
			@replace="applyImport('replace')"
			@insert="applyImport('insert')"
		/>
	</div>
</template>

<script lang="ts" setup>
	import ExportDialog from "~/components/Layout/ExportDialog.vue";
	import ImportDialog from "~/components/Layout/ImportDialog.vue";
	import { createProjectFromData, createProjectFromFile } from "~/composables/project/projectFiles";
	import { useProjectSession } from "~/composables/project/useProjectSession";
	import { emitAppEvent } from "~/composables/useAppEvents";
	import { importDocument, pickImportFile, UnsupportedImportError } from "~/composables/useDocumentImport";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";
	import { useTelecatFileHandler } from "~/composables/useTelecatFileHandler";
	import { useNetworkStore } from "~/stores/network";
	import { useStore } from "~/stores/store";

	const { t } = useI18n();
	const { saveTelecatFile } = useTelecatFileHandler();
	const network = useNetworkStore();
	const router = useRouter();
	const { initServerUrl } = useTelecatServer();
	const { triggerId, popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	const route = useRoute();
	const routeProjectId = computed(() => ("id" in route.params ? route.params.id : undefined));
	const importState = ref<"idle" | "loading" | "choose" | "error">("idle");
	const importFileName = ref("");
	const importError = ref("");
	let importedHtml = "";
	/** Cancelling or starting another import outdates the one still running */
	let importRun = 0;

	const { state: session } = useProjectSession();
	/** Export works on the open project (all its pages) */
	const canExport = computed(() => route.path.startsWith("/project") && session.synced && !useStore().isClientMode);
	const exportOpen = ref(false);

	function openExport() {
		exportOpen.value = true;
	}

	onMounted(() => {
		initServerUrl();
	});

	function run(action: () => void) {
		close(false);
		action();
	}

	/** Projects are created on the server the open project lives on (or the dashboard selection) */
	function targetServer() {
		return route.path.startsWith("/project") ? ((route.query.server as string | undefined) ?? network.serverUrl) : network.serverUrl;
	}

	async function openCreated(id: string) {
		useStore().setClientMode(false);
		const server = targetServer();
		await router.push({ path: `/project/${id}`, query: server ? { server } : {} });
	}

	function newProjectName() {
		return `${t("dashboard.localProjectDefaultName")} ${new Date().toLocaleString()}`;
	}

	function showError(fileName: string, message: string) {
		importFileName.value = fileName;
		importError.value = message;
		importState.value = "error";
	}

	async function onNew() {
		const name = newProjectName();
		try {
			await openCreated(await createProjectFromData(name, null, targetServer()));
		} catch (e) {
			console.error("Project creation failed:", e);
			showError(name, e instanceof Error ? e.message : String(e));
		}
	}

	function onOpen() {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = ".telecat,.json,application/json";
		input.onchange = async (event) => {
			const file = (event.target as HTMLInputElement)?.files?.[0];
			if (!file) return;
			try {
				await openCreated(await createProjectFromFile(file, targetServer()));
			} catch (err) {
				console.error("Failed to open .telecat/.json file:", err);
				showError(file.name, t("import.failed", { name: file.name }));
			}
		};
		input.click();
	}

	function resetImport() {
		importRun++;
		importState.value = "idle";
		importedHtml = "";
	}

	/** In an open project the document goes into the editor; on the dashboard it becomes a new local project */
	async function onImport() {
		const file = await pickImportFile();
		if (!file) return;
		const run = ++importRun;
		importFileName.value = file.name;
		importState.value = "loading";
		try {
			const doc = await importDocument(file);
			if (run !== importRun) return;
			if (!doc.html.trim()) throw new Error("empty");
			if (route.path.startsWith("/project")) {
				importedHtml = doc.html;
				importState.value = "choose";
				return;
			}
			const id = await createProjectFromData(doc.name, { textContent: doc.html }, targetServer());
			if (run !== importRun) return;
			resetImport();
			await openCreated(id);
		} catch (err) {
			if (run !== importRun) return;
			console.error("Import failed:", err);
			showError(file.name, err instanceof UnsupportedImportError
				? t("import.unsupported")
				: (err as Error)?.message === "empty" ? t("import.empty", { name: file.name }) : t("import.failed", { name: file.name }));
		}
	}

	function applyImport(mode: "replace" | "insert") {
		emitAppEvent("file:importContent", { content: importedHtml, mode });
		resetImport();
	}

	function onSaveAs() {
		const name = network.projects.find((p) => p.id === routeProjectId.value)?.name ?? "TeleCat";
		saveTelecatFile(name);
	}
</script>
