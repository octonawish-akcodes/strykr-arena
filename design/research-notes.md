# Research Notes (2026-11-21)

Findings that shaped the design. Forum posts are practitioner experience, not settled fact.

## Readability and art style (Valorant)
- Riot treats competitive integrity and readability as core shader pillars; uses a Gradient
  Lambert (Half-Lambert extension) with one light shaped artistically.
  https://technology.riotgames.com/node/110
- Art director describes the look as "illustrative," balancing realism and cel shading, meant to
  complement gameplay. https://inverse.com/gaming/valorant-art-style-interview-moby-francke
- Environment art keeps clarity first; storytelling is added after the layout.
  https://playvalorant.com/en-us/news/dev/the-art-of-valorant-map-environments/
- Distance fog helps mid/long-range readability (Sable, GDC).
  https://www.gamedeveloper.com/marketing/how-shedworks-refined-the-art-of-sable-in-pursuit-of-readability
→ Pillar 2 "Clarity Wins Fights", fog-tinted distance, value contrast for players.

## Battle royale pacing
- Zone timing and damage are the main pacing levers; PUBG's smaller Savage map adapts zone
  timing to players left. https://www.pcgamer.com/pubgs-savage-map-has-a-blue-zone-that-adjusts-its-timing-based-on-the-number-of-players-left
- Higher loot density pairs with a simpler layout (PUBG, Sanhok); POI density should be even
  across the map (Fortnite map update). https://gamesbeat.com/making-a-pubg-map/2 ·
  https://www.fortnite.com/news/dev-deep-dive-map-update
- Big maps give early autonomy over approach. https://gamedesignskills.com/game-design/battle-royale/
→ 1 km island for 32 players with dense POIs and a faster zone (13 min).

## Squad communication
- Apex's contextual ping lets squads coordinate without voice; Respawn tested with muted mics.
  https://gamedeveloper.com/design/respawn-played-with-muted-mics-to-get-i-apex-legends-i-smart-comms-system-just-right
  · https://www.pcgamer.com/apex-legends-ping-system-is-a-tiny-miracle-for-fps-teamwork-and-communication
→ Ping system in M2.

## Browser open-world rendering
- Instancing helps a lot; keep instance groups per LOD instead of THREE.LOD; impostors last.
  https://discourse.threejs.org/t/lod-instancing/20524 ·
  https://discourse.threejs.org/t/when-is-it-actually-beneficial-to-use-lod-in-three-js-for-performance/87697
- Avoid logarithmic depth buffers in big scenes; raise camera.near instead.
  https://discourse.threejs.org/t/beware-of-logarithmic-depth-buffer-it-can-degrade-scene-performance/88495
→ Merged chunk geometry, instanced trees, fog, near plane ≥ 0.1.
