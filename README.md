# Iron Horizon

An online route-building train game for family play. Collect cargo cards, claim railway routes between cities, and
finish your tickets before the trains run out. Five ways to play, two to five players, with bots at four levels to fill
empty seats. Works on phones (sideways or upright), tablets and computers.

Everything here is original: the name, the cargo cards, the maps, the mode names and the rules text. Route-building is
a classic game mechanic; no other game's name, maps, artwork or wording is used. Map shapes come from public-domain
US Census and Natural Earth data.

## The five modes

Each mode has its own ranked ladder.

| Mode | Map | What's different |
| --- | --- | --- |
| **Classic** | Coast to Coast (78 real US cities) or Old World | Claim routes, finish tickets, +10 for the longest line. |
| **Old World** | Old World (48 European cities) or Coast to Coast | Tunnels (3 cards flip and can cost more), ferries (need Engines), and 3 stations that borrow a rival's route. One long ticket at the start. |
| **Iron & Anchor** | Seven Seas (45 world ports) | Split 60 pieces between trains and ships in secret. Ship cards (some count double), twin-track routes, harbors worth 20/30/40, tour tickets that score more in order. |
| **Junior Express** | Little USA (24 cities) | For kids: draw 2 from the top or claim a route, race to finish 6 tickets. Coast-to-coast bonus ticket. |
| **Haunted Hollow** | A made-up spooky town (22 places) | Kids mode on a dark map. Forest-to-sea bonus ticket, and extra cards for reaching the Manor or the Graveyard. |

## What's in the repo

The layout follows Skyline Syndicate (Clasic-Board-Games/Acquire), so both games deploy and talk to the launcher the
same way.

| Package | What it is |
| --- | --- |
| `packages/rules` | The whole game as one pure TypeScript module: maps, decks, every mode's rules and scoring, ranked-preset matching, what each player may see, and the four bot levels. The server runs it; the client uses it for maps and payment previews. |
| `packages/server` | The game server (Node.js + [Colyseus](https://colyseus.io) 0.16): lobby with live table list and chat, tables with bots, simultaneous ticket picks, reconnects, spectators, host kick, reports. Sends signed match results to the launcher and hands out LiveKit voice tokens. No turn timers. |
| `packages/client` | The web client (Vite + plain TypeScript, SVG map): lobby with quick match per mode, create-table screen, the game board with pan, pinch and zoom, claim panel, tunnels, stations, harbors, results, rankings and profile. Installs as a web app. |
| `packages/launcher-mock` | A stand-in for the Game Launcher, for local play. It implements the launcher side of the contract, including OpenSkill ratings. |
| `docs/launcher-sync.md` | **The contract between this game and the Game Launcher**: player tokens, settings, stats, match results, reports. |
| `deploy/` | One Dockerfile for game server plus client, and a LiveKit config for self-hosting voice. |
| `tools/` | `export-maps.mjs` turns `tools/maps/*.json` into the TypeScript map modules. `tools/mapgen/` holds the one-off scripts that built those JSON files from map data. |

## Run it locally

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

This starts the dev launcher on :4000, the game server on :2567 and the client on http://localhost:5173. Type a name
to sign in through the dev launcher, then pick a mode under Quick match. Open a private window with another name to
play against yourself. Bots fill any empty seats.

The game server reads its dev defaults from `packages/server/dev.env` (they match the dev launcher). Copy
`packages/server/.env.example` to `packages/server/.env` to change them. Voice needs a LiveKit server; without one the
game runs fine and the mic button stays hidden.

## Test

```bash
npm run build
npm test
```

The rules tests play full bot games in every mode at every bot level and check that no card is ever lost or
duplicated, plus the special rules (double routes, face-up Engines, tunnels, ferries, stations, ships, harbors,
twin-track, kids win, longest line, and that no player can see another's hand). The server test plays a ranked quick
match with two people and two bots and checks the signed result reaches the launcher.

## Deploy behind the Game Launcher

Iron Horizon runs as its own container behind the launcher's proxy at `/play/iron-horizon/`, the same way as Skyline
Syndicate.

```bash
docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/iron-horizon/ -t iron-horizon .
```

The container serves the client and the WebSocket on port 2567 and keeps undelivered results in `/data`. Set
`LAUNCHER_JWKS_URL` (or `LAUNCHER_JWT_SECRET`), `LAUNCHER_API_URL`, `LAUNCHER_RESULT_SECRET` and, for voice,
`LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`. See `docs/launcher-sync.md` for the full list.

## Bots

| Level | How it plays |
| --- | --- |
| Easy | Draws and claims more or less at random. Good for young players. |
| Normal | Follows its tickets along the cheapest path. |
| Hard | Plans all its tickets together and keeps new tickets only when they fit its network. |
| Expert | Like Hard, plus it builds its most contested links first and blocks rivals now and then. |

Easy is clearly the weakest. Normal, Hard and Expert are close to each other in head-to-head bot games; separating
them further is a known follow-up.
