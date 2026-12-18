import mdx from "@astrojs/mdx";
import { defineConfig } from "astro/config";

export default defineConfig({
	site: "https://marcus-universe.github.io",
	base: "/TeleCat",
	trailingSlash: "always",
	integrations: [mdx()],
	i18n: {
		defaultLocale: "en",
		locales: ["en", "de"],
		routing: { prefixDefaultLocale: false }
	},
	markdown: {
		// Code samples are short shell and YAML snippets: plain text in one colour, no highlighter
		syntaxHighlight: false
	},
	devToolbar: { enabled: false }
});
