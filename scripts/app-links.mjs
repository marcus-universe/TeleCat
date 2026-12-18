// GitHub Pages has no file for addresses like /TeleCat/app/project/<id>. The 404 page sends them to
// /TeleCat/app/?go=project/<id>, and the line added here restores the address before the app starts.
// Usage: node scripts/app-links.mjs <folder with the generated web app>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const file = join(process.argv[2] ?? "dist/app", "index.html");
const script = `<script data-app-links>{const go=new URLSearchParams(location.search).get("go");if(go)history.replaceState(null,"",location.pathname+go.replace(/^\\/+/,""))}</script>`;
const html = readFileSync(file, "utf8");
if (html.includes("data-app-links")) {
	console.log(`${file} is ready`);
} else {
	const patched = html.replace(/<meta charset="utf-8">/i, match => match + script);
	if (patched === html) throw new Error(`No place for the script found in ${file}`);
	writeFileSync(file, patched);
	console.log(`${file} can open project links now`);
}
