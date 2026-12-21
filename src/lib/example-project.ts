import type { Messages } from "../i18n";
import { APP_URL, type Lang } from "./site";

// The web app keeps projects without a server in localStorage (see useLocalProjects.ts in the app)
// and builds the document from there when it opens the project for the first time.
const INDEX = "telecat-local:projects";
const LOCALE = "telecat-locale";

/** Puts the example project into this browser once and returns its address. Later edits stay untouched. */
export function exampleUrl(lang: Lang, example: Messages["example"]) {
	const id = `local-example-${lang}`;
	const key = `telecat-local:project:${id}`;
	try {
		const projects = JSON.parse(localStorage.getItem(INDEX) ?? "[]") as { id: string }[];
		if (!localStorage.getItem(key) || !projects.some(project => project.id === id)) {
			const now = new Date().toISOString();
			localStorage.setItem(key, JSON.stringify({ textContent: example.html }));
			localStorage.setItem(INDEX, JSON.stringify([
				{ id, name: example.name, created_at: now, updated_at: now },
				...projects.filter(project => project.id !== id)
			]));
		}
		if (!localStorage.getItem(LOCALE)) localStorage.setItem(LOCALE, lang);
		return `${APP_URL}?go=project/${id}`;
	} catch {
		// Storage blocked or unreadable: the dashboard still works
		return APP_URL;
	}
}
