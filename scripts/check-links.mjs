// Checks every internal link, image, script and anchor in dist/. Links below /TeleCat/app/ belong to the web app and are skipped.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const base = "/TeleCat/";
const site = "https://marcus-universe.github.io";
const dist = resolve(import.meta.dirname, "../dist");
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
		// A German page should not send readers to the English version, apart from the language switch
		if (own.startsWith(`${base}de/`) && /^(docs|download)\//.test(url.pathname.slice(base.length)) && !new RegExp(`<a href="${link}"[^>]*data-lang-link`).test(html) && !html.includes(`hreflang="en" href="${link}"`)) problems.push(`${page}: ${link} leads to the English page`);
	}
	const seen = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
	for (const id of new Set(seen.filter((id, i) => seen.indexOf(id) !== i))) problems.push(`${page}: id "${id}" is used twice`);
}
// Both languages need the same pages with the same docs anchors
for (const page of pages.filter(p => /^docs[\\/]/.test(p))) {
	const anchors = file => [...readFileSync(file, "utf8").matchAll(/<h[23][^>]*\sid="([^"]+)"/g)].map(m => m[1]).join();
	const german = join(dist, "de", page);
	if (!existsSync(german)) problems.push(`de/${page} is missing`);
	else if (anchors(join(dist, page)) !== anchors(german)) problems.push(`${page}: anchors differ between English and German`);
}

console.log(`${pages.length} pages, ${checked} links checked`);
if (problems.length) {
	console.error([...new Set(problems)].join("\n"));
	process.exit(1);
}
