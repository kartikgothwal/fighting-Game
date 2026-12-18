// Peer-to-peer online rooms (no game server needed, works on static hosting like Vercel).
// The room creator's browser is the HOST: it owns the room, decides who plays, relays inputs and
// declares the end of the match. Friends connect straight to it over WebRTC data channels.
// The free public PeerJS service is only used to introduce players (room code -> connection).
//
// Matches use GGPO-style ROLLBACK netcode: every browser runs the same deterministic simulation
// (shared/sim.js) from the same config and seed. Each player's own inputs are applied (after a
// tiny input delay) immediately on their own screen; other players' inputs are predicted
// (repeat the last known one) and, when the real input arrives and differs, the simulation
// rewinds to that frame and re-simulates to the present. The host relays everyone's inputs
// (star topology) and is the single authority on the input stream, so it can fill in inputs for
// players that lag badly or disconnect (a disconnected player is knocked out at a fixed frame
// that every browser applies identically). Every second the host broadcasts a checksum of a
// confirmed frame; a browser that disagrees or falls too far behind reloads the host's state.
//
// P2PNet has the same interface as the WebSocket Net class for the lobby, so the online screens
// work unchanged: send({t:'create'|'join'|'select'|'arena'|'ready'|'start'|'leave'}) and receive
// 'room' | 'start' | 'end' | 'error' | 'left' | 'closed'. During a match `net.rb` is the
// RollbackPeer the match session drives.
import Peer from 'peerjs';
import { createMatch, step } from '../../shared/sim.js';
import { FIGHTERS } from '../../shared/fighters.js';
import { INPUT_MASK } from '../../shared/core.js';
import { cleanCustom } from '../../shared/powers.js';

// ------------------------------------------------------------------ rollback core (no DOM / network)
export const RB = {
  DELAY: 2, // input delay in frames: hides a little latency so fewer rollbacks are needed
  WINDOW: 20, // max frames we predict ahead of the slowest remote player (= saved states)
  LAG: 15, // host fills in (neutral) inputs for a player whose inputs are this many frames late
  //         (below WINDOW so one frozen / hidden player never makes the others freeze)
  HASH_EVERY: 60, // confirmed-state checksum interval (frames)
  START_MS: 2700, // match clock starts after the VS screen
  GONE: 1 << 20, // input-stream flag: player has left / forfeited from this frame on
  MAX_RUN: 600, // max frames accepted in one input message
};
const FRAME_MS = 1000 / 60;
const RB_MSGS = new Set(['rb', 'ck', 'rs']);

// [b, b, b, c] -> [[b, 3], [c, 1]]
export function toRuns(arr, from = 0, to = arr.length) {
  const out = [];
  for (let k = from; k < to; k++) {
    const b = arr[k] | 0;
    const last = out[out.length - 1];
    if (last && last[0] === b) last[1]++; else out.push([b, 1]);
  }
  return out;
}
export function fromRuns(runs, max = RB.MAX_RUN) {
  const out = [];
  if (!Array.isArray(runs)) return out;
  for (const r of runs) {
    if (!Array.isArray(r)) break;
    const b = r[0] | 0;
    let c = Math.max(0, r[1] | 0);
    while (c-- > 0 && out.length < max) out.push(b);
    if (out.length >= max) break;
  }
  return out;
}
// FNV-1a over the JSON of the state (JSON number formatting is identical in every JS engine)
export function stateHash(s) {
  const str = JSON.stringify(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const evSig = (e) => `${e.t}|${e.who}|${e.d}|${e.id}|${e.n}|${e.k}|${e.winner}`;
// deep copy of the plain-JSON sim state (~3x faster than structuredClone / JSON round trips)
function clone(o) {
  if (o === null || typeof o !== 'object') return o;
  if (Array.isArray(o)) { const a = new Array(o.length); for (let i = 0; i < o.length; i++) a[i] = clone(o[i]); return a; }
  const r = {};
  for (const k in o) r[k] = clone(o[k]);
  return r;
}

// The deterministic part: canonical + predicted inputs, saved states, rollback and re-simulation.
// frame = number of steps simulated; input k is consumed by the step that turns frame k into k+1.
export class RollbackCore {
  constructor({ cfg, slot = -1, window = RB.WINDOW, onEvents = null, onHash = null }) {
    this.s = createMatch(cfg);
    this.n = this.s.f.length;
    this.slot = slot;
    this.W = Math.max(2, window | 0);
    this.R = this.W + 2; // ring size
    this.frame = 0;
    this.base = 0; // frame of the last state load (inputs before it no longer matter)
    this.inp = Array.from({ length: this.n }, () => []); // canonical inputs (from the host)
    this.known = new Array(this.n).fill(0); // contiguous canonical inputs per player
    this.own = []; // our own not-yet-confirmed inputs
    this.used = Array.from({ length: this.n }, () => []); // inputs the latest simulation used
    this.ring = new Array(this.R).fill(null);
    this.ringK = new Array(this.R).fill(-1);
    this.rollTo = Infinity;
    this.broken = false; // a correction arrived for a frame we can no longer rewind to
    this.maxReached = 0;
    this.sigs = new Map(); // frame -> event signatures already fired (for re-simulated frames)
    this.hashes = new Map();
    this.nextHash = RB.HASH_EVERY;
    this.lastConfirmed = { k: 0, s: clone(this.s) };
    this.onEvents = onEvents;
    this.onHash = onHash;
    this.stats = { rollbacks: 0, resim: 0, maxDepth: 0, steps: 0 };
  }
  confirmedAll() { let m = Infinity; for (const k of this.known) m = Math.min(m, k); return m; }
  remoteKnown() { let m = Infinity; for (let p = 0; p < this.n; p++) if (p !== this.slot) m = Math.min(m, this.known[p]); return m; }

  addInput(p, k, v) {
    if (!(p >= 0 && p < this.n) || !(k >= 0) || this.inp[p][k] !== undefined) return; // canonical never changes
    this.inp[p][k] = v;
    while (this.inp[p][this.known[p]] !== undefined) this.known[p]++;
    if (k < this.frame && k >= this.base && this.used[p][k] !== v) {
      if (this.ringK[k % this.R] === k) this.rollTo = Math.min(this.rollTo, k);
      else this.broken = true;
    }
  }
  setOwn(k, v) { if (this.inp[this.slot] && this.inp[this.slot][k] === undefined) this.own[k] = v; }
  inputAt(p, k) {
    const v = this.inp[p][k];
    if (v !== undefined) return v;
    if (p === this.slot && this.own[k] !== undefined) return this.own[k];
    const kk = this.known[p] - 1; // predict: repeat the last confirmed input
    return kk >= 0 ? this.inp[p][kk] : 0;
  }

  stepOnce(quietBefore) {
    const k = this.frame, s = this.s;
    if (k === this.nextHash && k <= this.confirmedAll()) this.hashNow(k, s);
    let predicted = false;
    const ins = new Array(this.n);
    for (let p = 0; p < this.n; p++) {
      if (this.inp[p][k] === undefined) predicted = true;
      const v = this.inputAt(p, k);
      this.used[p][k] = v;
      ins[p] = v;
    }
    // only frames that used a guess can ever need rewinding to
    if (predicted) { this.ring[k % this.R] = clone(s); this.ringK[k % this.R] = k; } else if (this.ringK[k % this.R] === k) this.ringK[k % this.R] = -1; // stale copy
    for (let p = 0; p < this.n; p++) {
      if (ins[p] & RB.GONE) { const f = s.f[p]; if (s.phase === 'fight' && f && !f.out) f.hp = 0; ins[p] = 0; }
      ins[p] &= INPUT_MASK;
    }
    step(s, ins);
    this.frame = k + 1;
    this.stats.steps++;
    this.fire(k, s.events, quietBefore, predicted);
  }
  fire(k, evs, quietBefore, predicted) {
    const first = k >= this.maxReached;
    if (first) this.maxReached = k + 1;
    let out = evs;
    if (!first) {
      const prev = this.sigs.get(k);
      if (!prev || !evs.length) return; // no record: an old confirmed frame, already shown
      // re-simulated frame: only events that weren't shown the first time
      const seen = new Map(prev);
      out = [];
      for (const e of evs) { const g = evSig(e), c = seen.get(g) || 0; if (c > 0) seen.set(g, c - 1); else { out.push(e); prev.set(g, (prev.get(g) || 0) + 1); } }
    } else if (predicted) {
      // this frame may be re-simulated: remember what we showed
      const m = new Map();
      for (const e of evs) { const g = evSig(e); m.set(g, (m.get(g) || 0) + 1); }
      this.sigs.set(k, m);
      if (this.sigs.size > this.R * 3) for (const key of this.sigs.keys()) { if (key < k - this.R * 2) this.sigs.delete(key); else break; }
    }
    if (out.length && k >= quietBefore && this.onEvents) this.onEvents(out, this.s);
  }
  hashNow(k, st) {
    const h = stateHash(st);
    this.hashes.set(k, h);
    if (this.hashes.size > 30) this.hashes.delete(this.hashes.keys().next().value);
    this.lastConfirmed = { k, s: clone(st) };
    this.nextHash = k + RB.HASH_EVERY;
    if (this.onHash) this.onHash(k, h);
  }

  // Rewind if needed, then simulate forward toward `target` (never predicting more than WINDOW
  // frames past the slowest remote player). Returns the number of new frames simulated.
  advance(target, { maxSteps = 240, quietBefore = -1 } = {}) {
    if (this.broken) return 0;
    if (this.rollTo < this.frame) {
      const k = this.rollTo, end = this.frame;
      this.s = clone(this.ring[k % this.R]);
      this.frame = k;
      this.stats.rollbacks++; this.stats.resim += end - k; this.stats.maxDepth = Math.max(this.stats.maxDepth, end - k);
      while (this.frame < end) this.stepOnce(quietBefore);
    }
    this.rollTo = Infinity;
    const cap = this.remoteKnown() + this.W;
    let n = 0;
    while (this.frame < target && this.frame < cap && n < maxSteps && !this.s.over) { this.stepOnce(quietBefore); n++; }
    // checksum confirmed frames we stepped past before their inputs were all known
    const conf = Math.min(this.confirmedAll(), this.frame);
    while (this.nextHash <= conf) {
      const K = this.nextHash;
      const st = K === this.frame ? this.s : (this.ringK[K % this.R] === K ? this.ring[K % this.R] : null);
      if (st) this.hashNow(K, st); else this.nextHash += RB.HASH_EVERY;
    }
    return n;
  }

  // Jump to a confirmed state from the host (desync / fell too far behind / late joiner).
  load(k, state) {
    // inputs before k no longer matter: count them as known, and predict from the state's last input
    for (let p = 0; p < this.n; p++) {
      if (this.known[p] >= k) continue;
      if (k > 0 && this.inp[p][k - 1] === undefined) this.inp[p][k - 1] = (state.f[p] && state.f[p].inp) | 0;
      this.known[p] = k;
      while (this.inp[p][this.known[p]] !== undefined) this.known[p]++;
    }
    this.s = clone(state);
    this.frame = k;
    this.base = k;
    this.ringK.fill(-1);
    this.rollTo = Infinity;
    this.broken = false;
    this.nextHash = Math.floor(k / RB.HASH_EVERY) * RB.HASH_EVERY + RB.HASH_EVERY;
    this.lastConfirmed = { k, s: clone(state) };
  }
}

// One browser's side of a rollback match: wall clock, local input commits, messages.
// `send` goes to the host (for the host itself: straight into its HostRoom).
export class RollbackPeer {
  constructor({ cfg, slot = -1, startAt = 0, delay = RB.DELAY, window = RB.WINDOW, now, send, mid = 0, offset = 0, isHost = false }) {
    this.core = new RollbackCore({ cfg, slot, window, onEvents: (evs, s) => { if (this.onEvents) this.onEvents(evs, s); }, onHash: (k, h) => this.ownHash(k, h) });
    this.slot = slot;
    this.startAt = startAt;
    this.delay = Math.max(0, delay | 0);
    this.now = now;
    this.send = send;
    this.mid = mid;
    this.offset = offset; // host clock - our clock
    this.isHost = isHost;
    this.onEvents = null;
    this.onHash = null; // host: broadcast checksums
    this.local = 0; this.pend = 0;
    this.nextIn = 0; this.lastSentNext = -1; this.lastSendT = -1e9;
    this.remoteHash = new Map();
    this.lastNeed = -1e9; this.needDesync = false;
    this.desyncs = 0; this.resyncs = 0;
    this.pings = []; this.lastUpdate = -1e9;
  }
  wallFrame() { return Math.floor((this.now() + this.offset - this.startAt) / FRAME_MS); }
  setLocal(bits, pressed = 0) { this.local = bits & INPUT_MASK; this.pend |= pressed & INPUT_MASK; }
  onPong(m) {
    if (this.isHost || typeof m.h !== 'number') return;
    const t = this.now(), rtt = t - m.c;
    if (!(rtt >= 0)) return;
    this.pings.push({ rtt, off: m.h + rtt / 2 - t });
    if (this.pings.length > 8) this.pings.shift();
    this.offset = this.pings.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
  }

  // Commit our inputs up to (now + input delay) and send the unconfirmed ones to the host.
  pump() {
    const t = this.now();
    const core = this.core;
    if (this.slot < 0 || this.slot >= core.n) {
      if (t - this.lastSendT > 250) { this.lastSendT = t; this.send({ t: 'ri', a: core.known.slice() }); }
      return;
    }
    const target = this.wallFrame() + this.delay;
    const known = core.known[this.slot];
    if (this.nextIn < known) this.nextIn = known; // the host filled these in for us
    if (this.nextIn < target - 120) this.nextIn = target - 120; // long stall: the host has covered the gap
    while (this.nextIn <= target) { core.setOwn(this.nextIn, this.local | this.pend); this.pend = 0; this.nextIn++; }
    if (this.nextIn === this.lastSentNext && t - this.lastSendT < 100) return;
    const from = Math.max(known, this.nextIn - 120);
    this.lastSentNext = this.nextIn; this.lastSendT = t;
    const msg = { t: 'ri', a: core.known.slice() };
    if (from < this.nextIn) { msg.k = from; msg.r = toRuns(core.own, from, this.nextIn); }
    this.send(msg);
  }

  // Called every rendered frame (and from a background timer while the tab is hidden).
  update({ quiet = false } = {}) {
    this.lastUpdate = this.now();
    this.pump();
    const core = this.core;
    const target = this.wallFrame();
    if (core.broken || (!this.isHost && target - core.frame > 600)) this.requestState();
    const behind = target - core.frame;
    const quietBefore = quiet ? Infinity : behind > 20 ? target - 6 : -1; // don't replay a backlog of sounds
    return core.advance(target, { maxSteps: 240, quietBefore });
  }

  receive(m) {
    const core = this.core;
    switch (m.t) {
      case 'rb': this.addBatch(m.i); break;
      case 'ck': this.remoteHash.set(m.k, m.h); this.compare(m.k); break;
      case 'rs': {
        this.addBatch(m.i);
        if (m.k > core.frame || core.broken || this.needDesync) { core.load(m.k, m.s); this.resyncs++; }
        this.needDesync = false;
        break;
      }
    }
  }
  addBatch(items) {
    if (!Array.isArray(items)) return;
    for (const it of items) {
      if (!Array.isArray(it)) continue;
      const p = it[0] | 0; let k = it[1] | 0;
      for (const b of fromRuns(it[2], 1e6)) this.core.addInput(p, k++, b);
    }
  }
  ownHash(k, h) { if (this.onHash) this.onHash(k, h); this.compare(k); }
  compare(k) {
    const a = this.core.hashes.get(k), b = this.remoteHash.get(k);
    if (a === undefined || b === undefined) { if (this.remoteHash.size > 30) this.remoteHash.delete(this.remoteHash.keys().next().value); return; }
    this.remoteHash.delete(k);
    if (a !== b && !this.isHost) { this.desyncs++; this.needDesync = true; this.requestState(true); }
  }
  requestState(force = false) {
    const t = this.now();
    if (this.isHost || (!force && t - this.lastNeed < 1500) || t - this.lastNeed < 300) return;
    this.lastNeed = t;
    this.send({ t: 'need' });
  }
}

// Host side: the authoritative input stream. Accepts each player's inputs, fills in for players
// that lag or disconnect, and relays everything to every peer (including the host's own).
export class RollbackRelay {
  constructor({ n, startAt = 0, now, mid = 0, delay = RB.DELAY, lag = RB.LAG }) {
    this.n = n; this.startAt = startAt; this.now = now; this.mid = mid; this.delay = delay; this.lag = lag;
    this.inp = Array.from({ length: n }, () => []);
    this.next = new Array(n).fill(0);
    this.goneAt = new Array(n).fill(null);
    this.dropped = new Array(n).fill(false);
    this.peers = new Map(); // key -> { send, sent[], ack[], resendT }
    this.lastFlush = -1e9;
  }
  wallFrame() { return Math.floor((this.now() - this.startAt) / FRAME_MS); }
  addPeer(key, send, sent = null) { this.peers.set(key, { send, sent: sent ? sent.slice() : new Array(this.n).fill(0), ack: new Array(this.n).fill(0), resendT: -1e9 }); }
  removePeer(key) { this.peers.delete(key); }
  put(p, v) {
    const k = this.next[p];
    this.inp[p][k] = (v & INPUT_MASK) | (this.goneAt[p] !== null && k >= this.goneAt[p] ? RB.GONE : 0);
    this.next[p] = k + 1;
  }
  submit(p, k0, bits) {
    if (!(p >= 0 && p < this.n) || this.dropped[p] || !(k0 >= 0) || !Array.isArray(bits)) return 0;
    const start = this.next[p];
    if (k0 > start) return 0; // gap (should not happen on a reliable channel): wait for the resend
    for (let i = start - k0; i < bits.length; i++) this.put(p, bits[i] | 0);
    return this.next[p] - start;
  }
  ack(key, a) {
    const pe = this.peers.get(key);
    if (!pe || !Array.isArray(a)) return;
    for (let p = 0; p < this.n; p++) pe.ack[p] = Math.max(pe.ack[p], a[p] | 0);
  }
  // A player left (grace = 0) or lost their connection: from now on the host writes their inputs,
  // and from frame goneAt on they are knocked out — the same frame in every browser.
  drop(p, grace = 0) {
    if (!(p >= 0 && p < this.n)) return;
    const at = Math.max(this.next[p], this.wallFrame() + this.delay + 1) + Math.max(0, grace | 0);
    this.goneAt[p] = this.goneAt[p] === null ? at : Math.min(this.goneAt[p], Math.max(at, this.next[p]));
    this.dropped[p] = true;
  }
  isGone(p, frame) { return this.goneAt[p] !== null && this.goneAt[p] <= frame; }
  // fill in for disconnected / badly lagging players so nobody waits on them
  fill() {
    const w = this.wallFrame();
    for (let p = 0; p < this.n; p++) {
      const upto = this.dropped[p] ? w + this.delay : w - this.lag;
      while (this.next[p] <= upto) this.put(p, 0);
    }
  }
  pump(force = false) { this.fill(); this.flush(force); }
  flush(force = true) {
    const t = this.now();
    if (!force && t - this.lastFlush < 6) return; // coalesce bursts (the host timer sends the rest)
    this.lastFlush = t;
    for (const pe of this.peers.values()) {
      const items = [];
      for (let p = 0; p < this.n; p++) {
        if (pe.sent[p] - pe.ack[p] > 180 && t - pe.resendT > 1000) { pe.sent[p] = pe.ack[p]; pe.resendT = t; } // lost? resend
        if (pe.sent[p] < this.next[p]) { items.push([p, pe.sent[p], toRuns(this.inp[p], pe.sent[p], this.next[p])]); pe.sent[p] = this.next[p]; }
      }
      if (items.length) pe.send({ t: 'rb', mid: this.mid, i: items });
    }
  }
  broadcast(msg, except = null) { for (const [key, pe] of this.peers) if (key !== except) pe.send({ ...msg, mid: this.mid }); }
  // full state at a confirmed frame + every input since, for a peer that must resync / just joined
  stateMsg(key, confirmed) {
    const pe = this.peers.get(key);
    const k = confirmed.k;
    const i = [];
    for (let p = 0; p < this.n; p++) if (this.next[p] > k) i.push([p, k, toRuns(this.inp[p], k, this.next[p])]);
    if (pe) pe.sent = this.next.slice();
    return { t: 'rs', mid: this.mid, k, s: confirmed.s, i };
  }
}

const PREFIX = 'solefighters-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ARENAS = ['flagship', 'market', 'factory', 'dome', 'throne'];
const DC_FORFEIT = 60 * 12; // frames before a player whose connection dropped is knocked out

const randomCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }];
const ENV = import.meta.env || {};

// Players on different networks (mobile data, many home routers) often can't connect directly;
// a TURN relay fixes that. Configure one at build time (e.g. Vercel environment variables):
//   VITE_METERED_DOMAIN=yourapp.metered.live + VITE_METERED_API_KEY=...   (free Metered Open Relay account)
//   or VITE_TURN_URLS=turn:host:3478,turns:host:443 + VITE_TURN_USERNAME + VITE_TURN_CREDENTIAL
let iceCache = null;
export const relayConfigured = !!((ENV.VITE_METERED_DOMAIN && ENV.VITE_METERED_API_KEY) || ENV.VITE_TURN_URLS);
async function iceServers() {
  if (iceCache) return iceCache;
  let turn = [];
  try {
    if (ENV.VITE_METERED_DOMAIN && ENV.VITE_METERED_API_KEY) {
      const r = await fetch(`https://${ENV.VITE_METERED_DOMAIN}/api/v1/turn/credentials?apiKey=${encodeURIComponent(ENV.VITE_METERED_API_KEY)}`);
      if (r.ok) turn = await r.json();
    } else if (ENV.VITE_TURN_URLS) {
      turn = [{ urls: String(ENV.VITE_TURN_URLS).split(',').map((u) => u.trim()).filter(Boolean), username: ENV.VITE_TURN_USERNAME, credential: ENV.VITE_TURN_CREDENTIAL }];
    }
  } catch { /* relay unavailable: direct connections only */ }
  iceCache = [...STUN, ...(Array.isArray(turn) ? turn : [])];
  return iceCache;
}
const FATAL = new Set(['unavailable-id', 'invalid-id', 'invalid-key', 'browser-incompatible', 'ssl-unavailable']);

function cleanSel(m, fallback) {
  const f = FIGHTERS[m && m.fighter] ? m.fighter : (fallback && fallback.fighter) || 'streetking';
  const def = FIGHTERS[f];
  return {
    fighter: f,
    skin: def.sneaker.colorways.some((c) => c.id === m.skin) ? m.skin : 'og',
    outfit: def.look.outfits.some((o) => o.id === m.outfit) ? m.outfit : 'base',
    effect: typeof m.effect === 'string' ? m.effect.slice(0, 40) : null,
    victory: typeof m.victory === 'string' ? m.victory.slice(0, 40) : null,
    custom: cleanCustom(m.custom),
  };
}

// ------------------------------------------------------------------ host room
export class HostRoom {
  constructor(code, onEmpty, now = () => performance.now()) {
    this.code = code;
    this.players = []; // { id, name, sel, ready, send(msg), direct?(msg), live, mslot }
    this.arena = 'flagship';
    this.state = 'lobby';
    this.relay = null; // RollbackRelay while a match runs
    this.local = null; // the host's own RollbackPeer (set by P2PNet)
    this.onEmpty = onEmpty;
    this.now = now;
    this.mplayers = [];
  }
  host() { return this.players.find((p) => p.live) || this.players[0]; }
  info() {
    const host = this.host();
    return {
      t: 'room', code: this.code, state: this.state, arena: this.arena, quick: false, public: false, p2p: true,
      players: this.players.map((p) => ({ name: p.name, rating: '', rank: '', sel: p.sel, ready: p.ready, connected: p.live, host: p === host, playing: p.mslot >= 0 && this.state === 'match' })),
    };
  }
  broadcast() { this.players.forEach((p, i) => p.send({ ...this.info(), slot: i })); }
  out(p, m) { if (p.direct) p.direct(m); else p.send(m); }
  confirmed() { return this.local && this.local.mid === this.mid ? this.local.core.lastConfirmed : this.initial; }
  add(p) {
    p.mslot = -1; p.ready = false; p.live = true;
    this.players.push(p);
    this.broadcast();
    if (this.state === 'match' && this.relay) {
      // joined mid-match: watch as a spectator from the latest confirmed state
      p.send(this.startMsg(-1, true));
      this.relay.addPeer(p, (m) => this.out(p, m));
      p.send(this.relay.stateMsg(p, this.confirmed()));
    }
  }
  remove(p) {
    const i = this.players.indexOf(p);
    if (i < 0) return;
    this.players.splice(i, 1);
    if (this.state === 'match' && this.relay) {
      this.relay.removePeer(p);
      if (p.mslot >= 0) this.relay.drop(p.mslot, 0); // left: knocked out right away
    }
    if (this.state !== 'match') for (const o of this.players) o.ready = false;
    if (!this.players.length) { this.stop(); this.onEmpty(); } else this.broadcast();
  }
  // connection lost mid-match: the player has DC_FORFEIT frames before being knocked out
  dropped(p) {
    if (this.state !== 'match' || !this.relay) return;
    this.relay.removePeer(p);
    if (p.mslot >= 0) this.relay.drop(p.mslot, DC_FORFEIT);
  }
  message(p, m) {
    switch (m.t) {
      case 'select': {
        if (this.state === 'match' && p.mslot >= 0) return;
        p.sel = cleanSel(m, p.sel); p.ready = false; this.broadcast(); break;
      }
      case 'arena':
        if (this.state !== 'lobby' || this.host() !== p || !ARENAS.includes(m.arena)) return;
        this.arena = m.arena; for (const o of this.players) o.ready = false; this.broadcast(); break;
      case 'ready':
        if (this.state !== 'lobby') return;
        p.ready = !!m.v; this.broadcast(); break;
      case 'start':
        if (this.state !== 'lobby' || this.host() !== p) return;
        if (this.players.filter((o) => o.live).length < 2) return p.send({ t: 'error', msg: 'Need at least 2 players to start' });
        this.startMatch(); break;
      case 'ri': {
        // inputs: relayed the moment they arrive (event driven), so a backgrounded host tab
        // whose timers are throttled doesn't hold everyone up
        const relay = this.relay;
        if (this.state !== 'match' || !relay) return;
        if (p.mslot >= 0 && Array.isArray(m.r)) relay.submit(p.mslot, m.k | 0, fromRuns(m.r));
        if (m.a) relay.ack(p, m.a);
        if (!p.direct && this.local && this.local.mid === this.mid) this.local.pump();
        relay.pump(!!p.direct);
        break;
      }
      case 'need':
        if (this.state === 'match' && this.relay) this.out(p, this.relay.stateMsg(p, this.confirmed()));
        break;
      case 'ping': p.send({ t: 'pong', c: m.c, h: this.now() }); break;
      case 'sync': p.send({ ...this.info(), slot: this.players.indexOf(p) }); break;
      case 'leave': this.remove(p); p.send({ t: 'left' }); break;
    }
  }
  startMsg(slot, resume = false) {
    return {
      t: 'start', cfg: this.cfg, slot, names: this.mplayers.map((p) => p.name), resume, spectator: slot < 0,
      rb: { at: this.startAt, hn: this.now(), delay: RB.DELAY, w: RB.WINDOW, mid: this.mid },
    };
  }
  startMatch() {
    const ps = this.players.filter((p) => p.live);
    this.state = 'match';
    this.mplayers = ps;
    ps.forEach((p, i) => { p.mslot = i; });
    this.cfg = { players: ps.map((p) => ({ ...p.sel, up: null, ai: null })), seed: Math.floor(Math.random() * 2 ** 31), arena: this.arena, mode: 'online' };
    this.mid = Math.floor(Math.random() * 2 ** 31);
    this.startAt = this.now() + RB.START_MS; // everyone's match clock starts after the VS screen
    this.initial = { k: 0, s: createMatch(this.cfg) };
    this.relay = new RollbackRelay({ n: ps.length, startAt: this.startAt, now: this.now, mid: this.mid });
    for (const p of this.players) if (p.live) this.relay.addPeer(p, (m) => this.out(p, m));
    for (const p of this.players) p.send(this.startMsg(p.mslot));
    this.broadcast();
    // setInterval keeps running (throttled) in a background tab; inputs are also relayed on receipt
    this.stop();
    this.timer = setInterval(() => this.loop(), 16);
  }
  loop() {
    const relay = this.relay;
    if (!relay) return;
    relay.pump(true);
    const rb = this.local;
    const w = relay.wallFrame();
    const present = this.mplayers.map((p, i) => i).filter((i) => !relay.isGone(i, w));
    if (present.length <= 1) return this.finish(present.length ? present[0] : -1, true);
    // every browser's simulation reaches the same end; the host announces it once its own
    // simulation has finished with every player's real inputs
    if (rb && rb.mid === this.mid && rb.core.s.over && rb.core.confirmedAll() >= rb.core.frame) this.finish(rb.core.s.winner, false);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  finish(winner, forfeit) {
    const relay = this.relay;
    if (!relay) return;
    const rb = this.local && this.local.mid === this.mid ? this.local : null;
    const s = clone(rb ? rb.core.s : this.initial.s);
    this.relay = null;
    this.stop();
    const w = relay.wallFrame();
    const gone = (i) => relay.isGone(i, w);
    if (winner >= 0 && gone(winner)) {
      const order = s.f.map((f) => f.slot).filter((i) => !gone(i)).sort((a, b) => s.wins[b] - s.wins[a] || s.f[b].pts - s.f[a].pts || a - b);
      winner = order.length ? order[0] : -1; forfeit = true;
    }
    if (forfeit) {
      const order = s.f.map((f) => f.slot).sort((a, b) => (b === winner) - (a === winner) || gone(a) - gone(b) || s.f[b].pts - s.f[a].pts || a - b);
      order.forEach((slot, i) => { s.stats[slot].place = i + 1; });
    }
    const names = this.mplayers.map((p) => p.name);
    const standings = s.f.map((f) => ({ slot: f.slot, name: names[f.slot], fighter: f.id, pts: f.pts, wins: s.wins[f.slot], place: s.stats[f.slot].place, kills: s.stats[f.slot].kills })).sort((a, b) => a.place - b.place);
    this.state = 'result';
    for (const p of this.players) p.send({ t: 'end', winner, forfeit, result: null, stats: s.stats, standings, slot: p.mslot });
    for (const p of this.players) { p.ready = false; p.mslot = -1; }
    for (const p of [...this.players]) if (!p.live) this.players.splice(this.players.indexOf(p), 1);
    this.mplayers = [];
    setTimeout(() => { if (this.state === 'result') { this.state = 'lobby'; this.broadcast(); } }, 500);
  }
}

// ------------------------------------------------------------------ client / host connection
export class P2PNet {
  constructor({ name, sel }) {
    this.name = String(name || 'Player').slice(0, 16);
    this.sel = sel;
    this.handlers = new Map();
    this.rtt = 0;
    this.peer = null;
    this.conn = null; // client: connection to the host
    this.room = null; // host: the HostRoom
    this.me = null; // host: our own player entry
    this.ws = { readyState: 1 }; // lets the online screen treat this like an open socket
    this.p2p = true;
    this.rb = null; // RollbackPeer of the running match
    this.rbQueue = []; // rollback messages that arrived before their match started locally
    this.rbTimer = null;
  }
  on(t, fn) { this.handlers.set(t, fn); }
  off(t) { this.handlers.delete(t); }
  emit(t, m) { const h = this.handlers.get(t); if (h) h(m); }
  deliver(m) {
    if (RB_MSGS.has(m.t)) return this.rbDeliver(m);
    if (m.t === 'pong') { this.rtt = performance.now() - m.c; if (this.rb) this.rb.onPong(m); }
    if (m.t === 'start') this.startRollback(m);
    this.emit(m.t, m);
    if (m.t === 'end') this.stopRollback();
  }
  rbDeliver(m) {
    if (this.rb && this.rb.mid === m.mid) return this.rb.receive(m);
    this.rbQueue.push(m);
    if (this.rbQueue.length > 4000) this.rbQueue.shift();
  }
  startRollback(m) {
    this.stopRollback();
    const r = m.rb;
    if (!r || !m.cfg) return;
    const now = () => performance.now();
    const host = !!this.room;
    const rb = new RollbackPeer({
      cfg: m.cfg, slot: m.slot, startAt: r.at, delay: r.delay, window: r.w, mid: r.mid, now, isHost: host,
      offset: host ? 0 : r.hn + this.rtt / 2 - now(), send: (msg) => this.send(msg),
    });
    this.rb = rb;
    if (host) {
      this.room.local = rb;
      rb.onHash = (k, h) => { const relay = this.room && this.room.relay; if (relay && relay.mid === rb.mid) relay.broadcast({ t: 'ck', k, h }, this.me); };
    }
    const q = this.rbQueue;
    this.rbQueue = [];
    for (const x of q) if (x.mid === rb.mid) rb.receive(x);
    // keeps inputs flowing (and the simulation going, quietly) while nothing renders, e.g. a
    // background tab; also measures the clock offset to the host early in the match
    const hasDoc = typeof document !== 'undefined';
    const onVis = () => { if (document.hidden) { rb.setLocal(0); rb.pump(); } }; // release everything when the tab is hidden
    if (hasDoc) { document.addEventListener('visibilitychange', onVis); this.rbOff = () => document.removeEventListener('visibilitychange', onVis); }
    let ticks = 0;
    this.rbTimer = setInterval(() => {
      if (this.rb !== rb) return;
      ticks++;
      if (hasDoc && document.hidden) rb.setLocal(0);
      if (!host && ticks % 20 === 1 && ticks < 200) this.ping();
      if (now() - rb.lastUpdate > 200) rb.update({ quiet: true }); else rb.pump();
    }, 16);
  }
  stopRollback() {
    if (this.rbTimer) clearInterval(this.rbTimer);
    this.rbTimer = null;
    if (this.rbOff) { this.rbOff(); this.rbOff = null; }
    if (this.room && this.room.local === this.rb) this.room.local = null;
    this.rb = null;
  }
  async connect() { return { t: 'welcome' }; }
  ping() { if (this.room) this.rtt = 0; else this.send({ t: 'ping', c: performance.now() }); }

  send(m) {
    if (m.t === 'create') return this.createRoom();
    if (m.t === 'join') return this.joinRoom(String(m.code || '').toUpperCase().trim());
    if (m.t === 'brawl' || m.t === 'quick' || m.t === 'cancelQuick') return;
    if (m.t === 'select') this.sel = m;
    if (this.room && this.me) {
      if (m.t === 'leave') { this.closeAll(); this.emit('left', {}); return; }
      this.room.message(this.me, m);
    } else if (this.conn && this.conn.open) {
      this.conn.send(m);
      if (m.t === 'leave') { this.closeAll(); this.emit('left', {}); }
    }
  }

  closeAll() {
    this.stopRollback();
    this.rbQueue = [];
    if (this.room) { this.room.stop(); this.room = null; this.me = null; }
    if (this.conn) { try { this.conn.close(); } catch { /* closed */ } this.conn = null; }
    if (this.peer) { try { this.peer.destroy(); } catch { /* gone */ } this.peer = null; }
  }
  close() { this.closeAll(); }

  async newPeer(id) {
    const opts = { debug: 0, config: { iceServers: await iceServers() } };
    return new Promise((resolve, reject) => {
      const peer = id ? new Peer(id, opts) : new Peer(opts);
      let done = false;
      // these handlers only matter until the peer is open — afterwards errors must NOT destroy it
      // (that used to kick every guest out whenever one connection hiccuped)
      const fail = (e) => { if (done) return; done = true; clearTimeout(to); try { peer.destroy(); } catch { /* gone */ } reject(e); };
      const to = setTimeout(() => fail(new Error('timeout')), 15000);
      peer.on('open', () => { if (done) return; done = true; clearTimeout(to); resolve(peer); });
      peer.on('error', fail);
    });
  }

  // host: stay registered with the introduction service so new players can always find the room
  keepFindable(peer) {
    let tries = 0;
    const retry = () => {
      if (this.peer !== peer || peer.destroyed || !peer.disconnected) return;
      try { peer.reconnect(); } catch { /* destroyed */ }
      tries++;
      setTimeout(retry, Math.min(10000, 1500 * tries));
    };
    peer.on('disconnected', () => { tries = 0; setTimeout(retry, 500); });
    peer.on('open', () => { tries = 0; });
    peer.on('error', (e) => {
      if (e && FATAL.has(e.type)) this.emit('error', { msg: 'Room connection problem — create a new room' });
      else if (peer.disconnected) setTimeout(retry, 1500);
      // other errors (a guest that failed to connect, a network blip) never close the room
    });
  }

  async createRoom() {
    this.closeAll();
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = randomCode();
      try {
        this.peer = await this.newPeer(PREFIX + code);
      } catch (e) {
        if (e && e.type === 'unavailable-id') continue;
        return this.emit('error', { msg: 'Could not open a room — check your internet connection and try again' });
      }
      this.room = new HostRoom(code, () => {});
      // our own player: messages go straight back to this client (async, like a network)
      this.me = { id: 'host', name: this.name, sel: cleanSel(this.sel || {}), send: (msg) => setTimeout(() => this.deliver(msg), 0), direct: (msg) => this.rbDeliver(msg) };
      this.room.add(this.me);
      this.peer.on('connection', (conn) => this.acceptGuest(conn));
      this.keepFindable(this.peer);
      return;
    }
    this.emit('error', { msg: 'Could not open a room — try again' });
  }

  acceptGuest(conn) {
    const room = this.room;
    if (!room) return conn.close();
    let player = null;
    conn.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (!player) {
        if (m.t !== 'hello') return;
        player = { id: conn.peer, name: String(m.name || 'Player').replace(/[^A-Za-z0-9_\- ]/g, '').slice(0, 16) || 'Player', sel: cleanSel(m.sel || {}), send: (msg) => { if (conn.open) conn.send(msg); } };
        room.add(player);
        return;
      }
      room.message(player, m);
    });
    conn.on('close', () => { if (!player) return; player.live = false; if (room.state !== 'match') room.remove(player); else { room.dropped(player); room.broadcast(); } });
    conn.on('error', () => { if (!player) return; player.live = false; room.dropped(player); });
  }

  async joinRoom(code, attempt = 0) {
    if (!/^[A-Z0-9]{5}$/.test(code)) return this.emit('error', { msg: 'Room codes are 5 letters/numbers' });
    if (this.room && this.room.code === code) return this.room.broadcast();
    if (this.conn && this.conn.open && this.code === code) return this.conn.send({ t: 'sync' }); // already in it
    this.code = code;
    this.closeAll();
    try { this.peer = await this.newPeer(null); } catch { return this.emit('error', { msg: 'Could not reach the room service — check your internet connection and try again' }); }
    const peer = this.peer;
    const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    this.conn = conn;
    let opened = false, settled = false;
    const blocked = () => (relayConfigured
      ? 'Could not connect to the host — try again, or ask the host to create a new room'
      : "Could not connect to the host's network (some Wi-Fi / mobile networks block direct connections). Try again, or play on the same Wi-Fi.");
    const giveUp = (msg, retry) => {
      if (settled || opened) return;
      settled = true; clearTimeout(to);
      this.closeAll();
      if (retry && attempt < 1) return this.joinRoom(code, attempt + 1);
      this.emit('error', { msg });
    };
    const to = setTimeout(() => giveUp(blocked(), true), relayConfigured ? 25000 : 18000);
    peer.on('error', (e) => {
      if (e && e.type === 'peer-unavailable') giveUp('Room not found — check the code (the host must keep the game open)', false);
    });
    // watch the actual network link: a failed link means the networks blocked it, not a missing room
    const watchIce = () => {
      const pc = conn.peerConnection;
      if (!pc) return setTimeout(watchIce, 200);
      pc.addEventListener('iceconnectionstatechange', () => { if (pc.iceConnectionState === 'failed' && !opened) giveUp(blocked(), true); });
    };
    watchIce();
    conn.on('open', () => { opened = true; settled = true; clearTimeout(to); conn.send({ t: 'hello', name: this.name, sel: this.sel || {} }); });
    conn.on('data', (m) => { if (m && typeof m === 'object') this.deliver(m); });
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.conn = null;
      if (!opened) return giveUp(blocked(), true);
      this.emit('error', { msg: 'Lost the connection to the host — the room may have closed' });
      this.emit('left', {});
    });
  }
}
