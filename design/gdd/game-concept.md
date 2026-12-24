# Game Concept: STRYKR Royale *(working title, guessed)*

> Status: **Draft for review** — written 2026-11-21. Fields marked *(guessed)* were filled by the
> studio because the discovery questions were skipped ("START building"). Change anything.

## In your words

> "i want to create a open world kind of world like online fps solo, duo, team of 4 also can play i
> want the best graphics and engaging world like we have valorant its an inspiration or lets take the
> first kind of world of pubg mobile which comes in early days graphics"

Picked: **BR + light abilities** · **Web, extend STRYKR** · **Full design pack**.

## Elevator Pitch

Drop onto Ember Isle with up to 3 friends, loot towns and farms for guns and armor, and use your
hero's one signature ability to out-think the last squad standing as the storm closes in, all
in a browser tab with nothing to install.

## Core Identity

| | |
|---|---|
| Genre | Battle royale FPS (squad-based, light hero abilities) |
| Platform | Web browser (desktop first; mobile touch controls already exist) |
| Modes | Solo · Duo · Squad (4) |
| Match size | 32 players per match (8 squads / 16 duos / 32 solos), bots fill empty slots *(guessed; see Technical)* |
| Match length | 12–15 minutes |
| Camera | First person |
| Engine | Three.js + authoritative Node server (the existing STRYKR Arena codebase) |
| Estimated Scope | Large (4–6 months, solo developer + Claude) *(guessed)* |

## Core Fantasy

The early-days battle royale feeling: the plane door opens over a sunny island, you pick a
village, you land with a squadmate, you find a gun in the first house, and twelve minutes later
four of you are crouched on a ridge with the zone closing behind you. STRYKR adds **one decisive
hero ability** per player, so a clutch can be *planned*, not just aimed.

## Unique Hook

Like an early-era island battle royale, **and also** every player brings one Valorant-style
utility (dash, scan, wall, heal, smoke) on a long cooldown. Abilities never kill on their own;
they create the moment where the gun decides it. And it's instant: one link, playing in 10 seconds.

## Player Experience Analysis (MDA Framework)

### Target Aesthetics
1. **Challenge:** gunfights decided by aim, positioning and ability timing.
2. **Fellowship:** duo and squad play, revives, pings, shared loot.
3. **Discovery:** the drop, the loot roll, the new circle every match.
4. **Sensation:** clean, bright, readable visuals; crisp hit feedback.

### Key Dynamics
- Hot-drop vs. quiet-farm risk choice at the plane.
- Third-partying: fights attract nearby squads.
- Ability combos within a squad (Shade smoke + Kaira scan to see through it).
- Zone-edge rotations, holding ridges and compounds.

### Core Mechanics
Plane + freefall + glide drop · ground loot (weapons, ammo, armor, meds) · 2 primary slots +
sidearm *(M2)* · armor tiers · shrinking zone with phase damage · knock-down + revive (duo/squad) ·
one hero ability (Q) with cooldown · elimination with spectating · last squad standing wins.

## Player Motivation Profile

### Primary Psychological Needs Served
- **Competence:** readable gunplay, clear hit and kill feedback, end-of-match placement.
- **Autonomy:** where to drop, what to carry, when to fight or rotate.
- **Relatedness:** squads, revives, clans (already built), team chat.

### Player Type Appeal (Bartle)
- **Primary: Killers / Competitors:** placement and kills.
- **Secondary: Socializers:** playing with friends, clans.
- **Tertiary: Explorers:** the island, its landmarks and secrets.

### Flow State Design
Drop (choice) → loot (low threat, rising) → first fight (spike) → rotate (relief) → late zone
(sustained tension) → final circle (peak). The zone controls pacing; loot density controls the
early fight rate.

## Core Loop

### Moment-to-Moment (30 seconds)
Move, scan, shoot. Hit markers, damage numbers and armor-break sounds make every shot read.
Ability on Q for the decisive moment.

### Short-Term (5–15 minutes)
Land → loot a compound → fight or avoid → heal/armor up → rotate to the next circle. Each house
is a mini-gamble on loot.

### Session-Level (30–120 minutes)
3–6 matches. Queue → drop → placement → XP and challenges → requeue. "One more drop" comes from
the 10-second requeue and the close-placement near misses.

### Long-Term Progression
Existing STRYKR systems carry over: account level, XP, daily challenges, weapon camos, clans,
leaderboard. Add **season ranks** and hero skins later *(M3)*.

### Retention Hooks
Daily challenges (built), squad invites by link (built rooms), clan wins (built), season rank *(M3)*.

## Game Pillars

### Pillar 1: Every Drop Is a Story
Each match must create its own moments: landing spot, loot luck, a rotation, a final circle.
*Design test:* debating fixed vs. random loot or circles, pick **random within readable rules**.

### Pillar 2: Clarity Wins Fights
Players and threats are always readable: silhouettes pop against the world, sounds tell
direction, HUD shows only what matters. *Design test:* debating prettier vs. clearer, pick
**clearer** (Riot's own rule for Valorant: the environment must never impede clarity).

### Pillar 3: Abilities Open the Door, Guns Walk Through It
Abilities create an opportunity (cover, information, mobility, sustain, denial); they never
deal lethal damage. *Design test:* if an ability can win a fight alone, **nerf it**.

### Pillar 4: Ten Seconds to Fun
From link to plane in 10 seconds, no install, no account needed. *Design test:* debating a
feature that adds a menu step, **cut the step**.

### Anti-Pillars (What This Game Is NOT)
- **NOT a hero shooter with ultimates:** one ability, long cooldown; ultimates would break
  Pillar 3.
- **NOT a realism sim:** no bullet drop tables, no weapon attachments micro-management at MVP;
  it would break Pillar 4.
- **NOT a 100-player game at launch:** browser server cost and bandwidth; 32 well-filled
  players beat 100 thin ones (Pillar 1).
- **NOT pay-to-win:** cosmetics only.

## Inspiration and References

| Reference | What we take | What we don't |
|---|---|---|
| Early-era mobile island battle royales | Sunny temperate island, farms, villages, compounds, vehicles, plane drop, blue-zone pacing | Their map, names, layout or assets |
| Valorant | Illustrative "between realism and cel-shading" look, readability first, one-light artistic shading, ability-as-utility | Agents, ability kits, maps |
| Apex Legends | Contextual ping system, knock + revive in squads | Legends, ultimates |
| STRYKR Arena (ours) | Gunplay, netcode, heroes, render pipeline, progression | — |

Research notes and sources are in `design/research-notes.md`.

## Target Player Profile

- 13–30, plays PUBG Mobile / Free Fire / Valorant / Krunker *(guessed)*.
- Plays on a school/work laptop or a mid-range PC; often no install rights → browser.
- Plays with 1–3 friends over Discord; shares invite links.
- Watches STRYKR GAMING YouTube; the channel is the launch audience *(guessed)*.

## Technical Considerations

- **Engine:** existing Three.js client + Node authoritative server (60 Hz sim, 30 Hz snapshots,
  lag-compensated hitscan, shared deterministic physics).
- **Needed new tech:** heightfield terrain in shared physics + raycasts; spatial grid for
  raycasts (thousands of boxes); snapshot interest management (send only nearby players +
  squad); chunked terrain rendering, instanced foliage and buildings, distance fog.
- **Player count:** 32 is the target per room *(guessed)*. Raise to 48–64 after binary
  protocol + interest management are in and measured.
- **Art pipeline:** procedural (code-built boxes, canvas textures, procedural terrain), so no
  external asset pipeline needed for MVP. Optional glTF props later.

## Risks and Open Questions

### Design Risks
- Abilities may make fights feel random → long cooldowns, non-lethal rule, playtest early.
- A 1 km map with 32 players could feel empty → dense POIs, faster zone, bots fill.

### Technical Risks
- Browser draw distance and draw calls on a 1 km island → merged geometry per chunk, fog, LOD.
- Server CPU with 32 players + thousands of boxes → grid broadphase for rays (planned).
- JSON snapshot bandwidth → interest management first, binary later.

### Market Risks
Not researched. (No market numbers are claimed in this document.)

### Scope Risks
Vehicles, ping wheel, ranked and seasons are large; they are M2/M3, not MVP.

### Open Questions
- Final name for the game and the island?
- 32 players enough, or push for 48+?
- Third-person toggle (common in mobile battle royales)? Currently first person only.

## MVP Definition (Milestone 1)

The smallest build that proves the loop is fun:
1. Ember Isle: 1 km terrain island with 6 named POIs and loot-able buildings.
2. Plane → jump → freefall/glide → land.
3. Ground loot: 4 existing weapons, ammo, armor (3 tiers), meds; 2 weapon slots.
4. Shrinking zone (6 phases) with damage and HUD timer.
5. Solo / Duo / Squad with bots filling the lobby; knock-down + revive for teams.
6. One ability per hero on Q.
7. Elimination → spectate squad → placement screen; last squad standing wins.

### Scope Tiers
- **M1 (MVP):** above.
- **M2:** vehicles (buggy, scooter), ping system, sidearm slot, airdrops, more POIs, foliage,
  sound pass.
- **M3:** matchmaking queue + lobby island, season rank, hero skins, binary protocol, 48–64 players.
- **If time runs out:** ship M1 as a "STRYKR Royale" mode inside Arena's rooms.

## Next Steps

1. Review this pack: `design/gdd/game-concept.md`, `design/art-bible.md`,
   `design/levels/ember-isle.md`, `design/gdd/systems-index.md`.
2. Build M1 in the order in `systems-index.md` (riskiest first: terrain + world scale).
