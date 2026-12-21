import { getCollection } from "astro:content";
import { docsText } from "../i18n";
import { href, type Lang } from "./site";

/** Order of the docs. Every slug needs a file in src/content/docs/<language>/ for every language. */
export const groups = [
	{ id: "basics", slugs: ["getting-started", "writing", "prompting", "controls"] },
	{ id: "devices", slugs: ["network", "docker", "remote-control", "projector", "companion", "osc"] },
	{ id: "lookup", slugs: ["reference"] }
] as const;

export async function docsOf(lang: Lang) {
	const all = await getCollection("docs", entry => entry.id.startsWith(`${lang}/`));
	return groups.map(group => ({
		title: docsText[lang].groups[group.id],
		pages: group.slugs.map(slug => {
			const entry = all.find(e => e.id === `${lang}/${slug}`);
			if (!entry) throw new Error(`Docs page missing: ${lang}/${slug}.mdx`);
			return { slug, entry, url: href(`docs/${slug}/`, lang), title: entry.data.title, description: entry.data.description };
		})
	}));
}
export type DocsNav = Awaited<ReturnType<typeof docsOf>>;
