// Core constants, input bits and a deterministic RNG.
// Everything in /shared must be deterministic: no Math.random, no Date, no trig.
// The same code runs in the browser (local play, prediction-free rendering) and on the
// server (online authority + career replay verification).

export const FPS = 60;
export const ROUND_FRAMES = 60 * FPS; // 60 second rounds
export const ROUNDS_TO_WIN = 2; // best of three
export const ARENA_RADIUS = 8.5;
export const BODY_RADIUS = 0.36;
export const PUSH_DIST = 0.78;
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
};
export const BUTTONS = IN.LP | IN.HP | IN.LK | IN.HK | IN.SP | IN.BL | IN.ULT | IN.DODGE | IN.SSU | IN.SSD;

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
    if (!Number.isInteger(v) || !Number.isInteger(n) || v < 0 || v > 0x3fff || n < 0 || out.length + n > maxLen) throw new Error('bad input log');
    for (let k = 0; k < n; k++) out.push(v);
  }
  return out;
}
