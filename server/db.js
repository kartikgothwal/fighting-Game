// Tiny store for profiles, auth tokens and leaderboard events.
// Default: memory only (no database needed — everything resets when the server restarts).
// Optional: pass a file path (DB_FILE env) to keep data on disk between restarts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function createFileDb(file = null) {
  if (file) fs.mkdirSync(path.dirname(file), { recursive: true });
  let data = { profiles: {}, tokens: {}, events: [] };
  if (file && fs.existsSync(file)) {
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('DB read failed, starting fresh', e); }
  }
  let dirty = false;
  let timer = null;
  function flush() {
    if (!file || !dirty) return;
    dirty = false;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }
  function mark() {
    if (!file) return;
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
