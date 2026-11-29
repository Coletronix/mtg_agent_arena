// A human seat played in headless Chromium against the built-in AI: takes the seat from the lobby, then answers
// decisions by clicking the side panel (keeps the hand, plays a land when it can, otherwise the first button).
// Screenshots go to tests/scratch/. Usage: node browser_human.mjs [steps]
import { chromium } from "playwright-core";
import fs from "node:fs";

const out = new URL("./scratch/", import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("requestfailed", (r) => errors.push("failed: " + r.url()));
page.on("response", (r) => { if (r.status() >= 400) errors.push(r.status() + " " + r.url()); });
page.on("dialog", (d) => d.accept(d.type() === "prompt" ? "Tester" : undefined));
await page.addInitScript(() => {
  localStorage.setItem("mtgai-forge-delay", "0");
  localStorage.setItem("mtgai-view", JSON.stringify({ pace: "off", size: "1", images: false, side: true, helpSeen: true }));
});
await page.goto("http://localhost:3000/", { waitUntil: "load" });
await page.waitForTimeout(1000);
const rows = await page.$$(".seatrow");
await (await rows[0].$(".s-ctl")).selectOption("human");
await (await rows[1].$(".s-ctl")).selectOption("builtin_ai");
for (const r of rows) { await (await r.$(".s-src")).selectOption("list"); }
const deck = process.env.DECK || "";
if (deck) {
  // a pasted deck list in seat 0's link field (as a person pasting Archidekt's export would)
  await (await rows[0].$(".s-src")).selectOption("url");
  await page.evaluate((t) => {
    const i = document.querySelector(".seatrow .s-url");
    const dt = new DataTransfer(); dt.setData("text", t);
    i.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, deck);
  console.log("seat 0 field:", await (await rows[0].$(".s-url")).inputValue());
} else await (await rows[0].$(".s-pick")).fill("precon:constructed/Abzan Siege");
await (await rows[1].$(".s-pick")).fill("precon:constructed/Air Forces");
await page.click("#create");
await page.waitForFunction(() => /game=/.test(location.hash), null, { timeout: 60000 });
await page.waitForSelector(".takeseat", { timeout: 20000 });
await page.click("button.takeseat.primary");
await page.waitForFunction(() => /&p=0/.test(location.hash), null, { timeout: 20000 });
const steps = Number(process.argv[2] || 40);
const seen = {};
for (let k = 0; k < steps; k++) {
  await page.waitForFunction(() => !document.querySelector("#mine")?.classList.contains("idle") || /finished/.test(document.querySelector("#gb-status")?.textContent || ""), null, { timeout: 60000 }).catch(() => {});
  if (/finished/.test(await page.textContent("#gb-status"))) break;
  const kind = (await page.textContent("#mine-body .dtype").catch(() => "")) || "";
  const prompt = (await page.textContent("#mine-body .dprompt").catch(() => "")) || "";
  seen[kind] = (seen[kind] || 0) + 1;
  // what to press: Keep / a land / Play first / declare / pass / the first option
  const btns = await page.$$("#mine-body button:not([disabled])");
  const texts = await Promise.all(btns.map((b) => b.textContent()));
  let i = texts.findIndex((t) => /^Keep$|^Play$/.test(t.trim()));
  if (i < 0) i = texts.findIndex((t) => /^Play (?!land)/.test(t.trim()) && !/until/.test(t));
  if (i < 0) i = texts.findIndex((t) => /^Cast /.test(t.trim()));
  if (i < 0 && texts.some((t) => /All attack/.test(t))) { await btns[texts.findIndex((t) => /All attack/.test(t))].click(); await page.waitForTimeout(200); i = texts.findIndex((t) => /Declare attackers/.test(t)); }
  if (i < 0) i = texts.findIndex((t) => /No blocks|Confirm selection/.test(t));
  if (i < 0 && /Choose|target/i.test(kind + prompt)) i = texts.findIndex((t) => !/Cancel|back out/i.test(t));
  if (i < 0) i = texts.findIndex((t) => /^Pass priority|^Pass$/.test(t.trim()));
  if (i < 0) i = 0;
  console.log(k, kind.trim(), "|", prompt.trim().slice(0, 90).replace(/\s+/g, " "), "→", (texts[i] || "").trim().slice(0, 60));
  if (k === 2 || k === 8) await page.screenshot({ path: out + `human-${k}.png` });
  if (!btns[i]) { await page.waitForTimeout(1000); continue; }
  await btns[i].click();
  await page.waitForTimeout(400);
}
await page.screenshot({ path: out + "human-last.png" });
console.log("decision kinds:", JSON.stringify(seen));
console.log("errors:\n" + [...new Set(errors)].slice(0, 20).join("\n"));
await browser.close();
