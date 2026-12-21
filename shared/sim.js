// Deterministic fighting-game simulation. Fixed 60 Hz step, plain-JSON state.
// Used by the browser (offline career + local versus), and by the server (online authority
// and replay verification of career wins).
import {
  IN, INPUT_MASK, ROUND_FRAMES, ROUNDS_TO_WIN, MAX_ROUNDS, ARENA_RADIUS, BODY_RADIUS, PUSH_DIST, GRAVITY,
  STAND_HEIGHT, CROUCH_HEIGHT, METER_MAX, makeRng, clamp, dsincos,
} from './core.js';
import { FIGHTERS, movesFor, fighterMaxHp, walkSpeed } from './fighters.js';
import { aiThink, createAiState } from './ai.js';
import { POWERS, POWER_MAX, CHARGE_RATE, CHARGE_HEAL, CHARGE_HEAL_CAP, LOOT, LOOT_KINDS, cleanUpgrades } from './powers.js';

// Points scored inside a match (shown live, used as the tie-break and on leaderboards).
export const PTS = { dmg: 10, elim: 300, round: 500, perfect: 300, parry: 50, counter: 50, loot: 100, power: 50, match: 1000 };

const FREE = { idle: 1, crouch: 1 };
const PARRY_WINDOW = 6;
const BUFFER_FRAMES = 9;

function newFighter(slot, cfg) {
  const def = FIGHTERS[cfg.fighter];
  const up = cleanUpgrades(cfg.up);
  const maxHp = Math.round(fighterMaxHp(cfg.fighter, !!cfg.boss) * (1 + 0.05 * up.hp));
  return {
    slot, id: cfg.fighter, boss: !!cfg.boss, skin: cfg.skin || 'og', outfit: cfg.outfit || 'base', effect: cfg.effect || null, victory: cfg.victory || null,
    name: def.name, maxHp, hp: maxHp, stats: def.stats, walk: walkSpeed(cfg.fighter) * (1 + 0.04 * up.spd),
    up, upAtk: 1 + 0.04 * up.atk, upDef: 1 - 0.035 * up.def, upPwr: 1 + 0.15 * up.pwr,
    tgt: slot === 0 ? 1 : 0, out: false, pts: 0, power: 0, healed: 0, hs: 0, hv: [],
    pw: { t: 0 }, lb: { k: null, t: 0 }, shield: 0, lastAtk: -1,
    x: slot === 0 ? -1.7 : 1.7, z: 0, y: 0, vx: 0, vz: 0, vy: 0, fx: slot === 0 ? 1 : -1, fz: 0,
    st: 'intro', stf: 0, mv: null, mf: 0, hitMask: 0, connected: false, whiffed: false,
    crouch: false, guard: 0, airAttackUsed: false,
    combo: 0, comboDmg: 0, juggle: 0, meter: 0, cd: { s1: 0, s2: 0, s3: 0 },
    stunG: 0, stunImmune: 0, invuln: 0, armorUsed: false, parryWin: 0, parryCd: 0, dodgeCd: 0,
    prevIn: 0, inp: 0, buf: [], lastTapF: { f: -99, b: -99 }, side: slot === 0 ? -1 : 1,
    otgUsed: false, phase2: false, lastHitBy: null,
  };
}

// Normalise a match config to a player list. Accepts the 1v1 form { p1, p2, ai:[a,b] }
// or the free-for-all form { players:[{ fighter, skin, outfit, boss, up, ai }, ...] }.
export function matchPlayers(cfg) {
  if (Array.isArray(cfg.players)) return cfg.players.map((p) => ({ ...p, ai: p.ai || null }));
  return [cfg.p1, cfg.p2].map((p, i) => ({ ...p, ai: (cfg.ai && cfg.ai[i]) || null }));
}

export function createMatch(cfg) {
  const players = matchPlayers(cfg);
  const n = players.length;
  const s = {
    v: 2, seed: cfg.seed >>> 0, arena: cfg.arena || 'flagship', mode: cfg.mode || 'versus', n,
    frame: 0, phase: 'intro', pf: 0, round: 1, timer: ROUND_FRAMES, wins: players.map(() => 0), roundWinner: -1, winner: -1, over: false,
    f: players.map((p, i) => newFighter(i, p)), proj: [], events: [], hitstop: 0, freeze: 0, freezeWho: -1,
    camN: { x: 0, z: 1 }, cine: null, throwSeq: null, nextProjId: 1, loot: [], lootT: 0, nextLootId: 1,
    rngS: (cfg.seed ^ 0x9e3779b9) >>> 0,
    ai: players.map((p, i) => (p.ai ? createAiState(p.ai, cfg.seed + 11 + i * 12) : null)),
    stats: players.map(() => mkStats()), drawRounds: 0,
  };
  placeFighters(s);
  s.lootT = firstLootDelay(s);
  s.events.push({ t: 'intro' });
  return s;
}
function mkStats() {
  return { maxCombo: 0, dmg: 0, hits: 0, specials: 0, parries: 0, ults: 0, ultKO: false, perfect: 0, rounds: 0, counters: 0, throws: 0, points: 0, kills: 0, loot: 0, powers: 0, place: 0 };
}
function rnd(s) {
  const r = makeRng(s.rngS);
  const v = r.next();
  s.rngS = r.state;
  return v;
}
function addPts(s, f, n) {
  f.pts += n;
  s.stats[f.slot].points = f.pts;
}
const alive = (f) => !f.out && f.hp > 0;

const ev = (s, e) => s.events.push(e);
const dist2 = (a, b) => { const dx = b.x - a.x, dz = b.z - a.z; return Math.sqrt(dx * dx + dz * dz); };
const isAir = (f) => f.y > 0.001;

// ---------- input helpers ----------
// LEFT / RIGHT are screen directions. Pressing toward your target = forward, away from it = back
// (which also blocks); when the target is mostly in front of / behind you on screen, LEFT/RIGHT
// simply walk you left / right on screen.
// 360° movement: LEFT/RIGHT/IN_/OUT give a direction on the floor relative to the camera.
// Toward your target = forward, away = back (blocks); anything else circles around the target.
function dirs(s, f, inp) {
  const lr = (inp & IN.RIGHT ? 1 : 0) - (inp & IN.LEFT ? 1 : 0);
  const ud = (inp & IN.IN_ ? 1 : 0) - (inp & IN.OUT ? 1 : 0);
  const rx = s.camN.z, rz = -s.camN.x; // screen-right on the floor
  let mx = rx * lr - s.camN.x * ud, mz = rz * lr - s.camN.z * ud; // into the screen = -camN
  const ml = Math.sqrt(mx * mx + mz * mz);
  if (ml > 0) { mx /= ml; mz /= ml; }
  const dot = ml > 0 ? mx * f.fx + mz * f.fz : 0;
  const side = ml > 0 ? mx * f.fz - mz * f.fx : 0; // + = to the fighter's left
  return { fwd: dot > 0.35, back: dot < -0.35, moving: ml > 0, mx, mz, strafe: Math.abs(dot) <= 0.35 ? (side > 0 ? 1 : -1) : 0, lr, rx, rz, down: !!(inp & IN.DOWN), up: !!(inp & IN.UP) };
}
function bufHas(f, bit, frame, within = BUFFER_FRAMES) {
  for (let i = f.buf.length - 1; i >= 0; i--) {
    const e = f.buf[i];
    if (frame - e.f > within) break;
    if (e.b & bit) return e;
  }
  return null;
}
function bufTake(f, bit) {
  for (let i = f.buf.length - 1; i >= 0; i--) {
    if (f.buf[i].b & bit) { f.buf[i].b &= ~bit; return; }
  }
}

// ---------- move start ----------
function startMove(s, f, id) {
  const moves = movesFor(f.id);
  const m = moves[id];
  if (!m) return false;
  f.st = 'attack'; f.mv = id; f.mf = 0; f.hitMask = 0; f.hv = []; f.connected = false; f.armorUsed = false; f.whiffed = false;
  f.moveStartFrame = s.frame;
  if (m.crouch) f.crouch = true; else if (!m.air) f.crouch = false;
  if (m.kind === 'special') { f.cd[id] = m.cooldown; s.stats[f.slot].specials++; ev(s, { t: 'special', who: f.slot, id, name: m.name, vfx: m.vfx }); }
  else if (m.kind === 'ultimate') {
    f.meter = 0; s.stats[f.slot].ults++; s.freeze = s.n > 2 ? 24 : 45; s.freezeWho = f.slot;
    ev(s, { t: 'ult', who: f.slot, name: m.name, vfx: m.vfx });
  } else ev(s, { t: 'move', who: f.slot, id, kind: m.kind });
  return true;
}

function chooseCommand(s, f, d) {
  const fr = s.frame;
  const moves = movesFor(f.id);
  if (bufHas(f, IN.ULT, fr) && f.meter >= METER_MAX) { bufTake(f, IN.ULT); return 'ult'; }
  // simple controls: SPECIAL with a full Sole Meter fires the ultimate
  if (bufHas(f, IN.SP, fr) && f.meter >= METER_MAX && !isAir(f)) { bufTake(f, IN.SP); return 'ult'; }
  if (bufHas(f, IN.SP, fr)) {
    const id = d.fwd ? 's2' : d.back ? 's3' : 's1';
    bufTake(f, IN.SP);
    if (f.cd[id] <= 0) return id;
    ev(s, { t: 'cooldown', who: f.slot, id });
    return null;
  }
  const lp = bufHas(f, IN.LP, fr), lk = bufHas(f, IN.LK, fr), hp = bufHas(f, IN.HP, fr), hk = bufHas(f, IN.HK, fr);
  const pu = bufHas(f, IN.PUNCH, fr), ki = bufHas(f, IN.KICK, fr);
  if (((lp && lk) || (pu && ki)) && !isAir(f)) { bufTake(f, IN.LP | IN.PUNCH); bufTake(f, IN.LK | IN.KICK); return 'throw'; }
  if (isAir(f)) {
    if (f.airAttackUsed) return null;
    if (lp || hp || pu) { bufTake(f, IN.LP | IN.HP | IN.PUNCH); f.airAttackUsed = true; return 'airpunch'; }
    if (lk || hk || ki) { bufTake(f, IN.LK | IN.HK | IN.KICK); f.airAttackUsed = true; return 'airkick'; }
    return null;
  }
  // simple controls: direction + PUNCH / KICK picks the move
  if ((pu || ki) && !(lp || lk || hp || hk)) {
    const punch = pu && (!ki || pu.f >= ki.f);
    bufTake(f, punch ? IN.PUNCH : IN.KICK);
    if (punch) return d.down ? 'uppercut' : d.fwd ? 'lunge' : d.back ? 'power' : 'jab';
    return d.down ? 'bigsweep' : d.fwd ? 'roundhouse' : d.back ? 'frontkick' : 'lowkick';
  }
  // pick the most recent attack button
  const cand = [lp && ['LP', lp.f], hp && ['HP', hp.f], lk && ['LK', lk.f], hk && ['HK', hk.f]].filter(Boolean).sort((a, b) => b[1] - a[1]);
  if (!cand.length) return null;
  const btn = cand[0][0];
  bufTake(f, IN[btn]);
  if (d.down) return { LP: 'cjab', HP: 'uppercut', LK: 'sweep', HK: 'bigsweep' }[btn];
  if (d.fwd) return { LP: 'jab', HP: 'lunge', LK: 'frontkick', HK: 'axe' }[btn];
  return { LP: 'jab', HP: 'power', LK: 'lowkick', HK: 'roundhouse' }[btn] in moves ? { LP: 'jab', HP: 'power', LK: 'lowkick', HK: 'roundhouse' }[btn] : null;
}

// ---------- per-fighter control ----------
function control(s, f) {
  const inp = f.inp;
  const pressed = inp & ~f.prevIn;
  const d = dirs(s, f, inp);
  const fr = s.frame;

  // double-tap detection (forward / back)
  const fwdBit = f.side < 0 ? IN.RIGHT : IN.LEFT;
  const backBit = f.side < 0 ? IN.LEFT : IN.RIGHT;
  let dashF = false, dashB = false;
  if (pressed & fwdBit) { if (fr - f.lastTapF.f <= 12) dashF = true; f.lastTapF.f = fr; }
  if (pressed & backBit) { if (fr - f.lastTapF.b <= 12) dashB = true; f.lastTapF.b = fr; }

  // parry: fresh block press opens a short window
  if ((pressed & IN.BL) && f.parryCd <= 0 && (FREE[f.st] || f.st === 'blockstun' || f.st === 'walk')) { f.parryWin = PARRY_WINDOW; f.parryCd = 26; }

  // throw-tech
  if (f.st === 'thrown' && s.throwSeq && s.throwSeq.victim === f.slot) {
    if ((pressed & (IN.LP | IN.LK | IN.PUNCH | IN.KICK)) && s.throwSeq.t <= s.throwSeq.techWindow) {
      const a = s.f[s.throwSeq.attacker];
      s.throwSeq = null;
      for (const p of [a, f]) { p.st = 'blockstun'; p.stf = 16; p.mv = null; }
      pushApart(a, f, 0.12);
      ev(s, { t: 'tech', who: f.slot, x: (a.x + f.x) / 2, z: (a.z + f.z) / 2 });
    }
    return;
  }

  // dizzy mash
  if (f.st === 'dizzy' && (pressed & (IN.LP | IN.HP | IN.LK | IN.HK | IN.PUNCH | IN.KICK | IN.LEFT | IN.RIGHT))) f.stf = Math.max(0, f.stf - 3);
  // quick getup
  if (f.st === 'down' && f.stf < 26 && (pressed & (IN.LP | IN.HP | IN.LK | IN.HK | IN.PUNCH | IN.KICK | IN.UP))) f.stf = Math.min(f.stf, 2);

  // charging power: hold CHARGE; release (or fill up) to stop
  if (f.st === 'charge') {
    if (!(inp & IN.CHARGE) || f.power >= POWER_MAX) { f.st = 'idle'; if (f.power >= POWER_MAX) ev(s, { t: 'powerReady', who: f.slot }); }
    else {
      f.power = Math.min(POWER_MAX, f.power + CHARGE_RATE * f.upPwr);
      const heal = Math.min(f.maxHp * CHARGE_HEAL / 60, f.maxHp * CHARGE_HEAL_CAP - f.healed, f.maxHp - f.hp);
      if (heal > 0) { f.hp += heal; f.healed += heal; }
      f.vx *= 0.5; f.vz *= 0.5;
      return;
    }
  }

  // chain cancels
  if (f.st === 'attack' && f.connected) {
    const m = movesFor(f.id)[f.mv];
    if (m.chains && m.hits && m.hits.length && f.mf >= m.hits[0].at && f.mf <= m.total - 3) {
      for (const btn of ['LP', 'HP', 'LK', 'HK']) {
        const e = bufHas(f, IN[btn], fr, 12);
        if (e && e.f > f.moveStartFrame && m.chains[btn]) { bufTake(f, IN[btn]); startMove(s, f, m.chains[btn]); return; }
      }
      // simple controls auto-combo: mashing PUNCH / KICK follows the string (light or heavy follow-up)
      for (const [bit, a, b] of [[IN.PUNCH, 'LP', 'HP'], [IN.KICK, 'LK', 'HK']]) {
        const e = bufHas(f, bit, fr, 12);
        const next = m.chains[a] || m.chains[b];
        if (e && e.f > f.moveStartFrame && next) { bufTake(f, bit); startMove(s, f, next); return; }
      }
    }
  }
  // LP->LK (or LK->LP) within 2 frames converts to a throw
  if (f.st === 'attack' && f.mf <= 2 && (f.mv === 'jab' || f.mv === 'lowkick') && !isAir(f)) {
    const other = f.mv === 'jab' ? IN.LK | IN.KICK : IN.LP | IN.PUNCH;
    if (pressed & other) { startMove(s, f, 'throw'); return; }
  }
  // sidestep / dash may cancel into attacks after a few frames
  const cancelable = (f.st === 'sidestep' && f.stf <= 10) || (f.st === 'dash' && f.stf <= 12) || f.st === 'land' && f.stf <= 1;
  const free = FREE[f.st] || cancelable;
  const airFree = f.st === 'jump';

  if (airFree) {
    const cmd = chooseCommand(s, f, d);
    if (cmd && (cmd === 'airpunch' || cmd === 'airkick')) startMove(s, f, cmd);
    return;
  }
  if (!free) return;

  if ((inp & IN.CHARGE) && !isAir(f)) {
    if ((pressed & IN.CHARGE) && f.power >= POWER_MAX) { startPower(s, f); return; }
    if (f.power < POWER_MAX) {
      f.st = 'charge'; f.stf = 0; f.guard = 0; f.crouch = false; f.walking = 0;
      ev(s, { t: 'charge', who: f.slot });
      return;
    }
  }

  const cmd = chooseCommand(s, f, d);
  if (cmd) { startMove(s, f, cmd); return; }

  if ((pressed & IN.DODGE) && f.dodgeCd <= 0) {
    f.st = 'backdash'; f.stf = 20; f.invuln = Math.max(f.invuln, 9); f.dodgeCd = 50; f.dodgeInv = true;
    ev(s, { t: 'dodge', who: f.slot });
    return;
  }
  if (dashB) { f.st = 'backdash'; f.stf = 18; f.dodgeInv = false; ev(s, { t: 'step', who: f.slot }); return; }
  if (dashF) { f.st = 'dash'; f.stf = 16; ev(s, { t: 'step', who: f.slot }); return; }
  if (pressed & (IN.SSU | IN.SSD)) {
    f.st = 'sidestep'; f.stf = 18; f.ssDir = (pressed & IN.SSU) ? 1 : -1; ev(s, { t: 'step', who: f.slot }); return;
  }
  if (d.up && (pressed & IN.UP)) {
    f.st = 'prejump'; f.stf = 4; f.jumpDir = d.fwd ? 1 : d.back ? -1 : 0; f.jx = d.moving ? d.mx : 0; f.jz = d.moving ? d.mz : 0; return;
  }
  // stance & walking
  const blockBtn = !!(inp & IN.BL);
  f.crouch = d.down;
  f.st = d.down ? 'crouch' : 'idle';
  f.guard = 0;
  if (blockBtn || d.back) f.guard = d.down ? 2 : 1; // 1 = stand guard, 2 = crouch guard
  if (!d.down && !blockBtn && d.moving) {
    // walk exactly the way the player pressed, in any direction (facing stays locked on the target)
    const sp = f.walk * spdMul(f) * (d.fwd ? FIGHTERS[f.id].walk : d.back ? 0.8 : 0.92);
    f.vx = d.mx * sp; f.vz = d.mz * sp;
    f.walking = d.back ? -1 : d.strafe ? 2 : 1;
    f.strafe = d.strafe;
  } else { f.walking = 0; f.strafe = 0; }
}

function pushApart(a, b, amt) {
  let dx = b.x - a.x, dz = b.z - a.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  dx /= d; dz /= d;
  a.vx -= dx * amt; a.vz -= dz * amt; b.vx += dx * amt; b.vz += dz * amt;
}

// ---------- move execution ----------
function runMove(s, f, hitsOut) {
  const o = s.f[f.tgt];
  const moves = movesFor(f.id);
  const m = moves[f.mv];
  f.mf++;
  const mf = f.mf;
  // tracking: re-aim until first active frame
  const firstAt = m.hits && m.hits.length ? m.hits[0].at : (m.grab ? m.grab.at : 1);
  if (o && ((m.tracking && mf < firstAt) || mf === 1)) faceOpponent(f, o);
  if (m.invuln && mf >= m.invuln[0] && mf <= m.invuln[1]) f.invuln = Math.max(f.invuln, 1);
  // movement segments
  if (m.move) for (const seg of m.move) {
    if (mf >= seg.from && mf <= seg.to) {
      if (seg.fwd) { f.vx = f.fx * seg.fwd; f.vz = f.fz * seg.fwd; }
      if (seg.up && mf === seg.from) { f.vy = seg.up; f.y = Math.max(f.y, 0.01); }
    }
  }
  if (o && m.teleport && mf === m.teleport.at) teleportBehind(s, f, o);
  if (o && m.flank && mf === m.flank.at) flank(s, f, o);
  if (m.projectile && mf === m.projectile.at) spawnProjectile(s, f, m.projectile);
  if (m.grab && mf === m.grab.at) { if (o) tryGrab(s, f, o, m); else f.whiffed = true; }
  if (m.hits) for (let i = 0; i < m.hits.length; i++) {
    const h = m.hits[i];
    if (mf >= h.at && mf < h.at + h.len) {
      // melee hitboxes hit every fighter inside them (each victim once per hit)
      for (const d of s.f) if (d !== f && !d.out && !f.hv.includes(i * 1000 + d.slot)) hitsOut.push({ a: f, d, h, i, m });
    }
  }
  if (m.hits && m.hits.length && mf === m.hits[m.hits.length - 1].at + m.hits[m.hits.length - 1].len && !f.connected) f.whiffed = true;
  if (mf >= m.total) endMove(s, f);
}

function endMove(s, f) {
  f.mv = null; f.mf = 0;
  if (isAir(f)) { f.st = 'jump'; return; }
  f.st = f.crouch ? 'crouch' : 'idle';
  f.crouch = f.st === 'crouch' && !!(f.inp & IN.DOWN);
  if (!f.crouch) f.st = 'idle';
}

function teleportBehind(s, f, o) {
  let dx = o.x - f.x, dz = o.z - f.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  dx /= d; dz /= d;
  f.x = o.x + dx * 0.85; f.z = o.z + dz * 0.85; f.vx = 0; f.vz = 0;
  clampArena(f);
  faceOpponent(f, o);
  ev(s, { t: 'teleport', who: f.slot, x: f.x, z: f.z });
}
function flank(s, f, o) {
  let dx = o.x - f.x, dz = o.z - f.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  dx /= d; dz /= d;
  const px = -dz, pz = dx;
  f.x = o.x + px * 0.95 - dx * 0.2; f.z = o.z + pz * 0.95 - dz * 0.2;
  clampArena(f);
  faceOpponent(f, o);
  ev(s, { t: 'teleport', who: f.slot, x: f.x, z: f.z });
}

function spawnProjectile(s, f, p) {
  const id = s.nextProjId++;
  s.proj.push({ id, owner: f.slot, x: f.x + f.fx * 0.7, z: f.z + f.fz * 0.7, y: p.ground ? 0 : 1.1, vx: f.fx * p.speed, vz: f.fz * p.speed, life: p.life, hit: p.hit, ground: !!p.ground, fighter: f.id });
  ev(s, { t: 'proj', who: f.slot, id });
}

function tryGrab(s, f, o, m) {
  const g = m.grab;
  const d = dist2(f, o);
  const ok = !s.throwSeq && !o.out && d <= g.range + 0.15 && !isAir(o) && o.invuln <= 0 && !['down', 'getup', 'thrown', 'ultVictim', 'ko', 'air', 'ultSeq', 'throwing'].includes(o.st) && (g.command || !o.crouch);
  if (!ok) { f.whiffed = true; return; }
  f.connected = true;
  f.st = 'throwing'; f.stf = 40;
  o.st = 'thrown'; o.stf = 40; o.mv = null; o.guard = 0;
  s.throwSeq = { attacker: f.slot, victim: o.slot, t: 0, techWindow: g.techWindow, dmg: g.dmg, name: m.name, command: !!g.command };
  ev(s, { t: 'grab', who: f.slot, name: m.name, x: o.x, z: o.z });
}

// ---------- damage ----------
function calcDamage(s, a, d, h, m, opts = {}) {
  const atkMul = (0.7 + (a.stats.attack / 100) * 0.6) * a.upAtk * dmgBuff(a);
  const defMul = (1.2 - (d.stats.defense / 100) * 0.4) * d.upDef * defBuff(d) * (d.st === 'charge' ? 1.2 : 1);
  let dmg = h.dmg * atkMul * defMul;
  if (m && (m.kind === 'special' || m.kind === 'ultimate')) dmg *= 0.75 + (a.stats.special / 100) * 0.5;
  if (opts.combo && a.combo >= 2) dmg *= Math.max(0.35, 1 - 0.09 * (a.combo - 1));
  if (opts.air) dmg *= 0.85;
  if (opts.counter) dmg *= 1.2;
  if (d.phase2) dmg *= 0.9;
  return Math.round(dmg * 10) / 10;
}

function applyDamage(s, a, d, dmg, canKO = true) {
  if (!canKO && d.hp - dmg < 1) dmg = Math.max(0, d.hp - 1);
  if (d.shield > 0 && d.lb.k === 'shield' && d.lb.t > 0) {
    const absorbed = Math.min(d.shield, dmg);
    d.shield -= absorbed; dmg -= absorbed;
    if (d.shield <= 0) { d.lb = { k: null, t: 0 }; ev(s, { t: 'shieldBreak', who: d.slot }); }
  }
  d.hp = Math.max(0, d.hp - dmg);
  a.meter = Math.min(METER_MAX, a.meter + dmg * 0.9);
  d.meter = Math.min(METER_MAX, d.meter + dmg * 0.65);
  if (a.st !== 'power') a.power = Math.min(POWER_MAX, a.power + dmg * 0.3);
  d.power = Math.min(POWER_MAX, d.power + dmg * 0.2);
  const steal = a.pw.t > 0 ? POWERS[a.id].buff.steal || 0 : 0;
  if (steal && a !== d) a.hp = Math.min(a.maxHp, a.hp + dmg * steal);
  if (a !== d) { d.lastAtk = a.slot; addPts(s, a, Math.round(dmg * PTS.dmg)); }
  s.stats[a.slot].dmg += dmg;
  if (d.boss && !d.phase2 && d.hp <= d.maxHp * 0.5) { d.phase2 = true; ev(s, { t: 'phase2', who: d.slot }); }
  return dmg;
}

function hitValid(s, hit) {
  const { a, d, h, m } = hit;
  if (a.st !== 'attack' || a.mv !== m.id || d.out || d.hp <= 0) return false;
  // geometry
  const cx = a.x + a.fx * h.reach, cz = a.z + a.fz * h.reach, cy = a.y + h.h;
  const dx = d.x - cx, dz = d.z - cz;
  const horiz = Math.sqrt(dx * dx + dz * dz);
  if (horiz > h.radius + BODY_RADIUS) return false;
  const top = d.y + (d.st === 'down' ? 0.45 : d.st === 'air' ? 1.3 : d.crouch ? CROUCH_HEIGHT : STAND_HEIGHT);
  if (cy < d.y - h.radius || cy > top + h.radius) return false;
  if (d.invuln > 0 || ['getup', 'thrown', 'ultVictim', 'ko', 'throwing', 'ultSeq'].includes(d.st)) return false;
  if (d.st === 'down' && (!h.otg || d.otgUsed)) return false;
  const dm = d.st === 'attack' ? movesFor(d.id)[d.mv] : null;
  if (dm && dm.lowInvuln && h.level === 'low' && d.mf >= dm.lowInvuln[0] && d.mf <= dm.lowInvuln[1]) return false;
  return true;
}

function resolveHit(s, hit) {
  const { a, d, h, i, m } = hit;
  a.hitMask |= 1 << i;
  a.hv.push(i * 1000 + d.slot);
  a.connected = true;
  strike(s, a, d, h, m, false);
}

// shared by melee hits and projectiles
function strike(s, a, d, h, m, isProj) {
  const mid = { x: (a.x + d.x) / 2, y: d.y + (h.h || 1), z: (a.z + d.z) / 2 };
  if (isProj) { mid.x = d.x; mid.z = d.z; }
  const dm = d.st === 'attack' ? movesFor(d.id)[d.mv] : null;
  // counter stance
  if (dm && dm.counter && d.mf >= dm.counter[0] && d.mf <= dm.counter[1] && m.kind !== 'ultimate') {
    if (!isProj && dm.counterTeleport) teleportBehind(s, d, a);
    const ch = dm.counterHit;
    const dmg = calcDamage(s, d, a, ch, dm, {});
    applyDamage(s, d, a, dmg);
    a.mv = null; knock(s, d, a, ch, true);
    d.st = 'idle'; d.mv = null; d.stf = 0; d.invuln = 10; d.vx = 0; d.vz = 0;
    s.stats[d.slot].counters++;
    addPts(s, d, PTS.counter);
    stop(s, a, d, 14);
    ev(s, { t: 'counter', who: d.slot, name: dm.name, x: a.x, y: 1.1, z: a.z, dmg });
    return;
  }
  // parry
  if (d.parryWin > 0 && (FREE[d.st] || d.st === 'blockstun') && !isAir(d) && m.kind !== 'ultimate') {
    d.parryWin = 0;
    d.meter = Math.min(METER_MAX, d.meter + 10);
    s.stats[d.slot].parries++;
    addPts(s, d, PTS.parry);
    if (!isProj) { a.st = 'parried'; a.stf = 26; a.mv = null; a.vx = 0; a.vz = 0; }
    d.st = 'idle'; d.stf = 0;
    stop(s, a, d, 10);
    ev(s, { t: 'parry', who: d.slot, x: mid.x, y: mid.y, z: mid.z });
    return;
  }
  // armor
  if (dm && dm.armor && d.mf >= dm.armor[0] && d.mf <= dm.armor[1] && !d.armorUsed && m.kind !== 'ultimate') {
    d.armorUsed = true;
    const dmg = calcDamage(s, a, d, h, m, {}) * 0.7;
    applyDamage(s, a, d, dmg);
    stop(s, a, d, 8);
    ev(s, { t: 'armor', who: d.slot, x: mid.x, y: mid.y, z: mid.z, dmg });
    return;
  }
  // block
  const canBlock = (FREE[d.st] || d.st === 'blockstun') && !isAir(d) && d.guard > 0;
  if (canBlock) {
    const standing = d.guard === 1;
    const blocks = standing ? h.level !== 'low' : h.level === 'low';
    if (blocks) {
      const chipF = m.kind === 'ultimate' ? 0.25 : m.kind === 'special' || isProj ? 0.14 : 0.04;
      const dmg = calcDamage(s, a, d, h, m, {}) * chipF;
      applyDamage(s, a, d, Math.round(dmg * 10) / 10, m.kind === 'ultimate');
      d.meter = Math.min(METER_MAX, d.meter + 2);
      d.st = 'blockstun'; d.stf = h.bs; d.mv = null;
      const kb = Math.max(0.03, Math.abs(h.kb) * 0.6 + 0.03);
      const ux = isProj ? Math.sign(d.x - a.x) || 1 : a.fx, uz = isProj ? 0 : a.fz;
      if (isProj) { const pd = Math.sqrt((d.x - a.x) ** 2 + (d.z - a.z) ** 2) || 1; d.vx = ((d.x - a.x) / pd) * kb; d.vz = ((d.z - a.z) / pd) * kb; }
      else { d.vx = ux * kb; d.vz = uz * kb; }
      stop(s, a, d, 5);
      a.combo = 0;
      ev(s, { t: 'block', who: d.slot, x: mid.x, y: mid.y, z: mid.z, low: h.level === 'low', heavy: h.dmg >= 10 });
      return;
    }
  }
  // clean hit
  const wasComboable = ['hitstun', 'air', 'down', 'dizzy', 'crumple', 'wall'].includes(d.st);
  const counter = !!(dm && dm.hits && dm.hits.length && d.mf < dm.hits[0].at);
  if (wasComboable && a.lastComboTarget === d.slot) a.combo++; else a.combo = 1;
  a.lastComboTarget = d.slot;
  const air = d.st === 'air' || isAir(d);
  let dmg = calcDamage(s, a, d, h, m, { combo: true, air, counter });
  if (d.st === 'down') { dmg *= 0.6; d.otgUsed = true; }
  if (d.st === 'dizzy') { d.stunImmune = 600; }
  applyDamage(s, a, d, dmg);
  s.stats[a.slot].hits++;
  if (a.combo > s.stats[a.slot].maxCombo) s.stats[a.slot].maxCombo = a.combo;
  if (counter) { s.stats[a.slot].counters++; addPts(s, a, PTS.counter); }
  d.stunG += dmg + (h.stun || 0);
  d.mv = null;
  d.lastHitBy = m.kind;
  if (m.cinematic && !wasComboable && !s.cine && d.hp > 0) {
    // ultimate cinematic lock
    a.st = 'ultSeq'; a.stf = 0; a.mv = m.id;
    d.st = 'ultVictim'; d.stf = 0; d.vx = d.vz = a.vx = a.vz = 0;
    s.cine = { a: a.slot, d: d.slot, t: 0, hits: m.cinematic.hits, every: m.cinematic.every, dmg: m.cinematic.dmg, final: m.cinematic.final, n: 0, name: m.name };
    ev(s, { t: 'ultHit', who: a.slot, x: mid.x, y: mid.y, z: mid.z });
    stop(s, a, d, 10);
    return;
  }
  knock(s, a, d, h, false, counter, isProj);
  stop(s, a, d, Math.min(13, 6 + Math.floor(h.dmg / 3) + (counter ? 3 : 0)));
  ev(s, { t: 'hit', who: a.slot, d: d.slot, x: mid.x, y: mid.y, z: mid.z, dmg, level: h.level, heavy: h.dmg >= 10 || !!h.kd || h.launch > 0, counter, combo: a.combo, kind: m.kind, proj: !!isProj, fighter: a.id });
}

function knock(s, a, d, h, forceKd, counter, isProj) {
  let ux = a.fx, uz = a.fz;
  if (isProj) { const pd = Math.sqrt((d.x - a.x) ** 2 + (d.z - a.z) ** 2) || 1; ux = (d.x - a.x) / pd; uz = (d.z - a.z) / pd; }
  const kb = h.kb;
  d.vx = ux * kb; d.vz = uz * kb;
  const airborne = isAir(d) || d.st === 'air';
  if (h.launch > 0 || (airborne && d.st !== 'down')) {
    d.juggle++;
    d.st = 'air';
    if (d.juggle > 6) d.vy = Math.min(d.vy, -0.02);
    else d.vy = h.launch > 0 && !airborne ? h.launch : Math.max(0.05, 0.13 - d.juggle * 0.018);
    d.y = Math.max(d.y, 0.02);
    d.kdPending = true;
  } else if (h.kd || forceKd) {
    d.st = 'air'; d.vy = 0.1; d.y = Math.max(d.y, 0.02); d.kdPending = true;
  } else {
    d.st = 'hitstun'; d.stf = h.ks + (counter ? 8 : 0);
    d.crouch = d.crouch && h.level === 'low';
  }
  if (h.wall && Math.sqrt(d.x * d.x + d.z * d.z) > ARENA_RADIUS - 2.2) d.wallPending = 1;
}

// ---------- projectiles ----------
function stepProjectiles(s) {
  for (const p of s.proj) {
    p.x += p.vx; p.z += p.vz; p.life--;
    if (Math.sqrt(p.x * p.x + p.z * p.z) > ARENA_RADIUS + 0.5) p.life = 0;
  }
  // projectile clashes
  for (let i = 0; i < s.proj.length; i++) for (let j = i + 1; j < s.proj.length; j++) {
    const a = s.proj[i], b = s.proj[j];
    if (a.owner !== b.owner && a.life > 0 && b.life > 0 && Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 0.6) {
      a.life = 0; b.life = 0; ev(s, { t: 'clash', x: (a.x + b.x) / 2, y: 1, z: (a.z + b.z) / 2 });
    }
  }
  for (const p of s.proj) {
    if (p.life <= 0) continue;
    const a = s.f[p.owner];
    for (const d of s.f) {
      if (d === a || d.out || d.hp <= 0 || p.life <= 0) continue;
      if (d.invuln > 0 || ['getup', 'thrown', 'ultVictim', 'ko', 'down', 'ultSeq', 'throwing'].includes(d.st)) continue;
      const dx = d.x - p.x, dz = d.z - p.z;
      if (Math.sqrt(dx * dx + dz * dz) > p.hit.radius + BODY_RADIUS) continue;
      const top = d.y + (d.st === 'air' ? 1.3 : d.crouch ? CROUCH_HEIGHT : STAND_HEIGHT);
      const py = p.ground ? 0.3 : p.y;
      if (py < d.y - p.hit.radius || py > top + p.hit.radius) continue;
      const dm = d.st === 'attack' ? movesFor(d.id)[d.mv] : null;
      if (dm && dm.lowInvuln && p.hit.level === 'low' && d.mf >= dm.lowInvuln[0] && d.mf <= dm.lowInvuln[1]) continue;
      p.life = 0;
      const m = { kind: 'special', id: 'proj', name: 'projectile' };
      strike(s, a, d, p.hit, m, true);
      ev(s, { t: 'projEnd', id: p.id, x: p.x, z: p.z });
    }
  }
  s.proj = s.proj.filter((p) => p.life > 0);
}

// ---------- physics ----------
function faceOpponent(f, o) {
  let dx = o.x - f.x, dz = o.z - f.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 0.0001) return;
  f.fx = dx / d; f.fz = dz / d;
}
function clampArena(f) {
  const r = Math.sqrt(f.x * f.x + f.z * f.z);
  if (r > ARENA_RADIUS) { f.x = (f.x / r) * ARENA_RADIUS; f.z = (f.z / r) * ARENA_RADIUS; return true; }
  return false;
}

function physics(s, f) {
  const spm = spdMul(f);
  // states with their own movement
  if (f.st === 'sidestep') {
    // perpendicular to facing; +1 = into the screen (away from camera)
    const px = -s.camN.x * f.ssDir, pz = -s.camN.z * f.ssDir;
    const sp = 0.035 + 0.06 * (f.stf / 18);
    f.vx = px * sp; f.vz = pz * sp;
  } else if (f.st === 'dash') {
    const sp = (0.03 + 0.09 * (f.stf / 16)) * spm;
    f.vx = f.fx * sp; f.vz = f.fz * sp;
  } else if (f.st === 'backdash') {
    const sp = 0.02 + 0.1 * (f.stf / 20);
    f.vx = -f.fx * sp; f.vz = -f.fz * sp;
  }
  f.x += f.vx; f.z += f.vz;
  if (isAir(f) || f.vy > 0) {
    f.y += f.vy; f.vy -= GRAVITY;
    if (f.y <= 0) {
      f.y = 0; f.vy = 0;
      if (f.st === 'air') {
        if (f.kdPending || true) { f.st = 'down'; f.stf = 40; f.kdPending = false; f.juggle = 0; ev(s, { t: 'land', who: f.slot, heavy: true, x: f.x, z: f.z }); }
      } else if (f.st === 'jump') { f.st = 'land'; f.stf = 4; f.airAttackUsed = false; ev(s, { t: 'land', who: f.slot, x: f.x, z: f.z }); }
      else if (f.st === 'attack') {
        const m = movesFor(f.id)[f.mv];
        if (m && m.air) { f.st = 'land'; f.stf = 8; f.mv = null; f.airAttackUsed = false; ev(s, { t: 'land', who: f.slot, x: f.x, z: f.z }); }
      }
    }
  }
  // friction on ground
  const grounded = !isAir(f);
  if (grounded && !['sidestep', 'dash', 'backdash'].includes(f.st)) {
    const fr = f.st === 'ko' ? 0.85 : f.st === 'attack' ? 0.8 : f.st === 'hitstun' || f.st === 'blockstun' ? 0.86 : f.st === 'down' ? 0.8 : 0.6;
    f.vx *= fr; f.vz *= fr;
  } else if (!grounded) { f.vx *= 0.985; f.vz *= 0.985; }
  const hitWall = clampArena(f);
  if (hitWall && f.wallPending && (f.st === 'air' || f.st === 'hitstun')) {
    f.wallPending = 0; f.st = 'wall'; f.stf = 34; f.vx = f.vz = 0; f.vy = 0; f.y = Math.max(0, f.y);
    ev(s, { t: 'wall', who: f.slot, x: f.x, y: 1.1, z: f.z });
  }
}

function pushboxes(s) {
  const n = s.f.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pushPair(s, s.f[i], s.f[j]);
}
function pushPair(s, a, b) {
  if (a.out || b.out) return;
  if (Math.abs(a.y - b.y) > 1.1) return;
  if (a.st === 'ultVictim' || b.st === 'ultVictim') return;
  let dx = b.x - a.x, dz = b.z - a.z;
  let d = Math.sqrt(dx * dx + dz * dz);
  if (d >= PUSH_DIST) return;
  if (d < 0.0001) { dx = s.camN.z; dz = -s.camN.x; d = 1; }
  else { dx /= d; dz /= d; }
  const push = (PUSH_DIST - d) / 2;
  a.x -= dx * push; a.z -= dz * push; b.x += dx * push; b.z += dz * push;
  if (clampArena(a)) { b.x = a.x + dx * PUSH_DIST; b.z = a.z + dz * PUSH_DIST; clampArena(b); }
  if (clampArena(b)) { a.x = b.x - dx * PUSH_DIST; a.z = b.z - dz * PUSH_DIST; clampArena(a); }
}

// The shared camera looks across the two fighters that are furthest apart (in 1v1: the two fighters).
function updateCamera(s) {
  let a = null, b = null, best = -1;
  const live = s.f.filter((f) => !f.out);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const d = dist2(live[i], live[j]);
    if (d > best) { best = d; a = live[i]; b = live[j]; }
  }
  if (a && b) {
    let ax = b.x - a.x, az = b.z - a.z;
    const d = Math.sqrt(ax * ax + az * az);
    if (d > 0.05) {
      ax /= d; az /= d;
      let px = -az, pz = ax;
      if (px * s.camN.x + pz * s.camN.z < 0) { px = -px; pz = -pz; }
      const k = s.n > 2 ? 0.02 : 0.1; // smooth (still deterministic); slower in brawls
      let nx = s.camN.x * (1 - k) + px * k, nz = s.camN.z * (1 - k) + pz * k;
      const nl = Math.sqrt(nx * nx + nz * nz) || 1;
      s.camN.x = nx / nl; s.camN.z = nz / nl;
    }
  }
  // screen side relative to each fighter's own target (decides which way is "forward")
  const rx = s.camN.z, rz = -s.camN.x;
  for (const f of s.f) {
    const o = s.f[f.tgt];
    if (!o || o === f) continue;
    const sd = (f.x - o.x) * rx + (f.z - o.z) * rz;
    if (Math.abs(sd) > 0.1) f.side = sd < 0 ? -1 : 1;
  }
  if (s.n === 2 && s.f[0].side === s.f[1].side) s.f[1].side = -s.f[0].side;
}

// Each fighter targets the nearest opponent still standing (sticky, so targets don't flicker).
function updateTargets(s) {
  for (const f of s.f) {
    if (f.out) continue;
    let cur = s.f[f.tgt];
    if (!cur || cur === f || cur.out) cur = null;
    let best = null, bd = 1e9;
    for (const o of s.f) {
      if (o === f || o.out) continue;
      const d = dist2(f, o);
      if (d < bd) { bd = d; best = o; }
    }
    if (!best) continue;
    if (!cur || (best !== cur && bd < dist2(f, cur) - 0.8)) f.tgt = best.slot;
  }
}

// ---------- timers per fighter ----------
function tickFighter(s, f) {
  const o = s.f[f.lastAtk] || s.f[f.tgt] || f;
  if (f.invuln > 0) f.invuln--;
  if (f.pw.t > 0) {
    f.pw.t--;
    const rg = POWERS[f.id].buff.regen || 0;
    if (rg && f.hp > 0 && !f.out) f.hp = Math.min(f.maxHp, f.hp + (f.maxHp * rg) / 60);
  }
  if (f.lb.t > 0 && --f.lb.t <= 0) { f.lb = { k: null, t: 0 }; f.shield = 0; }
  if (f.parryWin > 0) f.parryWin--;
  if (f.parryCd > 0) f.parryCd--;
  if (f.dodgeCd > 0) f.dodgeCd--;
  if (f.stunImmune > 0) f.stunImmune--;
  const cdRate = (f.phase2 ? 2 : 1) * (f.pw.t > 0 ? POWERS[f.id].buff.cd || 1 : 1);
  for (const k of ['s1', 's2', 's3']) if (f.cd[k] > 0) f.cd[k] = Math.max(0, f.cd[k] - cdRate);
  f.stunG = Math.max(0, f.stunG - 0.07);
  switch (f.st) {
    case 'hitstun': case 'blockstun': case 'wall':
      if (--f.stf <= 0) {
        if (f.st === 'hitstun' && f.stunG >= 34 + f.maxHp * 0.12 && f.stunImmune <= 0) {
          f.st = 'dizzy'; f.stf = 100; f.stunG = 0; f.stunImmune = 900; ev(s, { t: 'dizzy', who: f.slot });
        } else if (f.st === 'wall') { f.st = 'air'; f.vy = 0.02; f.y = Math.max(0.02, f.y); }
        else { f.st = (f.inp & IN.DOWN) ? 'crouch' : 'idle'; f.crouch = f.st === 'crouch'; }
        if (o.lastComboTarget === f.slot && f.st !== 'air') o.combo = 0;
      }
      break;
    case 'dizzy': if (--f.stf <= 0) { f.st = 'idle'; } break;
    case 'parried': if (--f.stf <= 0) f.st = 'idle'; break;
    case 'down':
      if (--f.stf <= 0) { f.st = 'getup'; f.stf = 22; f.invuln = 22; f.otgUsed = false; o.combo = 0; }
      break;
    case 'getup': if (--f.stf <= 0) f.st = 'idle'; break;
    case 'power': stepPower(s, f); break;
    case 'land': if (--f.stf <= 0) f.st = 'idle'; break;
    case 'sidestep': case 'dash': case 'backdash':
      if (--f.stf <= 0) { f.st = 'idle'; f.dodgeInv = false; } break;
    case 'prejump':
      if (--f.stf <= 0) {
        f.st = 'jump'; f.vy = 0.165; f.y = 0.01; f.airAttackUsed = false;
        // jump the way you were moving (any direction), or straight up when standing
        f.vx = (f.jx || 0) * 0.045; f.vz = (f.jz || 0) * 0.045;
        ev(s, { t: 'jump', who: f.slot });
      }
      break;
  }
  if (f.st !== 'attack' && f.st !== 'ultSeq') f.mv = f.st === 'attack' ? f.mv : null;
}

// ---------- powers & shockwaves ----------
function startPower(s, f) {
  const P = POWERS[f.id];
  f.power = 0;
  f.st = 'power'; f.stf = 0; f.mv = null; f.invuln = Math.max(f.invuln, 30); f.vx = f.vz = 0; f.guard = 0;
  s.stats[f.slot].powers++;
  addPts(s, f, PTS.power);
  ev(s, { t: 'power', who: f.slot, name: P.name, color: P.color });
}
function stepPower(s, f) {
  const P = POWERS[f.id];
  f.stf++;
  if (f.stf === 18) {
    if (P.burst) burst(s, f, P.burst.r, P.burst.dmg, !!P.burst.launch, P.color);
    if (P.heal) f.hp = Math.min(f.maxHp, f.hp + f.maxHp * P.heal);
    if (P.reset) f.cd = { s1: 0, s2: 0, s3: 0 };
    if (P.dur) f.pw = { t: P.dur };
  }
  if (f.stf >= 36) { f.st = 'idle'; f.stf = 0; }
}
// shockwave around fighter f: hits every other fighter inside radius r
function burst(s, f, r, dmg, launch, color) {
  ev(s, { t: 'burst', who: f.slot, x: f.x, z: f.z, r, color });
  const h = { dmg, level: 'mid', h: 1, kb: 0.13, ks: 28, bs: 16, launch: launch ? 0.2 : 0, kd: true, radius: r };
  const m = { kind: 'special', id: 'burst', name: 'shockwave' };
  for (const d of s.f) {
    if (d === f || d.out || d.hp <= 0 || d.invuln > 0) continue;
    if (['thrown', 'ultVictim', 'ko', 'down', 'getup', 'ultSeq', 'throwing'].includes(d.st)) continue;
    if (dist2(f, d) > r + BODY_RADIUS) continue;
    strike(s, f, d, h, m, true);
  }
}
const dmgBuff = (f) => (f.pw.t > 0 ? POWERS[f.id].buff.dmg || 1 : 1) * (f.lb.t > 0 && f.lb.k === 'gold' ? 1.35 : 1);
const defBuff = (f) => (f.pw.t > 0 ? POWERS[f.id].buff.def || 1 : 1);
const spdMul = (f) => (f.pw.t > 0 ? POWERS[f.id].buff.spd || 1 : 1) * (f.lb.t > 0 && f.lb.k === 'boost' ? 1.45 : 1);
function stop(s, a, d, n) {
  a.hs = Math.max(a.hs, n);
  d.hs = Math.max(d.hs, n);
}

// ---------- loot ----------
function firstLootDelay(s) { return 420 + Math.floor(rnd(s) * 480); }
function stepLoot(s) {
  const live = s.f.filter(alive);
  if (--s.lootT <= 0) {
    const max = 1 + Math.ceil(s.n / 3);
    if (s.loot.length < max && live.length) {
      // drop near the action: around the fighters' centre, inside the ring
      let cx = 0, cz = 0;
      for (const f of live) { cx += f.x; cz += f.z; }
      cx /= live.length; cz /= live.length;
      let x = 0, z = 0;
      for (let k = 0; k < 8; k++) {
        x = cx + (rnd(s) * 2 - 1) * 3.2; z = cz + (rnd(s) * 2 - 1) * 3.2;
        if (Math.sqrt(x * x + z * z) < ARENA_RADIUS - 1.4 && live.every((f) => Math.sqrt((f.x - x) ** 2 + (f.z - z) ** 2) > 1.2)) break;
      }
      const r = Math.sqrt(x * x + z * z);
      if (r > ARENA_RADIUS - 1.4) { x *= (ARENA_RADIUS - 1.4) / r; z *= (ARENA_RADIUS - 1.4) / r; }
      const k = LOOT_KINDS[Math.floor(rnd(s) * LOOT_KINDS.length)];
      const item = { id: s.nextLootId++, k, x, z, t: 60 * 15 };
      s.loot.push(item);
      ev(s, { t: 'lootDrop', id: item.id, k, x, z });
    }
    s.lootT = Math.floor((480 + rnd(s) * 600) / Math.max(1, Math.sqrt(s.n / 2)));
  }
  for (const it of s.loot) {
    it.t--;
    // nearest standing fighter on the ground pulls the loot in (magnet), touching it takes it
    let best = null, bd = 1.9;
    for (const f of live) {
      if (isAir(f) || ['thrown', 'ultVictim', 'ko', 'down', 'ultSeq', 'throwing'].includes(f.st)) continue;
      const d = Math.sqrt((f.x - it.x) ** 2 + (f.z - it.z) ** 2);
      if (d < bd) { bd = d; best = f; }
    }
    if (!best) continue;
    if (bd < 0.6) { grantLoot(s, best, it); it.t = 0; continue; }
    it.x += ((best.x - it.x) / bd) * 0.05; it.z += ((best.z - it.z) / bd) * 0.05;
  }
  const gone = s.loot.filter((it) => it.t <= 0);
  for (const it of gone) if (!it.taken) ev(s, { t: 'lootGone', id: it.id });
  s.loot = s.loot.filter((it) => it.t > 0);
}
function grantLoot(s, f, it) {
  const L = LOOT[it.k];
  it.taken = true;
  s.stats[f.slot].loot++;
  addPts(s, f, PTS.loot);
  ev(s, { t: 'loot', who: f.slot, id: it.id, k: it.k, name: L.name, x: it.x, z: it.z });
  if (L.dur) { f.lb = { k: it.k, t: L.dur }; f.shield = it.k === 'shield' ? 35 : 0; }
  else if (it.k === 'insole') f.hp = Math.min(f.maxHp, f.hp + f.maxHp * 0.3);
  else if (it.k === 'hype') { f.meter = METER_MAX; f.power = Math.min(POWER_MAX, f.power + 50); }
  else if (it.k === 'quake') burst(s, f, 2.8, 12, false, L.color);
}

function stepThrow(s) {
  const t = s.throwSeq;
  if (!t) return;
  t.t++;
  const a = s.f[t.attacker], d = s.f[t.victim];
  // hold victim in front of attacker
  d.x = a.x + a.fx * 0.75; d.z = a.z + a.fz * 0.75; d.vx = d.vz = 0;
  if (t.t === 28) {
    const dmg = calcDamage(s, a, d, { dmg: t.dmg }, { kind: t.command ? 'special' : 'throw' }, {});
    applyDamage(s, a, d, dmg);
    s.stats[a.slot].throws++;
    d.st = 'air'; d.vy = 0.12; d.y = 0.05; d.kdPending = true; d.vx = a.fx * 0.07; d.vz = a.fz * 0.07;
    stop(s, a, d, 10);
    ev(s, { t: 'hit', who: a.slot, d: d.slot, x: d.x, y: 1.0, z: d.z, dmg, level: 'mid', heavy: true, combo: 1, kind: 'throw', fighter: a.id });
  }
  if (t.t >= 36) { if (a.st === 'throwing') { a.st = 'idle'; a.mv = null; } s.throwSeq = null; }
}

function stepCine(s) {
  const c = s.cine;
  if (!c) return;
  c.t++;
  const a = s.f[c.a], d = s.f[c.d];
  d.x = a.x + a.fx * 0.85; d.z = a.z + a.fz * 0.85; d.y = 0; d.vx = d.vz = 0;
  const m = movesFor(a.id).ult;
  if (c.n < c.hits && c.t % c.every === 0) {
    c.n++;
    a.combo++;
    const dmg = calcDamage(s, a, d, { dmg: c.dmg }, m, {});
    applyDamage(s, a, d, dmg);
    if (a.combo > s.stats[a.slot].maxCombo) s.stats[a.slot].maxCombo = a.combo;
    ev(s, { t: 'hit', who: a.slot, d: d.slot, x: d.x, y: 1.1 + ((c.n * 7) % 5) * 0.08, z: d.z, dmg, level: 'mid', heavy: false, combo: a.combo, kind: 'ultimate', cine: true, fighter: a.id });
  } else if (c.n >= c.hits && c.t >= c.hits * c.every + 14) {
    a.combo++;
    const dmg = calcDamage(s, a, d, { dmg: c.final }, m, {});
    applyDamage(s, a, d, dmg);
    if (a.combo > s.stats[a.slot].maxCombo) s.stats[a.slot].maxCombo = a.combo;
    if (d.hp <= 0) s.stats[a.slot].ultKO = true;
    d.st = 'air'; d.vy = 0.2; d.y = 0.05; d.kdPending = true; d.vx = a.fx * 0.1; d.vz = a.fz * 0.1;
    a.st = 'idle'; a.mv = null; a.stf = 0;
    stop(s, a, d, 16);
    ev(s, { t: 'hit', who: a.slot, d: d.slot, x: d.x, y: 1.2, z: d.z, dmg, level: 'mid', heavy: true, combo: a.combo, kind: 'ultimate', final: true, fighter: a.id });
    ev(s, { t: 'ultEnd', who: a.slot });
    s.cine = null;
  }
}

// ---------- rounds ----------
// Place fighters for a round: 1v1 on a line across the screen, brawls on a ring.
function placeFighters(s) {
  const rx = s.camN.z, rz = -s.camN.x; // screen right
  const nx = s.camN.x, nz = s.camN.z; // toward camera
  const n = s.f.length;
  if (n === 2) {
    s.f[0].x = -1.7 * rx; s.f[0].z = -1.7 * rz; s.f[1].x = 1.7 * rx; s.f[1].z = 1.7 * rz;
  } else {
    const R = clamp(1.3 + 0.42 * n, 2.4, ARENA_RADIUS - 1.6);
    s.f.forEach((f, i) => {
      // offset ring, squashed in depth: no fighter spawns hidden straight behind another
      const [sn, cs] = dsincos(Math.PI + 0.4 + (2 * Math.PI * i) / n);
      f.x = (cs * rx * 1.15 + sn * nx * 0.6) * R; f.z = (cs * rz * 1.15 + sn * nz * 0.6) * R;
    });
  }
  for (const f of s.f) { f.tgt = -1; }
  updateTargets(s);
  for (const f of s.f) faceOpponent(f, s.f[f.tgt]);
  for (const f of s.f) {
    const o = s.f[f.tgt];
    const sd = (f.x - o.x) * rx + (f.z - o.z) * rz;
    f.side = sd < 0 ? -1 : 1;
  }
  if (n === 2) { s.f[0].side = -1; s.f[1].side = 1; }
}

function resetRound(s) {
  for (const f of s.f) {
    Object.assign(f, {
      hp: f.maxHp, y: 0, vx: 0, vz: 0, vy: 0, st: 'idle', stf: 0, mv: null, mf: 0, combo: 0, juggle: 0, out: false, hs: 0, healed: 0,
      cd: { s1: 0, s2: 0, s3: 0 }, stunG: 0, stunImmune: 0, invuln: 0, crouch: false, guard: 0, buf: [], phase2: false, otgUsed: false, wallPending: 0, kdPending: false,
      pw: { t: 0 }, lb: { k: null, t: 0 }, shield: 0, lastAtk: -1, hv: [],
    });
  }
  placeFighters(s);
  s.proj = []; s.cine = null; s.throwSeq = null; s.timer = ROUND_FRAMES; s.hitstop = 0; s.freeze = 0;
  s.loot = []; s.lootT = firstLootDelay(s);
}

// Fighters at 0 HP are eliminated for the rest of the round.
function checkEliminations(s) {
  for (const f of s.f) {
    if (f.out || f.hp > 0) continue;
    if (s.cine && (s.cine.d === f.slot || s.cine.a === f.slot)) continue; // let the ultimate finish first
    f.out = true;
    f.st = 'ko'; f.mv = null; f.vy = Math.max(f.vy, 0.08); f.y = Math.max(f.y, 0.02); f.guard = 0;
    const by = s.f[f.lastAtk];
    if (by && by !== f) { addPts(s, by, PTS.elim); s.stats[by.slot].kills++; }
    if (s.throwSeq && (s.throwSeq.victim === f.slot || s.throwSeq.attacker === f.slot)) {
      const other = s.f[s.throwSeq.victim === f.slot ? s.throwSeq.attacker : s.throwSeq.victim];
      if (other.st === 'throwing' || other.st === 'thrown') other.st = 'idle';
      s.throwSeq = null;
    }
    s.f.forEach((o) => { if (o.tgt === f.slot) o.tgt = -1; });
    if (s.n > 2) ev(s, { t: 'elim', who: f.slot, by: by && by !== f ? by.slot : -1, left: s.f.filter((o) => !o.out).length });
  }
  updateTargets(s);
}

function checkRoundEnd(s) {
  const live = s.f.filter((f) => !f.out);
  const ko = live.length <= 1;
  const timeUp = s.timer <= 0;
  if (!ko && !timeUp) return;
  let w = -1;
  if (ko) w = live.length === 1 ? live[0].slot : -1;
  else {
    let best = -1;
    for (const f of live) {
      const r = f.hp / f.maxHp;
      if (r > best + 0.0001) { best = r; w = f.slot; } else if (Math.abs(r - best) <= 0.0001) w = -1;
    }
  }
  s.roundWinner = w;
  s.phase = 'ko'; s.pf = 0;
  s.loot = [];
  if (w >= 0) {
    s.wins[w]++;
    s.stats[w].rounds++;
    addPts(s, s.f[w], PTS.round);
    if (s.f[w].hp >= s.f[w].maxHp) { s.stats[w].perfect++; addPts(s, s.f[w], PTS.perfect); }
  } else s.drawRounds++;
  ev(s, { t: ko ? 'ko' : 'timeup', winner: w, perfect: w >= 0 && s.f[w].hp >= s.f[w].maxHp });
}

// Match winner: most round wins, then most points, then lowest slot. Also final placings.
function decideMatch(s) {
  const order = s.f.map((f) => f.slot).sort((a, b) => s.wins[b] - s.wins[a] || s.f[b].pts - s.f[a].pts || a - b);
  order.forEach((slot, i) => { s.stats[slot].place = i + 1; });
  return order[0];
}

// ---------- main step ----------
export function step(s, inputs) {
  s.events = [];
  s.frame++;
  s.pf++;
  const n = s.f.length;
  // AI
  for (let i = 0; i < n; i++) if (s.ai[i]) inputs[i] = aiThink(s, i);
  for (let i = 0; i < n; i++) {
    const f = s.f[i];
    const inp = (inputs[i] | 0) & INPUT_MASK;
    f.prevIn = f.inp; f.inp = inp;
    const pressed = inp & ~f.prevIn;
    if (pressed) { f.buf.push({ b: pressed, f: s.frame }); if (f.buf.length > 16) f.buf.shift(); }
  }

  if (s.phase === 'intro') {
    for (const f of s.f) f.st = 'intro';
    if (s.pf >= 170) { s.phase = 'ready'; s.pf = 0; for (const f of s.f) f.st = 'idle'; ev(s, { t: 'round', n: s.round, final: isFinal(s) }); }
    return s;
  }
  if (s.phase === 'ready') {
    for (const f of s.f) { f.st = 'idle'; f.prevIn = f.inp; }
    if (s.pf === 70) ev(s, { t: 'fight' });
    if (s.pf >= 80) { s.phase = 'fight'; s.pf = 0; for (const f of s.f) f.buf = []; }
    return s;
  }
  if (s.phase === 'matchEnd') {
    if (s.pf >= 240) s.over = true;
    return s;
  }

  if (s.freeze > 0) { s.freeze--; return s; }

  const fighting = s.phase === 'fight';
  // per-fighter hit-stop: only the fighters involved in a hit pause
  const act = s.f.filter((f) => f.hs <= 0);
  if (fighting) {
    if (s.timer > 0 && !s.cine) s.timer--;
    updateTargets(s);
    for (const f of act) if (!f.out) control(s, f);
  }
  // free-state facing
  for (const f of act) {
    if (f.out || f.tgt < 0) continue;
    if (FREE[f.st] || ['sidestep', 'dash', 'backdash', 'blockstun', 'prejump', 'land', 'getup', 'parried', 'dizzy', 'charge'].includes(f.st)) faceOpponent(f, s.f[f.tgt]);
  }
  // moves & hits
  const hits = [];
  for (const f of act) if (f.st === 'attack' && f.mv) runMove(s, f, hits);
  // validate all hits against the pre-hit state first so simultaneous hits trade fairly
  const valid = hits.filter((h) => hitValid(s, h));
  for (const h of valid) resolveHit(s, h);
  stepThrow(s);
  stepCine(s);
  stepProjectiles(s);
  if (fighting) stepLoot(s);
  for (const f of act) physics(s, f);
  pushboxes(s);
  updateCamera(s);
  for (const f of s.f) { if (f.hs > 0) f.hs--; else tickFighter(s, f); }
  s.hitstop = s.f.reduce((m, f) => Math.max(m, f.hs), 0);

  if (s.phase === 'fight') { checkEliminations(s); checkRoundEnd(s); }
  else if (s.phase === 'ko') {
    if (s.pf === 80) {
      for (const f of s.f) {
        if (f.st === 'ko') continue;
        f.st = f.slot === s.roundWinner ? 'win' : 'lose'; f.mv = null; f.mf = 0;
      }
      if (s.roundWinner >= 0) ev(s, { t: 'roundWin', who: s.roundWinner });
    }
    if (s.pf >= 170) {
      const champ = s.wins.findIndex((w) => w >= ROUNDS_TO_WIN);
      if (champ >= 0 || s.round >= MAX_ROUNDS) {
        s.winner = decideMatch(s);
        addPts(s, s.f[s.winner], PTS.match);
        s.phase = 'matchEnd'; s.pf = 0;
        for (const f of s.f) { f.st = f.slot === s.winner ? 'win' : 'lose'; f.mv = null; f.y = 0; }
        ev(s, { t: 'match', winner: s.winner });
      } else {
        s.round++;
        resetRound(s);
        s.phase = 'ready'; s.pf = 0;
        ev(s, { t: 'round', n: s.round, final: isFinal(s) });
      }
    }
  }
  return s;
}
const isFinal = (s) => s.round >= MAX_ROUNDS || s.wins.filter((w) => w === ROUNDS_TO_WIN - 1).length >= 2;

// Run a full match from a recorded input log (server-side verification of career wins).
export function replayMatch(cfg, p1Inputs, maxFrames = 60 * 60 * 9) {
  const s = createMatch(cfg);
  const inputs = s.f.map(() => 0);
  let i = 0;
  while (!s.over && s.frame < maxFrames) {
    inputs.fill(0);
    inputs[0] = i < p1Inputs.length ? p1Inputs[i] : 0;
    step(s, inputs);
    i++;
  }
  return s;
}

// Compact snapshot for network transmission (fields the renderer needs).
export function snapshot(s) {
  return {
    frame: s.frame, phase: s.phase, pf: s.pf, round: s.round, timer: s.timer, wins: s.wins, winner: s.winner, over: s.over, n: s.n,
    loot: s.loot.map((it) => ({ id: it.id, k: it.k, x: r3(it.x), z: r3(it.z), t: it.t })),
    camN: s.camN, hitstop: s.hitstop, freeze: s.freeze, freezeWho: s.freezeWho, roundWinner: s.roundWinner,
    cine: s.cine ? { a: s.cine.a, d: s.cine.d, t: s.cine.t, name: s.cine.name } : null,
    throwSeq: s.throwSeq ? { attacker: s.throwSeq.attacker, victim: s.throwSeq.victim, t: s.throwSeq.t } : null,
    proj: s.proj.map((p) => ({ id: p.id, owner: p.owner, x: r3(p.x), z: r3(p.z), y: p.y, vx: p.vx, vz: p.vz, ground: p.ground, fighter: p.fighter })),
    f: s.f.map((f) => ({
      slot: f.slot, id: f.id, skin: f.skin, outfit: f.outfit, effect: f.effect, victory: f.victory, boss: f.boss, name: f.name, maxHp: f.maxHp, hp: r3(f.hp),
      x: r3(f.x), z: r3(f.z), y: r3(f.y), vx: r3(f.vx), vz: r3(f.vz), fx: r3(f.fx), fz: r3(f.fz), st: f.st, stf: f.stf, mv: f.mv, mf: f.mf,
      crouch: f.crouch, guard: f.guard, combo: f.combo, meter: r3(f.meter), cd: f.cd, side: f.side, invuln: f.invuln, phase2: f.phase2, walking: f.walking || 0, strafe: f.strafe || 0, ssDir: f.ssDir || 0, dodgeInv: !!f.dodgeInv,
      tgt: f.tgt, out: f.out, pts: f.pts, power: r3(f.power), pw: f.pw, lb: f.lb, shield: r3(f.shield), hs: f.hs, up: f.up,
    })),
    stats: s.stats,
  };
}
const r3 = (v) => Math.round(v * 1000) / 1000;
