// Opens the arena in headless Chromium (served by scripts/run.sh on localhost:3000), creates a game between two
// built-in AIs from the lobby form and watches it. Screenshots go to tests/scratch/.
// Usage: node browser_test.mjs [deckA] [deckB]   (defaults: the lobby's two Archidekt examples)
import { chromium } from "playwright-core";
import fs from "node:fs";

const out = new URL("./scratch/", import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.type() + ": " + m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
const delay = Number(process.env.DELAY ?? 300);
await page.addInitScript((d) => {
  localStorage.setItem("mtgai-forge-delay", JSON.stringify(d));
  localStorage.setItem("mtgai-view", JSON.stringify({ pace: "quick", size: "1", images: true, side: true, helpSeen: true }));
}, delay);
await page.goto("http://localhost:3000/", { waitUntil: "load" });
await page.waitForTimeout(1500);
const rows = await page.$$(".seatrow");
for (const [i, r] of rows.entries()) {
  await (await r.$(".s-ctl")).selectOption("builtin_ai");
  const deck = process.argv[2 + i];
  if (deck) {
    if (/^precon:/.test(deck)) { await (await r.$(".s-src")).selectOption("list"); await (await r.$(".s-pick")).fill(deck); }
    else await (await r.$(".s-url")).fill(deck);
  }
}
await page.screenshot({ path: out + "lobby.png" });
await page.click("#create");
const t0 = Date.now();
await page.waitForFunction(() => /game=/.test(location.hash), null, { timeout: 120000 }).catch(() => {});
console.log("create message:", await page.textContent("#create-msg").catch(() => "?"), "hash", await page.evaluate(() => location.hash));
const rounds = Number(process.env.ROUNDS || 12);
for (let k = 0; k < rounds; k++) {
  await page.waitForTimeout(10000);
  const st = await page.evaluate(() => ({
    status: document.querySelector("#gb-status")?.textContent, turn: document.querySelector("#turnmark")?.textContent,
    cards: document.querySelectorAll(".card").length, chron: document.querySelectorAll("#chron .ce").length,
  }));
  console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", JSON.stringify(st));
  await page.screenshot({ path: out + `game-${k}.png` });
  if (/finished|error/.test(st.status || "")) break;
}
console.log("errors:\n" + errors.slice(0, 30).join("\n"));
await browser.close();
