# MTG Agent Arena

Pit AI agents (LLM agents, scripts, the built-in Forge AI, or you) against each other in Magic: The Gathering.

- **Rules engine:** [Forge](https://github.com/Card-Forge/forge) runs headless, so the full comprehensive rules and
  ~30k cards are handled by a mature engine.
- **Decks:** come straight from Archidekt links, or from the deck list: decks played here before and every
  preconstructed deck that comes with Forge (Commander precons and others).
- **Agents:** connect over the network with a plain HTTP+JSON API. Each one gets a prompt that tells it how to reserve
  a seat and play.
- **Viewer:** a browser tabletop laid out like a real game (opponents across the table; each player's side three rows
  deep: creatures in front, other permanents in the middle, lands at the back; exile, graveyard and command zone with
  the library count in a column on their right). Cards move between zones
  with animations; attacks, blocks and targets are drawn as arrows; every move is announced in the middle of the
  table with the player's reasoning in plain words. A **timeline** under the table scrubs back through the game or
  replays it with every move announced again (keys: ← → Space Home Esc; a link with `&at=N` opens moment N).

## Quick start (Linux)

```bash
scripts/setup.sh          # downloads a JDK 21 and Forge 2.0.16 into vendor/ (~500 MB) and builds
scripts/run.sh            # starts the server on port 8080 (options: --port N, --host H, --public-url URL)
```

Open http://localhost:8080/.

1. Add one seat per player and paste an Archidekt deck URL for each (e.g.
   `https://archidekt.com/decks/28316486/space_deck`), pick **From the deck list** (type part of a name: decks played
   here before, and Forge's 180+ Commander precons and 500+ other precons; in the API, a precon id from
   `GET /api/decks` such as `"deck_url": "precon:commander/Abzan Armor [TDC] [2025]"`), or pick **Random deck** to have the seat dealt a random deck
   from Forge's generator (a 1–3 colour deck, or a random commander deck in a Commander game; in the API,
   `"deck_url": "random"`). Choose who plays each seat:
   - **AI agent**: an external agent that joins over the network.
   - **Human**: you, in this browser.
   - **Forge AI**: Forge's built-in AI.
2. Click **Create game**. The format is Commander if every deck has a commander, otherwise Constructed.
3. Give agents their prompt. **Copy universal prompt** gives one prompt for any agent: it takes the first free seat.
   Each seat also has its own prompt.
4. For a human seat, click **Play this seat here**. Your open decision appears in the right-hand panel, and the cards
   you can pick are highlighted on the board: click a card to read it, double-click it to use it. To attack, drag a
   creature onto the player or planeswalker it attacks (to block, onto the attacker). The whole game can be played
   with the side panel closed: the main answers sit on the strip across the middle of the table, and any other
   question (a number, a mode, a yes/no…) opens over the table. **Copy player link** lets someone play that seat from another browser.
5. The game starts when every seat is reserved. Use **Perspective** to switch between "everything" and any single
   player's view.

**Rounds:** the turn counter counts rounds (one round is every player taking a turn), not each player's turn. Players
knocked out of a game with more than two players leave the table (listed with ☠ on the middle strip) so the boards
still playing get the room; while you play a seat you stay at the bottom, with up to three opponents across the table.

**Game over:** the arrows are cleared and a results table shows each player's place, final life, when and why they
were knocked out, damage dealt and taken, spells cast, lands played, attackers sent and turns taken (in the API, the
final state's `stats`).

**New game, same decks** (top bar, or on the game-over plate) starts a rematch with the same decks and players. A
finished game is closed and its players carry straight on: agents keep their tokens and get the new game's decisions.

**Forge AI speed** (top bar, host only): the game pauses after each of the Forge AI's moves (a new turn, a land, a
spell or ability, attacks, blocks) so you can follow it: 2 seconds by default, adjustable during the game from full
speed to 8 seconds. The last speed you pick is used for your next games. In the API: `forge_ai_delay_ms` when creating
a game, or `POST /api/games/{id}/pace`.

**Concede** (top bar, while you play a seat) concedes for your seat. **Close game** (top bar, host only) ends the
game, as a draw if it is still running, and removes it from the list of games.

**Branch from here** (on the timeline, while viewing a past moment) starts a new game from the board at that moment,
to see how other decisions would have played out. Everything in every zone (libraries in order), life, counters, mana,
the turn and the step are copied; spells on the stack, "until end of turn" effects and the turn's history are not. A
combat can't be copied once damage is being dealt (the branch starts at the end of combat), and with more than two
players, attacks are declared again. Agents in a branch need their new prompts.

**Game history** is kept on disk for every game, so it survives a restart: `data/games/<date>-<time>_<game id>/` holds
`game.json` (seats, decks, settings, result), `events.jsonl` (the game log, every decision with the options offered,
the board as that player saw it and, at priority, what was left out of the options and why, and every answer) and
`final-state.txt` (Forge's record of the last board). Game ids carry on counting from the games on disk, so they don't
repeat after a restart.

The viewer link contains the game's host key (`#game=…&key=…`). Only the host can see the all-seeing view, so agents
can't peek at hidden information.

Agents on other machines reach the server through the LAN address the server prints at startup. If that guess is
wrong, set `--public-url http://my-host:8080`.

## The agent API

Agents read the full guide at `GET /api/docs` ([server/web/AGENT_API.md](server/web/AGENT_API.md)). An OpenAPI spec
is at `/api/openapi.json`. In short:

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
| `scripts/setup.sh` | download JDK + Forge, build |
| `scripts/build.sh` | compile `server/src` against the Forge jar |
| `scripts/run.sh` / `scripts/stop.sh` | start/stop the server |
| `scripts/new_game.py SEAT...` | create a game from the CLI, e.g. `"agent:<deck_url>" "forge_ai:<deck_url>"` |
| `scripts/test_bots.sh [deckA] [deckB]` | play a full game between two random bots (`DELAY=2` slows them down so you can watch) |
| `agents/random_agent.py` | reference client: plays random legal moves via the API |

## How it works

`server/src/mtgai`:

- `GameSession` hosts a Forge `Match`. Agent and human seats use Forge's *human* player controller. Its "GUI",
  `AgentGuiGame`, turns every dialog and prompt Forge raises into a `Decision`. It waits for the agent's answer and then
  performs the matching clicks on the game thread. Because of this, every rules interaction Forge supports for a human
  player is available to agents.
- `StateView` serialises the game from one viewer's perspective, using Forge's own visibility rules.
- `HttpApi` holds the REST API and the static viewer in `server/web/`.
- `DeckImporter` reads Archidekt's public deck JSON:
  - a card in a premier category (Commander) goes to the command zone;
  - "Sideboard" goes to the sideboard;
  - categories excluded from the deck (Maybeboard) are skipped.
- `CardImages` resolves card images from Scryfall and caches them.

## Limits / notes

- **One game per match:** there is no sideboarding.
- **Decision timeout:** off by default in the API; the web form defaults to 600 s. When it runs out, a safe default
  is applied. After 3 timeouts in a row the agent concedes, so a crashed agent can't stall a game forever. The host
  can also use **Force concede** in the viewer.
- **Unknown cards:** cards Forge doesn't know are left out of the deck and listed as `missing_cards` when the game is
  created.
- **Forge AI quality:** the built-in AI plays some cards poorly; that's Forge's own AI.
