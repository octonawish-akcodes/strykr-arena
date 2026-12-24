// "Downtown" — 140 x 140 m city: plaza, office block, residential, warehouse, construction site.
//            N (-z)
//   RESIDENTIAL  |  OFFICE BLOCK
//   ----------- PLAZA -----------
//   CONSTRUCTION |  WAREHOUSE
//            S (+z)

import {
  B, C, COLORS, STORY, adSlot, barrel, beginMap, building, bus, car, container, door, endMap, ground, jumpPad,
  link, pickup, slab, stairs, tree, wallX, wallZ, win, type MapDef, type Opening, type Zone,
} from '../mapkit.ts';

export function buildDowntown(): MapDef {
beginMap();
// ================================================================== GROUND + BOUNDS

const S = 70;
ground(-18, -18, 18, 18, 'tiles'); // plaza
ground(-6, -S, 6, -18, 'road');
ground(-6, 18, 6, S, 'road');
ground(-S, -6, -18, 6, 'road');
ground(18, -6, S, 6, 'road');
ground(6, -S, S, -18, 'pavement'); ground(18, -18, S, -6, 'pavement'); // NE office
ground(-S, -S, -6, -18, 'grass'); ground(-S, -18, -18, -6, 'grass'); // NW residential
ground(6, 18, S, S, 'pavement'); ground(18, 6, S, 18, 'pavement'); // SE warehouse
ground(-S, 18, -6, S, 'dirt'); ground(-S, 6, -18, 18, 'dirt'); // SW construction

const PERIM = 0x8d939e;
B(-S - 1, 0, -S - 1, S + 1, 12, -S, 'concrete', PERIM);
B(-S - 1, 0, S, S + 1, 12, S + 1, 'concrete', PERIM);
B(-S - 1, 0, -S, -S, 12, S, 'concrete', PERIM);
B(S, 0, -S, S + 1, 12, S, 'concrete', PERIM);

// ================================================================== CENTRAL PLAZA

C(0, 0, 0, 8, 0.8, 8, 'concrete'); // fountain basin
B(-3.4, 0.8, -3.4, 3.4, 0.85, 3.4, 'water');
C(0, 0.8, 0, 2, 3.7, 2, 'concrete'); // column
C(0, 4.5, 0, 1.2, 1.2, 1.2, 'trim'); // glowing cube
for (const [x, z] of [[12, 12], [-12, 12], [12, -12], [-12, -12]] as const) {
  C(x, 0, z, 3, 0.9, 3, 'brick');
  tree(x, z, 0.9);
  C(x > 0 ? 16 : -16, 0, z > 0 ? 16 : -16, 0.3, 5, 0.3, 'railing'); // lamp post
  C(x > 0 ? 16 : -16, 5, z > 0 ? 16 : -16, 0.8, 0.3, 0.8, 'trim');
}
C(9, 0, 0, 0.6, 0.9, 5, 'concrete'); C(-9, 0, 0, 0.6, 0.9, 5, 'concrete'); // benches
C(0, 0, 9, 5, 0.9, 0.6, 'concrete'); C(0, 0, -9, 5, 0.9, 0.6, 'concrete');
C(13, 0, -3, 3, 2.6, 4, 'plaster', 0xf0c040); // kiosk
C(13, 2.6, -3, 4, 0.3, 5, 'paint', COLORS.red);
C(-13, 0, 4, 2, 1.2, 2, 'wood'); C(-13, 1.2, 4, 1.2, 1.2, 1.2, 'wood'); // market crates

// Street barriers + traffic
C(0, 0, -21, 4, 1, 0.6, 'concrete'); C(0, 0, 21, 4, 1, 0.6, 'concrete');
C(21, 0, 0, 0.6, 1, 4, 'concrete'); C(-21, 0, 0, 0.6, 1, 4, 'concrete');
car(-3, -30, false, COLORS.red); car(3, -44, false, COLORS.blue); bus(-2.5, -58, false, COLORS.yellow);
car(3, 30, false, COLORS.white); car(-3, 46, false, COLORS.black); car(2.5, 60, false, COLORS.green);
car(-30, 3, true, COLORS.blue); car(-46, -3, true, COLORS.white); bus(-60, 2.5, true, COLORS.teal);
car(30, -3, true, COLORS.black); bus(46, 2.5, true, COLORS.red); car(62, -3, true, COLORS.yellow);

// ================================================================== OFFICE BLOCK (NE)

// Main office tower: 3 floors + roof (10.5 m) — the tallest sniper spot.
building({
  x0: 24, z0: -52, x1: 48, z1: -30, floors: 3, kind: 'concrete', tint: 0xcfd6e2,
  open: (f, side) => {
    switch (side) {
      case 's': return f === 0
        ? [door(30, 2.4), door(42, 2.4), win(26), win(34.5), win(38), win(46)]
        : [26, 30, 34, 38, 42, 46].map((c) => win(c));
      case 'n': return [27, 33, 39].map((c) => win(c));
      case 'w': return f === 0 ? [door(-36, 2.4), win(-47), win(-44)] : [-47, -44, -37, -33].map((c) => win(c));
      case 'e': return f === 2 ? [door(-36.75, 2.2), win(-44)] : [win(-44), win(-36)];
    }
  },
  holes: (k) => (k === 2 ? [[41, -49.8, 45.2, -48.0]] : [[41, -51.6, 45.2, -49.8]]),
});
stairs(41, -51.6, '+x', 1.8, 0, 7);
stairs(45.2, -49.8, '-x', 1.8, STORY, 7);
stairs(41, -51.6, '+x', 1.8, STORY * 2, 7);
for (let f = 0; f < 3; f++) wallX(24.4, 38, -41, 0.3, f * STORY, STORY - 0.3, 'plaster', [door(28, 2), door(34, 2)], 0xeef0f4);
C(30, 10.5, -44, 2.4, 1.4, 1.8, 'metal'); // rooftop AC units
C(36, 10.5, -36, 1.8, 1.2, 1.8, 'metal');
C(26, 10.5, -50.5, 0.25, 3, 0.25, 'railing');
C(26, 13.5, -50.5, 0.5, 0.5, 0.5, 'trim');

// Brick annex (2 floors), linked to the tower's 3rd floor by a skybridge.
building({
  x0: 54, z0: -44, x1: 66, z1: -28, floors: 2, kind: 'brick',
  open: (f, side) => {
    switch (side) {
      case 's': return f === 0 ? [door(58, 2.4), win(62)] : [win(58), win(62)];
      case 'n': return [win(57), win(61)];
      case 'w': return f === 0 ? [door(-32, 2.4), win(-39)] : [win(-39), win(-32)];
      case 'e': return [win(-32)];
    }
  },
  holes: (k) => (k === 1 ? [[63.8, -42, 65.6, -37.8]] : [[62, -42, 63.8, -37.8]]),
  parapet: { w: [door(-36.75, 2.2, 1)] },
});
stairs(63.8, -42, '+z', 1.8, 0, 7);
stairs(62, -37.8, '-z', 1.8, STORY, 7);
B(48, 6.7, -37.85, 54, 7.0, -35.65, 'grate'); // skybridge
B(48, 7.0, -38.05, 54, 8.0, -37.85, 'railing');
B(48, 7.0, -35.65, 54, 8.0, -35.45, 'railing');
C(51, 0, -36.75, 0.6, 6.7, 0.6, 'concrete');

// Parking lot + street furniture
car(30, -20, false, COLORS.blue); car(36, -20, false, COLORS.white); car(48, -21, false, COLORS.red);
C(16, 0, -40, 0.6, 1, 6, 'concrete'); C(16, 0, -54, 0.6, 1, 6, 'concrete');
C(18, 0, -26, 3, 2.6, 3, 'plaster', 0xdfe6ee); // security booth
C(60, 0, -60, 2, 1.2, 2, 'wood'); C(62.2, 0, -60, 2, 1.2, 2, 'wood'); C(61, 1.2, -60, 1.4, 1.2, 1.4, 'wood');
tree(16, -64); tree(62, -12); tree(40, -64);

// ================================================================== RESIDENTIAL (NW)

function house(x0: number, z0: number, tint: number, roofAccess: boolean) {
  const z1 = z0 + 12;
  building({
    x0, z0, x1: x0 + 12, z1, floors: 2, kind: 'plaster', tint,
    open: (f, side) => {
      switch (side) {
        case 's': return f === 0 ? [door(x0 + 4, 2), win(x0 + 9)] : [win(x0 + 3), win(x0 + 9)];
        case 'n': return [win(x0 + 9)];
        case 'w': return [win(z0 + 5.5), win(z0 + 9)];
        case 'e': return f === 0 ? [win(z0 + 3), door(z0 + 8.5, 2)] : [win(z0 + 3), win(z0 + 8.5)];
      }
    },
    holes: (k) => (k === 1
      ? [[x0 + 2.4, z0 + 0.4, x0 + 6.6, z0 + 2.2]]
      : roofAccess ? [[x0 + 2.4, z0 + 2.2, x0 + 6.6, z0 + 4.0]] : []),
  });
  stairs(x0 + 2.4, z0 + 0.4, '+x', 1.8, 0, 7, 0.5, 0.6, 'wood');
  if (roofAccess) stairs(x0 + 6.6, z0 + 2.2, '-x', 1.8, STORY, 7, 0.5, 0.6, 'wood');
  wallZ(z0 + 5, z1 - 0.4, x0 + 6.5, 0.25, 0, 3.2, 'plaster', [door(z0 + 8.5, 1.8)], 0xf4f1ea);
}

house(-60, -60, 0xe8dcc4, true);
house(-40, -60, 0xc4d8ec, false);
house(-60, -38, 0xd4e8c4, false);
house(-40, -38, 0xecc4cc, true);
house(-24, -44, 0xece2b0, true);

C(-54, 0, -43, 10, 1.1, 0.8, 'leaves'); // hedges
C(-34, 0, -43, 10, 1.1, 0.8, 'leaves');
C(-44, 0, -30, 0.8, 1.1, 8, 'leaves');
tree(-44, -66); tree(-66, -44); tree(-20, -24); tree(-66, -20); tree(-30, -16); tree(-10, -64);
C(-14, 0, -56, 3, 1.2, 3, 'paint', COLORS.red); // playground
C(-14, 1.2, -56, 1.5, 1.2, 1.5, 'paint', COLORS.blue);
C(-10, 0, -50, 0.4, 2.4, 3, 'paint', COLORS.yellow);
car(-50, -24, true, COLORS.green); car(-30, -64, true, COLORS.white);

// ================================================================== WAREHOUSE (SE)

const WT = 0.5, WH = 9, METAL = 0x8a96a8;
const hi = (c: number, y0 = 6, y1 = 7.5): Opening => ({ c, w: 3, y0, y1 });
wallX(24, 60, 24.25, WT, 0, WH, 'metal', [door(50, 3.5, 3.5), hi(30, 5.2, 6.6), hi(40, 5.2, 6.6)], METAL);
wallX(24, 60, 51.75, WT, 0, WH, 'metal', [door(34, 6, 5), hi(46), hi(54)], METAL);
wallZ(24.5, 51.5, 24.25, WT, 0, WH, 'metal', [door(38, 6, 5), hi(30), hi(46)], METAL);
wallZ(24.5, 51.5, 59.75, WT, 0, WH, 'metal', [door(44, 3, 3.5), hi(30), hi(38)], METAL);
B(24, WH, 24, 60, WH + 0.4, 52, 'roofsheet');
// Catwalk along the north wall with a staircase up
B(26, 3.7, 24.5, 58, 4.0, 26.5, 'grate');
B(26, 4.0, 26.5, 51.6, 5.0, 26.65, 'railing');
B(56.6, 4.0, 26.5, 58, 5.0, 26.65, 'railing');
stairs(51.6, 26.7, '+x', 1.8, 0, 8, 0.5, 0.6, 'grate', [56.1, 4.0, 25.5]);
link([27, 4.0, 25.5], [41.5, 4.0, 25.5]); link([41.5, 4.0, 25.5], [56.1, 4.0, 25.5]); // catwalk run
// Inside: container stacks + crates
container(32, 0, 34, true, COLORS.red);
C(36.25, 0, 34, 1.3, 1.3, 1.3, 'wood');
container(46, 0, 40, false, COLORS.blue);
container(46, 2.6, 40, false, COLORS.teal);
container(36, 0, 46, true, COLORS.orange);
C(52, 0, 34, 1.2, 1.2, 1.2, 'wood'); C(53.3, 0, 34, 1.2, 1.2, 1.2, 'wood'); C(52.6, 1.2, 34, 1.2, 1.2, 1.2, 'wood');
C(28, 0, 44, 1.2, 1.2, 1.2, 'wood'); C(28, 0, 45.3, 1.2, 1.2, 1.2, 'wood');
// Loading dock
B(30, 0, 52, 58, 1.2, 56, 'concrete');
B(28.8, 0, 52, 30, 0.6, 56, 'concrete');
// Yard
container(14, 0, 30, false, COLORS.green);
container(14, 0, 40, false, COLORS.yellow); container(14, 2.6, 40, false, COLORS.red);
container(30, 0, 63, true, COLORS.blue); container(42, 0, 64, true, COLORS.orange);
container(56, 0, 63, true, COLORS.red); container(56, 2.6, 63, true, COLORS.green);
container(64, 0, 14, false, COLORS.teal);
C(22, 0, 12, 3, 2.6, 3, 'plaster', 0xdfe6ee); // gate booth
C(20, 0, 50, 1.4, 1.4, 2.4, 'paint', COLORS.yellow); // forklift
C(20, 1.4, 50.6, 1.2, 1.0, 1.0, 'paint', COLORS.black);
C(64, 0, 40, 2, 1.2, 2, 'wood'); C(64, 0, 42.2, 2, 1.2, 2, 'wood');

// ================================================================== CONSTRUCTION SITE (SW)

// Unfinished concrete skeleton: open floors on pillars, 3 levels.
slab(-56, 28, -34, 50, 3.2, 3.5, 'concrete', [[-55.0, 31, -53.2, 35.2]]);
slab(-56, 28, -34, 50, 6.7, 7.0, 'concrete', [[-53.2, 31, -51.4, 35.2]]);
slab(-56, 28, -45, 50, 10.2, 10.5, 'concrete', [[-55.0, 31, -53.2, 35.2]]);
for (const px of [-55.5, -45, -34.5]) {
  for (const pz of [28.5, 39, 49.5]) C(px, 0, pz, 0.8, px <= -45 ? 10.2 : 6.7, 0.8, 'concrete', 0xb8b4aa);
}
stairs(-55.0, 31, '+z', 1.8, 0, 7);
stairs(-53.2, 35.2, '-z', 1.8, STORY, 7);
stairs(-55.0, 31, '+z', 1.8, STORY * 2, 7);
C(-40, 3.5, 34, 3, 1.0, 0.5, 'concrete'); // cover blocks on the slabs
C(-48, 3.5, 44, 0.5, 1.0, 3, 'concrete');
wallX(-45, -38, 42, 0.3, 3.5, 3.2, 'brick', [win(-41.5)]);
C(-38, 7.0, 46, 3, 1, 0.5, 'concrete');
C(-50, 10.5, 42, 3, 1, 0.5, 'concrete');
// Container stack with scaffold stairs to the top (5.2 m)
container(-26, 0, 22, true, COLORS.blue);
container(-26, 2.6, 22, true, COLORS.red);
stairs(-35, 20.75, '+x', 1.8, 0, 10, 0.52, 0.6, 'grate');
container(-26, 0, 12, true, COLORS.orange);
container(-14, 0, 30, false, COLORS.green);
container(-14, 0, 40, false, COLORS.yellow);
container(-22, 0, 48, true, COLORS.teal);
container(-12, 0, 58, false, COLORS.red);
// Sand piles, pipes, crane, port-a-loos
C(-24, 0, 62, 6, 0.8, 5, 'dirt'); C(-24, 0.8, 62, 3.5, 0.8, 3, 'dirt');
C(-62, 0, 16, 3, 1, 1, 'concrete'); C(-62, 0, 17.2, 3, 1, 1, 'concrete'); C(-62, 1, 16.6, 3, 1, 1, 'concrete');
C(-30, 0, 64, 2, 22, 2, 'paint', COLORS.yellow);
B(-50, 22, 63.4, -26, 23, 64.6, 'paint', COLORS.yellow);
C(-23.5, 21, 64, 3, 2, 2, 'concrete');
C(-64, 0, 64, 1.4, 2.4, 1.4, 'paint', COLORS.blue); C(-62.4, 0, 64, 1.4, 2.4, 1.4, 'paint', COLORS.blue);
C(-64, 0, 34, 2, 1.2, 2, 'wood'); C(-64, 0, 44, 2, 1.2, 2, 'wood'); C(-64, 1.2, 44, 1.4, 1.2, 1.4, 'wood');

adSlot('office-roof', 'billboard', 34, 11.6, -48, '+z', 16, 9, 'posts', 10.5);
adSlot('warehouse-roof', 'billboard', 26, 10.6, 38, '-x', 18, 10.125, 'posts', 9.4);
// Perimeter wall banners (one per side, facing in)
adSlot('wall-north', 'banner', 0, 4, -S, '+z', 16, 4, 'wall');
adSlot('wall-south', 'banner', 0, 4, S, '-z', 16, 4, 'wall');
adSlot('wall-west', 'banner', -S, 4, 0, '+x', 16, 4, 'wall');
adSlot('wall-east', 'banner', S, 4, 0, '-x', 16, 4, 'wall');
// Street billboards on legs, facing the plaza
adSlot('street-north', 'billboard', 10, 3, -24, '+z', 9, 5.0625);
adSlot('street-south', 'billboard', -10, 3, 24, '-z', 9, 5.0625);
adSlot('street-west', 'billboard', -24, 3, -10.5, '+x', 9, 5.0625);
adSlot('street-east', 'billboard', 24, 3, 10.5, '-x', 9, 5.0625);
// Plaza screen on the kiosk roof, warehouse interior banner, construction hoarding
adSlot('plaza-kiosk', 'billboard', 11.5, 3.05, -3, '-x', 4.8, 2.7, 'wall');
adSlot('warehouse-inside', 'banner', 45, 6.8, 24.5, '+z', 8, 2, 'wall');
adSlot('construction-hoarding', 'banner', -40, 0.6, 8, '-z', 16, 4, 'posts');
// Bus-side ads
adSlot('bus-north', 'banner', -1.18, 0.3, -58, '+x', 4.8, 1.2, 'flush');
adSlot('bus-west', 'banner', -60, 0.3, 1.18, '-z', 4.8, 1.2, 'flush');
adSlot('bus-east', 'banner', 46, 0.3, 1.18, '-z', 4.8, 1.2, 'flush');

jumpPad(33, 0, -15, [33, 10.5, -38]); // street -> office tower roof
jumpPad(64, 0, -20, [60, 7.0, -36]); // street -> annex roof
jumpPad(-17, 0, -26, [-18, 7.0, -38], 3.5); // garden -> yellow house roof
jumpPad(-50, 0, 58, [-50, 10.5, 44]); // construction yard -> skeleton top
jumpPad(14, 0, 51, [14, 5.2, 41], 2.5); // warehouse yard -> container stack
jumpPad(-9, 0, -9, [9, 0, 9], 6.5); // plaza corner hop across the fountain
pickup('health', 6, 0, -14); pickup('health', 36, 3.5, -34); pickup('health', -52, 3.5, -54);
pickup('health', 50, 0, 40); pickup('health', -40, 3.5, 40); pickup('health', 58, 0, -36);
pickup('ammo', -6, 0, 14); pickup('ammo', 40, 4.0, 25.5); pickup('ammo', -48, 7.0, 36);
pickup('ammo', 30, 0, -44); pickup('ammo', -36, 0, -46);
pickup('overcharge', 40, 10.5, -42); pickup('overcharge', -50, 10.5, 47);
pickup('speed', 2.6, 0.85, 2.6); pickup('speed', -30, 0, 40);
barrel(-4.5, 0, -30); barrel(4.5, 0, 34); barrel(-34, 0, 4.5); barrel(34, 0, -4.5); // streets
barrel(36, 0, 31.5); barrel(48.5, 0, 36); barrel(44, 0, 48.5); // warehouse interior
barrel(18, 0, 30); barrel(26, 0, 60); barrel(-20, 0, 26); barrel(-30, 0, 48); barrel(-44, 0, 20); // yards
barrel(44, 10.5, -33); barrel(-38, 0, -46); barrel(-9, 0, -40); // rooftop + residential

const ZONES: Zone[] = [
  { name: 'CENTRAL PLAZA', x0: -18, z0: -18, x1: 18, z1: 18 },
  { name: 'OFFICE BLOCK', x0: 6, z0: -S, x1: S, z1: -6 },
  { name: 'RESIDENTIAL', x0: -S, z0: -S, x1: -6, z1: -6 },
  { name: 'WAREHOUSE', x0: 6, z0: 6, x1: S, z1: S },
  { name: 'CONSTRUCTION SITE', x0: -S, z0: 6, x1: -6, z1: S },
];

const SPAWNS: [number, number][] = [
  // plaza + streets
  [14, 7], [-14, -7], [7, 14], [-7, -14], [0, -36], [0, 38], [-38, 0], [38, 0],
  // office block
  [30, -36], [44, -34], [14, -20], [58, -20], [20, -60], [54, -60], [60, -36],
  // residential
  [-51, -51], [-31, -29], [-54, -46], [-12, -26], [-64, -12], [-24, -64],
  // warehouse
  [42, 30], [54, 46], [12, 22], [64, 24], [22, 62], [66, 50],
  // construction
  [-30, 16], [-62, 22], [-62, 56], [-42, 62], [-50, 44], [-12, 48],
];

return endMap({
  id: 'downtown', name: 'DOWNTOWN', half: S, spawns: SPAWNS, zones: ZONES,
  hardpoints: [
    { name: 'PLAZA', x: 0, y: 0, z: 6.5, r: 6 },
    { name: 'OFFICE LOBBY', x: 36, y: 0, z: -36, r: 6 },
    { name: 'WAREHOUSE', x: 42, y: 0, z: 40, r: 7 },
    { name: 'SKELETON', x: -45, y: 3.5, z: 40, r: 6 },
    { name: 'GARDENS', x: -44, y: 0, z: -43, r: 6 },
  ],
  skyline: { inner: S + 70, outer: S + 160 },
});
}
