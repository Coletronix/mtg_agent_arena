// The host's actions through the API: pace, timeline, branch (the branched game must start from exactly the board of
// the chosen moment), rematch, concede and close. Usage: node host_actions.mjs
import { makeArena } from "./harness.mjs";

const { arena, call, save } = await makeArena();
const ok = (cond, what) => { console.log((cond ? "ok   " : "FAIL ") + what); if (!cond) process.exitCode = 1; };
const H = (g) => ({ "x-host-key": g.host_key });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let r = await call("POST", "/api/games", { seats: [{ deck_url: "precon:constructed/Abzan Siege", controller: "builtin_ai" }, { deck_url: "precon:constructed/Air Forces", controller: "builtin_ai" }], ai_delay_ms: 0 });
save();
const g = r.body;
ok(r.status === 200 && g.status === "running", "a game of two built-in AIs starts at once");
r = await call("POST", `/api/games/${g.game_id}/pace`, { ai_delay_ms: 50 }, H(g));
ok(r.body.ai_delay_ms === 50 && r.body.forge_ai_delay_ms === 50, "pace sets the AI delay");
r = await call("POST", `/api/games/${g.game_id}/pace`, { ai_delay_ms: 0 }, H(g));
const s = arena.games.get(g.game_id);
while (!s.isOver() && (s.lastPublic?.turn ?? 0) < 8) await wait(100);
r = await call("GET", `/api/games/${g.game_id}/timeline?key=${g.host_key}`);
const metas = r.body.snapshots;
ok(metas.length > 10, `the timeline has moments (${metas.length})`);
const m = metas.find((x) => x.turn === 5 && x.phase === "main1") || metas[Math.floor(metas.length / 2)];
r = await call("GET", `/api/games/${g.game_id}/timeline/${m.i}?key=${g.host_key}`);
const snap = r.body.state;
ok(snap && snap.turn === m.turn, `snapshot ${m.i} is turn ${m.turn} ${m.phase}`);
r = await call("GET", `/api/games/${g.game_id}/timeline/${m.i}`);
ok(r.status === 403, "the timeline needs the host key or a seat token");

r = await call("POST", `/api/games/${g.game_id}/branch`, { at: m.i }, H(g));
ok(r.status === 200, "branch: " + (r.body.origin || JSON.stringify(r.body)));
const b = r.body;
const bs = arena.games.get(b.game_id);
// stop the branch's AIs at once, to compare its first board with the snapshot
bs.setAiDelay(30000);
for (let k = 0; k < 400 && !bs.timeline.size(); k++) await wait(50);
const first = (await bs.timeline.get(0))?.state; // the board right after the replay
const same = (a, c) => JSON.stringify(a.players.map((p) => [p.life, p.hand_count, p.library_count, (p.battlefield || []).map((x) => x.id).sort(), (p.hand || []).map((x) => x.id).sort()])) === JSON.stringify(c.players.map((p) => [p.life, p.hand_count, p.library_count, (p.battlefield || []).map((x) => x.id).sort(), (p.hand || []).map((x) => x.id).sort()]));
ok(first && first.turn === snap.turn && first.phase === snap.phase, `branch starts at turn ${first?.turn} ${first?.phase}`);
ok(first && same(first, snap), "the branch's board, hands and libraries are the snapshot's");
if (first && !same(first, snap)) for (const [a, c] of first.players.map((p, i) => [p, snap.players[i]])) console.log("   branch", a.life, a.hand_count, a.library_count, (a.battlefield || []).map((x) => x.id).join(","), "|", (a.hand || []).map((x) => x.id).join(","), "\n   parent", c.life, c.hand_count, c.library_count, (c.battlefield || []).map((x) => x.id).join(","), "|", (c.hand || []).map((x) => x.id).join(","));
r = await call("POST", `/api/games/${b.game_id}/close`, {}, H(b));
ok(r.body.closed === b.game_id && !arena.games.has(b.game_id), "close removes the game");

while (!s.isOver()) await wait(100);
r = await call("POST", `/api/games/${g.game_id}/rematch`, {}, H(g));
ok(r.status === 200 && r.body.tokens_carried === true && r.body.closed === g.game_id, "rematch of a finished game closes it and carries the seats");
const rm = r.body;
r = await call("POST", `/api/games/${rm.game_id}/concede`, { seat: 1 }, H(rm));
ok(r.status === 200, "host concede for a seat");
const rs = arena.games.get(rm.game_id);
for (let k = 0; k < 300 && !rs.isOver(); k++) await wait(50);
ok(rs.isOver() && rs.winner === rs.seats[0].name, `the conceded seat loses (winner ${rs.winner})`);
r = await call("GET", "/api/games");
ok(r.body.games.some((x) => x.game_id === rm.game_id), "the game list");
r = await call("GET", `/api/games/${rm.game_id}/record?key=${rm.host_key}`);
ok(r.status === 200 && r.body.summary && r.body.events.length > 100, `the game's record (${r.body.events?.length} bytes of events)`);
r = await call("GET", "/api/decks");
ok(r.body.decks.length > 600, `the deck list (${r.body.decks.length})`);
process.exit();
