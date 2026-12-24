# Level Design: Ember Isle

> Draft for review, 2026-11-21. Original island; names and layout are ours.

## Overview

- **Size:** 1,000 × 1,000 m playable (island ~900 m across), surrounded by sea.
- **Players:** 32. Target: ~1 POI per 4–6 players so drops spread out.
- **Terrain:** rolling hills (up to ~45 m), a central ridge, a river running north-west → south-east
  with two bridges, beaches all round.

```
                         N
    +---------------------------------------------+
    |   ~ ~ ~ ~ ~ ~ ~ ~ sea ~ ~ ~ ~ ~ ~ ~ ~ ~     |
    |  ~  [LIGHTHOUSE POINT]          [FORT     ] |
    |  ~      (NW cliffs)              [HALDEN  ] |
    |  ~           \ river            (NE, mil.)  |
    |  ~  [MILLBROOK]  \                          |
    |  ~  (W village)   \  [SUMMIT RADIO]         |
    |  ~                 \  (centre ridge)        |
    |  ~       [AMBERFIELD]\         [QUARRY]     |
    |  ~       (farms, mid) =bridge= (E, indus.)  |
    |  ~                     \                    |
    |  ~  [SALTWATER DOCKS]    \   [OLD TOWN    ] |
    |  ~   (SW harbour)         \  [RIVERSEND   ] |
    |   ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~     |
    +---------------------------------------------+
                         S
```

## Points of Interest

| POI | Type | Loot tier | Layout | Fight style |
|---|---|---|---|---|
| **Fort Halden** (NE) | Military base | High | Walled compound, 2 hangars, barracks, 2 watchtowers, bunker | Hot drop, mid-range, vertical towers |
| **Riversend** (SE) | Old town | High | ~14 houses on a grid, church tower, town square, bridge | Close quarters, roof-to-roof |
| **Millbrook** (W) | Village | Medium | ~10 houses along a road, school, petrol station | House clearing |
| **Amberfield** (centre) | Farms | Low–Medium | 3 farmsteads (barn, silo, house), wheat fields | Open, long-range, soft cover |
| **The Quarry** (E) | Industrial | Medium | Pit with ramps, 2 warehouses, containers, crane | Vertical, ambush |
| **Saltwater Docks** (SW) | Harbour | Medium | Warehouses, container stacks, pier | Container alleys |
| **Lighthouse Point** (NW) | Landmark | Low | Lighthouse (climbable), keeper's cottage | Sniper perch |
| **Summit Radio** (centre ridge) | Landmark | Low–Medium | Radio mast, bunker, 2 huts on the highest hill | King-of-the-hill |

Plus ~20 **lone houses / sheds** between POIs (one or two items each) so rotations stay rewarding.

## Loot Rules

- Loot spawns on building floors (each building gets 2–6 spawn points per floor).
- Each spawn point rolls once per match: 45% nothing, then weighted by POI tier.
- High tier: more weapons, armor T2–T3; low tier: ammo, meds, T1 armor.

## Zone (Storm) Phases *(tuning provisional)*

| Phase | Wait (s) | Shrink (s) | End radius (m) | Damage/s |
|---|---|---|---|---|
| 1 | 90 | 60 | 330 | 1 |
| 2 | 60 | 45 | 200 | 2 |
| 3 | 50 | 40 | 120 | 4 |
| 4 | 40 | 30 | 65 | 6 |
| 5 | 30 | 25 | 30 | 8 |
| 6 | 20 | 20 | 0 | 12 |

The starting zone covers the whole island (radius ~520 m). Each next circle lies fully inside the previous one, picked at random
but biased toward land. Total ≈ 13 min.

## Plane Path

Random straight line across the island each match, at 180 m altitude, ~40 s crossing. Auto-eject
at the far coast.

## Sightlines & Cover

- Ridges and hills block long lines between POIs; fields are the risky open ground.
- Every 60–80 m of open ground has a rock, tree cluster, fence or hay bale for cover.
- Towers (church, lighthouse, watchtowers, radio mast) are power positions with an obvious
  counter (exposed top, one ladder/stair).
