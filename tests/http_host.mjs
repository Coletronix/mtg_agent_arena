// The arena hosted by Node behind a plain HTTP server, for tests: the same API the browser host answers, so agents
// (agents/random_agent.py, scripts/new_game.py) can be tried without a browser. Usage: node http_host.mjs [port]
import http from "node:http";
import { makeArena } from "./harness.mjs";

const port = Number(process.argv[2] || 8642);
const { arena, call, save } = await makeArena();
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  let body = null;
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw) { try { body = JSON.parse(raw); } catch { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: "The request body is not valid JSON." })); return; } }
  if (req.url === "/debug/games") {
    const out = [...arena.games.values()].map((g) => ({ id: g.id, status: g.status, loop: g.loopState, repeats: g.repeats, turn: g.lastPublic?.turn, step: g.lastPublic?.step, seats: g.seats.map((s) => ({ name: s.name, open: s.current && !s.current.done ? s.current.toJSON() : null, errors: s.pendingErrors })) }));
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(out, null, 1)); return;
  }
  const r = await call(req.method, req.url, body, req.headers);
  if (req.method === "POST" && req.url.startsWith("/api/games")) save();
  const out = typeof r.body === "string" ? r.body : JSON.stringify(r.body);
  res.writeHead(r.status, { "Content-Type": r.type || "application/json; charset=utf-8", ...(r.headers || {}) });
  res.end(out);
}).listen(port, "127.0.0.1", () => console.log(`arena test host on http://localhost:${port}`));
void arena;
