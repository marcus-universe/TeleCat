// Release data baked into the page at build time. Falls back to the stored copy when GitHub does not answer.
import stored from "../data/release.json";
import { API_LATEST, type Release } from "./releases";

async function load(): Promise<Release> {
	try {
		const token = process.env.GITHUB_TOKEN;
		const response = await fetch(API_LATEST, {
			headers: { accept: "application/vnd.github+json", ...(token && { authorization: `Bearer ${token}` }) },
			signal: AbortSignal.timeout(8000)
		});
		if (response.ok) return await response.json() as Release;
		console.warn(`GitHub answered ${response.status}, using src/data/release.json`);
	} catch (error) {
		console.warn("GitHub not reachable, using src/data/release.json", error);
	}
	return stored;
}
export const release = await load();
