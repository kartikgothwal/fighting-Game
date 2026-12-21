// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, step, replayMatch, snapshot } from '../shared/sim.js';
import { rleEncode, rleDecode, IN } from '../shared/core.js';
import { createService, careerCfg } from '../shared/service.js';
import { FIGHTERS, movesFor } from '../shared/fighters.js';
import { CAREER } from '../shared/progression.js';

function memDb() {
  const profiles = {}, events = [];
  return {
    getProfile: async (id) => profiles[id] || null,
    saveProfile: async (p) => { profiles[p.id] = p; },
    allProfiles: async () => Object.values(profiles),
    addEvent: (e) => events.push(e),
    events: async () => events,
  };
}
function makeService() {
  let n = 0;
  return createService(memDb(), { now: () => 1_800_000_000_000, randomId: () => 'id' + (++n), randomSeed: () => 12345 + n });
}
// Play a ticketed career fight with an AI driving P1 and capture P1's inputs (what a real client would record).
function playTicket(ticket, tier) {
  const cfg = careerCfg(ticket);
  cfg.ai = [tier, ticket.opp.tier];
  const s = createMatch(cfg);
  const log = [];
  while (!s.over) { const inp = [0, 0]; step(s, inp); log.push(inp[0]); }
  return { log, winner: s.winner };
}

test('roster: at least 6 fighters, each with specials, ultimate and stats in range', () => {
  const ids = Object.keys(FIGHTERS);
  assert.ok(ids.length >= 6);
  for (const id of ids) {
    const f = FIGHTERS[id];
    assert.ok(f.stats.health > 0 && f.stats.health <= 120, id + ' health');
    for (const k of ['attack', 'defense', 'speed', 'special']) assert.ok(f.stats[k] >= 0 && f.stats[k] <= 100, id + ' ' + k);
    const m = movesFor(id);
    for (const k of ['s1', 's2', 's3', 'ult', 'jab', 'throw']) assert.ok(m[k], `${id} missing ${k}`);
  }
});

test('rle round-trips input logs', () => {
  const log = [0, 0, 0, IN.LP, IN.LP, IN.RIGHT | IN.HP, 0, 0];
  assert.deepEqual(rleDecode(rleEncode(log)), log);
});

test('simulation is deterministic (same seed + inputs = same match)', () => {
  const cfg = { p1: { fighter: 'velocity' }, p2: { fighter: 'goldensole' }, seed: 99, ai: ['elite', 'elite'], arena: 'dome', mode: 'versus' };
  const run = () => { const s = createMatch(cfg); while (!s.over) step(s, [0, 0]); return JSON.stringify(snapshot(s)) + s.winner + JSON.stringify(s.stats); };
  assert.equal(run(), run());
});

test('replaying recorded inputs reproduces the result', () => {
  const cfg = { p1: { fighter: 'streetking' }, p2: { fighter: 'neonstriker' }, seed: 4242, ai: ['champion', 'skilled'], arena: 'market', mode: 'career' };
  const s = createMatch(cfg); const log = [];
  while (!s.over) { const inp = [0, 0]; step(s, inp); log.push(inp[0]); }
  const r = replayMatch({ ...cfg, ai: [null, 'skilled'] }, log);
  assert.equal(r.winner, s.winner);
  assert.deepEqual(r.stats, s.stats);
});

test('higher AI tiers beat lower ones', () => {
  let wins = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const s = createMatch({ p1: { fighter: 'streetking' }, p2: { fighter: 'streetking' }, seed, ai: ['champion', 'rookie'], arena: 'flagship', mode: 'versus' });
    while (!s.over) step(s, [0, 0]);
    if (s.winner === 0) wins++;
  }
  assert.ok(wins >= 3, `champion won only ${wins}/4 vs rookie`);
});

test('career: server-verified win pays out and advances; tickets are single-use', async () => {
  const svc = makeService();
  const p = await svc.register('Tester');
  const coins0 = p.coins;
  const t = await svc.careerTicket(p, 'streetking');
  assert.equal(t.opp.tier, CAREER[0].tier);
  const g = playTicket(t, 'legend');
  assert.equal(g.winner, 0);
  const res = await svc.careerResult(p, t.id, rleEncode(g.log));
  assert.equal(res.verified, true);
  assert.equal(res.won, true);
  assert.ok(p.coins > coins0);
  assert.equal(p.careerIndex, 1);
  await assert.rejects(svc.careerResult(p, t.id, rleEncode(g.log)), /ticket/i);
});

test('career: an idle or tampered input log cannot claim a win', async () => {
  const svc = makeService();
  const p = await svc.register('Cheater');
  const t = await svc.careerTicket(p, 'streetking');
  const res = await svc.careerResult(p, t.id, rleEncode(new Array(60 * 240).fill(0)));
  assert.equal(res.won, false);
  assert.equal(p.careerIndex, 0);
  const t2 = await svc.careerTicket(p, 'streetking');
  await assert.rejects(svc.careerResult(p, t2.id, 'garbage!!'), /corrupt|replay/i);
  await assert.rejects(svc.careerResult(p, 'made-up-ticket', rleEncode([0])), /ticket/i);
});

test('unknown fighters and items are refused', async () => {
  const svc = makeService();
  const p = await svc.register('Shopper');
  await assert.rejects(svc.careerTicket(p, 'nobody'), /locked/i);
  await assert.rejects(svc.buy(p, 'does-not-exist'), /unknown/i);
});

test('online: repeated games vs the same rival stop paying (anti-farm)', async () => {
  const svc = makeService();
  const a = await svc.register('FarmA'), b = await svc.register('FarmB');
  const st = { maxCombo: 3, dmg: 50, hits: 10, specials: 1, parries: 0, ults: 0, ultKO: false, perfect: 0, rounds: 2, counters: 0, throws: 0 };
  let last;
  for (let i = 0; i < 6; i++) last = await svc.onlineResult(a, b, 0, [st, st], 60 * 60);
  assert.equal(last[0].farmLimited, true);
  assert.equal(last[0].rewards.coins, 0);
  const short = await svc.onlineResult(await svc.register('NewA'), await svc.register('NewB'), 0, [st, st], 60 * 5);
  assert.equal(short[0].farmLimited, true);
});

// ---------------- brawl / powers / loot / upgrades ----------------
import { IN as IN2, MAX_ROUNDS, ROUND_FRAMES } from '../shared/core.js';
import { createMatch as cm2, step as st2 } from '../shared/sim.js';
import { POWERS } from '../shared/powers.js';

function toFight(s, inputs) { while (s.phase !== 'fight') st2(s, inputs()); }

test('rounds are 2 minutes and a match never goes past 3 rounds', () => {
  assert.equal(ROUND_FRAMES, 120 * 60);
  assert.equal(MAX_ROUNDS, 3);
  // two idle players: every round times out as a draw, the match must still end after round 3
  const s = cm2({ p1: { fighter: 'streetking' }, p2: { fighter: 'velocity' }, seed: 5, arena: 'flagship' });
  while (!s.over && s.frame < 60 * 60 * 12) st2(s, [0, 0]);
  assert.ok(s.over);
  assert.equal(s.round, 3);
  assert.ok(s.winner === 0 || s.winner === 1);
});

test('holding CHARGE fills power and heals (capped); tapping when full unleashes the power', () => {
  const s = cm2({ p1: { fighter: 'streetking' }, p2: { fighter: 'velocity' }, seed: 9, arena: 'flagship' });
  toFight(s, () => [0, 0]);
  const me = s.f[0];
  me.hp = me.maxHp * 0.5;
  const hp0 = me.hp;
  for (let i = 0; i < 60 * 5; i++) st2(s, [IN2.CHARGE, 0]);
  assert.equal(me.power, 100);
  assert.ok(me.hp > hp0, 'charging heals');
  assert.ok(me.hp - hp0 <= me.maxHp * 0.3 + 1e-6, 'heal is capped per round');
  st2(s, [0, 0]);
  st2(s, [IN2.CHARGE, 0]);
  assert.equal(me.st, 'power');
  for (let i = 0; i < 40; i++) st2(s, [0, 0]);
  assert.ok(me.pw.t > 0, `${POWERS.streetking.name} buff active`);
  assert.equal(me.power, 0);
});

test('free-for-all: 6 fighters, eliminations, loot pickups, placings and points', () => {
  const players = ['streetking', 'velocity', 'goldensole', 'neonstriker', 'shadowstep', 'monsoon'].map((f) => ({ fighter: f, ai: 'elite' }));
  const s = cm2({ players, seed: 77, arena: 'dome' });
  const seen = {};
  while (!s.over) { st2(s, players.map(() => 0)); for (const e of s.events) seen[e.t] = (seen[e.t] || 0) + 1; }
  assert.ok(seen.elim > 0, 'fighters get eliminated');
  assert.ok(seen.lootDrop > 0 && seen.loot > 0, 'loot drops and gets picked up');
  assert.ok(s.round <= 3);
  const places = s.stats.map((x) => x.place).sort();
  assert.deepEqual(places, [1, 2, 3, 4, 5, 6]);
  assert.equal(s.stats[s.winner].place, 1);
  assert.ok(s.f.every((f) => f.pts >= 0) && s.f[s.winner].pts > 0);
});

test('everything is unlocked; customisation only accepts palette colours', async () => {
  const svc = makeService();
  const p = await svc.register('Unlocked');
  assert.equal(p.fighters.length, Object.keys(FIGHTERS).length);
  const prof = await svc.customize(p, 'monsoon', { top: '#1f4fd1', hair: 'javascript:alert(1)' });
  assert.deepEqual(prof.custom.monsoon, { top: '#1f4fd1' });
  assert.ok(prof.items.length > 10);
});

test('online brawl results: placings drive rating and rewards for every player', async () => {
  const svc = makeService();
  const ps = [];
  for (const n of ['BrA', 'BrB', 'BrC', 'BrD']) ps.push(await svc.register(n));
  const mk = (place, points) => ({ maxCombo: 3, dmg: 50, hits: 10, specials: 1, parries: 0, ults: 0, ultKO: false, perfect: 0, rounds: 0, counters: 0, throws: 0, points, kills: 0, place });
  const res = await svc.brawlResult(ps, 2, [mk(3, 500), mk(4, 100), mk(1, 3000), mk(2, 900)], 60 * 90);
  assert.equal(res[2].won, true);
  assert.ok(res[2].ratingDelta > 0 && res[1].ratingDelta < 0);
  assert.ok(res[2].rewards.coins > res[3].rewards.coins && res[3].rewards.coins > res[1].rewards.coins);
});

test('simple controls: mashing PUNCH auto-combos into the signature; direction picks the move; SPECIAL becomes ULTIMATE', () => {
  const s = cm2({ p1: { fighter: 'streetking' }, p2: { fighter: 'velocity' }, seed: 3, arena: 'flagship' });
  toFight(s, () => [0, 0]);
  const me = s.f[0], op = s.f[1];
  // walk in close
  for (let g = 0; g < 600 && Math.hypot(me.x - op.x, me.z - op.z) > 1.0; g++) st2(s, [IN2.RIGHT, 0]);
  const seen = new Set();
  for (let i = 0; i < 90; i++) { st2(s, [i % 6 < 2 ? IN2.PUNCH : 0, 0]); if (me.mv) seen.add(me.mv); }
  assert.ok(seen.has('jab') && seen.has('jab2'), 'jab chain');
  assert.ok(seen.has('sig') || [...seen].some((m) => m !== 'jab' && m !== 'jab2'), 'string continues past jab2: ' + [...seen]);
  // down + punch = launcher
  for (let i = 0; i < 80; i++) st2(s, [0, 0]);
  op.hp = op.maxHp;
  st2(s, [IN2.DOWN, 0]); st2(s, [IN2.DOWN | IN2.PUNCH, 0]);
  assert.equal(me.mv, 'uppercut');
  for (let i = 0; i < 90; i++) st2(s, [0, 0]);
  me.meter = 100;
  st2(s, [IN2.SP, 0]);
  assert.equal(me.mv, 'ult');
});

test('360° movement: walking into the screen circles the target while still facing it; moving away blocks', () => {
  const s = cm2({ p1: { fighter: 'streetking' }, p2: { fighter: 'velocity' }, seed: 4, arena: 'flagship' });
  toFight(s, () => [0, 0]);
  const me = s.f[0], op = s.f[1];
  const z0 = me.z;
  for (let i = 0; i < 40; i++) st2(s, [IN2.IN_, 0]);
  assert.ok(Math.abs(me.z - z0) > 0.3 || Math.abs(me.x - -1.7) > 0.3, 'moved in depth');
  // still facing the opponent
  const dx = op.x - me.x, dz = op.z - me.z, d = Math.hypot(dx, dz);
  assert.ok(me.fx * dx / d + me.fz * dz / d > 0.95, 'facing target');
  // stepping straight away from the opponent blocks
  for (let i = 0; i < 3; i++) st2(s, [me.side < 0 ? IN2.LEFT : IN2.RIGHT, 0]);
  assert.equal(me.guard, 1);
});
