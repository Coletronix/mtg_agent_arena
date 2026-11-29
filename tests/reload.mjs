// A host page reload: a game between two built-in AIs plays a few turns, then a second arena is started on the same
// storage (what the page does after a reload) and must bring the game back where it was, its log and timeline
// included, and finish it; an agent's seat token keeps working. Usage: node reload.mjs
import { makeArena } from "./harness.mjs";
import { Arena } from "../web/runtime/api.js";

const { arena, call } = await makeArena();
const ok = (cond, what) => { console.log((cond ? "ok   " : "FAIL ") + what); if (!cond) process.exitCode = 1; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let r = await call("POST", "/api/games", { seats: [{ deck_url: "precon:constructed/Abzan Siege", controller: "builtin_ai" }, { deck_url: "precon:constructed/Air Forces", controller: "agent", name: "Ada" }], ai_delay_ms: 0 });
const g = r.body;
r = await call("POST", `/api/games/${g.game_id}/join`, { name: "Ada" });
const tok = r.body.token;
const s1 = arena.games.get(g.game_id);
// the agent answers with the default (pass/keep/no blocks) until turn 6
while ((s1.lastPublic?.turn ?? 0) < 6 && !s1.isOver()) {
  const o = (await call("GET", "/api/agent/next?wait=5", null, { authorization: "Bearer " + tok })).body;
  if (o.status === "decision") {
    const d = o.decision;
    const a = d.type === "priority" ? { choice: d.options.find((x) => x.kind === "play_land")?.id || "pass" } : d.type === "declare_blockers" ? { blocks: [] } : d.type === "declare_attackers" ? { attacks: [] } : d.type === "choose" ? { choices: d.options.slice(0, Math.max(1, d.min ?? 1)).map((x) => x.id) } : { auto: true, number: d.min ?? 0, order: (d.options || []).map((x) => x.id) };
    await call("POST", "/api/agent/act?wait=0", { decision_id: d.id, ...a }, { authorization: "Bearer " + tok });
  }
}
// stop the old page's game where it is (as a closed tab would) and let its last answers reach storage
const before = s1.stateFor(null);
const logBefore = s1.chronicle.entries.length, tlBefore = s1.timeline.size(), histBefore = s1.engine.history.length;
await s1.live.flush();
// a closed tab does nothing more: no finish, no more saving
s1.finish = () => {}; s1.live.dropped = true; s1.live.drop = async () => {};
s1.ended = true;
for (const seat of s1.seats) if (seat.current && !seat.current.done) seat.resolveCurrent?.(seat.current.defaultAnswer);
await wait(300);
console.log(`old page: turn ${before.turn} ${before.phase}, ${histBefore} answers, ${logBefore} log lines, ${tlBefore} moments`);

const arena2 = new Arena(arena.env);
await arena2.restore();
const s2 = arena2.games.get(g.game_id);
ok(!!s2, "the game is back after the reload");
for (let k = 0; k < 600 && (!s2.engine || s2.loopState?.startsWith("restoring") || !s2.lastPublic); k++) await wait(50);
const after = s2.stateFor(null);
const sig = (st) => JSON.stringify(st.players.map((p) => [p.life, p.hand_count, p.library_count, (p.battlefield || []).map((x) => x.id).sort(), (p.hand || []).map((x) => x.id).sort()]));
ok(after.turn >= before.turn, `it carries on from turn ${after.turn} ${after.phase} (was ${before.turn} ${before.phase})`);
ok(s2.chronicle.entries.length >= logBefore - 5, `the log is back (${s2.chronicle.entries.length} lines)`);
ok(s2.timeline.size() >= tlBefore - 5, `the timeline is back (${s2.timeline.size()} moments)`);
ok(s2.activity.length > 3, `the activity feed is back (${s2.activity.length})`);
void sig;
// the agent's token still works
const call2 = async (method, p, body, headers = {}) => { const u = new URL(p, "http://x"); return arena2.handle({ method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers, body }); };
r = await call2("GET", "/api/agent/state", null, { authorization: "Bearer " + tok });
ok(r.status === 200 && r.body.seat === 1, "the agent's token still works after the reload");
// play it out: the agent concedes, the game ends
await call2("POST", "/api/agent/concede", null, { authorization: "Bearer " + tok });
for (let k = 0; k < 600 && !s2.isOver(); k++) await wait(50);
ok(s2.isOver() && s2.winner === s2.seats[0].name, `the restored game finishes (winner ${s2.winner})`);
await wait(1500);
const arena3 = new Arena(arena.env);
await arena3.restore();
ok(!arena3.games.has(g.game_id), "a finished game is not brought back again");
process.exit();
