// Runs the in-browser arena under Node for tests: the engine from web/vendor/ironsmith, the static data from web/data,
// card lookups cached on disk (tests/.cache) so repeated runs don't call Scryfall again.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setEngineSource } from "../web/runtime/engine.js";
import { setBackend, MemoryBackend } from "../web/runtime/store.js";
import { setDeckFetch } from "../web/runtime/decks.js";
import { setRandomDeckFetch } from "../web/runtime/randomdeck.js";
import { Arena } from "../web/runtime/api.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, "..", "web");
const cacheFile = path.join(here, ".cache", "store.json");

/** fetch that serves files under web/ for file: URLs and goes to the network otherwise. */
async function fetchAny(url, opts) {
  const u = String(url);
  if (u.startsWith("file:")) {
    const p = fileURLToPath(u);
    if (!fs.existsSync(p)) return new Response("not found", { status: 404 });
    return new Response(fs.readFileSync(p), { status: 200 });
  }
  return fetch(u, { ...opts, headers: { "User-Agent": "mtg-agent-arena-tests/1.0", ...(opts?.headers || {}) } });
}

class DiskBackend extends MemoryBackend {
  constructor() {
    super();
    try {
      const j = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      for (const [k, v] of Object.entries(j.cards || {})) this.m.get("cards").set(k, v);
      for (const [k, v] of Object.entries(j.decks || {})) this.m.get("decks").set(k, v);
    } catch { /* first run */ }
  }
  save() {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({ cards: Object.fromEntries(this.m.get("cards")), decks: Object.fromEntries(this.m.get("decks")) }));
  }
}

export async function makeArena() {
  setEngineSource({ module: pathToFileURL(path.join(web, "vendor/ironsmith/ironsmith.js")).href, wasm: fs.readFileSync(path.join(web, "vendor/ironsmith/engine_bg.wasm")) });
  const be = new DiskBackend();
  setBackend(be);
  const data = pathToFileURL(path.join(web, "data") + "/").href;
  setDeckFetch(fetchAny, data);
  setRandomDeckFetch(fetchAny, data);
  const { setFetch } = await import("../web/runtime/cards.js");
  setFetch(fetchAny);
  const arena = new Arena({
    siteUrl: () => "http://localhost:3000",
    peerId: () => "test-peer",
    docs: async () => fs.readFileSync(path.join(web, "AGENT_API.md"), "utf8"),
    openapi: async () => fs.readFileSync(path.join(web, "openapi.json"), "utf8"),
  });
  const call = async (method, p, body, headers = {}) => {
    const u = new URL(p, "http://x");
    const r = await arena.handle({ method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), body });
    return r;
  };
  return { arena, call, save: () => be.save() };
}
