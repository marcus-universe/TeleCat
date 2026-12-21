import { unified } from "@astrojs/markdown-remark";
import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";
import headingIds from "./src/lib/heading-ids.mjs";

export default defineConfig({
	site: "https://marcus-universe.github.io",
	base: "/TeleCat",
	trailingSlash: "always",
	integrations: [mdx()],
	i18n: {
		defaultLocale: "en",
		locales: ["en", "de", "fr", "es", "it", "pl", "ru", "ja", "zh"],
		routing: { prefixDefaultLocale: false }
	},
	markdown: {
		// Code samples are short shell and YAML snippets: plain text in one colour, no highlighter
		syntaxHighlight: false,
		processor: unified({ rehypePlugins: [headingIds] })
	},
	devToolbar: { enabled: false }
});
