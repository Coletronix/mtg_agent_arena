// Peer-to-peer check with two separate browsers (contexts with their own storage): the host creates a game with a
// human seat against the built-in AI and hands out the invite link; the guest opens it, joins over WebRTC and plays a
// few decisions from its own browser. Usage: node browser_p2p.mjs
import { chromium } from "playwright-core";
import fs from "node:fs";

const out = new URL("./scratch/", import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
const log = (who) => (m) => { if (m.type() === "error" || /p2p|peer|arena/i.test(m.text())) console.log(`[${who} console] ${m.text()}`); };
const init = () => {
  localStorage.setItem("mtgai-forge-delay", "0");
  localStorage.setItem("mtgai-view", JSON.stringify({ pace: "off", size: "1", images: false, side: true, helpSeen: true }));
};

const hostCtx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const host = await hostCtx.newPage();
host.on("console", log("host"));
host.on("dialog", (d) => d.accept());
await host.addInitScript(init);
await host.goto("http://localhost:3000/");
await host.waitForTimeout(800);
const rows = await host.$$(".seatrow");
await (await rows[0].$(".s-ctl")).selectOption("human");
await (await rows[1].$(".s-ctl")).selectOption("builtin_ai");
for (const r of rows) await (await r.$(".s-src")).selectOption("list");
await (await rows[0].$(".s-pick")).fill("precon:constructed/Abzan Siege");
await (await rows[1].$(".s-pick")).fill("precon:constructed/Air Forces");
await host.click("#create");
await host.waitForFunction(() => /game=/.test(location.hash), null, { timeout: 60000 });
// the invite link the host would copy
const invite = await host.evaluate(async () => {
  const h = new URLSearchParams(location.hash.slice(1));
  const r = await fetch(`/api/games/${h.get("game")}?key=${h.get("key")}`);
  return (await r.json()).seats[0].invite_url;
});
console.log("invite:", invite);

const guestCtx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const guest = await guestCtx.newPage();
guest.on("console", log("guest"));
guest.on("dialog", (d) => d.accept(d.type() === "prompt" ? "Guest" : undefined));
await guest.addInitScript(init);
const t0 = Date.now();
await guest.goto(invite);
await guest.waitForFunction(() => /&p=0/.test(location.hash) && !/invite=/.test(location.hash), null, { timeout: 60000 }).catch(() => console.log("guest did not reach the seat"));
console.log("guest joined in", Date.now() - t0, "ms; hash", await guest.evaluate(() => location.hash));
for (let k = 0; k < 8; k++) {
  await guest.waitForFunction(() => !document.querySelector("#mine")?.classList.contains("idle") && document.querySelector("#mine-body button"), null, { timeout: 60000 }).catch(() => {});
  const btns = await guest.$$("#mine-body button:not([disabled])");
  const texts = await Promise.all(btns.map((b) => b.textContent()));
  let i = texts.findIndex((t) => /^Keep$|^Play$/.test(t.trim()));
  if (i < 0) i = texts.findIndex((t) => /^Play (?!land)/.test(t.trim()) && !/until/.test(t));
  if (i < 0) i = texts.findIndex((t) => /^Pass priority/.test(t.trim()));
  if (i < 0) i = 0;
  console.log("guest", k, (await guest.textContent("#mine-body .dtype").catch(() => "")).trim(), "→", (texts[i] || "").trim().slice(0, 50));
  if (!btns[i]) break;
  await btns[i].click();
  await guest.waitForTimeout(700);
}
await guest.screenshot({ path: out + "p2p-guest.png" });
await host.screenshot({ path: out + "p2p-host.png" });
console.log("host sees:", await host.evaluate(() => document.querySelector("#gb-status")?.textContent), "| guest sees:", await guest.evaluate(() => document.querySelector("#gb-playing")?.textContent));
await browser.close();
