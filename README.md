# STRYKR Arena

Fast browser FPS (Krunker-style genre, original game). Three.js client + authoritative Node server.

![STRYKR Arena gameplay: dropping into the snow arena](docs/screenshots/gameplay.jpg)

| Hero select | |
|---|---|
| ![Main menu with the hero Volt](docs/screenshots/menu.jpg) | Pick a hero, jump into a match, or start **Solo / Duo / Squad** royale on Ember Isle. Private rooms, armory, ranks and clans are all in the menu. |

## Run

```bash
npm install
npm run dev        # server :8080 + Vite :5173 with hot reload → open http://localhost:5173
# or production-style:
npm run build && npm start   # everything on http://localhost:8080
```

Open two browser windows to play against yourself; bots fill the room up to 8 players.

## Map: Downtown (140 × 140 m)

| Zone | Highlights |
|---|---|
| Central Plaza | Fountain, planters, kiosk, benches; all four streets meet here |
| Office Block (NE) | 3-storey office tower with rooftop sniper spot, brick annex, skybridge between them |
| Residential (NW) | Five 2-storey houses with interiors; three have roof access |
| Warehouse (SE) | Big hall with a catwalk, container stacks, loading dock, container yard |
| Construction Site (SW) | Open concrete skeleton (3 levels), climbable container stack, tower crane |

The map is a list of boxes in `shared/map.ts`, built with helpers (`building`, `wallX/wallZ` with door/window openings, `slab` with stair holes, `stairs`). Bots navigate it with a graph that `server/nav.ts` generates automatically at startup.

## Weapons

| Key | Weapon | Notes |
|---|---|---|
| 1 | VOLT AR | Full-auto all-rounder, light falloff |
| 2 | HORNET SMG | Fast fire + movement, heavy falloff |
| 3 | LONGBOLT | Bolt sniper with scope, 150 headshot (one-shot) |
| 4 | BREACHER | 8-pellet pump shotgun, deadly close |

Spread is deterministic (seeded by input sequence), so client tracers match server hits exactly.
Also: recoil with recovery, ADS, dynamic crosshair, damage numbers, killcam, health regen (5 s), spawn protection (2 s, ends when you fire), 3D positional audio with footsteps, match summary (accuracy, headshots, longest kill), settings (FOV, sensitivity, ADS sensitivity, crosshair, graphics, volume).

## Heroes & graphics

- **5 anime-style heroes** (VOLT, KAIRA, RYU, MIKA, SHADE) — cel shading, ink outlines, painted faces with big eyes, signature hair + outfits, run/crouch/jump/death animation; pick yours from 🦸 HERO (live 3D preview on the menu). Team colour shows on the armband.
- **Render pipeline:** ACES tone mapping, image-based reflections, GTAO ambient occlusion, HDR bloom (emissives only), colour grade + vignette, SMAA/FXAA, normal-mapped 512 px textures, sun + cloud sky; presets Low / Medium / High / Ultra with automatic downgrade if FPS stays < 38.

## Maps, modes & rooms

| Map | Layout |
|---|---|
| **Downtown** (140 m) | Big city: plaza, 3-storey office + skybridge, houses, warehouse with catwalk, construction site |
| **Whiteout Station** (110 m) | Snowbound mountain research base: 2-storey lab with radar dome + masts, energy pylon courtyard, storage bunker (roof via stairs), garage (roof via jump pad), 6 m watchtower, helipad, comms hut — snowfall, snow caps on every surface, procedural mountain range |
| **Docks** (100 m) | Three-lane harbour: container-yard alleys (west, close quarters) · bridge + elevated crane gantry (mid, vertical) · Pier Hall with mezzanine (east, mid range) · canal tunnels under the bridge and hall as flank routes · mirrored team bases |

Maps are built with the kit in `shared/mapkit.ts` (`shared/maps/*.ts`); add one and register it in `shared/map.ts`.

| Mode | Rules |
|---|---|
| Free-for-all | First to 30 kills |
| Team Deathmatch | VOLT vs SURGE, first team to 60 |
| Hardpoint | Hold the rotating zone (moves every 60 s) — 1 point/sec, first to 150; contested = no score |
| Gun Game | Weapon ladder SMG → AR → Shotgun → Sniper ×2, two kills per tier, finish the ladder to win |

- **Map + mode vote** at the end of every match (press 1/2/3 or click).
- **Rooms:** PLAY = quick play into the busiest public room; 🌐 ROOMS = server browser; ＋ PRIVATE ROOM = your own room (map, mode, bots on/off) with an **invite link** (`?room=CODE`). Idle rooms close after 2 minutes. `GET /api/rooms` lists public rooms.
- **Killstreak:** 4 kills without dying = **UAV** (enemies on your minimap for 10 s; enemies are warned).
- **Daily challenges:** 3 per player per day (kills, headshots, sniper/shotgun/SMG kills, longshots, barrel kills, pickups, hardpoint time, streaks, wins…) with XP rewards.
- **Armory:** 8 weapon camos unlocked by level (Carbon → Volt Gold → … → Diamond); others see your camo.
- **Robustness:** a crash in one room or one message is logged and isolated — the server keeps running.

## Interactive world & game systems

- **Jump pads** (6) — glowing pads launch you on a precomputed arc onto rooftops (office tower, annex, a house, the skeleton building, a container stack, across the plaza). Shared deterministic physics, so they feel instant.
- **Pickups** (15) — health (+50), ammo (full refill), **Overcharge** (1.5× damage, 12 s) and **Speed** (1.3× move speed, 10 s), server-authoritative with respawn timers.
- **Explosive barrels** (15) — shoot them; radius damage blocked by walls, knockback, chain reactions, respawn after 30 s. Kills credited to the shooter.
- **Modes** — matches alternate **Free-for-all** (first to 30) and **Team Deathmatch** (VOLT vs SURGE, first to 60, no friendly fire, team-coloured players, teammates on the minimap).
- **Time of day** — each match rotates **day / sunset / night**; at night street lamps turn on and sponsor billboards glow brighter.
- **Progression** — anonymous profiles (random token in the browser, only its hash on the server): XP for kills, headshots, assists, streaks, wins and finishing matches; levels shown on name tags; global **leaderboard** (`/api/leaderboard?by=xp|kills|wins`). Stored in `data/profiles.json`.
- **Chat** — Enter/T to talk; server masks profanity (incl. leetspeak/spacing tricks), strips links, rate-limits (3 burst, then 1 per 1.5 s); `/mute name`, `/unmute name`; can be turned off in Settings.
- **Controls** — keyboard/mouse, **gamepad** (standard mapping: RT fire, LT aim, A jump, B crouch, X reload, Y/RB/LB weapons, sticks move/look) and **touch** (virtual stick, drag-to-look, FIRE/AIM/JUMP/SLIDE/RELOAD/SWAP buttons, pause).
- Dev tip: `MATCH_MS=30000 npm start` for short matches while testing.

## Clans, team alerts & live leaderboard

- **Clans** (👥 CLAN in the menu) — permanent player teams: 2–5 character tag + name, 6-character invite code (copy & share), up to 20 members, ownership passes on if the owner leaves. Tags show on name tags (green for clanmates), in chat, scoreboards and leaderboards. Clan stats: kills + wins → clan score and clan ranking. Stored in `data/clans.json`. Names/tags are checked against a strict filter.
- **Team alerts** — a live "team feed" under the minimap: ▲ when a teammate (TDM side) or clanmate gets a kill, ▼ when one goes down (with weapon/headshot/distance), plus TDM lead-change callouts ("Your team took the lead"), each with its own sound.
- **Team chat** — press **Y** (Enter/T is all-chat). Goes to your TDM team and your clanmates.
- **Live leaderboard panel** (in-game, right side, **L** to cycle): MATCH (live standings, team totals in TDM), GLOBAL (top 10 all-time by XP + your global rank + players online) and CLANS (top clans). The server pushes updates every 3 s; the menu leaderboard (🏆) also refreshes live and has a CLANS tab.

## Sponsor billboards (in-game advertising)

16 physical ad slots in the map (`AD_SLOTS` in `shared/map.ts`): 2 rooftop mega-boards, 4 street billboards, 4 perimeter wall banners, a plaza screen, a warehouse banner, construction hoarding and 3 bus-side ads. Formats: `billboard` (16:9, e.g. 1920×1080) and `banner` (4:1, e.g. 2048×512).

- **Add a sponsor:** drop their creatives in `public/sponsors/` (or use an https URL with CORS enabled) and add a campaign to `sponsors.json` — it hot-reloads, no restart. Fields: `id`, `advertiser`, `creatives.{billboard,banner}`, `weight`, `slots` (`"*"` or a list of slot ids), `start`/`end` (ISO dates), optional `clickUrl` (listed in the menu).
- **Measurement:** an impression = ad face ≥50% on screen, unoccluded (ray-tested against the map), ≥1.5% of the viewport, viewing angle ≤75°, for ≥1 continuous second — modelled on the IAB intrinsic in-game guidelines. Max one impression per creative rotation per slot. In-view time is tracked too.
- **Reporting:** clients batch to `POST /api/impressions`; the server rejects unknown campaigns/slots and caps counts per client by elapsed time. Stats persist to `data/sponsor-stats.json`.
- **Dashboard:** `/sponsors.html` (set `SPONSOR_DASHBOARD_TOKEN` and open `/sponsors.html?token=…` to protect it).
- Billboards stay visible for STRYKR+ players (they're part of the world); premium removes banner/video ads.

## STRYKR Royale (battle royale) — Ember Isle

Menu → **SOLO / DUO / SQUAD**, or a private room with mode *STRYKR Royale* (friends who join the same private room in a row share a squad). Link: `?royale=1|2|4`.

- **Ember Isle**: 1.1 km procedural island (`shared/maps/ember.ts`, terrain in `shared/terrain.ts`) — Fort Halden, Riversend, Millbrook, Amberfield, The Quarry, Saltwater Docks, Lighthouse Point, Summit Radio, ~26 lone houses, 1,400 trees, river + bridges.
- **Flow**: 30 s warm-up lobby → plane (SPACE to jump) → freefall (look down to dive) → parachute → loot → 6-phase storm → last squad standing. 32 players, bots fill.
- **Loot**: walk over ammo / meds / better armor; weapons go into 2 slots (F swaps). H heal (bandage / medkit), B armor plate, R reload, 1/2 slots, M map.
- **Squads**: knock-down instead of death while a squadmate stands; hold F to revive (5 s); bleed out in 25 s.
- **Hero abilities (E)**: VOLT dash · KAIRA scan · RYU bullet wall · MIKA squad heal · SHADE smoke.
- Server: `server/royale.ts` (room), `server/royaleBots.ts` (bots). Client: `client/royale.ts` (island, storm, loot, map), `client/royaleHud.ts`.
- Dev: `BR_LOBBY_MS=10000 npm start` for a short lobby. Design docs: `design/`.

## Layout

| Path | What |
|---|---|
| `shared/` | Code that runs on **both** sides: movement physics, weapon logic, map, raycasts, protocol. Same code = accurate client prediction. |
| `server/index.ts` | Authoritative room: 60 Hz sim, 30 Hz snapshots, input validation + rate limits, lag-compensated hitscan, matches, respawns. |
| `server/bots.ts` / `nav.ts` | Bot AI + auto-generated navigation graph. |
| `server/sponsors.ts` | Sponsor campaigns, impression intake + stats. |
| `server/profiles.ts` / `chat.ts` / `clans.ts` | XP/levels/ranks, chat + name moderation, clans. |
| `client/props.ts` | Pickups, barrels, jump-pad FX, explosions. |
| `shared/weapons.ts` | Weapon stats, deterministic spread, damage falloff. |
| `client/billboards.ts` | Billboard rendering, rotation, viewability measurement. |
| `client/main.ts` | Prediction + reconciliation, interpolation of other players, game loop, menu. |
| `client/world.ts` / `viewmodel.ts` / `hud.ts` | Rendering, first-person gun, HUD. |
| `client/ads.ts` | Monetization seam: swap the dev placeholder for AdinPlay / Google H5 Games Ads / CrazyGames / Poki SDK. |

## Next up

- Binary protocol (msgpack or packed ArrayBuffers) + delta snapshots
- Multiple rooms + matchmaking, regional servers
- Accounts, cosmetics, STRYKR+ subscription (Paddle/Xsolla/Stripe)
- Consent management (IAB TCF) before real ads
- More weapons (sniper, SMG), more maps, map editor
