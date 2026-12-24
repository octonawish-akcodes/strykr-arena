// "Docks" — 100 x 100 m harbour built on classic three-lane principles.
//
//                 N (-z)   HARBOR OFFICE (north base)
//   CONTAINER YARD  |   GANTRY + BRIDGE   |   PIER HALL
//   (close quarters)|   (mid, vertical)   |   (indoor, mid range)
//   ~~~~~~~~~~~~~~~~ CANAL (tunnels under bridge + hall) ~~~~~~~~~~~~~~~~
//                 S (+z)   CUSTOMS HOUSE (south base)
//
// The layout is mirrored north/south (point-symmetric) so neither team has an edge.

import {
  B, C, COLORS, adSlot, barrel, beginMap, building, car, container, door, endMap, ground, jumpPad, pickup,
  stairs, wallX, wallZ, win, type MapDef, type Opening, type Zone,
} from '../mapkit.ts';

export function buildDocks(): MapDef {
  beginMap();
  const S = 50;
  const CANAL_Y = -2.3; // water surface you walk on
  const METAL = 0x7d8aa0;

  // ---------------------------------------------------------------- ground, canal, bounds
  ground(-S, -S, S, -5, 'pavement'); // north quay
  ground(-S, 5, S, S, 'pavement'); // south quay
  B(-S, -3.5, -5, S, -2.5, 5, 'concrete'); // canal bed
  B(-S, -2.5, -5, S, CANAL_Y, 5, 'water');
  B(-S, -3.5, -5.5, S, -0.02, -5, 'concrete', 0x9a9fa8); // canal walls
  B(-S, -3.5, 5, S, -0.02, 5.5, 'concrete', 0x9a9fa8);
  const PERIM = 0x7f8794;
  B(-S - 1, -3.5, -S - 1, S + 1, 10, -S, 'concrete', PERIM);
  B(-S - 1, -3.5, S, S + 1, 10, S + 1, 'concrete', PERIM);
  B(-S - 1, -3.5, -S, -S, 10, S, 'concrete', PERIM);
  B(S, -3.5, -S, S + 1, 10, S, 'concrete', PERIM);

  // Ways out of the canal (5 steps up to the quay)
  stairs(-24, -2, '-z', 1.8, CANAL_Y, 5, 0.46, 0.6);
  stairs(16, 2, '+z', 1.8, CANAL_Y, 5, 0.46, 0.6);
  stairs(-14, 2, '+z', 1.8, CANAL_Y, 5, 0.46, 0.6);
  stairs(12.2, -2, '-z', 1.8, CANAL_Y, 5, 0.46, 0.6);
  stairs(-46, 2, '+z', 1.8, CANAL_Y, 5, 0.46, 0.6);
  stairs(44.2, -2, '-z', 1.8, CANAL_Y, 5, 0.46, 0.6);

  // ---------------------------------------------------------------- mid lane: bridge + gantry
  B(-6, -0.3, -5, 6, 0, 5, 'concrete'); // road bridge (canal passes underneath)
  B(-6, 0, -5, -5.6, 1.0, 5, 'concrete');
  B(5.6, 0, -5, 6, 1.0, 5, 'concrete');
  C(0, 0, -1.6, 3, 1, 0.6, 'concrete'); // cover on the bridge
  C(0, 0, 1.6, 3, 1, 0.6, 'concrete');
  // Gantry deck 6 m up, stairs from each side (rotationally symmetric)
  B(-1, 5.7, -8, 8, 6.0, 8, 'grate');
  for (const [x, z] of [[-0.5, -7.5], [7.5, -7.5], [-0.5, 7.5], [7.5, 7.5]] as const) C(x, 0, z, 0.6, 5.7, 0.6, 'paint', COLORS.yellow);
  stairs(6.2, -15.2, '+z', 1.8, 0, 12, 0.5, 0.6, 'grate');
  stairs(-1, 15.2, '-z', 1.8, 0, 12, 0.5, 0.6, 'grate');
  B(-1, 6, -8, -0.9, 7, 8, 'railing');
  B(7.9, 6, -8, 8, 7, 8, 'railing');
  B(-1, 6, -8, 6.2, 7, -7.9, 'railing');
  B(0.8, 6, 7.9, 8, 7, 8, 'railing');
  C(3.5, 6, -3, 2.4, 1.0, 0.5, 'metal'); // cover crates on the deck
  C(3.5, 6, 3, 2.4, 1.0, 0.5, 'metal');
  // Dock crane landmark (decor high above play)
  C(12, 0, -10, 2, 24, 2, 'paint', COLORS.yellow);
  B(-24, 24, -10.6, 14, 25, -9.4, 'paint', COLORS.yellow);
  C(15, 22.5, -10, 3, 3, 2.5, 'concrete');

  // Mid cover north + south (mirrored)
  for (const s of [-1, 1]) {
    C(-4 * s, 0, 22 * s, 4, 1.2, 1.2, 'concrete');
    C(5 * s, 0, 26 * s, 1.2, 1.2, 4, 'concrete');
    container(-10 * s, 0, 30 * s, false, COLORS.teal);
    C(10 * s, 0, 18 * s, 2, 1.2, 2, 'wood');
    C(10 * s, 1.2, 18 * s, 1.3, 1.2, 1.3, 'wood');
    car(14 * s, 34 * s, false, s < 0 ? COLORS.red : COLORS.blue);
    for (const x of [-20, -10, 10, 20]) C(x, 0, 6.2 * s, 0.5, 0.6, 0.5, 'railing'); // bollards
  }

  // ---------------------------------------------------------------- west lane: container yard
  for (const s of [-1, 1]) {
    container(-42, 0, 20 * s, false, s < 0 ? COLORS.red : COLORS.blue);
    container(-34, 0, 24 * s, true, s < 0 ? COLORS.blue : COLORS.red);
    C(-30.3, 0, 24 * s, 1.3, 1.3, 1.3, 'wood');
    container(-26, 0, 16 * s, false, COLORS.green);
    container(-38, 0, 12 * s, true, COLORS.orange);
    container(-38, 2.6, 12 * s, true, COLORS.teal);
    container(-22, 0, 30 * s, true, COLORS.yellow);
    container(-46, 0, 36 * s, false, COLORS.green);
  }
  // Footbridge over the canal
  B(-34, -0.3, -5, -31, 0, 5, 'grate');
  B(-34, 0, -5, -33.9, 1, 5, 'railing');
  B(-31.1, 0, -5, -31, 1, 5, 'railing');

  // ---------------------------------------------------------------- east lane: Pier Hall (spans the canal)
  const hiWin = (c: number): Opening => ({ c, w: 3, y0: 4.2, y1: 5.6 });
  wallX(20, 44, -15.75, 0.5, 0, 7, 'metal', [door(26, 3, 3), door(38, 3, 3), hiWin(32)], METAL);
  wallX(20, 44, 15.75, 0.5, 0, 7, 'metal', [door(26, 3, 3), door(38, 3, 3), hiWin(32)], METAL);
  wallZ(-15.5, 15.5, 20.25, 0.5, 0, 7, 'metal', [door(-10, 3, 3), door(10, 3, 3), win(0, 3, 1.1, 2.6)], METAL);
  wallZ(-15.5, 15.5, 43.75, 0.5, 0, 7, 'metal', [door(-10, 2.4, 2.8), door(10, 2.4, 2.8)], METAL);
  B(20.5, -0.3, -5, 43.5, 0, 5, 'concrete'); // hall floor over the canal (tunnel below)
  B(20, 7, -16, 44, 7.4, 16, 'roofsheet');
  container(28, 0, -9, true, COLORS.red);
  container(34, 0, 9, true, COLORS.blue);
  C(27, 0, 4, 1.4, 1.4, 1.4, 'wood'); C(35, 0, -4, 1.4, 1.4, 1.4, 'wood');
  // Mezzanine along the east wall
  B(39, 3.2, -15.5, 43.5, 3.5, 15.5, 'grate');
  stairs(34.8, -13, '+x', 1.8, 0, 7, 0.5, 0.6, 'grate');
  stairs(39, 11.2, '-x', 1.8, 0, 7, 0.5, 0.6, 'grate');
  B(38.9, 3.5, -11.2, 39, 4.5, 9.4, 'railing');

  // ---------------------------------------------------------------- team bases
  // North: Harbor Office (2 floors + roof). South: Customs House (mirrored).
  building({
    x0: -10, z0: -50, x1: 10, z1: -40, floors: 2, kind: 'brick',
    open: (f, side) => (side === 's' ? (f === 0 ? [door(-5, 2.4), door(5, 2.4), win(0)] : [win(-5), win(0), win(5)])
      : side === 'n' ? [win(5)] : [win(-45)]),
    holes: (k) => (k === 1 ? [[-6, -49.6, -1.8, -47.8]] : [[-6, -47.8, -1.8, -46]]),
  });
  stairs(-6, -49.6, '+x', 1.8, 0, 7);
  stairs(-1.8, -47.8, '-x', 1.8, 3.5, 7);
  building({
    x0: -10, z0: 40, x1: 10, z1: 50, floors: 2, kind: 'brick', tint: 0xc9d6e6,
    open: (f, side) => (side === 'n' ? (f === 0 ? [door(-5, 2.4), door(5, 2.4), win(0)] : [win(-5), win(0), win(5)])
      : side === 's' ? [win(-5)] : [win(45)]),
    holes: (k) => (k === 1 ? [[1.8, 47.8, 6, 49.6]] : [[1.8, 46, 6, 47.8]]),
  });
  stairs(6, 47.8, '-x', 1.8, 0, 7);
  stairs(1.8, 46, '+x', 1.8, 3.5, 7);

  // ---------------------------------------------------------------- interactive
  jumpPad(14, 0, -28, [5, 6, -3], 2.5); // north quay -> gantry
  jumpPad(-14, 0, 28, [2, 6, 3], 2.5); // south quay -> gantry
  pickup('health', -28, 0, -9); pickup('health', 28, 0, 9);
  pickup('health', -8, 0, -34); pickup('health', 8, 0, 34);
  pickup('ammo', -44, 0, -28); pickup('ammo', 44, 0, 28);
  pickup('ammo', 24, 0, -24); pickup('ammo', -24, 0, 24);
  pickup('overcharge', 3.5, 6, 0);
  pickup('speed', -3, CANAL_Y, 0);
  pickup('speed', 41, 3.5, 0);
  barrel(-30, 0, -19); barrel(30, 0, 19); barrel(-16, 0, -12); barrel(16, 0, 12);
  barrel(-6, 0, -26); barrel(6, 0, 26); barrel(24, 0, 0); barrel(-40, 0, -34); barrel(40, 0, 34);

  // ---------------------------------------------------------------- sponsor slots
  adSlot('docks-wall-north', 'banner', 0, 4, -S, '+z', 16, 4, 'wall');
  adSlot('docks-wall-south', 'banner', 0, 4, S, '-z', 16, 4, 'wall');
  adSlot('docks-wall-west', 'banner', -S, 4, 0, '+x', 16, 4, 'wall');
  adSlot('docks-wall-east', 'banner', S, 4, 0, '-x', 16, 4, 'wall');
  adSlot('docks-crane-n', 'billboard', 12, 12, -11, '-z', 8, 4.5, 'wall');
  adSlot('docks-crane-s', 'billboard', 12, 12, -9, '+z', 8, 4.5, 'wall');
  adSlot('docks-hall-roof', 'billboard', 21, 8.4, 0, '-x', 16, 9, 'posts', 7.4);
  adSlot('docks-office-roof', 'banner', 0, 8.2, -42, '+z', 10, 2.5, 'posts', 7.0);
  adSlot('docks-customs-roof', 'banner', 0, 8.2, 42, '-z', 10, 2.5, 'posts', 7.0);

  const zones: Zone[] = [
    { name: 'HARBOR OFFICE', x0: -10, z0: -50, x1: 10, z1: -40 },
    { name: 'CUSTOMS HOUSE', x0: -10, z0: 40, x1: 10, z1: 50 },
    { name: 'PIER HALL', x0: 20, z0: -16, x1: 44, z1: 16 },
    { name: 'CONTAINER YARD', x0: -S, z0: -S, x1: -16, z1: S },
    { name: 'CANAL', x0: -S, z0: -5, x1: S, z1: 5 },
    { name: 'NORTH QUAY', x0: -S, z0: -S, x1: S, z1: -5 },
    { name: 'SOUTH QUAY', x0: -S, z0: 5, x1: S, z1: S },
  ];
  const spawns: [number, number][] = [
    [-6, -36], [6, -36], [-24, -40], [24, -40], [-42, -44], [42, -44], [0, -43],
    [6, 36], [-6, 36], [24, 40], [-24, 40], [42, 44], [-42, 44], [0, 43],
    [-47, -12], [47, 12], [20, -28], [-20, 28],
  ];
  return endMap({
    id: 'docks', name: 'DOCKS', half: S, spawns, zones,
    hardpoints: [
      { name: 'BRIDGE', x: 0, y: 0, z: 0, r: 5 },
      { name: 'PIER HALL', x: 32, y: 0, z: 0, r: 6 },
      { name: 'FOOTBRIDGE', x: -32.5, y: 0, z: 0, r: 4.5 },
      { name: 'GANTRY', x: 3.5, y: 6, z: 0, r: 4 },
    ],
    skyline: { inner: S + 60, outer: S + 140 },
  });
}
