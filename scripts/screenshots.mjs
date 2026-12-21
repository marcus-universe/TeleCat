// Takes the app screenshots used on the website, in English and German.
//
// Needs a running TeleCat server with an EMPTY throwaway database that also serves the web UI, e.g.
//   TELECAT_PORT=4599 TELECAT_NAME=Studio DATABASE_URL=sqlite://tmp/shots.sqlite \
//   TELECAT_STATIC_DIR=<TeleCat>/.output/public telecat-server
// Then: TELECAT_URL=http://127.0.0.1:4599 pnpm screenshots [en|de]
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import de from "../src/i18n/locales/de.json" with { type: "json" };
import en from "../src/i18n/locales/en.json" with { type: "json" };

// The example project of each language that has its own pictures
const example = { en: en.example, de: de.example };

const url = process.env.TELECAT_URL ?? "http://127.0.0.1:4599";
const only = process.argv[2];
const out = new URL("../src/assets/screenshots/", import.meta.url);

const texts = {
	en: {
		locale: "en-US",
		name: "Studio laptop",
		phone: "Phone",
		stage: "Stage",
		project: example.en.name,
		preset: "Studio A upright",
		others: ["Wedding speech", "Product launch"],
		pages: ["Intro", "Interview", "Outro"],
		bookmarks: ["The sofa", "Sponsor"],
		html: example.en.html,
		l: { file: "File", exp: "Export …", settings: "Settings", appearance: "Appearance", controls: "Controls", preview: "Preview", addPage: "Add page", play: "Play", reverse: "Reverse direction" }
	},
	de: {
		locale: "de-DE",
		name: "Studio-Laptop",
		phone: "Handy",
		stage: "Bühne",
		project: example.de.name,
		preset: "Studio A hochkant",
		others: ["Hochzeitsrede", "Produktvorstellung"],
		pages: ["Intro", "Interview", "Outro"],
		bookmarks: ["Das Sofa", "Sponsor"],
		html: example.de.html,
		l: { file: "Datei", exp: "Exportieren …", settings: "Einstellungen", appearance: "Darstellung", controls: "Steuerung", preview: "Vorschau", addPage: "Page hinzufügen", play: "Abspielen", reverse: "Richtung umkehren" }
	}
};

/**
 * The Server tab and the OSC settings of the desktop app: the same web UI with the app's commands
 * answered by example values, so the pictures show no real addresses.
 */
function desktopApp(serverName) {
	const info = { name: "TeleCat", serverId: "shots", serverName, version: "2.0.0", auth: false, localUrl: location.origin, shared: true, lanPort: 4000, sharePort: 4000, localHost: "telecat4821.local", addresses: ["192.168.1.20"] };
	const other = { url: "http://192.168.1.10:4000", serverId: "nas", serverName: "TeleCat Server", auth: true, source: "mdns" };
	const osc = { enabled: true, running: true, port: 8000, feedback: "192.168.1.50:9000", error: null, lastMessage: { address: "/telecat/play", from: "192.168.1.50:9000", at: 1, known: true }, instances: [] };
	const answers = { server_info: info, discover_servers: [other], used_local_ids: [], osc_status: osc, update_mode: "none" };
	window.isTauri = true;
	window.__TAURI_INTERNALS__ = {
		metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
		transformCallback: () => 1,
		invoke: async command => structuredClone(answers[command] ?? null)
	};
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Every language starts with an empty dashboard. Never deletes anything unless SHOTS_RESET=1 is set. */
async function emptyServer() {
	const list = async () => {
		const body = await (await fetch(`${url}/api/projects`)).json();
		return body.projects ?? body;
	};
	const projects = await list();
	if (projects.length && process.env.SHOTS_RESET !== "1") {
		throw new Error(`${url} already has ${projects.length} project(s). Use a throwaway database, or set SHOTS_RESET=1 to delete them.`);
	}
	for (const project of projects) await fetch(`${url}/api/projects/${project.id}`, { method: "DELETE" });
}

async function run(browser, lang) {
	const t = texts[lang];
	await emptyServer();
	const dir = new URL(`${lang}/`, out);
	await mkdir(dir, { recursive: true });
	const shot = async (page, name, options = {}) => {
		await page.screenshot({ path: decodeURIComponent(new URL(`${name}.png`, dir).pathname).replace(/^\/([A-Z]:)/i, "$1"), ...options });
		console.log(lang, name);
	};
	const context = async (viewport, extra = {}) => {
		const ctx = await browser.newContext({ viewport, locale: t.locale, colorScheme: "dark", deviceScaleFactor: 2, reducedMotion: "reduce", ...extra });
		await ctx.addCookies([{ name: "telecat-locale", value: lang, url }]);
		await ctx.addInitScript((l) => {
			localStorage.setItem("telecat-locale", l);
			// Skips the question what the browser is for
			sessionStorage.setItem("telecat-dashboard-chosen", "true");
		}, lang);
		return ctx;
	};
	const dashboardTab = (page, index) => page.locator(".dashboard-tabs > .ui-tabs__bar [role=tab]").nth(index).click();
	const rename = async (page, name) => {
		await dashboardTab(page, 1);
		const field = page.locator('input[name="clientName"]');
		await field.fill(name);
		await field.blur();
		await dashboardTab(page, 0);
	};

	const desktop = await context({ width: 1280, height: 800 });
	const page = await desktop.newPage();
	page.setDefaultTimeout(15000);
	await page.goto(url);
	await rename(page, t.name);

	const create = async (name) => {
		await page.locator(".dashboard-actions .ui-btn--primary").click();
		const dialog = page.locator("dialog[open]");
		const input = dialog.locator("input[type=text], input:not([type])").first();
		await input.fill(name);
		await dialog.locator("button.ui-btn--primary, button[type=submit]").last().click();
		await page.waitForURL(/\/project\//);
		await page.locator(".ProseMirror").first().waitFor();
	};
	for (const name of t.others) {
		await create(name);
		await page.goto(url);
	}
	await create(t.project);

	const editor = page.locator(".ProseMirror").first();
	const write = async (html) => {
		await editor.click();
		await page.keyboard.press("Control+A");
		await editor.evaluate((el, value) => {
			const data = new DataTransfer();
			data.setData("text/html", value);
			el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
		}, html);
		await pause(400);
	};
	// New projects open in the preview
	const togglePreview = () => page.getByRole("button", { name: t.l.preview, exact: true }).click();
	await togglePreview();
	await pause(500);
	await write(t.html);

	// Pages
	const pagesButton = page.locator(".page-menu__trigger");
	const panel = page.locator(".page-menu__panel");
	await pagesButton.click();
	const renameCurrent = async (index, name) => {
		if (!(await panel.isVisible())) await pagesButton.click();
		await panel.locator(".page-menu__row").nth(index).hover();
		await panel.locator(".page-menu__row").nth(index).locator(".page-menu__tools button").nth(2).click();
		const dialog = page.locator("dialog[open]");
		await dialog.locator("input").fill(name);
		await page.keyboard.press("Enter");
		await dialog.waitFor({ state: "hidden" });
	};
	await renameCurrent(0, t.pages[0]);
	for (const [i, name] of t.pages.slice(1).entries()) {
		if (!(await panel.isVisible())) await pagesButton.click();
		await panel.getByRole("button", { name: t.l.addPage }).click();
		await pause(500);
		// Adding may ask for a name
		if (await page.locator("dialog[open]").count()) {
			await page.locator("dialog[open] input").fill(name);
			await page.keyboard.press("Enter");
			await page.locator("dialog[open]").waitFor({ state: "hidden" });
		} else {
			await renameCurrent(i + 1, name);
		}
	}
	if (!(await panel.isVisible())) await pagesButton.click();
	await panel.locator(".page-menu__select").first().click();
	await pause(500);
	await page.keyboard.press("Escape");

	// Bookmarks at the current scroll position
	const fab = page.locator(".bookmark-fab__trigger");
	const addBookmark = async (name) => {
		await fab.click();
		await page.locator(".bookmark-menu__add").click();
		await page.locator("dialog[open] input").fill(name);
		await page.keyboard.press("Enter");
		await page.locator("dialog[open]").waitFor({ state: "hidden" });
	};
	for (const name of t.bookmarks) await addBookmark(name);

	const toTop = async () => {
		await page.evaluate(() => {
			document.activeElement?.blur();
			getSelection()?.removeAllRanges();
			for (const el of [document.scrollingElement, ...document.querySelectorAll("*")]) if (el.scrollTop > 0) el.scrollTop = 0;
		});
		await page.mouse.move(640, 420);
		await pause(400);
	};
	await toTop();
	await shot(page, "editor");

	await pagesButton.click();
	await pause(200);
	await shot(page, "pages");
	await page.keyboard.press("Escape");
	await fab.click();
	await pause(200);
	await shot(page, "bookmarks");
	await page.keyboard.press("Escape");

	// Export dialog
	await page.locator(".file-menu__trigger").click();
	await page.getByRole("button", { name: t.l.exp }).click();
	await pause(400);
	await shot(page, "export");
	await page.keyboard.press("Escape");
	await pause(300);

	// Settings. Presets are kept on the server, so the second language finds that of the first
	const savePreset = async () => {
		for (const preset of await (await fetch(`${url}/api/presets`)).json()) await fetch(`${url}/api/presets/${preset.id}`, { method: "DELETE" });
		await page.locator(".settings-presets__row button").first().click();
		const dialog = page.locator("dialog[open]");
		await dialog.locator("input").fill(t.preset);
		await page.keyboard.press("Enter");
		await dialog.waitFor({ state: "hidden" });
	};
	await page.locator(".settingsButton").click();
	await page.getByRole("tab", { name: t.l.controls }).first().click();
	await pause(400);
	await shot(page, "controls");
	await page.locator(".settings-content [role=tab]").first().click();
	await savePreset();
	await page.mouse.move(400, 420);
	await pause(400);
	await shot(page, "settings");
	await page.getByRole("tab", { name: t.l.appearance }).first().click();
	await pause(400);
	await shot(page, "appearance");
	await page.locator(".settingsButton").click();
	await pause(400);

	// Prompter
	await togglePreview();
	await pause(700);
	await toTop();
	await shot(page, "prompter");

	// The remote on a phone, with this window, a client and a projector connected
	const id = page.url().match(/project\/([^?]+)/)[1];
	const tablet = await context({ width: 1024, height: 768 });
	const follower = await tablet.newPage();
	await follower.goto(url);
	await rename(follower, "Tablet");
	await follower.goto(`${url}/project/${id}?role=client`);
	const stage = await context({ width: 1280, height: 720 });
	const screen = await stage.newPage();
	await screen.goto(url);
	await rename(screen, t.stage);
	await screen.goto(`${url}/screen`);
	await page.locator(".projector-menu > button").click();
	await page.locator(".projector-card", { hasText: t.stage }).locator(".ui-btn--primary").click();
	await page.keyboard.press("Escape");
	await screen.locator(".ProseMirror").waitFor();
	await pause(1200);
	const phone = await context({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
	const remote = await phone.newPage();
	await remote.goto(url);
	await rename(remote, t.phone);
	await remote.locator('a[href="/control"]').first().click();
	await remote.locator(".remote-badge").first().waitFor();
	await remote.locator(".remote-badge", { hasText: t.stage }).waitFor();
	await pause(800);
	await shot(remote, "remote");
	// The look of one target only
	await remote.locator(".remote-badge").first().click();
	await remote.locator(".remote-badge", { hasText: "Tablet" }).click();
	await remote.locator(".remote > .ui-tabs > .ui-tabs__bar [role=tab]").last().click();
	await pause(500);
	await shot(remote, "remote-look");

	// Dashboard while the project is playing elsewhere
	await page.getByRole("button", { name: t.l.play, exact: true }).click();
	const second = await desktop.newPage();
	await second.goto(url);
	await second.locator(".project-card.is-playing").waitFor();
	await pause(500);
	await shot(second, "dashboard");
	await dashboardTab(second, 2);
	await second.mouse.move(640, 700);
	await pause(300);
	await shot(second, "sessions");
	await dashboardTab(second, 3);
	await second.mouse.move(640, 190);
	await pause(400);
	await shot(second, "defaults");
	await second.close();
	await tablet.close();
	await stage.close();
	await phone.close();
	await page.getByRole("button", { name: t.l.play, exact: true }).click();

	// Desktop app: server list, sharing, OSC
	const appContext = await context({ width: 1280, height: 800 });
	await appContext.addInitScript(desktopApp, t.name);
	const app = await appContext.newPage();
	app.setDefaultTimeout(15000);
	await app.goto(url);
	await rename(app, t.name);
	await dashboardTab(app, 1);
	await app.locator(".server-option").nth(2).waitFor();
	await app.mouse.move(640, 700);
	await pause(500);
	await shot(app, "server");
	await dashboardTab(app, 0);
	await app.locator(".project-open", { hasText: t.project }).click();
	await app.locator("dialog[open] .open-project__choice").first().click();
	await app.locator(".ProseMirror").first().waitFor();
	await pause(800);
	await app.keyboard.press("Home");
	await pause(800);
	// The text may have run to its end meanwhile, where TeleCat turns around
	const turned = app.getByRole("button", { name: t.l.reverse, exact: true, pressed: true }).first();
	if (await turned.isVisible()) await turned.click();
	await app.locator(".settingsButton").click();
	await app.getByRole("tab", { name: t.l.controls }).first().click();
	await app.getByRole("tab", { name: "OSC" }).click();
	await app.locator(".osc-commands summary").click();
	await app.mouse.move(400, 420);
	await pause(500);
	await app.evaluate(() => document.activeElement?.blur());
	await shot(app, "osc");
	await appContext.close();

	await desktop.close();
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
try {
	for (const lang of Object.keys(texts)) {
		if (!only || only === lang) await run(browser, lang);
	}
} finally {
	await browser.close();
}
