// Game service: the only code allowed to change a profile's coins, pins, unlocks and rankings.
// Runs on the server (authoritative). The browser runs the same code against localStorage only
// in clearly-labelled OFFLINE mode, whose results never reach the leaderboards.
import { rleDecode, hashString } from './core.js';
import { replayMatch } from './sim.js';
import { FIGHTERS } from './fighters.js';
import { cleanCustom } from './powers.js';
import {
  newProfile, careerOpponent, careerPosition, careerRewards, mpRewards, checkPins, applyStats, applyDaily, dayKey,
  fighterUnlockedByCareer, publicProfile, CATALOG_MAP, CAREER, elo, ownsSkin, ownsOutfit,
} from './progression.js';

const NAME_RE = /^[A-Za-z0-9_\- ]{3,16}$/;

export function createService(db, { now = () => Date.now(), randomId, randomSeed }) {
  function grantPins(p) {
    const extra = fighterUnlockedByCareer(p);
    for (const f of extra) if (!p.fighters.includes(f)) p.fighters.push(f);
    const pins = checkPins(p);
    p.pins.push(...pins);
    return { pins, fighters: extra };
  }
  function addPoints(p, pts, kind) {
    p.points += pts;
    db.addEvent({ t: now(), pid: p.id, pts, kind });
  }

  return {
    async register(username) {
      username = String(username || '').trim();
      if (!NAME_RE.test(username)) throw new Error('Username must be 3-16 letters, numbers, spaces, _ or -');
      const id = randomId();
      const p = newProfile(id, username, randomSeed());
      p.created = now();
      await db.saveProfile(p);
      return p;
    },

    async rename(p, username) {
      username = String(username || '').trim();
      if (!NAME_RE.test(username)) throw new Error('Username must be 3-16 letters, numbers, spaces, _ or -');
      p.username = username;
      await db.saveProfile(p);
      return publicProfile(p);
    },

    async select(p, sel) {
      const s = p.selected;
      if (sel.fighter && p.fighters.includes(sel.fighter)) s.fighter = sel.fighter;
      if (sel.skin && sel.forFighter && FIGHTERS[sel.forFighter] && ownsSkin(p, sel.forFighter, sel.skin)) s.skins[sel.forFighter] = sel.skin;
      if (sel.outfit && sel.forFighter && FIGHTERS[sel.forFighter] && ownsOutfit(p, sel.forFighter, sel.outfit)) s.outfits[sel.forFighter] = sel.outfit;
      if ('effect' in sel && (sel.effect === null || p.items.includes(sel.effect))) s.effect = sel.effect;
      if ('victory' in sel && (sel.victory === null || p.items.includes(sel.victory))) s.victory = sel.victory;
      if ('arenaSkin' in sel && (sel.arenaSkin === null || p.items.includes(sel.arenaSkin))) s.arenaSkin = sel.arenaSkin;
      await db.saveProfile(p);
      return publicProfile(p);
    },

    async buy(p, itemId) {
      const item = CATALOG_MAP[itemId];
      if (!item) throw new Error('Unknown item');
      if (item.type === 'fighter') {
        if (p.fighters.includes(item.fighter)) throw new Error('Already unlocked');
      } else if (p.items.includes(itemId)) throw new Error('Already owned');
      if (p.coins < item.price) throw new Error('Not enough Sole Coins');
      p.coins -= item.price;
      if (item.type === 'fighter') p.fighters.push(item.fighter); else p.items.push(itemId);
      const g = grantPins(p);
      await db.saveProfile(p);
      return { profile: publicProfile(p), newPins: g.pins };
    },

    // Free colour customisation (palette colours only).
    async customize(p, fighter, custom) {
      if (!FIGHTERS[fighter]) throw new Error('Unknown fighter');
      p.custom = p.custom || {};
      const c = cleanCustom(custom);
      if (c) p.custom[fighter] = c; else delete p.custom[fighter];
      await db.saveProfile(p);
      return publicProfile(p);
    },

    // Server decides the opponent; the client cannot pick an easier fight.
    async careerTicket(p, fighter) {
      if (!p.fighters.includes(fighter)) throw new Error('Fighter locked');
      const opp = careerOpponent(p.seed, p.careerIndex, fighter);
      const seed = (hashString(randomId()) ^ p.careerIndex) >>> 0;
      p.ticket = { id: randomId(), seed, index: p.careerIndex, fighter, opp, issued: now() };
      await db.saveProfile(p);
      return p.ticket;
    },

    // Verify a career fight by re-simulating it from the recorded inputs.
    async careerResult(p, ticketId, inputsRle) {
      const t = p.ticket;
      if (!t || t.id !== ticketId) throw new Error('Unknown or expired fight ticket');
      p.ticket = null;
      let inputs;
      try { inputs = rleDecode(inputsRle); } catch { throw new Error('Corrupt input log'); }
      const cfg = careerCfg(t);
      const s = replayMatch(cfg, inputs);
      if (!s.over) { await db.saveProfile(p); throw new Error('Replay did not finish — result rejected'); }
      const won = s.winner === 0;
      const stats = s.stats[0];
      const pos = careerPosition(t.index);
      const rew = careerRewards({ won, stats, stage: pos.stage, boss: t.opp.boss, frames: s.frame, encore: pos.done });
      rew.matchPoints = Math.round((stats.points || 0) / 10);
      rew.points += rew.matchPoints;
      p.coins += rew.coins;
      addPoints(p, rew.points, 'career');
      applyStats(p, stats);
      const prevIndex = p.careerIndex;
      if (won) {
        p.wins++; p.careerWins++;
        if (t.index === p.careerIndex) p.careerIndex++;
        if (t.opp.boss) p.bossWins++;
      } else { p.losses++; p.careerLosses++; }
      const daily = applyDaily(p, dayKey(now()), stats, { careerWin: won });
      for (const c of daily) { p.coins += c.coins; p.dailyDone++; }
      const g = grantPins(p);
      p.history = [...(p.history || []), { t: now(), mode: 'career', won, vs: t.opp.fighter, tier: t.opp.tier, combo: stats.maxCombo }].slice(-30);
      await db.saveProfile(p);
      const stageCleared = won && careerPosition(prevIndex).stage !== careerPosition(p.careerIndex).stage && careerPosition(prevIndex).stage < CAREER.length;
      return { verified: true, won, rewards: rew, daily, newPins: g.pins, newFighters: g.fighters, stageCleared, profile: publicProfile(p), stats, frames: s.frame };
    },

    // Called only by the server's own online match simulation (1v1 helper).
    async onlineResult(pa, pb, winnerSlot, stats, frames) {
      return this.brawlResult([pa, pb], winnerSlot, stats, frames);
    },

    // Free-for-all result for any number of players. Ratings change pairwise by final placing
    // (multi-player Elo); rewards scale with placing and in-match points.
    async brawlResult(players, winnerSlot, stats, frames) {
      const n = players.length;
      const res = [];
      const tooShort = frames < 60 * 20;
      const recent = (p, oid) => (p.history || []).filter((h) => h.mode === 'online' && (h.vsId === oid || (h.vsIds || []).includes(oid)) && now() - h.t < 86400000).length;
      const place = (i) => stats[i].place || (i === winnerSlot ? 1 : 2);
      const k = n > 2 ? Math.max(8, Math.round(32 / (n - 1)) * 2) : 32;
      const deltas = players.map((p, i) => {
        let d = 0;
        players.forEach((o, j) => {
          if (i === j || !o) return;
          const sc = place(i) < place(j) ? 1 : place(i) > place(j) ? 0 : 0.5;
          d += elo(p.rating, o.rating, sc, k);
        });
        return n > 2 ? Math.round(d / 2) : d;
      });
      for (let i = 0; i < n; i++) {
        const p = players[i];
        if (!p) { res.push(null); continue; }
        const others = players.filter((o, j) => o && j !== i);
        const won = winnerSlot === i;
        // anti-farming: repeated games vs the same rivals in 24h stop paying out, very short games never do
        const farm = tooShort || others.every((o) => recent(p, o.id) >= 5);
        const rew = farm ? { coins: 0, points: 0 } : mpRewards({ won, stats: stats[i], place: place(i), n });
        p.coins += rew.coins;
        addPoints(p, rew.points, 'online');
        const d = deltas[i];
        if (!farm) { p.rating = Math.max(100, p.rating + d); p.ratedGames++; }
        if (won) { p.wins++; p.mpWins++; } else { p.losses++; p.mpLosses++; }
        applyStats(p, stats[i]);
        const daily = applyDaily(p, dayKey(now()), stats[i], { mpWin: won });
        for (const c of daily) { p.coins += c.coins; p.dailyDone++; }
        const g = grantPins(p);
        const o = others[0];
        p.history = [...(p.history || []), { t: now(), mode: 'online', won, place: place(i), players: n, vs: o ? o.selected.fighter : '', vsName: n > 2 ? `${n - 1} rivals` : o ? o.username : '', vsId: o ? o.id : '', vsIds: others.map((x) => x.id), combo: stats[i].maxCombo }].slice(-30);
        await db.saveProfile(p);
        res.push({ won, place: place(i), players: n, rewards: rew, ratingDelta: farm ? 0 : d, farmLimited: farm, daily, newPins: g.pins, profile: publicProfile(p) });
      }
      return res;
    },

    async leaderboard(type) {
      const profiles = await db.allProfiles();
      let rows;
      if (type === 'daily' || type === 'weekly') {
        const since = type === 'daily' ? startOfDay(now()) : now() - 7 * 86400000;
        const sums = {};
        for (const e of await db.events()) if (e.t >= since) sums[e.pid] = (sums[e.pid] || 0) + e.pts;
        rows = profiles.filter((p) => sums[p.id]).map((p) => ({ name: p.username, value: sums[p.id], sub: `${p.wins}W ${p.losses}L` }));
      } else if (type === 'career') {
        rows = profiles.map((p) => ({ name: p.username, value: p.careerIndex, sub: `${p.careerWins}W ${p.careerLosses}L · best combo ${p.bestCombo}` })).filter((r) => r.value > 0);
      } else if (type === 'score') {
        rows = profiles.filter((p) => p.bestScore > 0).map((p) => ({ name: p.username, value: p.bestScore, sub: `best match score · ${p.kills || 0} KOs` }));
      } else if (type === 'ranked') {
        rows = profiles.filter((p) => p.ratedGames > 0).map((p) => ({ name: p.username, value: p.rating, sub: `${p.mpWins}W ${p.mpLosses}L` }));
      } else {
        rows = profiles.filter((p) => p.points > 0).map((p) => ({ name: p.username, value: p.points, sub: `${p.wins}W ${p.losses}L` }));
      }
      return rows.sort((a, b) => b.value - a.value).slice(0, 50);
    },
  };
}

function startOfDay(t) {
  const d = new Date(t);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

export function careerCfg(t) {
  return {
    p1: { fighter: t.fighter },
    p2: { fighter: t.opp.fighter, boss: t.opp.boss },
    seed: t.seed, ai: [null, t.opp.tier], arena: t.opp.arena, mode: 'career',
  };
}
