// Tiny JSON-file database (profiles, auth tokens, leaderboard events).
// Swap this module for Supabase/Postgres in production — the service only uses this interface.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function createFileDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let data = { profiles: {}, tokens: {}, events: [] };
  if (fs.existsSync(file)) {
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('DB read failed, starting fresh', e); }
  }
  let dirty = false;
  let timer = null;
  function flush() {
    if (!dirty) return;
    dirty = false;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }
  function mark() {
    dirty = true;
    if (!timer) timer = setTimeout(() => { timer = null; flush(); }, 300);
  }
  process.on('exit', flush);

  const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

  return {
    async getProfile(id) { return data.profiles[id] || null; },
    async saveProfile(p) { data.profiles[p.id] = p; mark(); },
    async allProfiles() { return Object.values(data.profiles); },
    async addEvent(e) {
      data.events.push(e);
      const cutoff = Date.now() - 8 * 86400000;
      if (data.events.length > 5000) data.events = data.events.filter((x) => x.t >= cutoff);
      mark();
    },
    async events() { return data.events; },
    issueToken(pid) {
      const token = crypto.randomBytes(24).toString('base64url');
      data.tokens[hashToken(token)] = pid;
      mark();
      return token;
    },
    profileIdForToken(token) {
      if (!token || typeof token !== 'string') return null;
      return data.tokens[hashToken(token)] || null;
    },
    flush,
  };
}
