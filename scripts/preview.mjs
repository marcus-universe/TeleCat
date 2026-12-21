// Serves dist/ the way GitHub Pages does: at the root of the domain, with 404.html for unknown paths.
// Optional: APP_DIR=<folder with a generated web app> to preview the demo below /app/ too.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const base = "/";
const port = Number(process.env.PORT ?? 4173);
const dist = resolve(import.meta.dirname, "../dist");
const app = process.env.APP_DIR && resolve(process.env.APP_DIR);
const types = {
	".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
	".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".xml": "application/xml",
	".sh": "application/x-sh", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json"
};

createServer((request, response) => {
	const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
	if (base !== "/" && (path === "/" || path === base.slice(0, -1))) return response.writeHead(302, { location: base }).end();

	let file;
	if (path.startsWith(base)) {
		const rest = path.slice(base.length);
		const inApp = app && rest.startsWith("app/");
		const root = inApp ? app : dist;
		file = normalize(join(root, inApp ? rest.slice(4) : rest));
		if (!file.startsWith(root)) file = undefined;
		else if (existsSync(file) && statSync(file).isDirectory()) {
			if (!path.endsWith("/")) return response.writeHead(301, { location: `${path}/` }).end();
			file = join(file, "index.html");
		}
	}
	const found = file && existsSync(file);
	const send = found ? file : join(dist, "404.html");
	if (!existsSync(send)) return response.writeHead(404).end("Not found");
	response.writeHead(found ? 200 : 404, { "content-type": types[extname(send)] ?? "application/octet-stream" });
	createReadStream(send).pipe(response);
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}${base}`));
