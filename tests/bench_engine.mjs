// Engine speed, compared fairly: one game's answers are recorded once (tests/.cache/bench-game.json, a Commander game
// between two built-in AIs), then each engine build replays exactly those answers, asking for every player's view after
// each one, as the arena does. Usage: node bench_engine.mjs <engine dir> [<engine dir> ...]
//   e.g. node bench_engine.mjs ../web/vendor/ironsmith ../web/vendor/ironsmith-speed
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const recording = path.join(here, ".cache", "bench-game.json");
const dirs = process.argv.slice(2).map((d) => path.resolve(d));
if (!dirs.length) { console.log("usage: node bench_engine.mjs <engine dir> [...]"); process.exit(2); }

async function engineFrom(dir) {
  const mod = await import(pathToFileURL(path.join(dir, "ironsmith.js")).href + "?" + dir);
  const t = Date.now();
  await mod.default({ engine: fs.readFileSync(path.join(dir, "engine_bg.wasm")), verifier: false });
  return { mod, initMs: Date.now() - t };
}

if (!fs.existsSync(recording)) {
  console.log("recording a game with", dirs[0], "…");
  const { setEngineSource } = await import("../web/runtime/engine.js");
  const { makeArena } = await import("./harness.mjs");
  const { arena, call, save } = await makeArena();
  setEngineSource({ module: pathToFileURL(path.join(dirs[0], "ironsmith.js")).href, wasm: fs.readFileSync(path.join(dirs[0], "engine_bg.wasm")) });
  const r = await call("POST", "/api/games", { seats: [{ deck_url: "precon:commander/Abzan Armor [TDC] [2025]", controller: "builtin_ai" }, { deck_url: "precon:commander/Ahoy Mateys [LCC] [2023]", controller: "builtin_ai" }], ai_delay_ms: 0 });
  save();
  const s = arena.games.get(r.body.game_id);
  while (!s.isOver()) await new Promise((res) => setTimeout(res, 500));
  fs.writeFileSync(recording, JSON.stringify({ cfg: s.engine.cfg, history: s.engine.history }));
  console.log(`recorded ${s.engine.history.length} answers, ${s.lastPublic.turn} turns`);
}

const { cfg, history } = JSON.parse(fs.readFileSync(recording, "utf8"));
const { Engine } = await import("../web/runtime/engine.js");
for (const dir of dirs) {
  const { mod, initMs } = await engineFrom(dir);
  const e = new Engine(mod);
  let t = Date.now();
  await e.registerInChunks(cfg.decks.map((d) => ({ ...d, commanders: d.commanders || [] })), async () => {});
  const regMs = Date.now() - t;
  e.start(cfg);
  t = Date.now();
  let errors = 0;
  for (const h of history) {
    if (h.directive === "concede") { e.concede(h.p); continue; }
    e.pending();
    if (e.respond(h.p, h.promptId, h.output).error) errors++;
    for (let p = 0; p < e.players; p++) e.view(p);
  }
  const playMs = Date.now() - t;
  const gv = e.view(null).state.gameView;
  console.log(`${path.basename(dir).padEnd(16)} wasm ${(fs.statSync(path.join(dir, "engine_bg.wasm")).size / 1e6).toFixed(0)} MB | init ${initMs} ms | cards ${(regMs / 1000).toFixed(1)} s | game ${(playMs / 1000).toFixed(1)} s (respond ${(e.respondMs / 1000).toFixed(1)} s) | turn ${gv.turn}, over ${gv.gameOver}, ${errors} errors`);
}
process.exit();
