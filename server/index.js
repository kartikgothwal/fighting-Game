// Sole Fighters game server: static hosting, REST API (profiles, career verification, shop,
// leaderboards) and authoritative real-time online matches over WebSocket.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createFileDb } from './db.js';
import { createService } from '../shared/service.js';
import { publicProfile, ownsSkin, ownsOutfit, unlockAll } from '../shared/progression.js';
import { createMatch, step, snapshot } from '../shared/sim.js';
import { FIGHTERS } from '../shared/fighters.js';
import { INPUT_MASK } from '../shared/core.js';
import { cleanCustom } from '../shared/powers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT || 5190);
const ARENAS = ['flagship', 'market', 'factory', 'dome', 'throne'];

// memory only unless DB_FILE is set: rooms and guest profiles simply reset on restart
const db = createFileDb(process.env.DB_FILE || null);
const service = createService(db, {
  randomId: () => crypto.randomUUID(),
  randomSeed: () => crypto.randomInt(0, 2 ** 31),
});

// ---------------- HTTP ----------------
async function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('Bad JSON')); } });
    req.on('error', reject);
  });
}
// The page may be hosted elsewhere (e.g. Vercel) and call this server cross-origin.
// Auth uses a Bearer token header (no cookies), so allowing other origins is safe.
// Set ALLOWED_ORIGINS="https://your-game.vercel.app" to restrict it; default allows any origin.
const ALLOWED = String(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (ALLOWED.length && !ALLOWED.includes(origin)) return;
  res.setHeader('Access-Control-Allow-Origin', ALLOWED.length ? origin : '*');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
}
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
const regLimiter = new Map();
function rateOk(ip, max = 10) {
  const now = Date.now();
  const e = regLimiter.get(ip) || { n: 0, t: now };
  if (now - e.t > 60000) { e.n = 0; e.t = now; }
  e.n++;
  regLimiter.set(ip, e);
  return e.n <= max;
}

async function authed(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const pid = db.profileIdForToken(token);
  if (!pid) return null;
  return unlockAll(await db.getProfile(pid));
}

async function api(req, res, url) {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/health') return send(res, 200, { ok: true, online: true });
    if (route === 'POST /api/register') {
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
      if (!rateOk(ip, 30)) return send(res, 429, { error: 'Too many new players from this address, slow down' });
      const body = await readBody(req);
      const p = await service.register(body.username);
      const token = db.issueToken(p.id);
      return send(res, 200, { token, profile: publicProfile(p) });
    }
    if (route === 'GET /api/leaderboard') {
      const type = url.searchParams.get('type') || 'alltime';
      return send(res, 200, { rows: await service.leaderboard(type) });
    }
    const p = await authed(req);
    if (!p) return send(res, 401, { error: 'Not signed in' });
    if (route === 'GET /api/profile') return send(res, 200, { profile: publicProfile(p) });
    const body = req.method === 'POST' ? await readBody(req) : {};
    if (route === 'POST /api/rename') return send(res, 200, { profile: await service.rename(p, body.username) });
    if (route === 'POST /api/select') return send(res, 200, { profile: await service.select(p, body) });
    if (route === 'POST /api/buy') return send(res, 200, await service.buy(p, body.itemId));
    if (route === 'POST /api/customize') return send(res, 200, { profile: await service.customize(p, body.fighter, body.custom) });
    if (route === 'POST /api/career/ticket') return send(res, 200, { ticket: await service.careerTicket(p, body.fighter) });
    if (route === 'POST /api/career/result') return send(res, 200, await service.careerResult(p, body.ticketId, body.inputs));
    return send(res, 404, { error: 'Not found' });
  } catch (e) {
    return send(res, 400, { error: e.message || 'Request failed' });
  }
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
function serveStatic(req, res, url) {
  const dist = path.join(ROOT, 'dist');
  let file = path.normalize(path.join(dist, decodeURIComponent(url.pathname)));
  if (!file.startsWith(dist)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(500); return res.end('Run `npm run build` first, or use `npm run dev`.'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

let vite = null;
if (DEV) {
  const { createServer } = await import('vite');
  vite = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: { port: PORT + 1 } }, appType: 'spa' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) return api(req, res, url);
  if (vite) return vite.middlewares(req, res);
  return serveStatic(req, res, url);
});

// ---------------- online matches ----------------
// Rooms hold any number of players. Everyone in a room fights at once (free-for-all brawl);
// quick match pairs two players for a ranked 1v1. The server runs every match itself.
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024, verifyClient: (info) => !ALLOWED.length || !info.origin || ALLOWED.includes(info.origin) });
const rooms = new Map();
const queue = [];
const conns = new Set();
const DC_FORFEIT = 60 * 12; // frames disconnected before a player is knocked out

function code() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const wsend = (c, m) => { if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };
const live = (c) => c && c.ws.readyState === 1;

function defaultSel(p) {
  const f = p.fighters.includes(p.selected.fighter) ? p.selected.fighter : p.fighters[0];
  return { fighter: f, skin: p.selected.skins[f] || 'og', outfit: p.selected.outfits[f] || 'base', effect: p.selected.effect, victory: p.selected.victory, custom: cleanCustom((p.custom || {})[f]) };
}

// the host is the first player still connected (a disconnected host never locks the room)
const hostOf = (room) => room.players.find(live) || room.players[0];
function roomInfo(room) {
  const host = hostOf(room);
  return {
    t: 'room', code: room.code, state: room.state, arena: room.arena, quick: room.quick, public: !!room.public,
    players: room.players.map((c) => ({ name: c.profile.username, rating: c.profile.rating, rank: publicProfile(c.profile).rank, sel: c.sel, ready: c.ready, connected: live(c), host: c === host, playing: c.mslot >= 0 && room.state === 'match' })),
  };
}
function broadcastRoom(room) {
  room.players.forEach((c, i) => wsend(c, { ...roomInfo(room), slot: i }));
}

function makeRoom(quick = false, pub = false) {
  const room = { code: code(), players: [], mplayers: [], arena: 'flagship', state: 'lobby', quick, public: pub, match: null, inputs: [], pressed: [], created: Date.now() };
  rooms.set(room.code, room);
  return room;
}
function joinRoom(c, room) {
  c.room = room; c.mslot = -1;
  c.sel = defaultSel(c.profile);
  c.ready = false;
  room.players.push(c);
  broadcastRoom(room);
  // a match is already running: watch it live, play in the next one
  if (room.state === 'match' && room.match) wsend(c, startMsg(room, -1, true));
}
function leaveRoom(c) {
  const room = c.room;
  if (!room) return;
  c.room = null;
  const i = room.players.indexOf(c);
  if (i >= 0) room.players.splice(i, 1);
  if (room.state === 'match' && room.match && c.mslot >= 0) {
    // leaving mid-match: you are knocked out (and lose)
    room.left = room.left || new Set();
    room.left.add(c.mslot);
    knockOut(room, c.mslot);
  }
  c.mslot = -1;
  if (room.state !== 'match') for (const o of room.players) o.ready = false;
  if (!room.players.length && !(room.state === 'match' && room.match)) { stopLoop(room); rooms.delete(room.code); }
  else broadcastRoom(room);
}

function startMsg(room, slot, resume = false) {
  return { t: 'start', cfg: room.cfg, slot, names: room.mplayers.map((p) => p.profile.username), resume, spectator: slot < 0 };
}

function startMatch(room) {
  const ps = room.players.filter(live);
  if (ps.length < 2) return;
  room.state = 'match';
  room.seed = crypto.randomInt(0, 2 ** 31);
  room.mplayers = ps;
  room.left = new Set();
  ps.forEach((c, i) => { c.mslot = i; });
  // online always uses base stats (no upgrades): only cosmetics travel with a player
  room.cfg = { players: ps.map((c) => ({ ...c.sel, up: null, ai: null })), seed: room.seed, arena: room.arena, mode: 'online' };
  room.match = createMatch(room.cfg);
  room.inputs = ps.map(() => 0); room.pressed = ps.map(() => 0); room.dc = ps.map(() => 0);
  room.evBuf = [];
  for (const c of room.players) wsend(c, startMsg(room, c.mslot));
  broadcastRoom(room);
  room.tick = 0;
  room.t0 = performance.now();
  const loop = () => {
    if (!room.match) return;
    const target = Math.floor((performance.now() - room.t0) / (1000 / 60));
    let n = 0;
    while (room.tick < target && n < 5 && room.match && !room.match.over) {
      const ins = room.inputs.map((b, i) => b | room.pressed[i]);
      room.pressed.fill(0);
      room.mplayers.forEach((c, i) => {
        // disconnected / departed players send nothing and are knocked out after a grace period
        const gone = room.left.has(i) || !live(c) || c.room !== room;
        if (gone) { ins[i] = 0; room.dc[i]++; if (room.dc[i] > DC_FORFEIT || room.left.has(i)) knockOut(room, i); }
        else room.dc[i] = 0;
      });
      step(room.match, ins);
      room.evBuf.push(...room.match.events);
      room.tick++; n++;
      if (room.tick % 2 === 0) {
        const msg = JSON.stringify({ t: 'snap', s: snapshot(room.match), ev: room.evBuf });
        room.evBuf = [];
        for (const c of room.players) if (live(c)) c.ws.send(msg);
      }
      // nobody left to fight: the last player still in the match wins by forfeit
      // (a short connection blip inside the 12s grace period still counts as present)
      const present = room.mplayers.map((c, i) => i).filter((i) => !room.left.has(i) && room.dc[i] <= DC_FORFEIT);
      if (present.length <= 1 && room.mplayers.some((c, i) => room.dc[i] > DC_FORFEIT || room.left.has(i))) {
        return finishMatch(room, present.length ? present[0] : -1, true);
      }
    }
    if (room.match && room.match.over) finishMatch(room, room.match.winner, false);
    else if (room.match) room.timer = setTimeout(loop, 4);
  };
  loop();
}
function knockOut(room, slot) {
  const s = room.match;
  if (!s || !s.f[slot]) return;
  if (s.phase === 'fight' && !s.f[slot].out) s.f[slot].hp = 0;
}
function stopLoop(room) { if (room.timer) clearTimeout(room.timer); room.timer = null; }

async function finishMatch(room, winner, forfeit) {
  if (!room.match || room.finishing) return;
  room.finishing = true;
  const s = room.match;
  room.match = null;
  stopLoop(room);
  const mp = room.mplayers;
  // a player who left or dropped can never be recorded as the winner
  const gone = (i) => (room.left && room.left.has(i)) || (room.dc && room.dc[i] > DC_FORFEIT);
  if (winner >= 0 && gone(winner)) {
    const order = s.f.map((f) => f.slot).filter((i) => !gone(i)).sort((a, b) => s.wins[b] - s.wins[a] || s.f[b].pts - s.f[a].pts || a - b);
    winner = order.length ? order[0] : -1;
    forfeit = true;
  }
  if (forfeit) {
    // placings for a forfeited match: winner first, then by points
    const order = s.f.map((f) => f.slot).sort((a, b) => (b === winner) - (a === winner) || gone(a) - gone(b) || s.f[b].pts - s.f[a].pts || a - b);
    order.forEach((slot, i) => { s.stats[slot].place = i + 1; });
  }
  let results = mp.map(() => null);
  try {
    if (winner >= 0 && mp.length >= 2) results = await service.brawlResult(mp.map((c) => c.profile), winner, s.stats, forfeit ? 60 * 60 : s.frame);
  } catch (e) { console.error(e); }
  room.state = 'result';
  const names = mp.map((c) => c.profile.username);
  const standings = s.f.map((f) => ({ slot: f.slot, name: names[f.slot], fighter: f.id, pts: f.pts, wins: s.wins[f.slot], place: s.stats[f.slot].place, kills: s.stats[f.slot].kills })).sort((a, b) => a.place - b.place);
  mp.forEach((c, i) => { if (c.room === room) wsend(c, { t: 'end', winner, forfeit, result: results[i], stats: s.stats, standings, slot: i }); });
  for (const c of room.players) if (c.mslot < 0) wsend(c, { t: 'end', winner, forfeit, result: null, stats: s.stats, standings, slot: -1 });
  for (const c of room.players) { c.ready = false; c.mslot = -1; }
  // drop connections that closed during the match (no ghost players / ghost host)
  for (const c of [...room.players]) if (!live(c)) { const i = room.players.indexOf(c); room.players.splice(i, 1); c.room = null; }
  room.mplayers = [];
  room.finishing = false;
  if (!room.players.length) { rooms.delete(room.code); return; }
  setTimeout(() => { if (room.state === 'result') { room.state = 'lobby'; broadcastRoom(room); } }, 500);
}

function matchmake() {
  while (queue.length >= 2) {
    // pair closest ratings among the oldest waiting players
    queue.sort((x, y) => x.qt - y.qt);
    const a = queue.shift();
    let bi = 0, best = Infinity;
    for (let i = 0; i < Math.min(queue.length, 8); i++) {
      const diff = Math.abs(queue[i].profile.rating - a.profile.rating);
      if (diff < best) { best = diff; bi = i; }
    }
    const b = queue.splice(bi, 1)[0];
    if (a.ws.readyState !== 1 || b.ws.readyState !== 1 || a.pid === b.pid) { if (a.ws.readyState === 1) queue.push(a); continue; }
    const room = makeRoom(true);
    joinRoom(a, room);
    joinRoom(b, room);
  }
  queue.forEach((c) => wsend(c, { t: 'queue', n: queue.length }));
}

wss.on('connection', (ws) => {
  const c = { ws, pid: null, profile: null, room: null, mslot: -1, sel: null, ready: false, alive: true };
  conns.add(c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'ping') return wsend(c, { t: 'pong', c: m.c });
    if (m.t === 'hello') {
      const pid = db.profileIdForToken(m.token);
      if (!pid) return wsend(c, { t: 'error', msg: 'Sign in again' });
      c.pid = pid; c.profile = unlockAll(await db.getProfile(pid));
      // reconnect into an existing room / match
      for (const room of rooms.values()) {
        const i = room.players.findIndex((o) => o.pid === pid && o !== c);
        if (i < 0) continue;
        const old = room.players[i];
        old.ws.terminate();
        Object.assign(c, { room, mslot: old.mslot, sel: old.sel, ready: old.ready });
        room.players[i] = c;
        const mi = room.mplayers.indexOf(old);
        if (mi >= 0) room.mplayers[mi] = c;
        old.room = null;
      }
      wsend(c, { t: 'welcome', profile: publicProfile(c.profile) });
      if (c.room) {
        broadcastRoom(c.room);
        if (c.room.state === 'match' && c.room.match) wsend(c, startMsg(c.room, c.mslot, true));
      }
      return;
    }
    if (!c.profile) return wsend(c, { t: 'error', msg: 'Not signed in' });
    const room = c.room;
    switch (m.t) {
      case 'create': {
        if (room) leaveRoom(c);
        joinRoom(c, makeRoom(false, !!m.public));
        break;
      }
      case 'join': {
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) return wsend(c, { t: 'error', msg: 'Room not found' });
        if (r === room) return broadcastRoom(r);
        if (r.quick) return wsend(c, { t: 'error', msg: 'That is a private ranked match' });
        if (r.players.some((p) => p.pid === c.pid)) return wsend(c, { t: 'error', msg: 'You are already in this room' });
        if (room) leaveRoom(c);
        joinRoom(c, r);
        break;
      }
      case 'brawl': {
        // join the busiest open public brawl, or open a new one
        if (room) leaveRoom(c);
        let best = null;
        for (const r of rooms.values()) if (r.public && !r.quick && r.players.length && (!best || r.players.length > best.players.length)) best = r;
        joinRoom(c, best || makeRoom(false, true));
        break;
      }
      case 'quick': {
        if (room) leaveRoom(c);
        if (!queue.includes(c)) { c.qt = Date.now(); queue.push(c); }
        matchmake();
        break;
      }
      case 'cancelQuick': {
        const i = queue.indexOf(c); if (i >= 0) queue.splice(i, 1);
        wsend(c, { t: 'queue', n: -1 });
        break;
      }
      case 'leave': leaveRoom(c); wsend(c, { t: 'left' }); break;
      case 'select': {
        if (!room || room.state === 'match' && c.mslot >= 0) return;
        const p = c.profile;
        const f = FIGHTERS[m.fighter] && p.fighters.includes(m.fighter) ? m.fighter : c.sel.fighter;
        c.sel = {
          fighter: f,
          skin: ownsSkin(p, f, m.skin) ? m.skin : 'og',
          outfit: ownsOutfit(p, f, m.outfit) ? m.outfit : 'base',
          effect: p.items.includes(m.effect) ? m.effect : null,
          victory: p.items.includes(m.victory) ? m.victory : null,
          custom: cleanCustom(m.custom),
        };
        c.ready = false;
        broadcastRoom(room);
        break;
      }
      case 'arena': {
        if (!room || room.state !== 'lobby' || hostOf(room) !== c || !ARENAS.includes(m.arena)) return;
        room.arena = m.arena;
        for (const o of room.players) o.ready = false;
        broadcastRoom(room);
        break;
      }
      case 'ready': {
        // ready is a signal to the host; custom rooms start when the host presses START,
        // so friends who are still opening the invite link are never left out
        if (!room || room.state !== 'lobby') return;
        c.ready = !!m.v;
        broadcastRoom(room);
        if (room.quick && room.players.filter(live).length >= 2 && room.players.filter(live).every((o) => o.ready)) startMatch(room);
        break;
      }
      case 'start': {
        if (!room || room.state !== 'lobby' || hostOf(room) !== c) return;
        if (room.players.filter(live).length < 2) return wsend(c, { t: 'error', msg: 'Need at least 2 players to start' });
        startMatch(room);
        break;
      }
      case 'in': {
        if (!room || room.state !== 'match' || c.mslot < 0 || !room.match) return;
        room.inputs[c.mslot] = (m.b | 0) & INPUT_MASK;
        room.pressed[c.mslot] |= (m.p | 0) & INPUT_MASK;
        break;
      }
    }
  });
  ws.on('close', () => {
    conns.delete(c);
    const qi = queue.indexOf(c); if (qi >= 0) queue.splice(qi, 1);
    const room = c.room;
    if (room && !(room.state === 'match' && c.mslot >= 0)) leaveRoom(c);
    else if (room) broadcastRoom(room);
  });
});
setInterval(() => {
  for (const c of conns) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); }
  // drop stale empty rooms
  for (const [k, r] of rooms) if (!r.players.some(live) && r.state !== 'match' && Date.now() - r.created > 60000) rooms.delete(k);
}, 15000);

server.listen(PORT, () => {
  console.log(`\n  ASIAN FOOTWEARS: SOLE FIGHTERS ${DEV ? '(dev)' : ''}`);
  console.log(`  ➜  http://localhost:${PORT}\n`);
});
