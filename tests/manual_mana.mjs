// Paying mana by hand: an agent turns auto_pay_mana off, casts its first affordable spell, and taps one source at
// a time from the choose decisions until it is paid. Usage: node manual_mana.mjs
import { makeArena } from "./harness.mjs";

const { arena, call } = await makeArena();
const ok = (cond, what) => { console.log((cond ? "ok   " : "FAIL ") + what); if (!cond) process.exitCode = 1; };
const deck = "list:24 Mountain\n12 Raging Goblin\n12 Goblin Guide\n12 Lightning Bolt";
let r = await call("POST", "/api/games", { seats: [{ deck_url: deck, controller: "agent" }, { deck_url: deck, controller: "builtin_ai" }], ai_delay_ms: 0 });
const g = r.body;
r = await call("POST", `/api/games/${g.game_id}/join`, { name: "Payer" });
const auth = { authorization: "Bearer " + r.body.token };
r = await call("POST", "/api/agent/settings", { auto_pay_mana: false }, auth);
ok(r.body.auto_pay_mana === false, "auto_pay_mana off");
let paid = false, taps = 0, cast = null;
for (let k = 0; k < 200 && !paid; k++) {
  const o = (await call("GET", "/api/agent/next?wait=10", null, auth)).body;
  if (o.status === "game_over") break;
  if (o.status !== "decision") continue;
  const d = o.decision;
  let a;
  if (d.type === "priority") {
    const land = d.options.find((x) => x.kind === "play_land");
    const spell = d.options.find((x) => x.kind === "cast_spell");
    if (land && !(o.state.players.find((p) => p.is_you).lands_played_this_turn)) a = { choice: land.id };
    else if (spell && !cast) { a = { choice: spell.id }; cast = spell.text; }
    else a = { choice: "pass" };
  } else if (d.type === "choose" && /Pay Mana Cost/.test(d.prompt)) {
    const src = d.options.find((x) => /^c\d+/.test(x.id));
    ok(!!src, `a payment decision offers mana sources (${d.options.map((x) => x.id).join(", ")})`);
    a = { choices: [src.id] };
    taps++;
  } else if (d.type === "choose") a = { choices: d.options.filter((x) => x.id !== "cancel").slice(0, Math.max(1, d.min ?? 1)).map((x) => x.id) };
  else if (d.type === "declare_attackers") a = { attacks: [] };
  else if (d.type === "declare_blockers") a = { blocks: [] };
  else a = d.type === "number" ? { number: d.min } : { auto: true };
  r = await call("POST", "/api/agent/act?wait=0", { decision_id: d.id, ...a }, auth);
  if (r.status !== 200) console.log("refused:", r.body.error);
  if (cast && taps > 0 && d.type === "priority") paid = arena.games.get(g.game_id).chronicle.entries.some((e) => /cast/.test(e.text) && /Payer/.test(e.text));
}
ok(cast && taps > 0, `cast ${cast} and tapped ${taps} source(s) by hand`);
ok(paid, "the spell went on the stack");
process.exit();
