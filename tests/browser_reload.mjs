// Reloading the host's page: a human seat against the built-in AI plays a few decisions, the page reloads, and the
// game must come back with the human's decision open again. Usage: node browser_reload.mjs
import { chromium } from "playwright-core";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text()); });
page.on("dialog", (d) => d.accept(d.type() === "prompt" ? "Reloader" : undefined));
await page.addInitScript(() => { localStorage.setItem("mtgai-forge-delay", "0"); localStorage.setItem("mtgai-view", JSON.stringify({ pace: "off", size: "1", images: false, side: true, helpSeen: true })); });
await page.goto("http://localhost:3000/");
await page.waitForTimeout(800);
const rows = await page.$$(".seatrow");
await (await rows[0].$(".s-ctl")).selectOption("human");
await (await rows[1].$(".s-ctl")).selectOption("builtin_ai");
for (const r of rows) await (await r.$(".s-src")).selectOption("list");
await (await rows[0].$(".s-pick")).fill("precon:constructed/Abzan Siege");
await (await rows[1].$(".s-pick")).fill("precon:constructed/Air Forces");
await page.click("#create");
await page.waitForSelector("button.takeseat.primary", { timeout: 60000 });
await page.click("button.takeseat.primary");
const decide = async (n) => {
  for (let k = 0; k < n; k++) {
    await page.waitForFunction(() => !document.querySelector("#mine")?.classList.contains("idle") && document.querySelector("#mine-body button"), null, { timeout: 60000 });
    const btns = await page.$$("#mine-body button:not([disabled])");
    const texts = await Promise.all(btns.map((b) => b.textContent()));
    let i = texts.findIndex((t) => /^Keep$|^Play$/.test(t.trim()));
    if (i < 0) i = texts.findIndex((t) => /^Play (?!land)/.test(t.trim()));
    if (i < 0) i = texts.findIndex((t) => /^Pass priority/.test(t.trim()));
    await btns[Math.max(0, i)].click();
    await page.waitForTimeout(600);
  }
};
await decide(5);
const before = await page.evaluate(() => document.querySelector("#turnmark")?.textContent);
console.log("before reload:", before);
await page.reload();
const t0 = Date.now();
await page.waitForFunction(() => !document.querySelector("#mine")?.classList.contains("idle") && document.querySelector("#mine-body button"), null, { timeout: 120000 }).catch(() => console.log("no decision after the reload"));
console.log("after reload (" + (Date.now() - t0) + " ms):", await page.evaluate(() => document.querySelector("#turnmark")?.textContent), "|", await page.evaluate(() => document.querySelector("#gb-status")?.textContent), "|", (await page.textContent("#mine-body .dtype").catch(() => "")).trim());
await decide(3);
console.log("still playing:", await page.evaluate(() => document.querySelector("#turnmark")?.textContent), "| chronicle entries", await page.evaluate(() => document.querySelectorAll("#chron .ce").length));
await page.screenshot({ path: new URL("./scratch/reload.png", import.meta.url).pathname });
await browser.close();
