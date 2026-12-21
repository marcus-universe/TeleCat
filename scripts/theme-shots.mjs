// One screenshot of the example project for every built-in theme, plus the list in src/lib/themes.json.
// Needs `pnpm preview` with APP_DIR (see README). Then: node scripts/theme-shots.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import de from "../src/i18n/locales/de.json" with { type: "json" };
import en from "../src/i18n/locales/en.json" with { type: "json" };

// The example project of each language that has its own pictures
const example = { en: en.example, de: de.example };

const site = process.env.SITE_URL ?? "http://localhost:4173/TeleCat/";
const root = new URL("../src/", import.meta.url);
const labels = { en: { look: "Appearance", all: "Show all themes" }, de: { look: "Darstellung", all: "Alle Themes" } };
const names = {};

async function run(browser, lang) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: lang, colorScheme: "dark", reducedMotion: "reduce" });
	await context.addInitScript(([lang, { name, html }]) => {
		const now = "2026-01-01T00:00:00.000Z";
		localStorage.setItem("telecat-locale", lang);
		localStorage.setItem("telecat-local:project:local-shots", JSON.stringify({ textContent: html }));
		localStorage.setItem("telecat-local:projects", JSON.stringify([{ id: "local-shots", name, created_at: now, updated_at: now }]));
	}, [lang, example[lang]]);
	const page = await context.newPage();
	await page.goto(`${site}app/?go=project/local-shots`);
	await page.getByRole("heading", { level: 1 }).first().waitFor();

	const openThemes = async () => {
		await page.locator(".settingsButton").click();
		await page.getByRole("tab", { name: labels[lang].look }).first().click();
		const more = page.locator("[aria-expanded=false]", { hasText: labels[lang].all });
		if (await more.count()) await more.first().click();
	};
	await openThemes();
	const cards = page.locator(".theme-card:has(.theme-card__input)");
	const list = await cards.evaluateAll(all => all.map(card => [card.querySelector("input").value, card.querySelector(".theme-card__name").textContent.trim()]));
	const dir = new URL(`assets/screenshots/${lang}/`, root);
	await mkdir(dir, { recursive: true });
	for (const [i, [id, name]] of list.entries()) {
		if (i) await openThemes();
		await page.locator(`.theme-card:has(input[value="${id}"])`).click();
		await page.locator(".settingsButton").click();
		await page.mouse.move(640, 420);
		await page.waitForTimeout(500);
		await page.screenshot({ path: fileURLToPath(new URL(`theme-${id}.png`, dir)) });
		(names[id] ??= {})[lang] = name;
	}
	console.log(lang, list.length);
	await context.close();
}

const browser = await chromium.launch();
try {
	await Promise.all(Object.keys(labels).map(lang => run(browser, lang)));
	await writeFile(new URL("lib/themes.json", root), `${JSON.stringify(names, null, "\t")}\n`);
} finally {
	await browser.close();
}
