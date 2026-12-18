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
import { publicProfile, ownsSkin, ownsOutfit } from '../shared/progression.js';
import { createMatch, step, snapshot } from '../shared/sim.js';
import { FIGHTERS } from '../shared/fighters.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT || 5190);
const ARENAS = ['flagship', 'market', 'factory', 'dome', 'throne'];

const db = createFileDb(process.env.DB_FILE || path.join(ROOT, 'server', 'data', 'db.json'));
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
  return db.getProfile(pid);
}

async function api(req, res, url) {
  try {
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/health') return send(res, 200, { ok: true, online: true });
    if (route === 'POST /api/register') {
      if (!rateOk(req.socket.remoteAddress)) return send(res, 429, { error: 'Too many sign-ups, slow down' });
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
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const rooms = new Map();
const queue = [];
const conns = new Set();

function code() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const wsend = (c, m) => { if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };

function defaultSel(p) {
  const f = p.fighters.includes(p.selected.fighter) ? p.selected.fighter : p.fighters[0];
  return { fighter: f, skin: p.selected.skins[f] || 'og', outfit: p.selected.outfits[f] || 'base', effect: p.selected.effect, victory: p.selected.victory };
}

function roomInfo(room) {
  return {
    t: 'room', code: room.code, state: room.state, arena: room.arena, quick: room.quick,
    players: room.players.map((c, i) => c ? { name: c.profile.username, rating: c.profile.rating, rank: publicProfile(c.profile).rank, sel: room.sel[i], ready: room.ready[i], connected: c.ws.readyState === 1 } : null),
  };
}
function broadcastRoom(room) {
  room.players.forEach((c, i) => c && wsend(c, { ...roomInfo(room), slot: i }));
}

function makeRoom(quick = false) {
  const room = { code: code(), players: [null, null], sel: [null, null], ready: [false, false], arena: 'flagship', state: 'lobby', quick, match: null, inputs: [0, 0], pressed: [0, 0], created: Date.now() };
  rooms.set(room.code, room);
  return room;
}
function joinRoom(c, room, slot) {
  c.room = room; c.slot = slot;
  room.players[slot] = c;
  room.sel[slot] = defaultSel(c.profile);
  room.ready[slot] = false;
  broadcastRoom(room);
}
function leaveRoom(c) {
  const room = c.room;
  if (!room) return;
  c.room = null;
  if (room.state === 'match' && room.match && !room.match.over) {
    // leaving mid-match is a forfeit
    finishMatch(room, 1 - c.slot, true);
  }
  room.players[c.slot] = null;
  room.ready = [false, false];
  if (room.state !== 'match') room.state = 'lobby';
  if (!room.players[0] && !room.players[1]) { stopLoop(room); rooms.delete(room.code); }
  else broadcastRoom(room);
}

function startMatch(room) {
  room.state = 'match';
  room.seed = crypto.randomInt(0, 2 ** 31);
  const cfg = { p1: room.sel[0], p2: room.sel[1], seed: room.seed, arena: room.arena, mode: 'online', ai: [null, null] };
  room.match = createMatch(cfg);
  room.inputs = [0, 0]; room.pressed = [0, 0];
  room.evBuf = [];
  room.players.forEach((c, i) => wsend(c, { t: 'start', cfg, slot: i, names: room.players.map((p) => p.profile.username) }));
  room.tick = 0;
  room.t0 = performance.now();
  const loop = () => {
    if (!room.match) return;
    const target = Math.floor((performance.now() - room.t0) / (1000 / 60));
    let n = 0;
    while (room.tick < target && n < 5 && room.match && !room.match.over) {
      const ins = [room.inputs[0] | room.pressed[0], room.inputs[1] | room.pressed[1]];
      room.pressed = [0, 0];
      // disconnected players send nothing
      room.players.forEach((c, i) => { if (!c || c.ws.readyState !== 1) ins[i] = 0; });
      step(room.match, ins);
      room.evBuf.push(...room.match.events);
      room.tick++; n++;
      if (room.tick % 2 === 0) {
        const msg = JSON.stringify({ t: 'snap', s: snapshot(room.match), ev: room.evBuf });
        room.evBuf = [];
        room.players.forEach((c) => c && c.ws.readyState === 1 && c.ws.send(msg));
      }
      // forfeit after 12s disconnected
      room.players.forEach((c, i) => {
        if (!c || c.ws.readyState !== 1) { room.dc = room.dc || [0, 0]; room.dc[i]++; if (room.dc[i] > 60 * 12) finishMatch(room, 1 - i, true); }
        else if (room.dc) room.dc[i] = 0;
      });
    }
    if (room.match && room.match.over) finishMatch(room, room.match.winner, false);
    else if (room.match) room.timer = setTimeout(loop, 4);
  };
  loop();
}
function stopLoop(room) { if (room.timer) clearTimeout(room.timer); room.timer = null; }

async function finishMatch(room, winner, forfeit) {
  if (!room.match || room.finishing) return;
  room.finishing = true;
  const s = room.match;
  room.match = null;
  stopLoop(room);
  const [a, b] = room.players;
  let results = [null, null];
  try {
    if (a && b) results = await service.onlineResult(a.profile, b.profile, winner, s.stats, forfeit ? 60 * 60 : s.frame);
  } catch (e) { console.error(e); }
  room.state = 'result';
  room.ready = [false, false];
  room.players.forEach((c, i) => c && wsend(c, { t: 'end', winner, forfeit, result: results[i], stats: s.stats }));
  room.finishing = false;
  setTimeout(() => { if (room.state === 'result') { room.state = 'lobby'; broadcastRoom(room); } }, 500);
}

function matchmake() {
  while (queue.length >= 2) {
    // pair closest ratings among the two oldest waiting players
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
    joinRoom(a, room, 0);
    joinRoom(b, room, 1);
  }
  queue.forEach((c) => wsend(c, { t: 'queue', n: queue.length }));
}

wss.on('connection', (ws) => {
  const c = { ws, pid: null, profile: null, room: null, slot: -1, alive: true };
  conns.add(c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', async (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'ping') return wsend(c, { t: 'pong', c: m.c });
    if (m.t === 'hello') {
      const pid = db.profileIdForToken(m.token);
      if (!pid) return wsend(c, { t: 'error', msg: 'Sign in again' });
      c.pid = pid; c.profile = await db.getProfile(pid);
      // reconnect into an existing room
      for (const room of rooms.values()) room.players.forEach((o, i) => { if (o && o.pid === pid && o !== c) { o.ws.terminate(); room.players[i] = c; c.room = room; c.slot = i; } });
      wsend(c, { t: 'welcome', profile: publicProfile(c.profile) });
      if (c.room) {
        broadcastRoom(c.room);
        if (c.room.state === 'match' && c.room.match) wsend(c, { t: 'start', cfg: { p1: c.room.sel[0], p2: c.room.sel[1], seed: c.room.seed, arena: c.room.arena, mode: 'online' }, slot: c.slot, names: c.room.players.map((p) => p && p.profile.username), resume: true });
      }
      return;
    }
    if (!c.profile) return wsend(c, { t: 'error', msg: 'Not signed in' });
    const room = c.room;
    switch (m.t) {
      case 'create': {
        if (room) leaveRoom(c);
        const r = makeRoom(false);
        joinRoom(c, r, 0);
        break;
      }
      case 'join': {
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) return wsend(c, { t: 'error', msg: 'Room not found' });
        if (r === room) return broadcastRoom(r);
        const slot = r.players[0] ? (r.players[1] ? -1 : 1) : 0;
        if (slot < 0) return wsend(c, { t: 'error', msg: 'Room is full' });
        if (r.players.some((p) => p && p.pid === c.pid)) return wsend(c, { t: 'error', msg: 'You are already in this room' });
        if (room) leaveRoom(c);
        joinRoom(c, r, slot);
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
        if (!room || room.state !== 'lobby') return;
        const p = c.profile;
        const f = FIGHTERS[m.fighter] && p.fighters.includes(m.fighter) ? m.fighter : room.sel[c.slot].fighter;
        room.sel[c.slot] = {
          fighter: f,
          skin: ownsSkin(p, f, m.skin) ? m.skin : 'og',
          outfit: ownsOutfit(p, f, m.outfit) ? m.outfit : 'base',
          effect: p.items.includes(m.effect) ? m.effect : null,
          victory: p.items.includes(m.victory) ? m.victory : null,
        };
        room.ready[c.slot] = false;
        broadcastRoom(room);
        break;
      }
      case 'arena': {
        if (!room || room.state !== 'lobby' || c.slot !== 0 || !ARENAS.includes(m.arena)) return;
        room.arena = m.arena; room.ready = [false, false];
        broadcastRoom(room);
        break;
      }
      case 'ready': {
        if (!room || room.state !== 'lobby') return;
        room.ready[c.slot] = !!m.v;
        broadcastRoom(room);
        if (room.players[0] && room.players[1] && room.ready[0] && room.ready[1]) startMatch(room);
        break;
      }
      case 'in': {
        if (!room || room.state !== 'match') return;
        room.inputs[c.slot] = (m.b | 0) & 0x3fff;
        room.pressed[c.slot] |= (m.p | 0) & 0x3fff;
        break;
      }
    }
  });
  ws.on('close', () => {
    conns.delete(c);
    const qi = queue.indexOf(c); if (qi >= 0) queue.splice(qi, 1);
    const room = c.room;
    if (room && room.state !== 'match') leaveRoom(c);
    else if (room) broadcastRoom(room);
  });
});
setInterval(() => {
  for (const c of conns) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); }
  // drop stale empty rooms
  for (const [k, r] of rooms) if (!r.players.some((p) => p && p.ws.readyState === 1) && r.state !== 'match' && Date.now() - r.created > 60000) rooms.delete(k);
}, 15000);

server.listen(PORT, () => {
  console.log(`\n  ASIAN FOOTWEARS: SOLE FIGHTERS ${DEV ? '(dev)' : ''}`);
  console.log(`  ➜  http://localhost:${PORT}\n`);
});
