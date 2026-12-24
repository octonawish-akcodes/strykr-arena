# Systems Index: STRYKR Royale

> Draft for review, 2026-11-21. Build order is riskiest-first.

| # | System | Milestone | Depends on | Notes |
|---|---|---|---|---|
| 1 | **Terrain heightfield** (shared) | M1 | — | Deterministic `heightAt(x,z)` used by physics, raycasts, renderer, bots |
| 2 | **World scale** (grid raycasts, chunked rendering, fog) | M1 | 1 | Thousands of boxes on a 1 km island |
| 3 | **Ember Isle map** | M1 | 1, 2 | POIs from `design/levels/ember-isle.md`, built procedurally with mapkit |
| 4 | **Royale match flow** | M1 | 3 | Lobby wait → plane → drop → zone phases → last squad standing; no respawn |
| 5 | **Drop** (plane, freefall, glide) | M1 | 4 | Shared physics state `air: plane/fall/glide` |
| 6 | **Loot + inventory** | M1 | 3 | Ground items, pickup (E), 2 weapon slots, reserve ammo, armor, meds |
| 7 | **Armor + healing** | M1 | 6 | Armor absorbs damage first; meds are timed uses (H) |
| 8 | **Zone (storm)** | M1 | 4 | Phases table in the level doc; damage outside |
| 9 | **Teams: solo/duo/squad** | M1 | 4 | Team size per room; no friendly fire; squad HUD |
| 10 | **Knock-down + revive** | M1 | 9 | Downed state (crawl, bleed out 30 s), hold E 5 s to revive |
| 11 | **Hero abilities** | M1 | 4 | Q, one per hero, cooldowns; see below |
| 12 | **Bots for BR** | M1 | 3–11 | Drop, loot nearest, move into zone, fight |
| 13 | **Spectate + placement** | M1 | 4 | Watch squadmates; end screen with placement, kills, XP |
| 14 | **Interest management** | M1 | 4 | Snapshots only include players within 350 m + squad |
| 15 | Vehicles | M2 | 1 | Buggy (4 seats), scooter (2 seats) |
| 16 | Ping system | M2 | 9 | Contextual marker + callout |
| 17 | Airdrops | M2 | 6, 8 | Gold-tier crate each phase 3+ |
| 18 | Matchmaking queue + lobby | M3 | 4 | Fill rooms to 32 by mode |
| 19 | Binary protocol | M3 | 14 | Delta snapshots |

## Hero Abilities (M1) *(numbers provisional)*

| Hero | Ability | Effect | Cooldown |
|---|---|---|---|
| VOLT (speed) | **Surge Dash** | Burst 9 m in move direction, works in air | 18 s |
| KAIRA (sniper) | **Echo Scan** | Reveals enemies within 45 m to your squad for 4 s (through walls) | 40 s |
| RYU (brawler) | **Bulwark** | Deploys a 3 × 2 m wall in front, 350 HP, lasts 15 s | 35 s |
| MIKA (tactician) | **Field Stim** | Heals you and squadmates within 8 m by 40 HP over 4 s | 45 s |
| SHADE (infiltrator) | **Smoke Veil** | Throws a 7 m smoke sphere at aim point (up to 30 m), lasts 10 s | 30 s |

## Items (M1)

| Item | Effect | Stack |
|---|---|---|
| Weapons | VOLT AR, HORNET SMG, LONGBOLT sniper, BREACHER shotgun (existing stats) | 2 slots |
| Ammo | Per weapon type; packs of one mag × 2 | reserve cap 4 mags |
| Armor T1 / T2 / T3 | 25 / 50 / 75 armor points; armor takes 70% of damage | 1 worn |
| Bandage | +20 HP (max 75), 3 s use | 10 |
| Medkit | Heal to 100, 7 s use | 3 |
| Armor plate | +25 armor, 4 s use | 6 |

Health does **not** regenerate in Royale.
