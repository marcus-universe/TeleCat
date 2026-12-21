// Checks every internal link, image, script and anchor in dist/. Links below /TeleCat/app/ belong to the web app and are skipped.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const base = "/TeleCat/";
const site = "https://marcus-universe.github.io";
const dist = resolve(import.meta.dirname, "../dist");
// One file per language. English pages have no language folder.
const others = readdirSync(resolve(import.meta.dirname, "../src/i18n/locales")).map(file => file.replace(/\.json$/, "")).filter(lang => lang !== "en");
const langOf = path => others.find(lang => path.startsWith(`${lang}/`)) ?? "en";
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pages = readdirSync(dist, { recursive: true }).filter(file => file.endsWith(".html") && !/^old[\\/]/.test(file));
const ids = new Map();
const idsOf = file => ids.get(file) ?? ids.set(file, new Set([...readFileSync(file, "utf8").matchAll(/\sid="([^"]+)"/g)].map(m => m[1]))).get(file);
const problems = [];
let checked = 0;

for (const page of pages) {
	const file = join(dist, page);
	const html = readFileSync(file, "utf8");
	const own = base + page.replaceAll("\\", "/").replace(/index\.html$/, "");
	const links = [...html.matchAll(/\s(?:href|src|data-src)="([^"]+)"/g)].map(m => m[1]);
	for (const set of html.matchAll(/\ssrcset="([^"]+)"/g)) links.push(...set[1].split(",").map(part => part.trim().split(" ")[0]));
	for (const link of links) {
		const url = new URL(link.replaceAll("&amp;", "&"), site + own);
		if (url.origin !== site || url.pathname.startsWith(`${base}app/`)) continue;
		checked++;
		if (!url.pathname.startsWith(base)) { problems.push(`${page}: ${link} leaves ${base}`); continue; }
		let target = join(dist, decodeURIComponent(url.pathname.slice(base.length)));
		if (existsSync(target) && statSync(target).isDirectory()) {
			if (!url.pathname.endsWith("/")) problems.push(`${page}: ${link} has no slash at the end`);
			target = join(target, "index.html");
		}
		if (!existsSync(target)) problems.push(`${page}: ${link} not found`);
		else if (url.hash && target.endsWith(".html") && !idsOf(target).has(decodeURIComponent(url.hash.slice(1)))) problems.push(`${page}: ${link} has no such anchor`);
		// A page should not send readers to another language, apart from the language switch. The 404 page holds every language.
		if (page === "404.html") continue;
		const rest = url.pathname.slice(base.length);
		const mine = langOf(own.slice(base.length));
		if (langOf(rest) !== mine && /^(?:[a-z]{2}\/)?(docs|download)\//.test(rest) && !new RegExp(`<a href="${escaped(link)}"[^>]*data-lang-link|hreflang="[^"]+" href="${escaped(link)}"`).test(html)) problems.push(`${page}: ${link} leads to a page in another language (${langOf(rest)})`);
	}
	const seen = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
	for (const id of new Set(seen.filter((id, i) => seen.indexOf(id) !== i))) problems.push(`${page}: id "${id}" is used twice`);
}
// Every language needs the same pages with the same docs anchors
for (const page of pages.filter(p => /^(docs[\\/]|download[\\/]|index\.html$)/.test(p))) {
	const anchors = file => [...readFileSync(file, "utf8").matchAll(/<h[23][^>]*\sid="([^"]+)"/g)].map(m => m[1]).join();
	for (const lang of others) {
		const translated = join(dist, lang, page);
		if (!existsSync(translated)) problems.push(`${lang}/${page} is missing`);
		else if (anchors(join(dist, page)) !== anchors(translated)) problems.push(`${page}: anchors differ between en and ${lang}`);
	}
}

console.log(`${pages.length} pages, ${checked} links checked`);
if (problems.length) {
	console.error([...new Set(problems)].join("\n"));
	process.exit(1);
}
