// Adjusts the Android / iOS projects that `tauri android init` / `tauri ios init` generate.
// The generated folders (src-tauri/gen/android, src-tauri/gen/apple) are not committed, so CI
// runs this right after init:  node scripts/mobile-patch.mjs android|ios
//
// Why: TeleCat talks to its sync server over plain HTTP/WebSocket, both to the server built
// into the app (127.0.0.1) and to servers in the local network. Release builds block that by
// default on both platforms.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const platform = process.argv[2];
const gen = path.join(process.cwd(), "src-tauri", "gen");

function fail(message) {
	console.error(`mobile-patch: ${message}`);
	process.exit(1);
}

function patchAndroid() {
	const manifestPath = path.join(gen, "android", "app", "src", "main", "AndroidManifest.xml");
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
	console.log(`mobile-patch: patched ${path.relative(process.cwd(), manifestPath)}`);
}

function patchIos() {
	const apple = path.join(gen, "apple");
	if (!fs.existsSync(apple)) fail(`${apple} not found, run "tauri ios init" first`);
	const dir = fs.readdirSync(apple).find((name) => name.endsWith("_iOS") && fs.existsSync(path.join(apple, name, "Info.plist")));
	if (!dir) fail("no *_iOS/Info.plist found in src-tauri/gen/apple");
	const plistPath = path.join(apple, dir, "Info.plist");
	let plist = fs.readFileSync(plistPath, "utf8");

	const keys = {
		// Plain HTTP/WS to IP addresses and .local names in the LAN (not to the internet)
		NSAppTransportSecurity: "<dict>\n\t\t<key>NSAllowsLocalNetworking</key>\n\t\t<true/>\n\t</dict>",
		// iOS asks the user once before the app may reach devices in the local network
		NSLocalNetworkUsageDescription: "<string>TeleCat connects to TeleCat servers and remote controls in your local network.</string>",
		NSBonjourServices: "<array>\n\t\t<string>_telecat._tcp</string>\n\t</array>"
	};
	const additions = Object.entries(keys)
		.filter(([key]) => !plist.includes(`<key>${key}</key>`))
		.map(([key, value]) => `\t<key>${key}</key>\n\t${value}\n`)
		.join("");
	const end = plist.lastIndexOf("</dict>");
	if (end === -1) fail("Info.plist has no closing </dict>");
	plist = plist.slice(0, end) + additions + plist.slice(end);

	fs.writeFileSync(plistPath, plist, "utf8");
	console.log(`mobile-patch: patched ${path.relative(process.cwd(), plistPath)}`);
}

if (platform === "android") patchAndroid();
else if (platform === "ios") patchIos();
else fail("usage: node scripts/mobile-patch.mjs android|ios");
