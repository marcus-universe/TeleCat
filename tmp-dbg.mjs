import { chromium } from "playwright";
const url="http://127.0.0.1:4598"; const b=await chromium.launch();
const c=await b.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:"de-DE"}); const p=await c.newPage(); p.setDefaultTimeout(8000);
await p.goto(url); if(process.argv[3]) await p.addStyleTag({content:process.argv[3]}); await p.locator(".project-open").first().click(); await p.locator(".ProseMirror").first().waitFor(); await p.waitForTimeout(800);
const st=()=>p.evaluate(()=>({y:scrollY,els:[...document.querySelectorAll("*")].filter(e=>e.scrollTop>0).map(e=>e.className+":"+e.scrollTop),spacer:document.querySelector(".tc-editbar-spacer")?.offsetHeight,bar:document.querySelector(".tc-editbar")?.offsetHeight,v:getComputedStyle(document.documentElement).getPropertyValue("--editbar-height"),top:document.querySelector(".ProseMirror h1")?.getBoundingClientRect().top}));
console.log(await st()); await p.locator(".nav-dock__preview").click(); await p.waitForTimeout(50); console.log(await st()); await p.waitForTimeout(700); console.log(await st());
await p.locator(".settingsButton:visible").click(); await p.waitForTimeout(600); console.log(await p.locator(".settings-panel [role=tab]").allTextContents()); await p.screenshot({path:process.argv[2]+"/dbg.png"});
await b.close();
