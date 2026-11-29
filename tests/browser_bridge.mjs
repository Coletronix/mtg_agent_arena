// An outside agent playing a game hosted in a browser, through the bridge: headless Chromium hosts a game (an agent
// seat against the built-in AI), bridge/target/release/mtg-arena-bridge connects to it peer-to-peer, and
// agents/random_agent.py plays through the bridge's localhost API. Usage: node browser_bridge.mjs
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.BRIDGE_PORT || 8650);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox"] });
const page = await browser.newPage();
page.on("console", (m) => { if (m.type() === "error") console.log("[host console]", m.text()); });
await page.addInitScript(() => localStorage.setItem("mtgai-forge-delay", "0"));
await page.goto("http://localhost:3000/");
await page.waitForTimeout(800);
const g = await page.evaluate(async () => {
  const r = await fetch("/api/games", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seats: [{ deck_url: "precon:constructed/Abzan Siege", controller: "agent" }, { deck_url: "precon:constructed/Air Forces", controller: "builtin_ai" }], ai_delay_ms: 0 }) });
  return r.json();
});
const peer = await page.evaluate(() => window.arena.peerId());
console.log("game", g.game_id, "host peer", peer);
console.log("prompt step 0:\n" + g.seats[0].join_prompt.split("\n").filter((l) => /bridge|^0\./.test(l)).join("\n"));
await page.goto(`http://localhost:3000/#game=${g.game_id}&key=${g.host_key}`);

const bridge = spawn(path.join(root, "bridge/target/release/mtg-arena-bridge"), ["--port", String(port), peer], { stdio: ["ignore", "pipe", "pipe"] });
bridge.stdout.on("data", (d) => process.stdout.write("[bridge] " + d));
bridge.stderr.on("data", (d) => process.stdout.write("[bridge!] " + d));
await new Promise((res) => { const f = (d) => { if (/ready/.test(String(d))) { bridge.stdout.off("data", f); res(); } }; bridge.stdout.on("data", f); setTimeout(res, 30000); });
const t0 = Date.now();
const agent = spawn("python3", [path.join(root, "agents/random_agent.py"), "--server", `http://localhost:${port}`, "--game", g.game_id, "--seat", "0", "--name", "Bridged Randy", "--seed", "5"], { stdio: ["ignore", "pipe", "pipe"] });
let lines = 0;
agent.stdout.on("data", (d) => { lines += String(d).split("\n").length; if (/game over/i.test(String(d))) process.stdout.write("[agent] " + d); });
agent.stderr.on("data", (d) => process.stdout.write("[agent!] " + d));
const code = await new Promise((res) => agent.on("exit", res));
console.log("agent exited", code, "after", ((Date.now() - t0) / 1000).toFixed(1) + "s,", lines, "output lines");
console.log("host shows:", await page.evaluate(() => document.querySelector("#gb-status")?.textContent));
bridge.kill();
await browser.close();
