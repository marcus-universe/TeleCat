// Adjusts the Android project that `tauri android init` generates. The generated folder
// (src-tauri/gen/android) is not committed, so CI runs this right after init:
//   node scripts/android-patch.mjs
//
// Why: TeleCat talks to its sync server over plain HTTP/WebSocket, both to the server built
// into the app (127.0.0.1) and to servers in the local network. Release builds block that by
// default.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const manifestPath = path.join(process.cwd(), "src-tauri", "gen", "android", "app", "src", "main", "AndroidManifest.xml");

function fail(message) {
	console.error(`android-patch: ${message}`);
	process.exit(1);
}

if (!fs.existsSync(manifestPath)) fail(`${manifestPath} not found, run "tauri android init" first`);
let manifest = fs.readFileSync(manifestPath, "utf8");

// Cleartext HTTP/WS is needed for 127.0.0.1 and LAN servers (release builds default to false)
const cleartext = /android:usesCleartextTraffic="[^"]*"/;
if (!cleartext.test(manifest)) fail("usesCleartextTraffic attribute not found in AndroidManifest.xml");
manifest = manifest.replace(cleartext, "android:usesCleartextTraffic=\"true\"");

// Network state and multicast (mDNS discovery of TeleCat servers in the LAN)
const internet = /([ \t]*)<uses-permission android:name="android\.permission\.INTERNET"\s*\/>/;
const match = manifest.match(internet);
if (!match) fail("INTERNET permission not found in AndroidManifest.xml");
const extra = ["ACCESS_NETWORK_STATE", "ACCESS_WIFI_STATE", "CHANGE_WIFI_MULTICAST_STATE"]
	.filter((name) => !manifest.includes(`android.permission.${name}"`))
	.map((name) => `${match[1]}<uses-permission android:name="android.permission.${name}" />`);
if (extra.length) manifest = manifest.replace(internet, `${match[0]}\n${extra.join("\n")}`);

fs.writeFileSync(manifestPath, manifest, "utf8");
console.log(`android-patch: patched ${path.relative(process.cwd(), manifestPath)}`);
