import type { TelecatFileV2 } from "./project/projectDoc";
import { fileSafeName } from "./export/exportModel";
import { saveFile } from "./export/saveFiles";
import { currentProjectFile, loadProjectState, toProjectFile } from "./project/projectFiles";

export function useTelecatFileHandler() {
	async function save(file: TelecatFileV2) {
		const mime = "application/json";
		const blob = new Blob([JSON.stringify(file, null, 2)], { type: mime });
		await saveFile({ name: `${fileSafeName(file.name)}.telecat`, blob, mime }, "TeleCat");
	}

	/** Saves the open project (all pages and settings) as a .telecat file */
	async function saveTelecatFile(projectName: string) {
		const file = currentProjectFile(projectName);
		if (file) await save(file);
	}

	/** The same for a project that is not open */
	async function downloadProject(id: string, name: string, serverUrl: string | null | undefined) {
		await save(toProjectFile(name, await loadProjectState(id, serverUrl)));
	}

	return { saveTelecatFile, downloadProject };
}
