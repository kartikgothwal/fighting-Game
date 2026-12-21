// Deterministic fighting AI. Difficulty comes from perception delay, decision quality,
// defence, punishing, spacing, combo execution and adaptation — not just bigger numbers.
// The AI only sees the opponent through a delayed snapshot (>= 10 frames ≈ 167ms), so even the
// hardest tier has to guess against fast moves, like a human would.
import { IN, makeRng } from './core.js';
import { FIGHTERS, movesFor } from './fighters.js';
import { POWER_MAX } from './powers.js';

export const AI_TIERS = {
  rookie:   { label: 'ROOKIE', react: 26, interval: 30, block: 0.15, recog: 0.5, punish: 0.0, whiff: 0.0, aa: 0.05, tech: 0.05, parry: 0, sidestep: 0, special: 0.05, combo: 1, aggression: 0.38, mistake: 0.35, spacing: 0.2, adapt: 0, mash: 0.15, ult: 0.3, confirm: false, getup: 0.1, guardBias: 0.2 },
  skilled:  { label: 'SKILLED', react: 20, interval: 22, block: 0.35, recog: 0.65, punish: 0.25, whiff: 0.1, aa: 0.2, tech: 0.25, parry: 0, sidestep: 0.06, special: 0.12, combo: 2, aggression: 0.52, mistake: 0.2, spacing: 0.45, adapt: 0, mash: 0.3, ult: 0.6, confirm: false, getup: 0.3, guardBias: 0.3 },
  elite:    { label: 'ELITE', react: 16, interval: 16, block: 0.55, recog: 0.8, punish: 0.55, whiff: 0.35, aa: 0.45, tech: 0.45, parry: 0.04, sidestep: 0.3, special: 0.2, combo: 3, aggression: 0.56, mistake: 0.1, spacing: 0.65, adapt: 0.3, mash: 0.5, ult: 0.85, confirm: false, getup: 0.5, guardBias: 0.38 },
  champion: { label: 'CHAMPION', react: 13, interval: 12, block: 0.7, recog: 0.9, punish: 0.8, whiff: 0.6, aa: 0.65, tech: 0.6, parry: 0.1, sidestep: 0.4, special: 0.22, combo: 4, aggression: 0.6, mistake: 0.05, spacing: 0.8, adapt: 0.6, mash: 0.7, ult: 1, confirm: true, getup: 0.7, guardBias: 0.42 },
  legend:   { label: 'LEGENDARY', react: 12, interval: 11, block: 0.74, recog: 0.92, punish: 0.85, whiff: 0.65, aa: 0.7, tech: 0.65, parry: 0.12, sidestep: 0.4, special: 0.3, combo: 4, aggression: 0.64, mistake: 0.04, spacing: 0.85, adapt: 0.7, mash: 0.8, ult: 1, confirm: true, getup: 0.75, guardBias: 0.42, boss: true },
  mythic:   { label: 'MYTHIC', react: 11, interval: 10, block: 0.78, recog: 0.95, punish: 0.9, whiff: 0.7, aa: 0.75, tech: 0.7, parry: 0.14, sidestep: 0.45, special: 0.25, combo: 4, aggression: 0.62, mistake: 0.03, spacing: 0.88, adapt: 0.8, mash: 0.85, ult: 1, confirm: true, getup: 0.8, guardBias: 0.45 },
  apex:     { label: 'APEX', react: 10, interval: 9, block: 0.82, recog: 0.97, punish: 0.95, whiff: 0.78, aa: 0.8, tech: 0.75, parry: 0.18, sidestep: 0.5, special: 0.27, combo: 4, aggression: 0.63, mistake: 0.02, spacing: 0.92, adapt: 0.9, mash: 0.9, ult: 1, confirm: true, getup: 0.85, guardBias: 0.46 },
  sole:     { label: 'SOLE LEGEND', react: 10, interval: 8, block: 0.85, recog: 0.98, punish: 0.97, whiff: 0.82, aa: 0.85, tech: 0.8, parry: 0.22, sidestep: 0.52, special: 0.32, combo: 4, aggression: 0.66, mistake: 0.01, spacing: 0.95, adapt: 1, mash: 0.95, ult: 1, confirm: true, getup: 0.9, guardBias: 0.48, boss: true },
};

export function createAiState(tier, seed) {
  return {
    tier: typeof tier === 'string' ? tier : tier.name,
    rngS: (seed * 2654435761) >>> 0,
    hist: [], plan: [], wait: 20, guard: 0, guardLow: false, seenMv: null, seenStart: -1,
    habits: { high: 1, mid: 1, low: 1, over: 0.3, throw: 0.3, jump: 0.3, standG: 1, crouchG: 0.5, aggro: 1 },
    punishedAt: -99, lastDecision: 0, parryAt: -1, techAt: -1, oppPrevSt: 'idle',
  };
}

function P(ai) { return AI_TIERS[ai.tier] || AI_TIERS.rookie; }

function rng(ai) {
  const r = makeRng(ai.rngS);
  const v = r.next();
  ai.rngS = r.state;
  return v;
}

const dist = (a, b) => Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2);

function moveReachMax(m) {
  if (!m) return 0;
  if (m.projectile) return 12;
  if (m.grab) return m.grab.range + 0.3;
  let r = 0;
  for (const h of m.hits || []) r = Math.max(r, h.reach + h.radius + 0.36);
  const fwd = (m.move || []).reduce((a, s) => a + (s.fwd > 0 ? s.fwd * (s.to - s.from + 1) : 0), 0);
  return r + fwd;
}

// symbolic plan step -> input bits, evaluated at emission time so sides stay correct
// camera axis of the match being thought about (set by aiThink): lets the AI walk straight at
// its target in any direction (360° movement), not only along the screen's left/right
let camN = { x: 0, z: 1 };
function dirBits(me, sign) {
  const fx = me.fx * sign, fz = me.fz * sign;
  const rx = camN.z, rz = -camN.x;
  const lr = fx * rx + fz * rz, ud = -(fx * camN.x + fz * camN.z);
  let b = 0;
  if (lr > 0.38) b |= IN.RIGHT; else if (lr < -0.38) b |= IN.LEFT;
  if (ud > 0.38) b |= IN.IN_; else if (ud < -0.38) b |= IN.OUT;
  return b;
}
function bitsFor(me, step) {
  let b = 0;
  if (step.f) b |= dirBits(me, 1);
  if (step.b) b |= dirBits(me, -1);
  if (step.d) b |= IN.DOWN;
  if (step.u) b |= IN.UP;
  if (step.k) b |= step.k;
  return b;
}

function parseToken(tok) {
  // 'LP' | 'd+HP' | 'f+SP' | 'b+SP' | 'w14' | 'ULT' | 'THROW'
  if (tok[0] === 'w') return [{ n: parseInt(tok.slice(1), 10) }];
  if (tok === 'THROW') return [{ k: IN.LP | IN.LK, n: 1 }, { n: 2 }];
  let d = {};
  let btn = tok;
  if (tok.includes('+')) {
    const [dir, b] = tok.split('+');
    btn = b;
    if (dir === 'd') d = { d: 1 };
    if (dir === 'f') d = { f: 1 };
    if (dir === 'b') d = { b: 1 };
  }
  return [{ ...d, n: 1 }, { ...d, k: IN[btn], n: 1 }];
}

function queueCombo(ai, tokens, gap, confirm) {
  const steps = [];
  tokens.forEach((t, i) => {
    const parsed = parseToken(t);
    if (i > 0 && t[0] !== 'w' && tokens[i - 1][0] !== 'w') steps.push({ n: gap, confirm: confirm && i === 1 });
    steps.push(...parsed);
  });
  ai.plan.push(...steps);
}

export function aiThink(s, i) {
  camN = s.camN;
  const ai = s.ai[i];
  const p = P(ai);
  const me = s.f[i];
  if (me.out || me.tgt < 0 || !s.f[me.tgt]) { ai.plan.length = 0; return 0; }
  const op = s.f[me.tgt];
  if (ai.tgtSeen !== me.tgt) { ai.tgtSeen = me.tgt; ai.hist.length = 0; ai.plan.length = 0; ai.guard = 0; }
  // ---- perception (delayed) ----
  ai.hist.push({ st: op.st, mv: op.mv, mf: op.mf, x: op.x, z: op.z, y: op.y, crouch: op.crouch, guard: op.guard, fr: s.frame });
  if (ai.hist.length > 40) ai.hist.shift();
  const react = p.react + (me.phase2 ? -1 : 0);
  const v = ai.hist[Math.max(0, ai.hist.length - 1 - react)];
  if (s.phase !== 'fight') { ai.plan.length = 0; return 0; }
  const opMoves = movesFor(op.id);
  const myMoves = movesFor(me.id);
  const d = dist(me, v);
  const r = () => rng(ai);

  // learn habits from what we (late) see
  if (v.st === 'attack' && v.mv && (v.mv !== ai.seenMv || v.fr - v.mf !== ai.seenStart)) {
    ai.seenMv = v.mv; ai.seenStart = v.fr - v.mf;
    const m = opMoves[v.mv];
    const lvl = m.grab ? 'throw' : (m.hits && m.hits[0] ? m.hits[0].level : 'mid');
    for (const k of ['high', 'mid', 'low', 'over', 'throw']) ai.habits[k] *= 0.97;
    ai.habits[lvl === 'high' ? 'high' : lvl] = (ai.habits[lvl === 'high' ? 'high' : lvl] || 0) + 1;
    ai.habits.aggro = ai.habits.aggro * 0.98 + 0.4;
    ai.newThreat = { mv: v.mv, mf: v.mf, m };
  }
  if (v.st === 'jump' && ai.oppPrevSt !== 'jump') { ai.habits.jump = ai.habits.jump * 0.95 + 1; }
  if (v.guard === 1) ai.habits.standG += 0.01; else if (v.guard === 2) ai.habits.crouchG += 0.01;
  ai.habits.aggro *= 0.999;
  ai.oppPrevSt = v.st;

  // ---- hard states ----
  if (me.st === 'thrown') {
    if (ai.techAt < 0) ai.techAt = r() < p.tech ? s.frame + 6 + Math.floor(r() * 6) : 1e9;
    if (s.frame === ai.techAt) { ai.techAt = -1; return IN.LP; }
    return 0;
  }
  ai.techAt = -1;
  if (me.st === 'dizzy') return (s.frame % 4 === 0 && r() < p.mash) ? (s.frame % 8 ? IN.LP : IN.LK) : 0;
  if (me.st === 'down') return (me.stf < 24 && r() < p.getup * 0.2) ? IN.UP : 0;
  if (['hitstun', 'air', 'ultVictim', 'wall', 'getup', 'parried', 'ko', 'win', 'lose', 'throwing', 'ultSeq', 'power'].includes(me.st)) { ai.plan.length = 0; return 0; }
  // stop charging when someone gets close
  if (me.st === 'charge' && d < 2.0) { ai.plan.length = 0; ai.guard = 0; return 0; }

  // ---- reactive layer: incoming threat ----
  if (ai.newThreat) {
    const t = ai.newThreat; ai.newThreat = null;
    const m = t.m;
    const threatRange = moveReachMax(m) + 0.4;
    const actualMf = t.mf + react;
    const firstAt = m.hits && m.hits.length ? m.hits[0].at : m.grab ? m.grab.at : 99;
    const until = firstAt - actualMf;
    if (d < threatRange && until > -2) {
      const roll = r();
      if (m.grab && !m.grab.command) {
        // see a throw coming: crouch under it or tech later
        if (roll < p.block * 0.6) { ai.plan = [{ d: 1, n: firstAt + 6 }]; return bitsFor(me, { d: 1 }); }
      } else if (p.parry > 0 && roll < p.parry && until >= 1 && until <= 12 && m.kind !== 'ultimate') {
        ai.parryAt = s.frame + Math.max(0, until - 3);
        ai.plan.length = 0;
      } else if (p.sidestep > 0 && !m.tracking && !m.projectile && roll < p.block * p.sidestep && until >= 6) {
        ai.plan = [{ k: r() < 0.5 ? IN.SSU : IN.SSD, n: 1 }, { n: 14 }];
      } else if (roll < p.block || (FREE[me.st] && roll < p.block + p.guardBias * 0.3)) {
        const lvl = m.hits && m.hits[0] ? m.hits[0].level : 'mid';
        let low = lvl === 'low';
        if (r() > p.recog) low = !low; // misread the move
        ai.guard = (m.total - actualMf) + 6; ai.guardLow = low;
        ai.plan.length = 0;
      }
    }
  }
  if (ai.parryAt >= 0) {
    if (s.frame === ai.parryAt) { ai.parryAt = -1; return IN.BL; }
    if (s.frame < ai.parryAt) return 0;
    ai.parryAt = -1;
  }
  // projectiles
  for (const pr of s.proj) {
    if (pr.owner === i) continue;
    const pd = Math.sqrt((pr.x - me.x) ** 2 + (pr.z - me.z) ** 2);
    const approaching = (me.x - pr.x) * pr.vx + (me.z - pr.z) * pr.vz > 0;
    if (approaching && pd < 3.2 && pd > 1.2 && !ai.projSeen?.[pr.id]) {
      ai.projSeen = ai.projSeen || {}; ai.projSeen[pr.id] = 1;
      const roll = r();
      if (p.sidestep > 0 && roll < p.sidestep + 0.2) ai.plan = [{ k: r() < 0.5 ? IN.SSU : IN.SSD, n: 1 }, { n: 16 }];
      else if (roll < p.block + 0.1) { ai.guard = 30; ai.guardLow = !!pr.ground; ai.plan.length = 0; }
      else if (!pr.ground && roll < 0.8) ai.plan = [{ u: 1, f: 1, n: 2 }, { n: 10 }, { k: IN.LK, n: 1 }, { n: 20 }];
    }
  }

  // ---- holding guard ----
  if (ai.guard > 0) {
    ai.guard--;
    // punish when the opponent is recovering in range
    if (v.st === 'attack' && opMoves[v.mv]) {
      const m = opMoves[v.mv];
      const lastHit = (m.hits || []).reduce((a, h) => Math.max(a, h.at + h.len), m.grab ? m.grab.at + 1 : 0);
      const remain = m.total - (v.mf + react);
      if (v.mf + react > lastHit && remain >= 9 && ai.punishedAt !== ai.seenStart && me.st !== 'blockstun') {
        ai.punishedAt = ai.seenStart;
        if (r() < p.punish) { ai.guard = 0; return planPunish(s, ai, p, me, op, d, remain); }
      }
    }
    return bitsFor(me, { b: 1, d: ai.guardLow ? 1 : 0 });
  }

  // whiff punish
  if (v.st === 'attack' && opMoves[v.mv] && ai.punishedAt !== ai.seenStart && FREE[me.st]) {
    const m = opMoves[v.mv];
    const lastHit = (m.hits || []).reduce((a, h) => Math.max(a, h.at + h.len), 0);
    const remain = m.total - (v.mf + react);
    if (m.hits && m.hits.length && v.mf + react > lastHit && remain >= 12 && d < 2.6) {
      ai.punishedAt = ai.seenStart;
      if (r() < p.whiff) return planPunish(s, ai, p, me, op, d, remain);
    }
  }
  // anti-air
  if (v.st === 'jump' && d < 2.6 && FREE[me.st] && ai.aaFor !== v.fr - 0) {
    ai.aaFor = v.fr;
    if (r() < p.aa * 0.25) { ai.plan = [{ d: 1, n: 1 }, { d: 1, k: IN.HP, n: 1 }, { n: 20 }]; }
  }

  // ---- execute plan ----
  if (ai.plan.length) {
    const st = ai.plan[0];
    if (st.confirm && me.st === 'attack' && !me.connected && r() > p.mistake) { ai.plan.length = 0; return 0; }
    const b = bitsFor(me, st);
    st.n--;
    if (st.n <= 0) ai.plan.shift();
    return b;
  }

  // ---- neutral decisions ----
  if (!FREE[me.st] && me.st !== 'blockstun') return 0;
  if (ai.wait > 0) { ai.wait--; return idleBits(ai, p, me, d); }
  ai.wait = Math.max(3, Math.floor(p.interval * (me.phase2 ? 0.7 : 1) * (0.6 + r() * 0.8)));
  decide(s, ai, p, me, op, v, d);
  return 0;
}

const FREE = { idle: 1, crouch: 1 };

function idleBits(ai, p, me, d) {
  // light footsies between decisions
  if (ai.drift === undefined || ai.driftT-- <= 0) { ai.drift = Math.floor(rng(ai) * 3) - 1; ai.driftT = 10 + Math.floor(rng(ai) * 20); }
  const ideal = 1.4 + (1 - p.aggression) * 0.8;
  if (p.spacing > 0.4) {
    if (d > ideal + 0.6) return bitsFor(me, { f: 1 });
    if (d < ideal - 0.6 && rng(ai) < p.spacing * 0.5) return bitsFor(me, { b: 1 });
  }
  if (rng(ai) < p.guardBias * 0.6 && d < 2.2) return bitsFor(me, { b: 1, d: ai.habits.low > ai.habits.high + ai.habits.mid ? 1 : 0 });
  if (ai.drift > 0) return bitsFor(me, { f: 1 });
  if (ai.drift < 0 && d < 3) return bitsFor(me, { b: 1 });
  return 0;
}

function planPunish(s, ai, p, me, op, d, remain) {
  const def = FIGHTERS[me.id];
  ai.plan.length = 0;
  const approach = d > 1.5 ? [{ f: 1, n: Math.min(8, Math.ceil((d - 1.4) / me.walk)) }] : [];
  if (remain >= 20 && p.combo >= 3 && d < 2) {
    // big punish: launcher into juggle
    const juggles = def.aiCombos.filter((c) => c[0] === 'd+HP' || c[0] === 'f+SP' || c[0] === 'b+SP');
    const c = juggles.length && rng(ai) < 0.7 ? juggles[Math.floor(rng(ai) * juggles.length)] : ['d+HP', 'w14', 'LP', 'LP', 'HP'];
    ai.plan.push(...approach);
    queueCombo(ai, c, 6, false);
  } else if (me.meter >= 100 && rng(ai) < p.ult * 0.4) {
    ai.plan.push(...approach, { k: IN.ULT, n: 1 }, { n: 10 });
  } else {
    ai.plan.push(...approach);
    queueCombo(ai, p.combo >= 2 ? ['LP', 'LP', 'HP'] : ['LP'], 7, false);
  }
  const st = ai.plan.shift();
  return bitsFor(me, st);
}

function decide(s, ai, p, me, op, v, d) {
  const r = () => rng(ai);
  const def = FIGHTERS[me.id];
  const moves = movesFor(me.id);
  const h = ai.habits;
  const hpRatio = me.hp / me.maxHp, opRatio = op.hp / op.maxHp;
  const W = [];
  const add = (w, fn) => { if (w > 0) W.push([w, fn]); };
  const pokeRange = 1.55;
  const near = d < pokeRange + 0.25;
  const mid = d >= pokeRange + 0.25 && d < 3.2;
  const far = d >= 3.2;
  const aggr = p.aggression + (me.phase2 ? 0.15 : 0) + (hpRatio < opRatio - 0.25 ? 0.08 : 0);

  // opponent helpless: go big
  if (op.st === 'dizzy' || (op.st === 'down' && op.stf > 10)) {
    if (op.st === 'dizzy' && d < 1.6) {
      if (me.meter >= 100 && r() < p.ult) { ai.plan.push({ k: IN.ULT, n: 1 }, { n: 10 }); return; }
      queueCombo(ai, def.aiCombos[Math.floor(r() * def.aiCombos.length)].slice(0, 2 + p.combo), 7, false); return;
    }
    if (op.st === 'down') {
      const otg = Object.values(moves).find((m) => m.kind === 'special' && m.hits && m.hits.some((x) => x.otg) && me.cd[m.id] <= 0);
      if (otg && d < 2 && r() < p.special * 2.5) { ai.plan.push(...parseToken(otg.input)); return; }
      ai.plan.push({ f: d > 1.6 ? 1 : 0, n: 10 }); return;
    }
    ai.plan.push({ f: 1, n: 8 }); return;
  }

  // approach / spacing
  add(far ? 3 * aggr + 0.5 : mid ? 1.4 * aggr : 0, () => {
    if (far && r() < 0.5 + p.spacing * 0.3) ai.plan.push({ f: 1, n: 1 }, { n: 2 }, { f: 1, n: 1 }, { n: 12 }); // dash
    else ai.plan.push({ f: 1, n: 10 + Math.floor(r() * 16) });
  });
  add(near && hpRatio < 0.35 ? (1 - aggr) * 1.2 : near ? (1 - aggr) * 0.35 : 0, () => {
    if (r() < 0.5) ai.plan.push({ b: 1, n: 1 }, { n: 2 }, { b: 1, n: 1 }, { n: 16 }); else ai.plan.push({ b: 1, n: 16 });
  });
  // pokes
  add(near ? 1.8 * aggr : mid && d < 2.3 ? 0.6 * aggr : 0, () => {
    const pokes = ['LP', 'LK', 'f+LK', 'd+LK', 'd+LP', 'HP'];
    const tok = pokes[Math.floor(r() * (p.combo >= 2 ? pokes.length : 3))];
    if (d > 1.6) ai.plan.push({ f: 1, n: Math.ceil((d - 1.4) / me.walk) });
    queueCombo(ai, [tok], 0, false);
  });
  // strings / signature combos
  add(near ? 1.4 * aggr * (p.combo / 2) : 0, () => {
    const c = def.aiCombos[Math.floor(r() * def.aiCombos.length)];
    const len = Math.min(c.length, 1 + p.combo + (p.combo >= 4 ? 2 : 0));
    let tokens = c.slice(0, len);
    if (r() < p.mistake) tokens = tokens.slice(0, Math.max(1, tokens.length - 1 - Math.floor(r() * 2)));
    queueCombo(ai, tokens, 6 + Math.floor(r() * 4 * (1 - p.spacing)), p.confirm);
  });
  // mixups based on what the opponent does when guarding
  add(near && p.adapt > 0 ? 1.2 * p.adapt : near ? 0.3 : 0, () => {
    const standing = h.standG / (h.standG + h.crouchG);
    const roll = r();
    if (roll < standing * 0.6) queueCombo(ai, [r() < 0.5 ? 'd+HK' : 'd+LK'], 0, false); // low vs stand guard
    else if (roll < 0.75) queueCombo(ai, [r() < 0.5 ? 'f+HK' : 'd+HP'], 0, false); // overhead / mid vs crouch guard
    else queueCombo(ai, ['THROW'], 0, false); // throw vs turtle
  });
  // specials
  const sp = ['s1', 's2', 's3'].filter((k) => me.cd[k] <= 0);
  add(sp.length ? p.special * 6 : 0, () => {
    // choose a special that fits the distance
    const scored = sp.map((k) => {
      const m = moves[k];
      const reach = moveReachMax(m);
      let score = 1;
      if (m.projectile) score = far || mid ? 3 : 0.3;
      else if (m.counter) score = h.aggro > 2 ? 2.5 * p.adapt + 0.4 : 0.3;
      else if (m.grab) score = near ? 2.2 : 0;
      else if (reach >= d) score = 2;
      else score = 0.2;
      if (FIGHTERS[me.id].boss && me.phase2) score *= 1.3;
      return [score * (0.5 + r()), k];
    }).sort((a, b) => b[0] - a[0]);
    if (scored[0][0] < 0.5) { ai.plan.push({ f: 1, n: 10 }); return; }
    const k = scored[0][1];
    ai.plan.push(...parseToken(moves[k].input === 'SP' ? 'SP' : moves[k].input));
    ai.plan.push({ n: 4 });
  });
  // ultimate
  add(me.meter >= 100 && d < 2.0 ? 2 * p.ult : 0, () => { ai.plan.push({ k: IN.ULT, n: 1 }, { n: 8 }); });
  // power: unleash when full and someone is close; charge up when there's room to breathe
  const nearby = s.f.filter((o) => o !== me && !o.out && dist(me, o) < 2.4).length;
  add(me.power >= POWER_MAX && nearby ? 1.2 + nearby * 0.6 : 0, () => { ai.plan.push({ k: IN.CHARGE, n: 1 }, { n: 12 }); });
  add(me.power < POWER_MAX && far ? 1.0 + (1 - hpRatio) * 1.5 : 0, () => { ai.plan.push({ k: IN.CHARGE, n: 40 + Math.floor(r() * 80) }, { n: 2 }); });
  // guard / wait (defensive patience)
  add(near || mid ? p.guardBias * (h.aggro > 1.5 ? 2.2 : 1.1) : 0, () => {
    const lowGuess = h.low / (h.low + h.mid + h.high + h.over);
    ai.guard = 14 + Math.floor(r() * 22);
    ai.guardLow = r() < lowGuess * (0.5 + p.adapt);
  });
  // sidestep to bait linear moves
  add(p.sidestep > 0 && (near || mid) ? p.sidestep * 0.9 : 0, () => {
    ai.plan.push({ k: r() < 0.5 ? IN.SSU : IN.SSD, n: 1 }, { n: 12 });
    if (r() < p.spacing) queueCombo(ai, [r() < 0.5 ? 'HK' : 'HP'], 0, false);
  });
  // jump-ins (lower tiers love them)
  add(mid ? (1 - p.spacing) * 0.6 : 0, () => { ai.plan.push({ u: 1, f: 1, n: 2 }, { n: 12 }, { k: IN.HK, n: 1 }, { n: 20 }); });
  // random mistake / button mash
  add(p.mistake * 2, () => {
    const keys = [IN.LP, IN.HP, IN.LK, IN.HK];
    ai.plan.push({ k: keys[Math.floor(r() * 4)], n: 1 }, { n: 6 });
  });

  let total = 0;
  for (const [w] of W) total += w;
  let roll = r() * total;
  for (const [w, fn] of W) { roll -= w; if (roll <= 0) { fn(); return; } }
}
