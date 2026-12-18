// Takes the app screenshots used on the website, in English and German.
//
// Needs a running TeleCat server with an EMPTY throwaway database that also serves the web UI, e.g.
//   TELECAT_PORT=4599 TELECAT_NAME=Studio DATABASE_URL=sqlite://tmp/shots.sqlite \
//   TELECAT_STATIC_DIR=<TeleCat>/.output/public telecat-server
// Then: TELECAT_URL=http://127.0.0.1:4599 pnpm screenshots [en|de]
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const url = process.env.TELECAT_URL ?? "http://127.0.0.1:4599";
const only = process.argv[2];
const out = new URL("../src/assets/screenshots/", import.meta.url);

const texts = {
	en: {
		locale: "en-US",
		name: "Studio laptop",
		phone: "Phone",
		project: "Cat video, episode 12",
		others: ["Wedding speech", "Product launch"],
		pages: ["Intro", "Interview", "Outro"],
		bookmarks: ["The sofa", "Sponsor"],
		html: "<h1>Why cats sit on <mark>keyboards</mark></h1><p>Hello and welcome back! Today I finally answer the <strong>most important question</strong> of our time.</p><h2>The keyboard is warm</h2><p>Cats love warm places. And nothing in this room is warmer than a laptop that has been rendering video all night.</p><ul><li><p>Warm keys</p></li><li><p>Your full attention</p></li><li><p>A perfect view of the mouse</p></li></ul><h2>You are looking at it</h2><p>If you stare at something for hours, it must be <mark>valuable</mark>. So your cat sits on it. That is just good business.</p><p>Now, over to the expert. She is asleep on the sofa, so please keep your voice down.</p><h2>Thanks for watching</h2><p>Leave a comment, feed your cat, and see you next week!</p>",
		l: { file: "File", exp: "Export …", settings: "Settings", appearance: "Appearance", controls: "Controls", preview: "Preview", addPage: "Add page", play: "Play" }
	},
	de: {
		locale: "de-DE",
		name: "Studio-Laptop",
		phone: "Handy",
		project: "Katzenvideo, Folge 12",
		others: ["Hochzeitsrede", "Produktvorstellung"],
		pages: ["Intro", "Interview", "Outro"],
		bookmarks: ["Das Sofa", "Sponsor"],
		html: "<h1>Warum Katzen auf <mark>Tastaturen</mark> sitzen</h1><p>Hallo und willkommen zurück! Heute beantworte ich endlich die <strong>wichtigste Frage</strong> unserer Zeit.</p><h2>Die Tastatur ist warm</h2><p>Katzen lieben warme Plätze. Und nichts in diesem Raum ist wärmer als ein Laptop, der die ganze Nacht Videos gerendert hat.</p><ul><li><p>Warme Tasten</p></li><li><p>Deine volle Aufmerksamkeit</p></li><li><p>Beste Sicht auf die Maus</p></li></ul><h2>Du schaust darauf</h2><p>Was du stundenlang anstarrst, muss <mark>wertvoll</mark> sein. Also setzt sich deine Katze drauf. Das ist einfach gutes Geschäft.</p><p>Und jetzt zur Expertin. Sie schläft auf dem Sofa, also bitte leise sprechen.</p><h2>Danke fürs Zuschauen</h2><p>Schreib einen Kommentar, füttere deine Katze und bis nächste Woche!</p>",
		l: { file: "Datei", exp: "Exportieren …", settings: "Einstellungen", appearance: "Darstellung", controls: "Steuerung", preview: "Vorschau", addPage: "Page hinzufügen", play: "Abspielen" }
	}
};

const themes = { "catppuccin-mocha": "Catppuccin Mocha", "synthwave": "Synthwave", "nord": "Nord", "hello-kitty": "Hello Kitty" };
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
		await ctx.addInitScript(l => localStorage.setItem("telecat-locale", l), lang);
		return ctx;
	};
	const rename = async (page, name) => {
		const field = page.locator('input[name="clientName"]');
		await field.fill(name);
		await field.blur();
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

	// Settings
	await page.locator(".settingsButton").click();
	await page.getByRole("tab", { name: t.l.controls }).first().click();
	await pause(400);
	await shot(page, "controls");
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

	// The remote on a phone, with this window and a client connected
	const id = page.url().match(/project\/([^?]+)/)[1];
	const tablet = await context({ width: 1024, height: 768 });
	const follower = await tablet.newPage();
	await follower.goto(url);
	await rename(follower, "Tablet");
	await follower.goto(`${url}/project/${id}?role=client`);
	await pause(1200);
	const phone = await context({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
	const remote = await phone.newPage();
	await remote.goto(url);
	await rename(remote, t.phone);
	// Opened from the dashboard, like a user would: a direct visit to /control does not connect
	await remote.locator('a[href="/control"]').first().click();
	await remote.locator(".remote-output").first().waitFor();
	await pause(800);
	await shot(remote, "remote");
	await tablet.close();
	await phone.close();

	// Dashboard while the project is open elsewhere
	const second = await desktop.newPage();
	await second.goto(url);
	await pause(1000);
	await shot(second, "dashboard");
	await second.close();

	// Themes
	for (const [themeId, themeName] of Object.entries(themes)) {
		await page.locator(".settingsButton").click();
		await page.getByRole("tab", { name: t.l.appearance }).first().click();
		const more = page.locator("[aria-expanded=false]", { hasText: lang === "de" ? "Alle Themes" : "Show all themes" });
		if (await more.count()) await more.first().click();
		await page.locator(".settings-content").getByText(themeName, { exact: true }).first().click();
		await pause(300);
		await page.locator(".settingsButton").click();
		await toTop();
		await shot(page, `theme-${themeId}`);
	}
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
