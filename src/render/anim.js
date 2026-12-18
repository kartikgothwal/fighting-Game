// Pose library and state-driven animation sampler (original keyframed animations).
// Poses are degrees per joint [x, y, z]; root: y offset (m), rx/ry/rz (deg).
import { movesFor } from '../../shared/fighters.js';

export const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'lSh', 'lEl', 'rSh', 'rEl', 'lHip', 'lKnee', 'lAnk', 'rHip', 'rKnee', 'rAnk'];
const ROOT = ['y', 'rx', 'ry', 'rz'];

const STANCE = {
  y: -0.05, rx: 0, ry: 0, rz: 0,
  hips: [0, -28, 0], spine: [6, 0, 0], chest: [4, -6, 0], neck: [0, 10, 0], head: [-2, 22, 0],
  lSh: [-62, 10, -8], lEl: [-100, 0, 0], rSh: [-42, -10, 14], rEl: [-128, 0, 0],
  lHip: [-26, 22, 4], lKnee: [30, 0, 0], lAnk: [-6, 0, 0],
  rHip: [16, 30, -4], rKnee: [30, 0, 0], rAnk: [-14, 0, 0],
};

function P(over) {
  const p = {};
  for (const k of JOINTS) p[k] = (over[k] || STANCE[k]).slice();
  for (const k of ROOT) p[k] = over[k] ?? STANCE[k];
  return p;
}

const crouchBase = {
  y: -0.42, spine: [22, 0, 0], chest: [10, -6, 0], head: [-20, 22, 0],
  lHip: [-78, 22, 6], lKnee: [112, 0, 0], lAnk: [-30, 0, 0], rHip: [-30, 30, -6], rKnee: [128, 0, 0], rAnk: [-20, 0, 0],
};

export const POSES = {
  stance: P({}),
  crouch: P({ ...crouchBase }),
  blockHigh: P({ lSh: [-105, 0, -28], lEl: [-105, 0, 0], rSh: [-100, 0, 28], rEl: [-112, 0, 0], head: [12, 22, 0], spine: [12, 0, 0] }),
  blockLow: P({ ...crouchBase, lSh: [-30, 0, -20], lEl: [-60, 0, 0], rSh: [-30, 0, 20], rEl: [-70, 0, 0] }),
  // strikes
  jab: P({ hips: [0, -40, 0], chest: [4, -22, 0], lSh: [-88, 10, -4], lEl: [-4, 0, 0], head: [-2, 40, 0] }),
  cross: P({ hips: [0, 10, 0], chest: [6, 28, 0], rSh: [-90, -8, 4], rEl: [-4, 0, 0], lSh: [-60, 0, -10], lEl: [-110, 0, 0], head: [-2, -10, 0], rHip: [10, 30, -4], rAnk: [10, 0, 0] }),
  hook: P({ hips: [0, 20, 0], chest: [4, 48, 0], rSh: [-80, 0, -62], rEl: [-95, 0, 0], head: [0, -20, 0] }),
  hookL: P({ hips: [0, -50, 0], chest: [4, -40, 0], lSh: [-80, 0, 62], lEl: [-95, 0, 0], head: [0, 50, 0] }),
  uppercut: P({ y: 0.02, hips: [0, 5, 0], spine: [-10, 0, 0], chest: [-12, 30, 0], rSh: [-150, 0, 10], rEl: [-60, 0, 0], head: [-15, -10, 0], rHip: [0, 20, 0], rKnee: [8, 0, 0], lKnee: [12, 0, 0] }),
  cjab: P({ ...crouchBase, lSh: [-90, 10, -4], lEl: [-6, 0, 0], chest: [10, -20, 0] }),
  lunge: P({ y: -0.12, hips: [0, 0, 0], spine: [16, 0, 0], chest: [6, 32, 0], rSh: [-92, 0, 4], rEl: [-4, 0, 0], lHip: [-55, 10, 4], lKnee: [55, 0, 0], rHip: [35, 10, -4], rKnee: [10, 0, 0] }),
  palm: P({ y: -0.1, chest: [4, 32, 0], rSh: [-92, 0, 0], rEl: [-8, 0, 0], lSh: [-40, 0, 10], lEl: [-90, 0, 0], lHip: [-50, 10, 4], lKnee: [45, 0, 0] }),
  lowkick: P({ hips: [0, -50, 0], lHip: [-42, 10, 8], lKnee: [6, 0, 0], lAnk: [25, 0, 0], rKnee: [24, 0, 0], chest: [8, 8, 0] }),
  frontkick: P({ spine: [-10, 0, 0], chest: [-10, 0, 0], rHip: [-92, 0, 0], rKnee: [6, 0, 0], rAnk: [10, 0, 0], lKnee: [16, 0, 0], lHip: [0, 0, 0] }),
  frontkickUp: P({ spine: [-8, 0, 0], rHip: [-70, 0, 0], rKnee: [100, 0, 0], lKnee: [20, 0, 0] }),
  roundhouse: P({ hips: [0, 70, 20], spine: [0, 0, 18], chest: [0, 10, 12], rHip: [-75, 0, -70], rKnee: [8, 0, 0], lKnee: [12, 0, 0], head: [0, -60, -10], lSh: [-40, 0, 40], rSh: [-30, 0, -30] }),
  roundhouseL: P({ hips: [0, -80, -20], spine: [0, 0, -18], lHip: [-75, 0, 70], lKnee: [8, 0, 0], rKnee: [12, 0, 0], head: [0, 70, 10] }),
  chamber: P({ rHip: [-80, 0, -20], rKnee: [110, 0, 0], lKnee: [20, 0, 0], hips: [0, 20, 0] }),
  axeUp: P({ spine: [-14, 0, 0], rHip: [-160, 0, -10], rKnee: [4, 0, 0], lKnee: [8, 0, 0] }),
  axeDown: P({ y: -0.08, spine: [18, 0, 0], rHip: [-50, 0, 0], rKnee: [10, 0, 0], lKnee: [26, 0, 0] }),
  sweep: P({ ...crouchBase, y: -0.55, hips: [0, -60, 0], lHip: [-85, 10, 60], lKnee: [0, 0, 0], lAnk: [20, 0, 0], rHip: [-40, 20, -10], rKnee: [140, 0, 0], lSh: [-20, 0, 40], rSh: [-30, 0, -10], rEl: [-40, 0, 0] }),
  stompUp: P({ y: 0.02, lHip: [-105, 0, 0], lKnee: [100, 0, 0], lAnk: [10, 0, 0], spine: [-6, 0, 0], lSh: [-30, 0, 40], rSh: [-30, 0, -40] }),
  stompDown: P({ y: -0.14, lHip: [-40, 0, 0], lKnee: [30, 0, 0], spine: [20, 0, 0], rKnee: [40, 0, 0], lSh: [-20, 0, 50], rSh: [-20, 0, -50] }),
  tuck: P({ lHip: [-100, 0, 0], lKnee: [120, 0, 0], rHip: [-90, 0, 0], rKnee: [120, 0, 0], spine: [20, 0, 0], lSh: [-40, 0, 20], rSh: [-40, 0, -20] }),
  doubleStomp: P({ lHip: [-10, 0, 4], lKnee: [0, 0, 0], rHip: [-10, 0, -4], rKnee: [0, 0, 0], spine: [10, 0, 0], lSh: [-150, 0, 30], rSh: [-150, 0, -30], lEl: [-20, 0, 0], rEl: [-20, 0, 0] }),
  airkick: P({ rx: 10, rHip: [-85, 0, 0], rKnee: [0, 0, 0], lHip: [-60, 0, 0], lKnee: [110, 0, 0], spine: [-10, 0, 0], lSh: [-50, 0, 40], rSh: [-30, 0, -40] }),
  airpunch: P({ rx: 18, rSh: [-70, 0, 4], rEl: [-4, 0, 0], lHip: [-80, 0, 0], lKnee: [100, 0, 0], rHip: [-40, 0, 0], rKnee: [90, 0, 0] }),
  risingKick: P({ y: 0.05, rHip: [-165, 0, -5], rKnee: [0, 0, 0], lKnee: [20, 0, 0], spine: [-15, 0, 0], lSh: [-20, 0, 60], rSh: [-20, 0, -60] }),
  grab: P({ lSh: [-88, 0, -12], rSh: [-88, 0, 12], lEl: [-25, 0, 0], rEl: [-25, 0, 0], spine: [14, 0, 0], hips: [0, 0, 0] }),
  toss: P({ lSh: [-150, 0, -10], rSh: [-150, 0, 10], lEl: [-20, 0, 0], rEl: [-20, 0, 0], spine: [-20, 0, 0], chest: [-10, 0, 0] }),
  hammerUp: P({ y: 0.03, lSh: [-170, 0, -12], rSh: [-170, 0, 12], lEl: [-50, 0, 0], rEl: [-50, 0, 0], spine: [-14, 0, 0], hips: [0, 0, 0] }),
  hammerDown: P({ y: -0.2, lSh: [-60, 0, -18], rSh: [-60, 0, 18], lEl: [-10, 0, 0], rEl: [-10, 0, 0], spine: [32, 0, 0], chest: [10, 0, 0], hips: [0, 0, 0], lKnee: [50, 0, 0], rKnee: [50, 0, 0], lHip: [-40, 0, 8], rHip: [-10, 0, -8] }),
  blastBack: P({ hips: [0, -40, 0], rSh: [20, 0, -20], rEl: [-90, 0, 0], lSh: [20, 0, 20], lEl: [-90, 0, 0], y: -0.12, lKnee: [45, 0, 0], rKnee: [45, 0, 0] }),
  blast: P({ hips: [0, 0, 0], y: -0.12, rSh: [-90, 0, 12], rEl: [-4, 0, 0], lSh: [-90, 0, -12], lEl: [-4, 0, 0], chest: [6, 0, 0], lHip: [-40, 0, 6], lKnee: [45, 0, 0], rHip: [20, 0, -6], rKnee: [20, 0, 0] }),
  counter: P({ lSh: [-95, 0, -45], rSh: [-95, 0, 45], lEl: [-95, 0, 0], rEl: [-95, 0, 0], y: -0.12, lKnee: [40, 0, 0], rKnee: [40, 0, 0], head: [8, 22, 0] }),
  slash: P({ y: -0.1, hips: [0, 30, 0], chest: [10, 40, 0], rSh: [-100, 0, -50], rEl: [-5, 0, 0], lSh: [-30, 0, 40], lHip: [-50, 0, 10], lKnee: [50, 0, 0] }),
  chargeLow: P({ ...crouchBase, y: -0.3, lSh: [10, 0, 30], rSh: [10, 0, -30], lEl: [-30, 0, 0], rEl: [-30, 0, 0] }),
  rush: P({ y: -0.12, spine: [28, 0, 0], chest: [10, 0, 0], lSh: [-60, 0, -40], lEl: [-110, 0, 0], rSh: [-20, 0, 30], rEl: [-90, 0, 0], lHip: [-60, 0, 0], lKnee: [60, 0, 0], rHip: [30, 0, 0], rKnee: [20, 0, 0], head: [-25, 0, 0] }),
  whipBack: P({ rSh: [30, 0, -40], rEl: [-60, 0, 0], chest: [0, -35, 0], hips: [0, -40, 0] }),
  whip: P({ rSh: [-95, 0, -10], rEl: [0, 0, 0], chest: [6, 40, 0], hips: [0, 20, 0] }),
  slam: P({ y: -0.45, ...crouchBase, spine: [50, 0, 0], lSh: [-110, 0, -10], rSh: [-110, 0, 10], lEl: [-10, 0, 0], rEl: [-10, 0, 0] }),
  run: P({ y: -0.1, spine: [26, 0, 0], head: [-25, 0, 0], lSh: [30, 0, 10], rSh: [30, 0, -10], lEl: [-40, 0, 0], rEl: [-40, 0, 0], lHip: [-60, 0, 0], lKnee: [80, 0, 0], rHip: [30, 0, 0], rKnee: [40, 0, 0] }),
  // reactions
  hurtHigh: P({ spine: [-18, 0, 0], chest: [-14, 0, 0], head: [-28, 10, 0], lSh: [-20, 0, 50], rSh: [-20, 0, -50], lEl: [-30, 0, 0], rEl: [-30, 0, 0], y: -0.04 }),
  hurtMid: P({ spine: [28, 0, 0], chest: [16, 0, 0], head: [10, 10, 0], lSh: [-30, 0, 20], rSh: [-30, 0, -20], lEl: [-80, 0, 0], rEl: [-80, 0, 0], y: -0.12, lKnee: [40, 0, 0], rKnee: [40, 0, 0] }),
  hurtLow: P({ ...crouchBase, y: -0.2, spine: [10, 0, -15], lSh: [-10, 0, 50], rSh: [-10, 0, -50] }),
  airHurt: P({ rx: -55, spine: [-20, 0, 0], head: [-20, 0, 0], lSh: [-150, 0, 40], rSh: [-150, 0, -40], lHip: [-50, 0, 10], rHip: [-30, 0, -10], lKnee: [70, 0, 0], rKnee: [40, 0, 0], y: 0.3 }),
  down: P({ rx: -90, y: 0.12, hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], head: [5, 30, 0], lSh: [-10, 0, 70], rSh: [-10, 0, -70], lEl: [-20, 0, 0], rEl: [-20, 0, 0], lHip: [0, 0, 10], rHip: [-30, 0, -8], lKnee: [10, 0, 0], rKnee: [60, 0, 0], lAnk: [0, 0, 0], rAnk: [0, 0, 0] }),
  kneel: P({ y: -0.5, spine: [35, 0, 0], head: [30, 0, 0], lHip: [-90, 0, 4], lKnee: [90, 0, 0], rHip: [0, 0, -4], rKnee: [120, 0, 0], lSh: [-20, 0, 10], rSh: [-30, 0, -10], lEl: [-20, 0, 0], rEl: [-20, 0, 0] }),
  dizzy: P({ spine: [8, 0, 8], head: [10, 0, 16], lSh: [-5, 0, 18], rSh: [-5, 0, -18], lEl: [-10, 0, 0], rEl: [-10, 0, 0], lKnee: [30, 0, 0], rKnee: [30, 0, 0], y: -0.06, hips: [0, 0, 0] }),
  stagger: P({ spine: [-20, 0, 0], chest: [-10, 0, 0], lSh: [-60, 0, 70], rSh: [-60, 0, -70], lEl: [-20, 0, 0], rEl: [-20, 0, 0], head: [-10, 20, 0] }),
  lifted: P({ y: 0.25, spine: [-15, 0, 0], lSh: [-120, 0, 30], rSh: [-120, 0, -30], lHip: [-30, 0, 0], lKnee: [60, 0, 0], rKnee: [40, 0, 0] }),
  jump: P({ lHip: [-70, 10, 0], lKnee: [100, 0, 0], rHip: [-40, 10, 0], rKnee: [100, 0, 0], spine: [10, 0, 0] }),
  // victory & intros
  flex: P({ hips: [0, 0, 0], head: [0, 0, 0], chest: [-5, 0, 0], lSh: [0, 0, 95], lEl: [-110, 0, 0], rSh: [0, 0, -95], rEl: [-110, 0, 0], lHip: [0, 0, 8], rHip: [0, 0, -8], lKnee: [6, 0, 0], rKnee: [6, 0, 0], y: 0 }),
  point: P({ hips: [0, -10, 0], head: [-5, 10, 0], rSh: [-150, 0, -10], rEl: [-5, 0, 0], lSh: [-10, 0, 20], lEl: [-80, 0, 0], y: 0 }),
  trophy: P({ hips: [0, 0, 0], head: [-15, 0, 0], rSh: [-175, 0, -5], rEl: [-5, 0, 0], lSh: [0, 0, 15], lEl: [-20, 0, 0], y: 0, lKnee: [4, 0, 0], rKnee: [4, 0, 0] }),
  bow: P({ hips: [0, 0, 0], spine: [35, 0, 0], head: [20, 0, 0], lSh: [-40, 0, -30], rSh: [-40, 0, 30], lEl: [-90, 0, 0], rEl: [-90, 0, 0], y: 0, lHip: [0, 0, 4], rHip: [0, 0, -4], lKnee: [4, 0, 0], rKnee: [4, 0, 0] }),
  throne: P({ hips: [0, 0, 0], head: [-10, 0, 0], chest: [-6, 0, 0], lSh: [-60, 0, -50], rSh: [-60, 0, 50], lEl: [-110, 0, 0], rEl: [-110, 0, 0], lHip: [0, 0, 10], rHip: [0, 0, -10], lKnee: [0, 0, 0], rKnee: [0, 0, 0], y: 0 }),
  laceup: P({ y: -0.48, spine: [55, 0, 0], head: [25, 0, 0], lHip: [-100, 0, 0], lKnee: [120, 0, 0], rHip: [-10, 0, 0], rKnee: [110, 0, 0], lSh: [-70, 0, -10], rSh: [-75, 0, 10], lEl: [-20, 0, 0], rEl: [-20, 0, 0] }),
  sneakerflex: P({ y: 0, hips: [0, 0, 0], rHip: [-95, 0, -20], rKnee: [95, 0, 0], rSh: [-50, 0, -10], rEl: [-50, 0, 0], lSh: [-150, 0, 20], lEl: [-10, 0, 0], head: [20, -20, 0] }),
};

// strike sequences for each animation key
const SEQ = {
  jab: { wind: 'stance', strikes: ['jab'] },
  cross: { wind: 'stance', strikes: ['cross'] },
  hook: { wind: 'stance', strikes: ['hook'] },
  uppercut: { wind: 'crouch', strikes: ['uppercut'] },
  cjab: { wind: 'crouch', strikes: ['cjab'], rest: 'crouch' },
  lunge: { wind: 'stance', strikes: ['lunge'] },
  palm: { wind: 'stance', strikes: ['palm'] },
  lowkick: { wind: 'stance', strikes: ['lowkick'] },
  frontkick: { wind: 'frontkickUp', strikes: ['frontkick'] },
  roundhouse: { wind: 'chamber', strikes: ['roundhouse'] },
  axe: { wind: 'axeUp', strikes: ['axeDown'] },
  sweep: { wind: 'crouch', strikes: ['sweep'], rest: 'crouch' },
  bigsweep: { wind: 'crouch', strikes: ['sweep'], rest: 'crouch' },
  airpunch: { wind: 'jump', strikes: ['airpunch'], rest: 'jump' },
  airkick: { wind: 'jump', strikes: ['airkick'], rest: 'jump' },
  grab: { wind: 'stance', strikes: ['grab'] },
  stomp: { wind: 'stompUp', strikes: ['stompDown'] },
  hammer: { wind: 'hammerUp', strikes: ['hammerDown'] },
  spinkick: { wind: 'chamber', strikes: ['roundhouse'] },
  rampage: { wind: 'stance', strikes: ['jab', 'cross', 'hookL', 'uppercut'] },
  crusher: { wind: 'tuck', strikes: ['doubleStomp', 'stompDown'] },
  powerkick: { wind: 'frontkickUp', strikes: ['frontkick'] },
  storm: { wind: 'chamber', strikes: ['roundhouse', 'roundhouseL', 'frontkick', 'roundhouse', 'roundhouseL', 'risingKick'] },
  dashstrike: { wind: 'run', strikes: ['lunge'] },
  airborne: { wind: 'crouch', strikes: ['risingKick', 'airkick'] },
  blast: { wind: 'blastBack', strikes: ['blast'] },
  energykick: { wind: 'chargeLow', strikes: ['roundhouse'] },
  counter: { wind: 'counter', strikes: ['counter'], hold: true },
  silent: { wind: 'chargeLow', strikes: ['slash'] },
  champion: { wind: 'stance', strikes: ['jab', 'cross', 'lowkick', 'hook', 'roundhouse'] },
  royalkick: { wind: 'crouch', strikes: ['risingKick'] },
  riptide: { wind: 'crouch', strikes: ['sweep', 'roundhouse'] },
  wave: { wind: 'hammerUp', strikes: ['slam'] },
  flipkick: { wind: 'crouch', strikes: ['risingKick'], flip: true },
  rush: { wind: 'rush', strikes: ['rush'] },
  whip: { wind: 'whipBack', strikes: ['whip'] },
  ultdash: { wind: 'run', strikes: ['lunge'] },
  ultspin: { wind: 'chamber', strikes: ['roundhouse'] },
  ultblast: { wind: 'blastBack', strikes: ['blast'] },
  ultslam: { wind: 'hammerUp', strikes: ['hammerDown'] },
};
const ULT_CYCLE = {
  ultdash: ['jab', 'cross', 'hook', 'hookL', 'uppercut', 'frontkick', 'roundhouse'],
  ultspin: ['roundhouse', 'roundhouseL', 'frontkick', 'risingKick', 'airkick'],
  ultblast: ['blast', 'palm', 'blast', 'cross'],
  ultslam: ['hammerDown', 'hook', 'hookL', 'stompDown', 'hammerDown'],
};

const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));

export function lerpPose(a, b, t, out = {}) {
  for (const k of JOINTS) {
    const pa = a[k], pb = b[k];
    out[k] = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t];
  }
  for (const k of ROOT) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

function clonePose(p) {
  const o = {};
  for (const k of JOINTS) o[k] = p[k].slice();
  for (const k of ROOT) o[k] = p[k];
  return o;
}

// Sample the attack pose for move id at frame mf.
function attackPose(fid, mvId, mf) {
  const m = movesFor(fid)[mvId];
  if (!m) return clonePose(POSES.stance);
  const seq = SEQ[m.anim] || SEQ.jab;
  const wind = POSES[seq.wind];
  const rest = POSES[seq.rest || 'stance'];
  const hits = m.hits && m.hits.length ? m.hits : [{ at: m.grab ? m.grab.at : m.counter ? m.counter[0] : m.projectile ? m.projectile.at : Math.round(m.total * 0.4), len: m.counter ? m.counter[1] - m.counter[0] : 4 }];
  const strikes = seq.strikes;
  let pose;
  const first = hits[0].at;
  if (mf < first) {
    const t = mf / first;
    pose = t < 0.6 ? lerpPose(POSES.stance, wind, ease(t / 0.6)) : lerpPose(wind, POSES[strikes[0]], ease((t - 0.6) / 0.4) * 0.35);
  } else {
    // find active segment
    let idx = 0;
    for (let i = 0; i < hits.length; i++) if (mf >= hits[i].at) idx = i;
    const h = hits[idx];
    const sp = POSES[strikes[Math.min(idx, strikes.length - 1)]];
    const end = h.at + h.len + 2;
    if (mf <= end || seq.hold) {
      pose = lerpPose(lerpPose(wind, sp, 0.35), sp, ease((mf - h.at + 1) / 2));
    } else if (idx < hits.length - 1) {
      const nx = POSES[strikes[Math.min(idx + 1, strikes.length - 1)]];
      const t = (mf - end) / Math.max(1, hits[idx + 1].at - end);
      pose = t < 0.5 ? lerpPose(sp, lerpPose(wind, nx, 0.3), ease(t * 2)) : lerpPose(lerpPose(wind, nx, 0.3), nx, ease((t - 0.5) * 2) * 0.6);
    } else {
      const t = (mf - end) / Math.max(1, m.total - end);
      pose = lerpPose(sp, rest, ease(t));
    }
    if (seq.hold && m.counter && mf > m.counter[1]) pose = lerpPose(sp, rest, ease((mf - m.counter[1]) / Math.max(1, m.total - m.counter[1])));
  }
  // spins & flips
  const spin = m.spin || 0;
  if (spin) {
    const a = Math.max(0, Math.min(1, (mf - first * 0.6) / Math.max(4, (hits[hits.length - 1].at + 4 - first * 0.6))));
    pose.ry += spin * ease(a);
  }
  if (seq.flip) {
    const a = Math.max(0, Math.min(1, (mf - 2) / 24));
    pose.rx -= 360 * ease(a);
  }
  return pose;
}

export function victoryPoseName(def, victory) {
  if (victory === 'vic-laceup') return 'laceup';
  if (victory === 'vic-sneakerflex') return 'sneakerflex';
  if (victory === 'vic-slide') return 'slide';
  return def.victory;
}

// Target pose for a fighter view-state (sim fighter or snapshot), time t in seconds.
export function targetPose(f, def, t, extra = {}) {
  const st = f.st;
  let p;
  switch (st) {
    case 'attack':
      p = attackPose(f.id, f.mv, f.mf);
      break;
    case 'crouch':
      p = clonePose(f.guard === 2 ? POSES.blockLow : POSES.crouch);
      break;
    case 'idle': {
      p = clonePose(f.guard === 1 ? POSES.blockHigh : POSES.stance);
      const w = f.walking || 0;
      const breathe = Math.sin(t * 3.2 + f.slot) * 2.5;
      p.chest[0] += breathe; p.y += Math.sin(t * 3.2 + f.slot) * 0.008;
      if (w) {
        const c = Math.sin(t * 11 * (w > 0 ? 1 : -1));
        p.lHip[0] += c * 22; p.rHip[0] -= c * 22; p.lKnee[0] += Math.max(0, -c) * 30; p.rKnee[0] += Math.max(0, c) * 30;
        p.y += Math.abs(c) * 0.015;
      }
      break;
    }
    case 'blockstun':
      p = clonePose(f.crouch ? POSES.blockLow : POSES.blockHigh);
      p.spine[0] -= 6;
      break;
    case 'hitstun':
    case 'ultVictim':
      p = clonePose(f.crouch ? POSES.hurtLow : (f.stf % 12 < 6 || st === 'ultVictim') && extra.lastHitLevel !== 'mid' ? POSES.hurtHigh : POSES.hurtMid);
      if (st === 'ultVictim') { const k = Math.sin(t * 30) * 8; p.spine[0] += k; p.head[0] += k; }
      break;
    case 'wall':
      p = clonePose(POSES.hurtHigh); p.spine[0] -= 12; break;
    case 'air':
    case 'thrown': {
      p = clonePose(st === 'thrown' ? POSES.lifted : POSES.airHurt);
      if (st === 'air') p.rx += Math.min(0, -(f.vy || 0) * 120);
      break;
    }
    case 'down':
    case 'ko':
      p = clonePose(f.y > 0.05 ? POSES.airHurt : POSES.down);
      break;
    case 'getup': {
      const k = 1 - (f.stf || 0) / 22;
      p = k < 0.5 ? lerpPose(POSES.down, POSES.kneel, ease(k * 2)) : lerpPose(POSES.kneel, POSES.stance, ease((k - 0.5) * 2));
      break;
    }
    case 'dizzy': {
      p = clonePose(POSES.dizzy);
      p.hips[2] = Math.sin(t * 4) * 8; p.spine[2] = Math.sin(t * 4 + 1) * 10; p.head[2] = Math.sin(t * 4 + 2) * 14;
      break;
    }
    case 'parried': p = clonePose(POSES.stagger); break;
    case 'sidestep': {
      p = clonePose(POSES.stance);
      p.rz = (f.ssDir || 1) * 8; p.y -= 0.06; p.lKnee[0] += 20; p.rKnee[0] += 20;
      break;
    }
    case 'dash': p = clonePose(POSES.run); break;
    case 'backdash': p = clonePose(POSES.stance); p.spine[0] -= 15; p.y -= 0.04; if (f.dodgeInv) p.rz = 0; break;
    case 'prejump': case 'land': p = clonePose(POSES.crouch); p.y *= 0.5; break;
    case 'jump': p = clonePose(POSES.jump); break;
    case 'throwing': {
      const tt = extra.throwT || 0;
      p = tt < 18 ? clonePose(POSES.grab) : lerpPose(POSES.grab, POSES.toss, ease((tt - 18) / 10));
      if (tt >= 18) p.ry = 180 * ease((tt - 18) / 12);
      break;
    }
    case 'ultSeq': {
      const cyc = ULT_CYCLE[movesFor(f.id).ult.anim] || ULT_CYCLE.ultdash;
      const ct = extra.cineT || 0;
      const i = Math.floor(ct / 5) % cyc.length;
      const j = (i + 1) % cyc.length;
      p = lerpPose(POSES[cyc[i]], POSES[cyc[j]], ease((ct % 5) / 5));
      break;
    }
    case 'win': {
      const name = victoryPoseName(def, extra.victory);
      if (name === 'spin') { p = clonePose(POSES.point); p.ry = (t * 360) % 360; }
      else if (name === 'slide') { p = clonePose(POSES.stance); p.lHip[0] = Math.sin(t * 6) * 25; p.rHip[0] = -Math.sin(t * 6) * 25; p.spine[0] = -6; }
      else p = clonePose(POSES[name] || POSES.flex);
      p.y += Math.sin(t * 2.5) * 0.01;
      break;
    }
    case 'lose': p = clonePose(POSES.kneel); break;
    case 'charge': {
      // powering up: low wide stance, fists clenched at the hips, body shaking
      p = clonePose(POSES.chargeLow);
      p.y = -0.2; p.spine[0] = 4; p.head[0] = -8;
      p.lSh = [12, 0, 38]; p.rSh = [12, 0, -38]; p.lEl = [-70, 0, 0]; p.rEl = [-70, 0, 0];
      const q = Math.sin(t * 40) * 1.5;
      p.spine[2] += q; p.chest[2] -= q; p.y += Math.sin(t * 30) * 0.006;
      break;
    }
    case 'power': {
      // unleash: crouch, then burst upward with arms flung wide
      const k = Math.min(1, (f.stf || 0) / 18);
      const up = clonePose(POSES.flex); up.lSh = [0, 0, 150]; up.rSh = [0, 0, -150]; up.lEl = [-10, 0, 0]; up.rEl = [-10, 0, 0]; up.head = [-20, 0, 0]; up.y = 0.05; up.spine = [-12, 0, 0];
      p = k < 1 ? lerpPose(POSES.chargeLow, up, ease(k)) : up;
      break;
    }
    case 'intro': {
      const k = Math.min(1, (extra.introT || 0) / 1.2);
      const showoff = clonePose(POSES[def.victory] || POSES.flex);
      p = lerpPose(showoff, POSES.stance, ease((k - 0.6) / 0.4));
      p.y += Math.sin(t * 3) * 0.01;
      break;
    }
    default:
      p = clonePose(POSES.stance);
  }
  return p;
}
