import type { APIRoute } from "astro";
import { groups } from "../lib/docs";
import { APP_URL, href, langs, SITE } from "../lib/site";

const paths = ["", "download/", "docs/", ...groups.flatMap(g => g.slugs).map(slug => `docs/${slug}/`)];

export const GET: APIRoute = () => {
	const url = (path: string, lang: (typeof langs)[number]) => SITE + href(path, lang);
	const entries = paths.flatMap(path => langs.map(lang => `	<url>
		<loc>${url(path, lang)}</loc>
${langs.map(l => `		<xhtml:link rel="alternate" hreflang="${l}" href="${url(path, l)}"/>`).join("\n")}
	</url>`));
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join("\n")}
	<url><loc>${SITE}${APP_URL}</loc></url>
</urlset>
`, { headers: { "content-type": "application/xml" } });
};
