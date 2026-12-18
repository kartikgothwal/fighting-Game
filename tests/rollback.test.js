// Rollback netcode for peer-to-peer rooms: several in-process "browsers" talk to a HostRoom over
// a fake network with latency, jitter and (optionally) reordering. No WebRTC, no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HostRoom, RollbackPeer, RollbackCore, RB, stateHash, toRuns, fromRuns } from '../src/game/p2p.js';
import { createMatch, step } from '../shared/sim.js';
import { IN } from '../shared/core.js';

const FRAME = 1000 / 60;
const frameAt = (ms) => Math.floor((ms - RB.START_MS) / FRAME); // match frame at virtual time ms
const FIGHTERS = ['streetking', 'velocity', 'goldensole', 'neonstriker'];

function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
}

// One simulated network: per-link latency + jitter, FIFO unless `reorder`, JSON on the wire.
class FakeNet {
  constructor(rand) { this.rand = rand; this.q = []; this.seq = 0; this.last = new Map(); }
  push(now, link, { lat, jitter = 0, reorder = false }, fn, msg) {
    let at = now + lat + this.rand() * jitter;
    if (!reorder) { at = Math.max(at, this.last.get(link) || 0); this.last.set(link, at); }
    const wire = JSON.stringify(msg);
    this.q.push({ at, seq: this.seq++, fn: () => fn(JSON.parse(wire)) });
  }
  run(now) {
    for (;;) {
      let best = -1;
      for (let i = 0; i < this.q.length; i++) if (this.q[i].at <= now && (best < 0 || this.q[i].at < this.q[best].at || (this.q[i].at === this.q[best].at && this.q[i].seq < this.q[best].seq))) best = i;
      if (best < 0) return;
      const [m] = this.q.splice(best, 1);
      m.fn();
    }
  }
}

// Build a room with n players. links[i] = { lat, jitter, reorder } for guest i (client 0 = host).
function makeRoom({ n = 2, links = [], seed = 1, render = [], skew = [] }) {
  const clock = { T: 0 };
  const rand = rng(seed);
  const net = new FakeNet(rand);
  const room = new HostRoom('ROLLB', () => {}, () => clock.T);
  const clients = [];
  for (let i = 0; i < n; i++) {
    const link = links[i] || { lat: 0 };
    const c = { i, link, rb: null, queue: [], end: null, hashes: new Map(), alive: true, frozen: false, sk: skew[i] || 0, renderMs: render[i] || FRAME, nextRender: 0, inRand: rng(seed * 31 + i), bits: 0 };
    c.now = () => clock.T + c.sk; // every browser's performance.now() has its own origin
    const deliver = (m) => {
      if (!c.alive) return;
      if (m.t === 'rb' || m.t === 'ck' || m.t === 'rs') {
        if (c.rb && c.rb.mid === m.mid) c.rb.receive(m); else c.queue.push(m);
        return;
      }
      if (m.t === 'pong' && c.rb) c.rb.onPong(m);
      if (m.t === 'end') { c.end = m; return; }
      if (m.t !== 'start' || !m.rb) return;
      const host = i === 0;
      const r = m.rb;
      c.rb = new RollbackPeer({
        cfg: m.cfg, slot: m.slot, startAt: r.at, delay: r.delay, window: r.w, mid: r.mid, now: c.now, isHost: host,
        offset: host ? 0 : r.hn - c.now(),
        send: (msg) => {
          if (!c.alive) return;
          if (host) room.message(c.player, msg);
          else net.push(clock.T, 'up' + i, c.link, (x) => { if (c.alive) room.message(c.player, x); }, msg);
        },
      });
      c.rb.onHash = (k, h) => { c.hashes.set(k, h); if (host && room.relay) room.relay.broadcast({ t: 'ck', k, h }, c.player); };
      if (host) room.local = c.rb;
      const q = c.queue; c.queue = [];
      for (const x of q) if (x.mid === r.mid) c.rb.receive(x);
    };
    c.player = {
      id: 'p' + i, name: 'P' + i, sel: { fighter: FIGHTERS[i % FIGHTERS.length] },
      send: (m) => (i === 0 ? net.push(clock.T, 'self', { lat: 0 }, deliver, m) : net.push(clock.T, 'down' + i, link, deliver, m)),
      direct: i === 0 ? (m) => deliver(m) : undefined,
    };
    c.deliver = deliver;
    clients.push(c);
    room.add(c.player);
  }
  room.message(clients[0].player, { t: 'start' });
  room.stop(); // we drive room.loop() from the virtual clock instead of setInterval
  net.run(0);

  let nextLoop = 0, nextPing = 0;
  function inputFor(c) {
    // a jittery human: changes held direction / presses buttons every few frames
    if (c.inRand() < 0.15) {
      const r = c.inRand();
      c.bits = r < 0.3 ? IN.RIGHT : r < 0.5 ? IN.LEFT : r < 0.6 ? IN.PUNCH : r < 0.7 ? IN.KICK : r < 0.75 ? IN.BL : r < 0.8 ? IN.UP : r < 0.85 ? IN.RIGHT | IN.PUNCH : 0;
    }
    return c.bits;
  }
  function run(ms, hook) {
    const end = clock.T + ms;
    while (clock.T < end) {
      clock.T += 1;
      net.run(clock.T);
      if (hook) hook(clock.T);
      for (const c of clients) {
        if (!c.alive || !c.rb || c.frozen || clock.T < c.nextRender) continue;
        c.nextRender = clock.T + c.renderMs;
        if (c.rb.slot >= 0) c.rb.setLocal(inputFor(c));
        c.rb.update();
      }
      if (clock.T >= nextPing) { nextPing = clock.T + 300; for (const c of clients.slice(1)) if (c.alive && !c.frozen) c.player && room && net.push(clock.T, 'up' + c.i, c.link, (x) => room.message(c.player, x), { t: 'ping', c: c.now() }); }
      if (clock.T >= nextLoop) { nextLoop = clock.T + 16; room.loop(); }
    }
  }
  return { room, clients, net, clock, run };
}

// every checksum both browsers computed for the same frame must agree
function assertConverged(clients, { from = 0 } = {}) {
  const ref = clients[0].hashes;
  let compared = 0;
  for (const c of clients.slice(1)) {
    for (const [k, h] of c.hashes) {
      if (k < from || !ref.has(k)) continue;
      assert.equal(h, ref.get(k), `client ${c.i} differs from the host at frame ${k}`);
      compared++;
    }
  }
  return compared;
}

// the latest frame every listed client has confirmed, and the hash of each client's state there
function commonConfirmed(clients) {
  const ks = clients.map((c) => c.rb.core.lastConfirmed.k);
  return Math.min(...ks);
}

test('rollback helpers: input runs round-trip, JSON-transported state keeps simulating identically', () => {
  const log = [0, 0, 0, 5, 5, 16, 0, 0, 0, 0];
  assert.deepEqual(toRuns(log), [[0, 3], [5, 2], [16, 1], [0, 4]]);
  assert.deepEqual(fromRuns(toRuns(log)), log);
  const cfg = { players: FIGHTERS.slice(0, 3).map((f) => ({ fighter: f })), seed: 77, arena: 'dome', mode: 'online' };
  const a = createMatch(cfg);
  const r = rng(5);
  const ins = Array.from({ length: 900 }, () => [0, 1, 2].map(() => (r() < 0.2 ? IN.PUNCH : r() < 0.5 ? IN.RIGHT : 0)));
  for (let k = 0; k < 500; k++) step(a, ins[k].slice());
  const b = JSON.parse(JSON.stringify(a));
  for (let k = 500; k < 900; k++) { step(a, ins[k].slice()); step(b, ins[k].slice()); }
  assert.equal(stateHash(a), stateHash(b));
});

test('rollback core: late remote inputs rewind and re-simulate to the exact same state', () => {
  const cfg = { players: [{ fighter: 'streetking' }, { fighter: 'velocity' }], seed: 3, arena: 'flagship', mode: 'online' };
  const r = rng(9);
  const ins = Array.from({ length: 1200 }, () => [r() < 0.3 ? IN.RIGHT : r() < 0.2 ? IN.PUNCH : 0, r() < 0.3 ? IN.LEFT : r() < 0.2 ? IN.KICK : 0]);
  const sig = (frame, e) => `${frame}|${e.t}|${e.who}|${e.d}|${e.id}`;
  const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  // reference: plain simulation
  const ref = createMatch(cfg);
  const refEv = new Map();
  for (const i of ins) { step(ref, i.slice()); for (const e of ref.events) count(refEv, sig(ref.frame, e)); }
  // peer 0 knows its own inputs immediately; peer 1's arrive 9 frames late
  let fired = 0;
  const firedEv = new Map();
  const core = new RollbackCore({ cfg, slot: 0, onEvents: (evs, s) => { fired += evs.length; for (const e of evs) count(firedEv, sig(s.frame, e)); } });
  for (let k = 0; k < 1200; k++) {
    core.addInput(0, k, ins[k][0]);
    if (k >= 9) core.addInput(1, k - 9, ins[k - 9][1]);
    core.advance(k + 1);
  }
  for (let k = 1191; k < 1200; k++) core.addInput(1, k, ins[k][1]);
  core.advance(1200);
  assert.equal(core.frame, 1200);
  assert.ok(core.stats.rollbacks > 0, 'prediction misses should have caused rollbacks');
  assert.ok(core.stats.maxDepth <= RB.WINDOW);
  assert.equal(stateHash(core.s), stateHash(ref));
  assert.ok(fired > 0);
  // re-simulating never fires the same event twice (sounds / sparks), and real events aren't lost
  for (const [k, c] of firedEv) assert.ok(c <= Math.max(1, refEv.get(k) || 0), `event ${k} fired ${c} times`);
  let missing = 0;
  for (const [k, c] of refEv) if ((firedEv.get(k) || 0) < c) missing += c - (firedEv.get(k) || 0);
  assert.equal(missing, 0, 'events of the real timeline were never fired');
});

test('two browsers with 60-140 ms jittery latency converge to identical confirmed states', () => {
  const room = makeRoom({ n: 2, seed: 11, links: [{ lat: 0 }, { lat: 60, jitter: 80 }], skew: [0, 123456.789], render: [FRAME, 7] });
  room.run(25000);
  const [h, g] = room.clients;
  assert.ok(h.rb.core.frame >= frameAt(25000) - 2, `host simulated ${h.rb.core.frame} frames`);
  assert.ok(g.rb.core.frame >= frameAt(25000) - 25, `guest simulated ${g.rb.core.frame} frames`);
  const n = assertConverged(room.clients);
  assert.ok(n >= 15, `compared ${n} checksums`);
  assert.equal(g.rb.desyncs, 0);
  assert.ok(g.rb.core.stats.rollbacks > 0 && h.rb.core.stats.rollbacks > 0, 'both sides should have rolled back');
  assert.ok(Math.abs(g.rb.offset - (0 - 123456.789)) < 120, `clock offset estimate ${g.rb.offset}`);
});

test('three browsers with reordered, jittery delivery converge', () => {
  const room = makeRoom({ n: 3, seed: 5, links: [{ lat: 0 }, { lat: 30, jitter: 90, reorder: true }, { lat: 80, jitter: 40, reorder: true }], skew: [0, -5000, 99999], render: [FRAME, 33.3, 7] });
  room.run(20000);
  const n = assertConverged(room.clients);
  assert.ok(n >= 20, `compared ${n} checksums`);
  for (const c of room.clients) assert.equal(c.rb.desyncs, 0);
  const k = commonConfirmed(room.clients);
  const hs = room.clients.map((c) => (c.rb.core.lastConfirmed.k === k ? stateHash(c.rb.core.lastConfirmed.s) : c.hashes.get(k)));
  assert.ok(hs.every((x) => x === hs[0]), 'latest common confirmed frame differs');
});

test('a corrupted browser detects the desync and reloads the host state', () => {
  const room = makeRoom({ n: 2, seed: 21, links: [{ lat: 0 }, { lat: 40, jitter: 30 }] });
  const g = room.clients[1];
  let corrupted = false;
  room.run(25000, (T) => {
    if (!corrupted && T > 6000 && g.rb) {
      corrupted = true;
      const bump = (s) => { s.f[1].hp -= 7; s.f[0].x += 0.25; };
      bump(g.rb.core.s);
      for (const st of g.rb.core.ring) if (st) bump(st);
    }
  });
  assert.ok(g.rb.desyncs >= 1, 'desync was not detected');
  assert.ok(g.rb.resyncs >= 1, 'state was not reloaded');
  const after = frameAt(6000) + 300;
  const n = assertConverged(room.clients, { from: after });
  assert.ok(n >= 5, `compared ${n} checksums after recovery`);
});

test('a frozen (background) guest never stalls the others and catches up afterwards', () => {
  const room = makeRoom({ n: 3, seed: 8, links: [{ lat: 0 }, { lat: 50, jitter: 20 }, { lat: 35, jitter: 20 }] });
  const [h, g1, g2] = room.clients;
  room.run(6000);
  g1.frozen = true; // tab hidden: no rendering, no timers
  const before = h.rb.core.frame;
  room.run(15000);
  const progressed = h.rb.core.frame - before;
  assert.ok(progressed >= 15000 / FRAME - 3, `host only advanced ${progressed} frames while a guest was frozen`);
  assert.ok(g2.rb.core.frame > h.rb.core.frame - 40, 'the other guest stalled');
  g1.frozen = false;
  room.run(6000);
  assert.ok(g1.rb.core.frame > h.rb.core.frame - 40, `frozen guest did not catch up (${g1.rb.core.frame} vs ${h.rb.core.frame})`);
  const n = assertConverged(room.clients, { from: frameAt(21000) });
  assert.ok(n >= 4, `compared ${n} checksums after catching up`);
});

test('a disconnected player is knocked out at the same frame in every browser after the grace period', () => {
  const room = makeRoom({ n: 3, seed: 13, links: [{ lat: 0 }, { lat: 45, jitter: 25 }, { lat: 70, jitter: 30 }] });
  const [h, g1, g2] = room.clients;
  room.run(9000); // in the fight phase
  g2.alive = false; // connection closed
  g2.player.live = false;
  room.room.dropped(g2.player);
  const goneAt = room.room.relay.goneAt[2];
  assert.ok(goneAt >= frameAt(9000) + 12 * 60, `knock-out frame ${goneAt} ignores the grace period`);
  room.run(16000);
  const ko = (c) => c.rb.core.lastConfirmed.s.f[2];
  assert.ok(h.rb.core.lastConfirmed.k > goneAt);
  for (const c of [h, g1]) assert.ok(ko(c).out || ko(c).hp <= 0, `client ${c.i} still has the dropped player alive`);
  const n = assertConverged([h, g1]);
  assert.ok(n >= 20, `compared ${n} checksums`);
  assert.equal(g1.rb.desyncs, 0);
  assert.equal(h.end, null, 'two players remain: the match goes on');
});

test('a 1v1 opponent leaving ends the match as a forfeit for everyone', () => {
  const room = makeRoom({ n: 3, seed: 2, links: [{ lat: 0 }, { lat: 40 }, { lat: 40 }] });
  const [h, g1, g2] = room.clients;
  room.run(6000);
  room.room.message(g1.player, { t: 'leave' }); // left immediately
  room.run(2000);
  assert.equal(h.end, null);
  g2.alive = false; g2.player.live = false; room.room.dropped(g2.player);
  room.run(13000);
  assert.ok(h.end, 'host did not end the match');
  assert.equal(h.end.winner, 0);
  assert.equal(h.end.forfeit, true);
  assert.equal(h.end.standings[0].slot, 0);
  assert.equal(room.room.state, 'result');
});

test('a spectator joining mid-match loads the confirmed state and follows the match', () => {
  const room = makeRoom({ n: 2, seed: 4, links: [{ lat: 0 }, { lat: 30, jitter: 20 }] });
  room.run(8000);
  // a third browser opens the invite link mid-match
  const { clients, net, clock } = room;
  const c = { i: 2, link: { lat: 60, jitter: 20 }, rb: null, queue: [], end: null, hashes: new Map(), alive: true, frozen: false, sk: 777, renderMs: FRAME, nextRender: 0, inRand: rng(1), bits: 0 };
  c.now = () => clock.T + c.sk;
  const deliver = (m) => {
    if (m.t === 'rb' || m.t === 'ck' || m.t === 'rs') { if (c.rb && c.rb.mid === m.mid) c.rb.receive(m); else c.queue.push(m); return; }
    if (m.t === 'pong' && c.rb) c.rb.onPong(m);
    if (m.t !== 'start' || !m.rb) return;
    assert.equal(m.slot, -1);
    assert.equal(m.resume, true);
    const r = m.rb;
    c.rb = new RollbackPeer({ cfg: m.cfg, slot: -1, startAt: r.at, delay: r.delay, window: r.w, mid: r.mid, now: c.now, offset: r.hn - c.now(), send: (msg) => net.push(clock.T, 'up2', c.link, (x) => room.room.message(c.player, x), msg) });
    c.rb.onHash = (k, h) => c.hashes.set(k, h);
  };
  c.player = { id: 'spec', name: 'Spec', sel: { fighter: 'velocity' }, send: (m) => net.push(clock.T, 'down2', c.link, deliver, m) };
  clients.push(c);
  room.room.add(c.player);
  room.run(8000);
  assert.ok(c.rb, 'spectator never got the match');
  assert.ok(c.rb.resyncs >= 1, 'spectator did not load the match state');
  assert.ok(c.rb.core.frame > clients[0].rb.core.frame - 40, `spectator is behind (${c.rb.core.frame} vs ${clients[0].rb.core.frame})`);
  assert.ok(Math.min(...c.rb.core.known) > clients[0].rb.core.frame - 40, 'spectator is not receiving inputs');
  assert.equal(c.rb.desyncs, 0);
  const n = assertConverged(clients);
  assert.ok(n >= 10, `compared ${n} checksums`);
});
