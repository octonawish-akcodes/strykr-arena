// Shared tuning values. Client and server MUST use the same numbers,
// otherwise client-side prediction drifts from the authoritative server.

export const TICK_RATE = 60; // simulation steps per second (client + server)
export const DT = 1 / TICK_RATE;
export const TICK_MS = 1000 / TICK_RATE;
export const SNAPSHOT_RATE = 30; // server -> client state updates per second
export const INTERP_DELAY_MS = 100; // how far in the past remote players are rendered
export const MAX_REWIND_MS = 300; // lag-compensation cap (anti-abuse)

// Player body
export const PLAYER_RADIUS = 0.4;
export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.2;
export const STAND_EYE = 1.6;
export const CROUCH_EYE = 1.0;
export const HEAD_SIZE = 0.5;

// Movement (Source-style accel so bhop / air-strafe works)
export const GRAVITY = 28;
export const JUMP_SPEED = 9; // ~1.45m jump height
export const WALK_SPEED = 8.5;
export const CROUCH_SPEED = 4;
export const GROUND_ACCEL = 10;
export const AIR_ACCEL = 12;
export const AIR_WISH_CAP = 0.9;
export const FRICTION = 7;
export const STOP_SPEED = 2;
export const SLIDE_FRICTION = 0.9;
export const SLIDE_BOOST = 3;
export const SLIDE_MIN_SPEED = 6.5;
export const SLIDE_TICKS = 40;
export const SLIDE_COOLDOWN_TICKS = 75;
export const STEP_HEIGHT = 0.65;
export const MAX_HSPEED = 25;

// Combat
export const MAX_HP = 100;
export const RESPAWN_MS = 3000;
export const REGEN_DELAY_MS = 5000; // out-of-combat time before health regenerates
export const REGEN_PER_SEC = 30;
export const SPAWN_PROTECT_MS = 2000; // cancelled as soon as you fire

// Match
export const MATCH_MS = 6 * 60_000;
export const SCORE_LIMIT = 30; // FFA kills to win
export const TDM_SCORE_LIMIT = 60; // team kills to win
export const MATCH_END_MS = 12_000; // end screen + map/mode vote
export const MAX_PLAYERS = 12;
export const MIN_PLAYERS_WITH_BOTS = 8;

// Interactive world
export const SPEED_BOOST_MUL = 1.3;
export const OVERCHARGE_MUL = 1.5;
export const BARREL_HP = 30;
export const BARREL_RADIUS = 6.5;
export const BARREL_DAMAGE = 95;
export const BARREL_RESPAWN_MS = 30_000;

// Progression
export const XP = { kill: 100, headshot: 25, assist: 40, win: 500, matchComplete: 150, streak5: 150 } as const;
/** XP needed to go from `level` to `level + 1`. */
export const xpToNext = (level: number) => 1000 + 250 * (level - 1);
