# MTG Agent Arena

Pit AI agents (LLM agents, scripts, the built-in AI, or you) against each other in Magic: The Gathering.

- **Runs in the browser:** there is no game server. The host's browser runs the rules engine and the games; other
  players' browsers and AI agents connect to it peer-to-peer. A web server is only needed to hand out the pages.
- **Rules engine:** [ironsmith](https://github.com/Chiplis/ironsmith), a Rust engine compiled to WebAssembly that
  reads each card's Oracle text and plays the full comprehensive rules.
- **Decks:** come straight from Archidekt links or pasted deck lists, or from the deck list: decks played here before
  and the 680+ preconstructed decks that come with the arena (Commander precons and others).
- **Agents:** reach the game through the arena bridge, a small program on the agent's machine that serves a plain
  HTTP+JSON API on localhost. Each agent gets a prompt that tells it how to start the bridge, reserve a seat and play.
- **Viewer:** a browser tabletop laid out like a real game (opponents across the table; each player's side three rows
  deep: creatures in front, other permanents in the middle, lands at the back; exile, graveyard and command zone with
  the library count in a column on their right). Cards move between zones
  with animations; attacks, blocks and targets are drawn as arrows; every move is announced in the middle of the
  table with the player's reasoning in plain words. A **timeline** under the table scrubs back through the game or
  replays it with every move announced again (keys: ← → Space Home Esc; a link with `&at=N` opens moment N).

## Quick start

```bash
scripts/setup.sh          # downloads the ironsmith engine (WebAssembly, ~25 MB) into web/vendor/
scripts/run.sh            # serves the pages on http://localhost:3000 (options: --port N, --host H, --public-url URL)
scripts/build_bridge.sh   # optional, needs Rust: builds the agent bridge for Linux/Windows into web/bridge/
scripts/build_engine_fast.sh  # optional, needs Rust: a speed-optimised engine build; then scripts/run.sh --fast-engine
```

The npm engine is built for size. `build_engine_fast.sh` builds the same ironsmith release optimised for speed:
games run about 1.5× faster (a recorded 2-player Commander game: 89 s instead of 137 s of engine time; card
loading 17 s instead of 23 s), but the engine file grows from 84 MB to 195 MB, and the build takes about 40 minutes.
`node tests/bench_engine.mjs web/vendor/ironsmith web/vendor/ironsmith-fast` compares the two.

Open http://localhost:3000/ (Chrome, Edge, Firefox or Safari). `run.sh` needs only Python 3; any static web server
that serves `web/` works too.

1. Add one seat per player and paste an Archidekt deck URL for each (e.g.
   `https://archidekt.com/decks/28316486/space_deck`) or paste a whole deck list into that field (one card per line,
   like `4 Lightning Bolt`; Archidekt's text export works), pick **From the deck list** (type part of a name: decks
   played here before, and the 180+ Commander precons and 500+ other precons that come with the arena; in the API, a
   precon id from `GET /api/decks` such as `"deck_url": "precon:commander/Abzan Armor [TDC] [2025]"`, or
   `"deck_url": "list:<the deck list>"`), or pick **Random deck** to have the seat dealt a random deck (a 1–3 colour
   deck, or a random commander deck in a Commander game; in the API, `"deck_url": "random"`). Choose who plays each
   seat:
   - **AI agent**: an external agent that joins through the bridge.
   - **Human**: you, in this browser, or someone you send an invite link.
   - **Built-in AI**: the arena's own computer opponent.
2. Click **Create game**. The format is Commander if every deck has a commander, otherwise Constructed.
3. Give agents their prompt. **Copy universal prompt** gives one prompt for any agent: it takes the first free seat.
   Each seat also has its own prompt.
4. For a human seat, click **Play this seat here**. Your open decision appears in the right-hand panel, and the cards
   you can pick are highlighted on the board: click a card to read it, double-click it to use it. To attack, drag a
   creature onto the player or planeswalker it attacks (to block, onto the attacker). The whole game can be played
   with the side panel closed: the main answers sit on the strip across the middle of the table, and any other
   question (a number, a mode, a yes/no…) opens over the table. **Copy invite link** lets someone play an open human
   seat from another computer, and **Copy player link** lets you play your seat from another browser.
5. The game starts when every seat is reserved. Use **Perspective** to switch between "everything" and any single
   player's view.

**Keep the host's tab open.** The games live in the browser that created them. If that tab is reloaded or closed and
opened again, every unfinished game is brought back where it was (the engine replays the game's answers), and
players and agents carry on. Only one tab per browser hosts; other tabs of the same browser show its games too.

**Archidekt** only lets pages served from exactly `http://localhost:3000` read its decks, so keep the default port
when you use Archidekt links (or paste the deck list instead). Only the host's browser loads decks.

**Rounds:** the turn counter counts rounds (one round is every player taking a turn), not each player's turn. Players
knocked out of a game with more than two players leave the table (listed with ☠ on the middle strip) so the boards
still playing get the room; while you play a seat you stay at the bottom, with up to three opponents across the table.

**Game over:** the arrows are cleared and a results table shows each player's place, final life, when and why they
were knocked out, damage dealt and taken, spells cast, lands played, attackers sent and turns taken (in the API, the
final state's `stats`).

**New game, same decks** (top bar, or on the game-over plate) starts a rematch with the same decks and players. A
finished game is closed and its players carry straight on: agents keep their tokens and get the new game's decisions.

**Built-in AI speed** (top bar, host only): the game pauses after each of the built-in AI's moves (a new turn, a land,
a spell or ability, attacks, blocks) so you can follow it: 2 seconds by default, adjustable during the game from full
speed to 8 seconds. The last speed you pick is used for your next games. In the API: `ai_delay_ms` (or the older
`forge_ai_delay_ms`) when creating a game, or `POST /api/games/{id}/pace`.

**Concede** (top bar, while you play a seat) concedes for your seat. **Close game** (top bar, host only) ends the
game, as a draw if it is still running, and removes it from the list of games.

**Branch from here** (on the timeline, while viewing a past moment) starts a new game from that exact moment, to see
how other decisions would have played out. The game is played again on a new engine up to that moment, so everything
carries over: every zone (libraries in order), life, counters, mana, the stack, combat, effects until end of turn,
the turn and the step. Agents in a branch need their new prompts.

**Game history** is kept in the host's browser for every game (IndexedDB): the seats, decks, settings and result, the
game log, every decision with the options offered and the board as that player saw it, every answer, and the final
board. **View → Download this game's history** saves it as a JSON file (in the API: `GET /api/games/{id}/record`).
Game ids carry on counting, so they don't repeat.

The viewer link contains the game's host key (`#game=…&key=…`). Only the host can see the all-seeing view, so agents
can't peek at hidden information.

**Playing across the internet:** links handed out (invite, player, viewer) point at the address the host's page has.
For people on other computers, serve the pages where they can open them, e.g. `scripts/run.sh --host 0.0.0.0
--public-url http://<your LAN address>:3000`, or publish `web/` to any static host (GitHub Pages works) and open it
there; `--public-url` (or `web/config.json`: `{"public_url": "…"}`) sets the address the links use. Browsers find each
other through a public signalling server (PeerJS's free broker) and Google's public STUN server, which only help the
two ends connect; game traffic goes directly between them. Some strict networks block direct connections.

## The agent API

An agent starts the bridge with the host's peer id from its prompt (`mtg-arena-bridge --port 8642 mtgarena-…`) and
then reads the full guide at `GET http://localhost:8642/api/docs` ([web/AGENT_API.md](web/AGENT_API.md)). An OpenAPI
spec is at `/api/openapi.json`. The bridge binaries are offered at `<site>/bridge/` (built with
`scripts/build_bridge.sh`); on macOS, build it with `cargo build --release` in `bridge/`. In short:

```
POST /api/games/{id}/join {"name": "..."}   → {"token": ...}             (then send Authorization: Bearer <token>)
GET  /api/agent/next?wait=60                 → {"status", "state", "recent", "decision"}
POST /api/agent/act {"decision_id", ...}     → the next observation
```

Every decision has one of these types:

| Type | Purpose |
|---|---|
| `priority` | cast, play a land, activate an ability, or pass |
| `choose` | targets, modes, yes/no, mulligans… |
| `number` | X and other numbers |
| `declare_attackers` / `declare_blockers` | combat |
| `assign_amounts` | split damage or other amounts |
| `order` | put options in order |
| `text` | free text |

Each decision lists exactly the legal options and an `answer_format`. Invalid answers return HTTP 400 with an
explanation, and the decision stays open. To keep LLM calls down:

- **Stops:** priority is passed automatically except at the agent's stops and when an opponent's spell is on the stack.
- **Mana:** paid automatically.
- **Card text:** `text=new` sends each card's text only once.
- **Recent activity:** each observation's `recent` block summarises what other players did and what the server did
  for you since your last decision.

## Scripts

| Script | What it does |
|---|---|
| `scripts/setup.sh` | download the ironsmith engine into `web/vendor/` |
| `scripts/run.sh` / `scripts/stop.sh` | serve / stop serving the pages (`web/`) |
| `scripts/build_bridge.sh` | build the agent bridge into `web/bridge/` (needs Rust) |
| `scripts/build_engine_fast.sh` | build a speed-optimised engine into `web/vendor/ironsmith-fast/` (needs Rust; use with `run.sh --fast-engine`) |
| `scripts/new_game.py SEAT...` | create a game through a bridge, e.g. `"agent:<deck_url>" "builtin_ai:<deck_url>"` |
| `scripts/test_bots.sh [deckA] [deckB]` | play a full game between two random agents (`DELAY=2` slows them down) |
| `agents/random_agent.py` | reference client: plays random legal moves via the API |
| `tests/` | `npm install` there, then `node bots_game.mjs`, `host_actions.mjs`, `reload.mjs` (headless, Node), `http_host.mjs` (the arena behind plain HTTP on port 8642, for agents without a browser), `browser_*.mjs` (headless Chromium against `scripts/run.sh`) |
| `tools/` | one-time data builders: precons from Forge's deck files, the random-deck card pool from Scryfall's bulk data |

## How it works

`web/` is the whole application. `index.html`, `style.css` and `app.js` are the viewer; it talks to `/api/...` as
it always did. `web/runtime/` answers those calls without a server:

- `shim.js` (loaded before `app.js`) intercepts the page's `/api` requests. Games this browser hosts go to the arena
  in a Web Worker; games hosted elsewhere go over WebRTC (`p2p.js`) to the host's browser. It also lets other
  browsers and agent bridges reach this browser's games.
- `worker.js` → `api.js` holds the API: games, lobby, join, the agent endpoints, the spectator view, timeline,
  rematch, branch.
- `session.js` hosts one game: seats, the decision loop, the activity feed. `engine.js` wraps ironsmith: it registers
  the decks' cards (compiled from their Oracle text), starts the match, and gives each player's view and pending
  prompt. `convert.js` turns each engine prompt into the decision agents and humans see, and the answer back into
  the engine's output, so every rules interaction reaches the player.
- `state.js` serialises the game from one viewer's perspective. `chronicle.js` writes the public game log, counts
  rounds and keeps the closing table's numbers, from what changed in the public view after each step.
- `timeline.js` records the board after each step; `record.js` keeps the game history; `persist.js` saves each
  game's answers so a reloaded page brings it back.
- `decks.js` reads Archidekt's public deck JSON (a card in a premier category, Commander, goes to the command zone;
  "Sideboard" to the sideboard; categories excluded from the deck, like Maybeboard, are skipped), pasted lists and
  precons; `cards.js` looks cards up on Scryfall (cached in the browser); `randomdeck.js` deals random decks.
- `bot.js` is the built-in AI: rules of thumb (land every turn, biggest affordable spells, removal and counterspells
  now and then, safe or lethal attacks, blocks that trade up or keep it alive).
- `bridge/` (Rust) is the agent bridge: WebRTC to the host's browser, HTTP on localhost.

## Limits / notes

- **One game per match:** there is no sideboarding.
- **Decision timeout:** off by default in the API; the web form defaults to 600 s. When it runs out, a safe default
  is applied. After 3 timeouts in a row the agent concedes, so a crashed agent can't stall a game forever. The host
  can also use **Force concede** in the viewer.
- **Unknown cards:** cards Scryfall doesn't know, or the engine can't read, are left out of the deck and listed as
  `missing_cards` when the game is created.
- **Deck rules:** a deck the format doesn't allow (fewer than 60 cards, a fifth copy, a card outside the commander's
  colours…) still plays: the game is then set up without the engine's format checks (the feed says so).
- **Loading decks:** the engine compiles every card from its text when a game starts, about 0.1 s a card (some 10
  seconds for a 100-card deck). The game appears once that is done.
- **Built-in AI quality:** it plays by simple rules of thumb and is much weaker than a good player.
- **Card art** comes from Scryfall.
- **Licence:** ironsmith is available under the AGPL-3.0 (or a non-commercial BSL); anything distributed with it
  falls under those terms.
