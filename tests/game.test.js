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

test('locked fighters and unaffordable items are refused', async () => {
  const svc = makeService();
  const p = await svc.register('Shopper');
  await assert.rejects(svc.careerTicket(p, 'emperor'), /locked/i);
  await assert.rejects(svc.buy(p, 'does-not-exist'), /unknown/i);
  p.coins = 0;
  await assert.rejects(svc.buy(p, 'fighter-monsoon'), /coins/i);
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
