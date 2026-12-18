import { getCollection } from "astro:content";
import { href, type Lang } from "./site";

/** Order of the docs. Every slug needs a file in src/content/docs/en and /de. */
export const groups = [
	{ title: { en: "The basics", de: "Grundlagen" }, slugs: ["getting-started", "writing", "prompting", "controls"] },
	{ title: { en: "More devices", de: "Mehrere Geräte" }, slugs: ["network", "docker", "remote-control", "projector", "companion", "osc"] },
	{ title: { en: "Look it up", de: "Nachschlagen" }, slugs: ["reference"] }
];

export async function docsOf(lang: Lang) {
	const all = await getCollection("docs", entry => entry.id.startsWith(`${lang}/`));
	return groups.map(group => ({
		title: group.title[lang],
		pages: group.slugs.map(slug => {
			const entry = all.find(e => e.id === `${lang}/${slug}`);
			if (!entry) throw new Error(`Docs page missing: ${lang}/${slug}.mdx`);
			return { slug, entry, url: href(`docs/${slug}/`, lang), title: entry.data.title, description: entry.data.description };
		})
	}));
}
export type DocsNav = Awaited<ReturnType<typeof docsOf>>;
