<template>
	<div class="file-menu">
		<button
			type="button"
			class="ui-btn ui-btn--ghost nav-text-btn"
			v-bind="triggerAttrs"
			@click="onTriggerClick"
		>
			{{ t("nav.file") }}
			<DesignIcons icon="chevron" />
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
			<button type="button" class="ui-menu-item" @click="run(onSaveAs)">
				<DesignIcons icon="save" />{{ t("fileMenu.saveAs") }}
			</button>
			<hr>
			<p :id="exportLabelId" class="ui-menu-label">
				{{ t("fileMenu.export") }}
			</p>
			<div role="group" :aria-labelledby="exportLabelId">
				<button v-for="fmt in exportFormats" :key="fmt.id" type="button" class="ui-menu-item" @click="run(() => onExport(fmt.id))">
					<DesignIcons icon="upload" />{{ fmt.label }}
				</button>
			</div>
		</div>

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
	import ImportDialog from "~/components/Layout/ImportDialog.vue";
	import { createProjectFromData, createProjectFromFile } from "~/composables/project/projectFiles";
	import { emitAppEvent } from "~/composables/useAppEvents";
	import { importDocument, pickImportFile, UnsupportedImportError } from "~/composables/useDocumentImport";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";
	import { useTelecatFileHandler } from "~/composables/useTelecatFileHandler";
	import { useNetworkStore } from "~/stores/network";
	import { useStore } from "~/stores/store";

	type ExportFormat = "docx" | "pdf" | "odt" | "md";

	const { t } = useI18n();
	const { saveTelecatFile } = useTelecatFileHandler();
	const network = useNetworkStore();
	const router = useRouter();
	const { initServerUrl } = useTelecatServer();
	const { triggerId, popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	const route = useRoute();
	const exportLabelId = useId();
	const importState = ref<"idle" | "loading" | "choose" | "error">("idle");
	const importFileName = ref("");
	const importError = ref("");
	let importedHtml = "";

	const exportFormats = computed<Array<{ id: ExportFormat, label: string }>>(() => [
		{ id: "docx", label: t("fileMenu.word") },
		{ id: "pdf", label: t("fileMenu.pdf") },
		{ id: "odt", label: t("fileMenu.odt") },
		{ id: "md", label: t("fileMenu.markdown") }
	]);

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

	async function onNew() {
		try {
			const id = await createProjectFromData(newProjectName(), null, targetServer());
			emitAppEvent("file:new", undefined);
			await openCreated(id);
		} catch (e) {
			console.error("Project creation failed:", e);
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
			}
		};
		input.click();
	}

	function resetImport() {
		importState.value = "idle";
		importedHtml = "";
	}

	/** In an open project the document goes into the editor; on the dashboard it becomes a new local project */
	async function onImport() {
		const file = await pickImportFile();
		if (!file) return;
		importFileName.value = file.name;
		importState.value = "loading";
		try {
			const doc = await importDocument(file);
			if (!doc.html.trim()) throw new Error("empty");
			if (route.path.startsWith("/project")) {
				importedHtml = doc.html;
				importState.value = "choose";
				return;
			}
			const id = await createProjectFromData(doc.name, { textContent: doc.html }, targetServer());
			resetImport();
			await openCreated(id);
		} catch (err) {
			console.error("Import failed:", err);
			importError.value = err instanceof UnsupportedImportError
				? t("import.unsupported")
				: (err as Error)?.message === "empty" ? t("import.empty", { name: file.name }) : t("import.failed", { name: file.name });
			importState.value = "error";
		}
	}

	function applyImport(mode: "replace" | "insert") {
		emitAppEvent("file:importContent", { content: importedHtml, mode });
		resetImport();
	}

	function onSaveAs() {
		const name = network.projects.find((p) => p.id === route.params.id)?.name ?? "TeleCat";
		saveTelecatFile(name);
	}

	function onExport(fmt: ExportFormat) {
		emitAppEvent(`file:export:${fmt}` as const, undefined);
	}
</script>
