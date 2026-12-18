// Backend client. ONLINE: talks to the game server (authoritative rewards, leaderboards,
// multiplayer). OFFLINE (server unreachable): runs the same service code against
// localStorage — progress stays on this device and never reaches leaderboards.
import { createService } from '../../shared/service.js';
import { publicProfile, unlockAll } from '../../shared/progression.js';
import { apiUrl } from './config.js';

const TOKEN_KEY = 'sf_token';
const NAME_KEY = 'sf_name';
// guest name: the one you picked last time, or a random one
function guestName() {
  try { const n = localStorage.getItem(NAME_KEY); if (n && /^[A-Za-z0-9_\- ]{3,16}$/.test(n)) return n; } catch { /* storage blocked */ }
  return 'Player' + String(Math.floor(1000 + Math.random() * 9000));
}
function rememberName(n) { try { localStorage.setItem(NAME_KEY, n); } catch { /* storage blocked */ } }
const OFFLINE_KEY = 'sf_offline_db_v1';

function rid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

class OnlineBackend {
  constructor() { this.online = true; this.token = localStorage.getItem(TOKEN_KEY); this.profile = null; }
  async req(method, path, body) {
    const r = await fetch(apiUrl(path), { method, headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'Request failed'); e.status = r.status; throw e; }
    return j;
  }
  async load() {
    if (this.token) {
      try { this.profile = (await this.req('GET', '/api/profile')).profile; return this.profile; }
      catch (e) { if (e.status === 401) { localStorage.removeItem(TOKEN_KEY); this.token = null; } }
    }
    // no sign-up: play straight away as a guest (the server keeps guests in memory only)
    try { return await this.register(guestName()); } catch { return null; }
  }
  async register(username) {
    const j = await this.req('POST', '/api/register', { username });
    this.token = j.token; localStorage.setItem(TOKEN_KEY, j.token);
    this.profile = j.profile;
    rememberName(j.profile.username);
    return j.profile;
  }
  async rename(username) { this.profile = (await this.req('POST', '/api/rename', { username })).profile; rememberName(this.profile.username); return this.profile; }
  async select(sel) { this.profile = (await this.req('POST', '/api/select', sel)).profile; return this.profile; }
  async buy(itemId) { const j = await this.req('POST', '/api/buy', { itemId }); this.profile = j.profile; return j; }
  async customize(fighter, custom) { this.profile = (await this.req('POST', '/api/customize', { fighter, custom })).profile; return this.profile; }
  async careerTicket(fighter) { return (await this.req('POST', '/api/career/ticket', { fighter })).ticket; }
  async careerResult(ticketId, inputs) { const j = await this.req('POST', '/api/career/result', { ticketId, inputs }); this.profile = j.profile; return j; }
  async leaderboard(type) { return (await this.req('GET', '/api/leaderboard?type=' + type)).rows; }
  signOut() { localStorage.removeItem(TOKEN_KEY); this.token = null; this.profile = null; }
}

class OfflineBackend {
  constructor() {
    this.online = false;
    let data;
    try { data = JSON.parse(localStorage.getItem(OFFLINE_KEY)); } catch { data = null; }
    this.data = data || { profiles: {}, events: [], current: null };
    const save = () => { try { localStorage.setItem(OFFLINE_KEY, JSON.stringify(this.data)); } catch { /* storage full or blocked */ } };
    const db = {
      getProfile: async (id) => this.data.profiles[id] || null,
      saveProfile: async (p) => { this.data.profiles[p.id] = p; save(); },
      allProfiles: async () => Object.values(this.data.profiles),
      addEvent: async (e) => { this.data.events.push(e); if (this.data.events.length > 2000) this.data.events.shift(); save(); },
      events: async () => this.data.events,
    };
    this.save = save;
    this.svc = createService(db, { randomId: rid, randomSeed: () => crypto.getRandomValues(new Uint32Array(1))[0] >>> 1 });
    this.raw = null;
    this.profile = null;
  }
  async load() {
    const id = this.data.current;
    this.raw = id ? unlockAll(this.data.profiles[id]) : null;
    this.profile = this.raw ? publicProfile(this.raw) : null;
    if (!this.profile) await this.register(guestName());
    return this.profile;
  }
  async register(username) {
    this.raw = await this.svc.register(username);
    this.data.current = this.raw.id; this.save();
    this.profile = publicProfile(this.raw);
    return this.profile;
  }
  async rename(u) { this.profile = await this.svc.rename(this.raw, u); return this.profile; }
  async select(sel) { this.profile = await this.svc.select(this.raw, sel); return this.profile; }
  async buy(itemId) { const j = await this.svc.buy(this.raw, itemId); this.profile = j.profile; return j; }
  async customize(fighter, custom) { this.profile = await this.svc.customize(this.raw, fighter, custom); return this.profile; }
  async careerTicket(fighter) { return this.svc.careerTicket(this.raw, fighter); }
  async careerResult(ticketId, inputs) { const j = await this.svc.careerResult(this.raw, ticketId, inputs); this.profile = j.profile; return j; }
  async leaderboard() { return []; }
  signOut() { this.data.current = null; this.save(); this.raw = null; this.profile = null; }
}

// Is the game server reachable right now?
// 'ok' = game server up · 'absent' = this host has no game server (e.g. static Vercel site) · 'down' = no answer
async function serverStatus(timeout = 2500) {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeout);
    const r = await fetch(apiUrl('/api/health'), { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(to);
    if (!r.ok) return 'absent';
    const j = await r.json().catch(() => null);
    return j && j.ok ? 'ok' : 'absent';
  } catch { return 'down'; }
}
export async function serverReachable(timeout = 2500) { return (await serverStatus(timeout)) === 'ok'; }

export async function connectBackend() {
  // retry only while a server seems to be restarting; a static host answers at once and we go peer-to-peer
  let st = 'down';
  for (let i = 0; i < 4; i++) {
    st = await serverStatus();
    if (st === 'ok') { const b = new OnlineBackend(); await b.load(); return b; }
    if (st === 'absent') break;
    await new Promise((r) => setTimeout(r, 1200));
  }
  const b = new OfflineBackend();
  b.serverWasDown = st === 'down'; // a server exists but didn't answer: keep checking for it
  await b.load();
  return b;
}
