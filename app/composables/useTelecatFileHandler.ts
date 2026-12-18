import { fileSafeName } from "./export/exportModel";
import { saveFile } from "./export/saveFiles";
import { currentProjectFile } from "./project/projectFiles";

export function useTelecatFileHandler() {
	/** Saves the open project (all pages and settings) as a .telecat file */
	async function saveTelecatFile(projectName: string) {
		const file = currentProjectFile(projectName);
		if (!file) return;
		const mime = "application/json";
		const blob = new Blob([JSON.stringify(file, null, 2)], { type: mime });
		await saveFile({ name: `${fileSafeName(projectName)}.telecat`, blob, mime }, "TeleCat");
	}

	return { saveTelecatFile };
}
