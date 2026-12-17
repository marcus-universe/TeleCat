// Writes latest.json, the file the in-app updater of the desktop builds reads
// (endpoint in src-tauri/tauri.conf.json → plugins.updater). Used by the release workflow:
//   node scripts/make-latest-json.mjs <dir with release files> <tag> <owner/repo> <version>
// Needs the .sig files that `tauri build` writes when TAURI_SIGNING_PRIVATE_KEY is set.
// Without any signature no file is written and the script exits with code 2.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const [dir, tag, repo, version] = process.argv.slice(2);
if (!dir || !tag || !repo || !version) {
	console.error("usage: node scripts/make-latest-json.mjs <dir> <tag> <owner/repo> <version>");
	process.exit(1);
}

const files = fs.readdirSync(dir);
// Updater target → file that updates it. The "-nsis" / "-appimage" names are what newer
// updater versions ask for first; the short names are the fallback.
const targets = [
	[["windows-x86_64", "windows-x86_64-nsis"], /-setup\.exe$/i],
	[["windows-x86_64-msi"], /\.msi$/i],
	[["darwin-aarch64", "darwin-x86_64", "darwin-aarch64-app", "darwin-x86_64-app"], /\.app\.tar\.gz$/i],
	[["linux-x86_64", "linux-x86_64-appimage"], /\.AppImage$/]
];

const platforms = {};
for (const [names, pattern] of targets) {
	const file = files.find((name) => pattern.test(name));
	if (!file || !files.includes(`${file}.sig`)) continue;
	const entry = {
		signature: fs.readFileSync(path.join(dir, `${file}.sig`), "utf8").trim(),
		url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(file)}`
	};
	for (const name of names) platforms[name] = entry;
}

if (!Object.keys(platforms).length) {
	console.error("make-latest-json: no signed update packages found, latest.json not written");
	process.exit(2);
}

const latest = {
	version,
	notes: `https://github.com/${repo}/releases/tag/${tag}`,
	pub_date: new Date().toISOString(),
	platforms
};
fs.writeFileSync(path.join(dir, "latest.json"), `${JSON.stringify(latest, null, "\t")}\n`, "utf8");
console.log(`make-latest-json: ${Object.keys(platforms).join(", ")}`);
