// Peer-to-peer online rooms (no game server needed, works on static hosting like Vercel).
// The room creator's browser is the HOST: it runs the authoritative match with the same shared
// simulation the server uses, and friends connect straight to it over WebRTC data channels.
// The free public PeerJS service is only used to introduce players (room code -> connection).
//
// P2PNet has the same interface and message protocol as the WebSocket Net class, so the online
// screens and match session work unchanged: send({t:'create'|'join'|'select'|'arena'|'ready'|'start'|'in'|'leave'})
// and receive 'room' | 'start' | 'snap' | 'end' | 'error' | 'left' | 'closed'.
import Peer from 'peerjs';
import { createMatch, step, snapshot } from '../../shared/sim.js';
import { FIGHTERS } from '../../shared/fighters.js';
import { INPUT_MASK } from '../../shared/core.js';
import { cleanCustom } from '../../shared/powers.js';

const PREFIX = 'solefighters-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ARENAS = ['flagship', 'market', 'factory', 'dome', 'throne'];
const DC_FORFEIT = 60 * 12; // frames a dropped player has to come back before being knocked out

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
class HostRoom {
  constructor(code, onEmpty) {
    this.code = code;
    this.players = []; // { id, name, sel, ready, send(msg), live, mslot }
    this.arena = 'flagship';
    this.state = 'lobby';
    this.match = null;
    this.onEmpty = onEmpty;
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
  add(p) {
    p.mslot = -1; p.ready = false; p.live = true;
    this.players.push(p);
    this.broadcast();
    if (this.state === 'match' && this.match) p.send(this.startMsg(-1, true));
  }
  remove(p) {
    const i = this.players.indexOf(p);
    if (i < 0) return;
    this.players.splice(i, 1);
    if (this.state === 'match' && this.match && p.mslot >= 0) { this.left.add(p.mslot); this.knockOut(p.mslot); }
    if (this.state !== 'match') for (const o of this.players) o.ready = false;
    if (!this.players.length) { this.stop(); this.onEmpty(); } else this.broadcast();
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
      case 'in':
        if (this.state !== 'match' || p.mslot < 0 || !this.match) return;
        this.inputs[p.mslot] = (m.b | 0) & INPUT_MASK;
        this.pressed[p.mslot] |= (m.p | 0) & INPUT_MASK;
        break;
      case 'ping': p.send({ t: 'pong', c: m.c }); break;
      case 'sync': p.send({ ...this.info(), slot: this.players.indexOf(p) }); break;
      case 'leave': this.remove(p); p.send({ t: 'left' }); break;
    }
  }
  startMsg(slot, resume = false) {
    return { t: 'start', cfg: this.cfg, slot, names: this.mplayers.map((p) => p.name), resume, spectator: slot < 0 };
  }
  startMatch() {
    const ps = this.players.filter((p) => p.live);
    this.state = 'match';
    this.mplayers = ps;
    this.left = new Set();
    ps.forEach((p, i) => { p.mslot = i; });
    this.cfg = { players: ps.map((p) => ({ ...p.sel, up: null, ai: null })), seed: Math.floor(Math.random() * 2 ** 31), arena: this.arena, mode: 'online' };
    this.match = createMatch(this.cfg);
    this.inputs = ps.map(() => 0); this.pressed = ps.map(() => 0); this.dc = ps.map(() => 0);
    this.evBuf = [];
    for (const p of this.players) p.send(this.startMsg(p.mslot));
    this.broadcast();
    this.tick = 0;
    this.t0 = performance.now();
    // setInterval keeps running (throttled) when the host's tab is in the background; the loop catches up
    this.timer = setInterval(() => this.loop(), 8);
  }
  loop() {
    const s = this.match;
    if (!s) return;
    const target = Math.floor((performance.now() - this.t0) / (1000 / 60));
    let n = 0;
    while (this.tick < target && n < 120 && !s.over) {
      const ins = this.inputs.map((b, i) => b | this.pressed[i]);
      this.pressed.fill(0);
      this.mplayers.forEach((p, i) => {
        const gone = this.left.has(i) || !p.live;
        if (gone) { ins[i] = 0; this.dc[i]++; if (this.dc[i] > DC_FORFEIT || this.left.has(i)) this.knockOut(i); } else this.dc[i] = 0;
      });
      step(s, ins);
      this.evBuf.push(...s.events);
      this.tick++; n++;
      if (this.tick % 2 === 0) {
        const msg = { t: 'snap', s: snapshot(s), ev: this.evBuf };
        this.evBuf = [];
        for (const p of this.players) if (p.live) p.send(msg);
      }
      const present = this.mplayers.map((p, i) => i).filter((i) => !this.left.has(i) && this.dc[i] <= DC_FORFEIT);
      if (present.length <= 1 && this.mplayers.some((p, i) => this.dc[i] > DC_FORFEIT || this.left.has(i))) return this.finish(present.length ? present[0] : -1, true);
    }
    if (this.tick < target - 120) this.t0 = performance.now() - this.tick * (1000 / 60); // don't spiral after a long stall
    if (s.over) this.finish(s.winner, false);
  }
  knockOut(slot) {
    const s = this.match;
    if (s && s.phase === 'fight' && s.f[slot] && !s.f[slot].out) s.f[slot].hp = 0;
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  finish(winner, forfeit) {
    const s = this.match;
    if (!s) return;
    this.match = null;
    this.stop();
    const gone = (i) => this.left.has(i) || this.dc[i] > DC_FORFEIT;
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
  }
  on(t, fn) { this.handlers.set(t, fn); }
  off(t) { this.handlers.delete(t); }
  emit(t, m) { const h = this.handlers.get(t); if (h) h(m); }
  deliver(m) { if (m.t === 'pong') this.rtt = performance.now() - m.c; this.emit(m.t, m); }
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
      this.me = { id: 'host', name: this.name, sel: cleanSel(this.sel || {}), send: (msg) => setTimeout(() => this.deliver(msg), 0) };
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
    conn.on('close', () => { if (!player) return; player.live = false; if (room.state !== 'match') room.remove(player); else room.broadcast(); });
    conn.on('error', () => { if (player) player.live = false; });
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
