// "Whiteout Station" — snowbound mountain research base (110 x 110 m).
// Indoor + outdoor + elevated positions:
//
//                       N (-z)   RESEARCH LAB (2 floors + roof, radar dome)
//   STORAGE BUNKER (roof)  |   COURTYARD + ENERGY PYLON   |   GARAGE (roof via pad)
//   WATCHTOWER (6 m)       |   rocks, crates, fences      |   HELIPAD
//                       S (+z)   COMMS HUT + MAST
//
// Surrounded by cliffs; the client draws procedural mountains, snow caps and snowfall.

import {
  B, C, COLORS, adSlot, barrel, beginMap, building, container, decor, door, endMap, ground, jumpPad, pickup, rock,
  stairs, wallX, win, type MapDef, type Zone,
} from '../mapkit.ts';

export function buildWhiteout(): MapDef {
  beginMap();
  const S = 55;

  // ---------------------------------------------------------------- ground + cliffs
  ground(-S, -S, S, S, 'snow');
  // Perimeter: high snow banks that blend into the mountains
  const BANK = 0xe4eaf2;
  B(-S - 1, 0, -S - 1, S + 1, 9, -S, 'snowpile', BANK);
  B(-S - 1, 0, S, S + 1, 9, S + 1, 'snowpile', BANK);
  B(-S - 1, 0, -S, -S, 9, S, 'snowpile', BANK);
  B(S, 0, -S, S + 1, 9, S, 'snowpile', BANK);

  // ---------------------------------------------------------------- research lab (north)
  building({
    x0: -16, z0: -42, x1: 16, z1: -24, floors: 2, kind: 'concrete', tint: 0xd9dde3,
    open: (f, side) => {
      switch (side) {
        case 's': return f === 0
          ? [win(-13), door(-9, 2.4), win(-4.5), door(0, 4, 3.2), win(4.5), door(9, 2.4), win(13)]
          : [-12, -6, 0, 6, 12].map((c) => win(c));
        case 'n': return [-10, 0, 8].map((c) => win(c));
        case 'w': return f === 0 ? [door(-33, 2.4), win(-38), win(-28)] : [win(-38), win(-33), win(-28)];
        case 'e': return f === 0 ? [door(-28, 2.2)] : [win(-28)];
      }
    },
    holes: (k) => (k === 1 ? [[13.8, -40, 15.6, -35.8]] : [[12, -40, 13.8, -35.8]]),
  });
  stairs(13.8, -40, '+z', 1.8, 0, 7);
  stairs(12, -35.8, '-z', 1.8, 3.5, 7);
  for (const f of [0, 1]) wallX(-15.6, 8, -33, 0.3, f * 3.5, 3.2, 'plaster', [door(-8, 2), door(2, 2)], 0xe8ebf0);
  C(-12, 0, -38, 2.6, 1, 1.2, 'metal'); // lab benches
  C(-2, 0, -38, 2.6, 1, 1.2, 'metal');
  C(-6, 3.5, -28, 3, 1, 1.2, 'metal');
  // Roof: radar dome + masts
  C(-6, 7, -33, 7, 0.6, 7, 'concrete', 0xc4c9d1);
  decor({ type: 'dome', pos: [-6, 7.6, -33], size: 4.2, color: 0xeef2f6 });
  C(-6, 7.6, -33, 5.6, 3.6, 5.6, 'clip');
  decor({ type: 'mast', pos: [8, 7, -38], size: 0.5, h: 9 });
  C(8, 7, -38, 0.6, 9, 0.6, 'clip');
  decor({ type: 'mast', pos: [13, 7, -31], size: 0.4, h: 6 });
  C(13, 7, -31, 0.5, 6, 0.5, 'clip');
  decor({ type: 'dish', pos: [3, 7, -39], size: 1.4, h: 1.6 });
  C(3, 7, -39, 1.6, 1.6, 1.6, 'clip');

  // ---------------------------------------------------------------- courtyard + energy pylon
  C(0, 0, -14, 2.6, 1.2, 2.6, 'concrete', 0x9aa3b0);
  C(0, 1.2, -14, 1.2, 2.2, 1.2, 'metal');
  decor({ type: 'beam', pos: [0, 3.4, -14], size: 0.35, h: 60, color: 0x4fd8ff });
  C(-7, 0, -10, 2, 1.2, 2, 'wood'); C(-7, 1.2, -10, 1.3, 1.2, 1.3, 'wood');
  C(8, 0, -8, 2.4, 1.2, 1.4, 'wood'); C(10.4, 0, -8, 1.4, 1.2, 1.4, 'wood');
  C(-12, 0, -2, 4, 1, 1, 'concrete', 0xb9b2a0); // sandbag-style walls
  C(12, 0, 2, 1, 1, 4, 'concrete', 0xb9b2a0);
  C(0, 0, 4, 6, 1, 1, 'concrete', 0xb9b2a0);
  container(-24, 0, 2, false, COLORS.blue);
  container(24, 0, 4, false, COLORS.red);
  for (const [x0, x1] of [[-20, -8], [8, 20]]) {
    B(x0, 0, 11.97, x1, 1.6, 12.03, 'grate'); // chain-link fence
    for (let x = x0; x <= x1 + 0.01; x += 3) C(x, 0, 12, 0.12, 1.75, 0.12, 'railing'); // posts
  }
  // Lab facade detail: sign, vents, pipes, floodlights, roof railings
  C(0, 4.3, -23.7, 10, 0.9, 0.12, 'trim');
  for (const x of [-12, -2, 10]) C(x, 7, -40, 2, 1.1, 1.4, 'metal');
  C(-15, 7, -26, 1.2, 0.8, 1.2, 'metal');
  B(-16.3, 0.6, -40, -16.05, 0.85, -25, 'railing'); B(-16.3, 2.6, -40, -16.05, 2.85, -25, 'railing'); // pipes
  B(16.05, 1.2, -40, 16.3, 1.45, -30, 'railing');
  for (const [x, z] of [[-18, -18], [18, -18], [-18, 8], [18, 8]] as const) { C(x, 0, z, 0.25, 6, 0.25, 'railing'); C(x, 6, z, 0.9, 0.25, 0.5, 'trim'); }
  for (const x of [-30, 30]) { C(x, 0, -48, 1.4, 1.2, 1.4, 'wood'); C(x + 1.6, 0, -48, 1.4, 1.2, 1.4, 'wood'); }
  container(-40, 0, 6, true, COLORS.green);
  container(40, 0, -30, true, COLORS.yellow);
  C(-30, 0, -2, 3, 0.5, 2.5, 'snowpile'); C(30, 0, 14, 4, 0.5, 3, 'snowpile'); C(-4, 0, 16, 3, 0.45, 2, 'snowpile');

  // ---------------------------------------------------------------- storage bunker (west) — roof via outside stairs
  building({
    x0: -48, z0: -26, x1: -30, z1: -10, floors: 1, kind: 'concrete', tint: 0xc8ccd2,
    open: (_f, side) => (side === 'e' ? [door(-18, 2.4)] : side === 's' ? [win(-44), door(-39, 2.4), win(-34)] : side === 'n' ? [win(-39)] : [win(-18)]),
    holes: () => [],
    parapet: { s: [door(-45.5, 2, 1)] },
  });
  stairs(-46.4, -5.8, '-z', 1.8, 0, 7);
  C(-42, 0, -21, 2, 1.2, 2, 'wood'); C(-36, 0, -14, 3, 1.4, 1.2, 'metal');

  // ---------------------------------------------------------------- garage (east) — roof via jump pad
  building({
    x0: 30, z0: -22, x1: 48, z1: -6, floors: 1, kind: 'metal', tint: 0x9aa4b4,
    open: (_f, side) => (side === 's' ? [door(36, 4, 3), win(44)] : side === 'w' ? [door(-14, 2.4)] : side === 'n' ? [win(39)] : [win(-14)]),
    holes: () => [],
  });
  C(40, 0, -15, 2.4, 1.8, 5, 'paint', 0x3b4a3b); // snowcat
  C(40, 1.8, -16, 2.2, 1.0, 2.4, 'paint', COLORS.glass);
  jumpPad(24, 0, -14, [38, 3.5, -12], 2.5);

  // ---------------------------------------------------------------- watchtower (south-west)
  for (const [x, z] of [[-37.9, 20.1], [-34.1, 20.1], [-37.9, 23.9], [-34.1, 23.9]] as const) C(x, 0, z, 0.3, 5.7, 0.3, 'metal');
  B(-38.2, 5.7, 19.8, -33.8, 6.0, 24.2, 'grate');
  B(-38.2, 6, 19.8, -33.8, 7, 19.9, 'railing');
  B(-38.2, 6, 19.8, -38.1, 7, 24.2, 'railing');
  B(-33.9, 6, 19.8, -33.8, 7, 24.2, 'railing');
  B(-38.2, 6, 24.1, -36.9, 7, 24.2, 'railing');
  B(-35.1, 6, 24.1, -33.8, 7, 24.2, 'railing');
  B(-38.6, 8.6, 19.4, -33.4, 8.8, 24.6, 'metal'); // roof
  for (const [x, z] of [[-38.1, 19.9], [-33.9, 19.9], [-38.1, 24.1], [-33.9, 24.1]] as const) C(x, 7, z, 0.15, 1.6, 0.15, 'metal');
  stairs(-36.9, 31.4, '-z', 1.8, 0, 12, 0.5, 0.6, 'grate');
  decor({ type: 'searchlight', pos: [-34.4, 6, 20.4], size: 0.4 });

  // ---------------------------------------------------------------- helipad (south-east)
  B(24, 0, 22, 36, 0.25, 34, 'concrete', 0x5a606a);
  C(28.6, 0.25, 28, 0.6, 0.03, 5, 'trim'); C(31.4, 0.25, 28, 0.6, 0.03, 5, 'trim'); C(30, 0.25, 28, 2.2, 0.03, 0.6, 'trim');
  C(22, 0, 24, 1.4, 1.4, 1.4, 'wood'); C(22, 0, 25.6, 1.4, 1.4, 1.4, 'wood'); C(22, 1.4, 24.8, 1.3, 1.2, 1.3, 'wood');
  container(40, 0, 30, false, COLORS.orange);

  // ---------------------------------------------------------------- comms hut (south) + big mast
  building({
    x0: -14, z0: 32, x1: -2, z1: 42, floors: 1, kind: 'concrete', tint: 0xb7bec8,
    open: (_f, side) => (side === 'n' ? [door(-8, 2.2), win(-12)] : side === 'e' ? [win(37)] : side === 'w' ? [door(37, 2.2)] : [win(-8)]),
    holes: () => [],
  });
  decor({ type: 'mast', pos: [2, 0, 44], size: 0.8, h: 22 });
  C(2, 0, 44, 1, 22, 1, 'clip');
  decor({ type: 'dish', pos: [-6, 3.5, 40], size: 1.2, h: 1.4 });

  // ---------------------------------------------------------------- rocks + drifts
  rock(16, 8, 4, 2.2, 3.5, 1); rock(-20, -4, 3.5, 2, 3, 2); rock(46, 10, 5, 3, 4, 3); rock(-46, 40, 6, 4, 5, 4);
  rock(18, 44, 5, 2.6, 4, 5); rock(-26, 44, 4, 2, 4, 6); rock(46, 40, 5, 3, 5, 7); rock(0, 22, 3, 1.6, 3, 8);
  rock(-52, -48, 6, 5, 6, 9); rock(52, -48, 6, 5, 6, 10); rock(-20, -48, 4, 2.4, 3, 11);

  // ---------------------------------------------------------------- interactive
  pickup('health', -4, 0, -28); pickup('health', 40, 0, -10); pickup('health', -39, 0, -18); pickup('health', -8, 0, 36);
  pickup('ammo', 6, 0, -4); pickup('ammo', -24, 0, 12); pickup('ammo', 30, 0.25, 24);
  pickup('overcharge', 4, 7, -30);
  pickup('speed', -36, 6, 22);
  barrel(-10, 0, -8); barrel(14, 0, -12); barrel(-26, 0, -30); barrel(34, 0, -26); barrel(-14, 0, 20); barrel(20, 0, 16); barrel(26, 0, 36);

  // ---------------------------------------------------------------- sponsor slots
  adSlot('wo-lab-roof', 'billboard', 9, 8.2, -27, '+z', 8, 4.5, 'posts', 7.0);
  adSlot('wo-wall-north', 'banner', 0, 3, -S, '+z', 16, 4, 'wall');
  adSlot('wo-wall-south', 'banner', 0, 3, S, '-z', 16, 4, 'wall');
  adSlot('wo-wall-west', 'banner', -S, 3, 0, '+x', 16, 4, 'wall');
  adSlot('wo-wall-east', 'banner', S, 3, 0, '-x', 16, 4, 'wall');
  adSlot('wo-garage-side', 'banner', 30, 1.2, -9.5, '-x', 6, 1.5, 'wall');

  const zones: Zone[] = [
    { name: 'RESEARCH LAB', x0: -16, z0: -42, x1: 16, z1: -24 },
    { name: 'STORAGE', x0: -48, z0: -26, x1: -30, z1: -10 },
    { name: 'GARAGE', x0: 30, z0: -22, x1: 48, z1: -6 },
    { name: 'WATCHTOWER', x0: -40, z0: 18, x1: -32, z1: 32 },
    { name: 'HELIPAD', x0: 24, z0: 22, x1: 36, z1: 34 },
    { name: 'COMMS', x0: -14, z0: 32, x1: -2, z1: 42 },
    { name: 'COURTYARD', x0: -16, z0: -22, x1: 16, z1: 14 },
    { name: 'SNOWFIELD', x0: -S, z0: -S, x1: S, z1: S },
  ];
  const spawns: [number, number][] = [
    [-6, -48], [6, -48], [-24, -46], [24, -46], [-46, -40], [46, -40],
    [-24, 50], [6, 48], [-6, 48], [26, 50], [46, 50], [-46, 50],
    [-50, 0], [50, 0], [-20, 30], [14, 30],
  ];
  return endMap({
    id: 'whiteout', name: 'WHITEOUT STATION', half: S, spawns, zones,
    hardpoints: [
      { name: 'COURTYARD', x: 0, y: 0, z: -6, r: 6 },
      { name: 'LAB', x: -4, y: 0, z: -28, r: 5 },
      { name: 'HELIPAD', x: 30, y: 0.25, z: 31.5, r: 5 },
      { name: 'STORAGE ROOF', x: -39, y: 3.5, z: -18, r: 5 },
    ],
    skyline: { inner: S + 40, outer: S + 260 },
    theme: { snow: true, backdrop: 'mountains' },
  });
}
