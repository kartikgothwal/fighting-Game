// Core constants, input bits and a deterministic RNG.
// Everything in /shared must be deterministic: no Math.random, no Date, no trig.
// The same code runs in the browser (local play, prediction-free rendering) and on the
// server (online authority + career replay verification).

export const FPS = 60;
export const ROUND_FRAMES = 120 * FPS; // 2 minute rounds
export const ROUNDS_TO_WIN = 2; // best of three
export const MAX_ROUNDS = 3; // hard cap: never more than 3 rounds
export const ARENA_RADIUS = 8.5;
export const BODY_RADIUS = 0.36;
export const PUSH_DIST = 0.9; // fighters' bodies (stylized models are wide) never overlap closer than this
export const GRAVITY = 0.0125;
export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.05;
export const METER_MAX = 100;

// Input bitmask. Directions are SCREEN relative (left / right as the player sees it);
// the simulation converts them to forward/back for each fighter.
export const IN = {
  LEFT: 1 << 0,
  RIGHT: 1 << 1,
  UP: 1 << 2, // jump
  DOWN: 1 << 3, // crouch
  LP: 1 << 4,
  HP: 1 << 5,
  LK: 1 << 6,
  HK: 1 << 7,
  SP: 1 << 8, // special (direction selects which)
  BL: 1 << 9, // block button / parry when timed
  ULT: 1 << 10,
  SSU: 1 << 11, // sidestep into the screen
  SSD: 1 << 12, // sidestep toward the camera
  DODGE: 1 << 13,
  CHARGE: 1 << 14, // hold: charge power (+ slow heal); tap when full: unleash power
  // simple controls: one punch and one kick button. Direction picks the move, mashing auto-combos.
  PUNCH: 1 << 15,
  KICK: 1 << 16,
  // 360° movement: walk into the screen / toward the camera (combined with LEFT/RIGHT)
  IN_: 1 << 17,
  OUT: 1 << 18,
};
export const INPUT_MASK = 0x7ffff;
export const BUTTONS = IN.LP | IN.HP | IN.LK | IN.HK | IN.SP | IN.BL | IN.ULT | IN.DODGE | IN.SSU | IN.SSD | IN.CHARGE | IN.PUNCH | IN.KICK;

// mulberry32 — integer only, fully deterministic across JS engines.
export function makeRng(seed) {
  let s = seed >>> 0;
  return {
    next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(n) {
      return Math.floor(this.next() * n);
    },
    get state() {
      return s;
    },
    set state(v) {
      s = v >>> 0;
    },
  };
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Run-length encode an input log: [value, count, value, count, ...]
export function rleEncode(arr) {
  const out = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i];
    let n = 1;
    while (i + n < arr.length && arr[i + n] === v) n++;
    out.push(v, n);
    i += n;
  }
  return out;
}
export function rleDecode(rle, maxLen = 200000) {
  if (!Array.isArray(rle) || rle.length % 2) throw new Error('bad input log');
  const out = [];
  for (let i = 0; i + 1 < rle.length; i += 2) {
    const v = rle[i], n = rle[i + 1];
    if (!Number.isInteger(v) || !Number.isInteger(n) || v < 0 || v > INPUT_MASK || n < 0 || out.length + n > maxLen) throw new Error('bad input log');
    for (let k = 0; k < n; k++) out.push(v);
  }
  return out;
}

// Deterministic sin/cos (basic arithmetic only, identical on every JS engine).
export function dsincos(a) {
  const TAU = 6.283185307179586;
  a -= TAU * Math.floor(a / TAU + 0.5); // [-pi, pi]
  let sin = 0, cos = 0, term = a, n = 1;
  for (let k = 0; k < 12; k++) { sin += term; term *= -(a * a) / ((n + 1) * (n + 2)); n += 2; }
  term = 1; n = 0;
  for (let k = 0; k < 12; k++) { cos += term; term *= -(a * a) / ((n + 1) * (n + 2)); n += 2; }
  return [sin, cos];
}
