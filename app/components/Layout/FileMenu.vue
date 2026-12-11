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
		<NewProjectDialog
			:show="showNewDialog"
			@remote="confirmNewRemote"
			@local="startLocalProject"
			@cancel="showNewDialog = false"
		/>
	</div>
</template>

<script lang="ts" setup>
	import { useNetworkStore } from "@/stores/network";
	import { getDefaultProjectData, useStore } from "@/stores/store";
	import ImportDialog from "~/components/Layout/ImportDialog.vue";
	import NewProjectDialog from "~/components/Layout/NewProjectDialog.vue";
	import { emitAppEvent } from "~/composables/useAppEvents";
	import { importDocument, pickImportFile, UnsupportedImportError } from "~/composables/useDocumentImport";
	import { useLocalProjects } from "~/composables/useLocalProjects";
	import { usePopoverMenu } from "~/composables/usePopoverMenu";
	import { useTelecatFileHandler } from "~/composables/useTelecatFileHandler";

	type ExportFormat = "docx" | "pdf" | "odt" | "md";

	const { t } = useI18n();
	const { saveTelecatFile } = useTelecatFileHandler();
	const { createLocalProject } = useLocalProjects();
	const network = useNetworkStore();
	const router = useRouter();
	const { createProject, initServerUrl } = useTelecatServer();
	const { triggerId, popoverId, popoverEl, triggerAttrs, onTriggerClick, onToggle, close } = usePopoverMenu();

	const route = useRoute();
	const exportLabelId = useId();
	const importState = ref<"idle" | "loading" | "choose" | "error">("idle");
	const importFileName = ref("");
	const importError = ref("");
	let importedHtml = "";
	const showNewDialog = ref(false);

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

	function onNew() {
		showNewDialog.value = true;
	}

	async function confirmNewRemote() {
		showNewDialog.value = false;
		try {
			network.setConnectionMode("remote");
			const project = await createProject(undefined, getDefaultProjectData());
			await router.push(`/project/${project.id}?role=host`);
		} catch (e) {
			console.error("Remote project creation failed:", e);
		}
	}

	async function openStoredLocalProject(id: string) {
		const store = useStore();
		network.setConnectionMode("local");
		store.setClientMode(false);
		await router.push(`/project/${id}?role=host&mode=local`);
	}

	async function startLocalProject() {
		showNewDialog.value = false;
		try {
			const project = await createLocalProject(undefined, getDefaultProjectData());
			emitAppEvent("file:new", undefined);
			await openStoredLocalProject(project.id);
		} catch (e) {
			console.error("Local project creation failed:", e);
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
				const data = JSON.parse(await file.text());
				const name = file.name.replace(/\.(?:telecat|json)$/i, "");
				const project = await createLocalProject(name, { ...getDefaultProjectData(), ...data });
				await openStoredLocalProject(project.id);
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
			const project = await createLocalProject(doc.name, { ...getDefaultProjectData(), textContent: doc.html });
			resetImport();
			await openStoredLocalProject(project.id);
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
		saveTelecatFile();
	}

	function onExport(fmt: ExportFormat) {
		emitAppEvent(`file:export:${fmt}` as const, undefined);
	}
</script>
