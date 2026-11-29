// Two built-in AIs play a whole game; prints the log and the result. Usage: node tests/bots_game.mjs [deckA] [deckB]
import { makeArena } from "./harness.mjs";
if (process.env.DEBUG) globalThis.ARENA_DEBUG = true;
const { arena, call, save } = await makeArena();
const A = process.argv[2] || "precon:constructed/" + "Doran's Glade [AFC] [2021]";
const B = process.argv[3] || "random";
const t0 = Date.now();
let r = await call("POST", "/api/games", { seats: [{ deck_url: A, controller: "builtin_ai" }, { deck_url: B, controller: "builtin_ai" }], ai_delay_ms: 0, format: process.env.FORMAT || "auto" });
save();
if (r.status !== 200) { console.log("create failed", r.status, r.body); process.exit(1); }
const g = r.body;
console.log("created", g.game_id, g.format, g.seats.map((s) => `${s.name}: ${s.deck.name} (${s.deck.main_count}, missing ${s.deck.missing_cards.length})`).join(" | "), (Date.now() - t0) + "ms");
const s = arena.games.get(g.game_id);
let tick = 0;
while (!s.isOver()) {
  await new Promise((res) => setTimeout(res, 200));
  if (++tick % 50 === 0) console.log(`  … ${((Date.now() - t0) / 1000).toFixed(0)}s turn ${s.lastPublic?.turn} ${s.lastPublic?.step}: ${s.loopState} (repeats ${s.repeats || 0})`);
}
console.log("status", s.status, "winner", s.winner, "error", s.error, "turn", s.lastPublic?.turn, "in", ((Date.now() - t0) / 1000).toFixed(1) + "s");
const log = s.chronicle?.entries || [];
console.log("log entries", log.length);
for (const e of log.slice(0, 40)) console.log("  ", e.type, e.text);
console.log("  ...");
for (const e of log.slice(-15)) console.log("  ", e.type, e.text);
const v = await call("GET", `/api/games/${g.game_id}/view?key=${g.host_key}`);
console.log("stats", JSON.stringify(v.body.state?.stats));
console.log("timeline", s.timeline.size(), "view ms", s.engine.viewMs, "calls", s.engine.viewCalls, "respond ms", s.engine.respondMs);
console.log("activity", s.activity.slice(0, 8).map((a) => a.text));
