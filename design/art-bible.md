# Art Bible: STRYKR Royale — Ember Isle

> Draft for review, 2026-11-21.

## Visual Identity Anchor: "Bright Island, Clear Shot"

**One-line rule:** a sunny, illustrative island where players always pop out of the world.

Supporting principles (each with a design test):
1. **Illustrative, not photoreal.** Simplified forms, hand-painted-feeling textures, soft
   gradient lighting (like Valorant's "between realism and cel shading").
   *Test:* if a texture adds noise at 30 m, simplify it.
2. **Value contrast for players.** World mid-values and desaturated; players get the darkest
   darks, the brightest accents (team armband, hero trim) and an ink outline.
   *Test:* screenshot in grayscale at 50 m — can you spot the player in 1 second?
3. **Readable distance.** Aerial perspective: distance fog tinted to the sky, so ridgelines layer
   clearly and long sightlines stay legible.
   *Test:* three layers of hills must read as three distinct values.

## Color Philosophy

| Role | Palette |
|---|---|
| Terrain | Warm grass greens (#7fa64a → #5e8a3c), wheat gold (#d8b45a), dirt (#9a7b55), sand (#e4d3a0), rock grey-blue (#8a8f96) |
| Architecture | Plaster cream, terracotta roofs, faded blue/teal doors, brick red; military = olive + concrete |
| Sky / atmosphere | Clear blue to pale horizon; fog takes the horizon colour |
| Zone (storm) | Electric violet-blue wall (#6a5cff) with lightning crackle — the STRYKR signature |
| Gameplay accents | Loot rarity: grey · green · blue · purple · gold. Team: yellow armband (you/your squad); enemies keep hero colours |
| UI | Existing STRYKR HUD: dark glass panels, yellow (#ffd400) accent, Chakra Petch font |

## Lighting

- One sun (directional) + hemisphere sky light + image-based ambient; GTAO, bloom on emissives
  only, ACES tone mapping (existing pipeline).
- Time of day per match: morning, noon, golden hour *(no night in BR at MVP — readability)*.

## Environment Language

- **Villages:** 1–2 storey plaster houses, pitched terracotta roofs, wooden fences, sheds.
- **Farms:** barns, silos, hay bales, wheat fields (tall grass = soft cover, not hard cover).
- **Industrial:** quarry, warehouses, containers, cranes.
- **Military (Fort Halden):** concrete walls, hangars, watchtowers, bunkers.
- **Nature:** rolling hills, rocky ridges, pine clusters, beaches, a river with bridges.

## Characters

The 5 existing anime-style heroes (cel shading, ink outline) stay. In BR they wear an armor
vest that visibly changes with tier (grey/blue/purple plates) *(M2 visual)*.

## Performance Budget (desktop "High")

- ≤ 1,500 draw calls; buildings merged per chunk; trees instanced.
- Terrain: 1 km at ~4 m vertex spacing, single mesh with LOD skirt *(M1)*.
- Target 60 fps on a mid-range laptop at Medium; auto-downgrade exists.
