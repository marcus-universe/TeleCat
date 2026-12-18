// Temporary visual check, removed afterwards: node tmp-check.mjs <outDir>
import { chromium } from "playwright";
const url = "http://127.0.0.1:4598";
const out = process.argv[2];
const browser = await chromium.launch();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const theme = JSON.stringify({ version: 1, activeId: "rose-pine", custom: [], uiOverrides: {} });
async function ctx(width, height, touch, lang = "de") {
	const c = await browser.newContext({ viewport: { width, height }, locale: "de-DE", hasTouch: touch, isMobile: touch });
	await c.addCookies([{ name: "telecat-locale", value: lang, url }]);
	await c.addInitScript(([t, l]) => { if (!localStorage.getItem("telecat-themes")) localStorage.setItem("telecat-themes", t); localStorage.setItem("telecat-locale", l); }, [theme, lang]);
	const p = await c.newPage();
	p.setDefaultTimeout(8000);
	p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
	p.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text().slice(0, 200)));
	return p;
}
// Controls that overlap each other or leave the viewport
const overlap = (p, where) => p.evaluate((where) => {
	const els = [...document.querySelectorAll(".nav-top a, .nav-top button, .nav-top select, .nav-dock button, .nav-handle, .tc-editbar button, .ui-tabs__tab, .dash-bar button, .project-card__actions > button, .server-option, .settings-panel.is-open button")]
		.filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest("[popover]:not(:popover-open)"));
	const bad = [];
	const boxes = els.map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.bottom > 0 && r.top < innerHeight);
	const name = (e) => e.getAttribute("aria-label") ?? e.title ?? e.textContent.trim();
	for (const [e, r] of boxes) if (r.left < -1 || r.right > innerWidth + 1) bad.push(`out: ${name(e)} ${Math.round(r.left)}-${Math.round(r.right)}`);
	for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
		const [a, r] = boxes[i], [b, s] = boxes[j];
		if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 1 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 1) bad.push(`${name(a)} × ${name(b)}`);
	}
	if (document.documentElement.scrollWidth > innerWidth) bad.push(`page scrolls sideways ${document.documentElement.scrollWidth}`);
	return `${where}: ${bad.length ? bad.slice(0, 8).join(" | ") : "ok"}`;
}, where).then((r) => console.log(r));

async function tour(width, height, touch) {
	const tag = `${width}`;
	const p = await ctx(width, height, touch);
	const shot = (n) => p.screenshot({ path: `${out}/${tag}-${n}.png` });
	await p.goto(url);
	await p.locator(".project-card, .dash-empty").first().waitFor();
	await pause(700);
	await overlap(p, `${tag} projects`); await shot("projects");
	await p.locator(".dashboard-tabs > .ui-tabs__bar [role=tab]").nth(1).click(); await pause(300);
	await overlap(p, `${tag} server`); await shot("server");
	await p.locator(".ui-info__btn:visible").first().click(); await pause(300); await shot("server-tip");
	console.log(tag, "tip open:", await p.locator(".ui-info__tip:popover-open").count(), "expanded", await p.locator(".ui-info__btn[aria-expanded=true]").count());
	await p.keyboard.press("Escape"); await pause(150);
	console.log(tag, "tip after Esc:", await p.locator(".ui-info__tip:popover-open").count());
	await p.locator(".dashboard-tabs > .ui-tabs__bar [role=tab]").nth(2).click(); await pause(300);
	await overlap(p, `${tag} sessions`); await shot("sessions");
	await p.locator(".dashboard-tabs > .ui-tabs__bar [role=tab]").nth(0).click();
	await p.locator(".project-open").first().click();
	await p.waitForURL(/project/); await p.locator(".ProseMirror").first().waitFor(); await pause(700);
	await overlap(p, `${tag} preview`); await shot("preview");
	await p.locator(".nav-dock__preview, .nav-top__group--end .ui-icon-btn").first().click(); await pause(600);
	await overlap(p, `${tag} edit`); await shot("edit");
	await p.locator(".nav-handle").click(); await pause(500);
	await overlap(p, `${tag} collapsed`); await shot("collapsed");
	await p.locator(".nav-handle").click(); await pause(500);
	await p.locator(".settingsButton:visible").click(); await pause(500);
	await p.locator("[role=tab]:visible").filter({ hasText: "Steuerung" }).click(); await pause(200);
	await p.locator(".controls-settings [role=tab]").last().click(); await pause(900);
	await overlap(p, `${tag} settings`); await shot("osc");
	if (width < 740) await p.keyboard.press("Escape"); else await p.locator(".settingsButton:visible").click(); await pause(400);
	await p.locator(".nav-top__brand").click(); await p.waitForURL(/about/); await pause(400);
	await overlap(p, `${tag} about`); await shot("about");
	await p.locator(".nav-top__brand").click(); await pause(200);
	console.log(tag, "logo on about stays:", new URL(p.url()).pathname);
	await p.locator(".nav-top__brand + a").click(); await pause(500);
	console.log(tag, "dashboard icon:", new URL(p.url()).pathname);
}
const sizes = { 1280: [1280, 800, false], 390: [390, 844, true], 320: [320, 640, true], 768: [768, 1024, true] };
await Promise.all((process.argv[3] ?? "1280,390,320,768").split(",").map((k) => tour(...sizes[k]).catch((e) => console.log(k, "FAILED", e.message.slice(0, 400)))));
await browser.close();
