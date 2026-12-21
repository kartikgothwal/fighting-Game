// Career ladder, rewards, pins, shop catalog, daily challenges and ranking.
// Shared so the server computes the authoritative values and the client can preview them.
import { ROSTER, FIGHTERS } from './fighters.js';
import { hashString, makeRng } from './core.js';

// ---------------- career ----------------
export const CAREER = [
  { id: 'rookie', name: 'ROOKIE CIRCUIT', tier: 'rookie', fights: 3, venue: 'flagship', blurb: 'Street qualifiers outside the Asian Footwears flagship store.' },
  { id: 'skilled', name: 'SKILLED SERIES', tier: 'skilled', fights: 3, venue: 'market', blurb: 'Night-market showdowns. Opponents start reading your habits.' },
  { id: 'elite', name: 'ELITE LEAGUE', tier: 'elite', fights: 3, venue: 'factory', blurb: 'Factory-floor brawls. Counters, sidesteps and real combos.' },
  { id: 'champion', name: 'CHAMPION BRACKET', tier: 'champion', fights: 3, venue: 'dome', blurb: 'The best in Asia. They punish every mistake.' },
  { id: 'boss', name: 'ASIAN FOOTWEARS CHAMPIONSHIP FINAL', tier: 'legend', fights: 1, boss: true, venue: 'throne', blurb: 'Take the Obsidian Throne from EMPEROR SOLE.' },
  { id: 'mythic', name: 'MYTHIC TOUR', tier: 'mythic', fights: 3, venue: 'market', blurb: 'Beyond the title. Opponents adapt within the match.' },
  { id: 'apex', name: 'APEX GAUNTLET', tier: 'apex', fights: 3, venue: 'factory', blurb: 'Near-perfect defence and punishment.' },
  { id: 'sole', name: 'SOLE LEGEND', tier: 'sole', fights: 1, boss: true, venue: 'throne', blurb: 'EMPEROR SOLE: Ascended. The hardest fight in the game.' },
];
export const CAREER_TOTAL = CAREER.reduce((a, s) => a + s.fights, 0);

export function careerPosition(index) {
  let i = index;
  for (let st = 0; st < CAREER.length; st++) {
    if (i < CAREER[st].fights) return { stage: st, fight: i, done: false };
    i -= CAREER[st].fights;
  }
  // endless encore after the full ladder
  return { stage: CAREER.length, fight: i, done: true };
}

// Which opponent the player faces at a ladder index. Deterministic per profile.
export function careerOpponent(profileSeed, index, playerFighter) {
  const pos = careerPosition(index);
  if (pos.stage < CAREER.length && CAREER[pos.stage].boss) {
    return { fighter: 'emperor', boss: true, tier: CAREER[pos.stage].tier, stage: pos.stage, fight: pos.fight, arena: 'throne' };
  }
  const pool = ROSTER.filter((f) => !f.boss && f.id !== playerFighter).map((f) => f.id);
  const r = makeRng((profileSeed ^ hashString('opp' + index)) >>> 0);
  const fighter = pool[r.int(pool.length)];
  const stage = pos.stage < CAREER.length ? CAREER[pos.stage] : { tier: ['mythic', 'apex', 'sole'][r.int(3)], venue: ['flagship', 'market', 'factory', 'dome'][r.int(4)] };
  return { fighter, boss: false, tier: stage.tier, stage: pos.stage, fight: pos.fight, arena: stage.venue, encore: pos.done };
}

// ---------------- pins ----------------
export const PINS = [
  { id: 'bronze', name: 'BRONZE SNEAKER', desc: 'Win 5 fights.', metal: 'bronze', icon: 'sneaker', goal: (p) => [p.wins, 5] },
  { id: 'silver', name: 'SILVER SNEAKER', desc: 'Win 20 fights.', metal: 'silver', icon: 'sneaker', goal: (p) => [p.wins, 20] },
  { id: 'goldlace', name: 'GOLD LACE', desc: 'Win 50 fights.', metal: 'gold', icon: 'lace', goal: (p) => [p.wins, 50] },
  { id: 'goldensole', name: 'GOLDEN SOLE', desc: 'Defeat a boss.', metal: 'gold', icon: 'sole', goal: (p) => [p.bossWins, 1] },
  { id: 'champion', name: 'ASIAN CHAMPION', desc: 'Win the Asian Footwears Championship (career stage 5).', metal: 'gold', icon: 'trophy', goal: (p) => [p.careerIndex >= stageStart(5) ? 1 : 0, 1] },
  { id: 'legendary', name: 'LEGENDARY SNEAKER', desc: 'Complete SOLE LEGEND, the hardest career stage.', metal: 'diamond', icon: 'crown', goal: (p) => [p.careerIndex >= CAREER_TOTAL ? 1 : 0, 1] },
  { id: 'combo5', name: 'COMBO STARTER', desc: 'Land a 5-hit combo.', metal: 'bronze', icon: 'bolt', goal: (p) => [Math.min(p.bestCombo, 5), 5] },
  { id: 'combo10', name: 'COMBO PRO', desc: 'Land a 10-hit combo.', metal: 'silver', icon: 'bolt', goal: (p) => [Math.min(p.bestCombo, 10), 10] },
  { id: 'combo20', name: 'COMBO MASTER', desc: 'Land a 20-hit combo.', metal: 'gold', icon: 'bolt', goal: (p) => [Math.min(p.bestCombo, 20), 20] },
  { id: 'flawless', name: 'FLAWLESS STEP', desc: 'Win a round without taking damage.', metal: 'silver', icon: 'star', goal: (p) => [Math.min(p.perfects, 1), 1] },
  { id: 'ultko', name: 'ULTIMATE FINISH', desc: 'KO an opponent with an ultimate.', metal: 'silver', icon: 'flame', goal: (p) => [Math.min(p.ultKOs, 1), 1] },
  { id: 'parry', name: 'PARRY KING', desc: 'Parry 10 attacks (tap BLOCK right before a hit).', metal: 'silver', icon: 'shield', goal: (p) => [Math.min(p.parries, 10), 10] },
  { id: 'online1', name: 'ONLINE DEBUT', desc: 'Win an online match.', metal: 'bronze', icon: 'globe', goal: (p) => [Math.min(p.mpWins, 1), 1] },
  { id: 'online10', name: 'STREET RIVAL', desc: 'Win 10 online matches.', metal: 'gold', icon: 'globe', goal: (p) => [Math.min(p.mpWins, 10), 10] },
  { id: 'daily7', name: 'DAILY GRINDER', desc: 'Complete 7 daily challenges.', metal: 'silver', icon: 'calendar', goal: (p) => [Math.min(p.dailyDone, 7), 7] },
  { id: 'collector', name: 'FULL ROSTER', desc: 'Unlock every fighter.', metal: 'gold', icon: 'roster', goal: (p) => [p.fighters.length, ROSTER.length] },
  { id: 'sneakerhead', name: 'SNEAKERHEAD', desc: 'Own 10 sneaker colorways or cosmetics.', metal: 'diamond', icon: 'box', goal: (p) => [Math.min(p.items.length, 10), 10] },
];
export const PIN_MAP = Object.fromEntries(PINS.map((p) => [p.id, p]));

function stageStart(stage) {
  let n = 0;
  for (let i = 0; i < stage; i++) n += CAREER[i].fights;
  return n;
}
export { stageStart };

export function checkPins(profile) {
  const earned = [];
  for (const pin of PINS) {
    if (profile.pins.includes(pin.id)) continue;
    const [cur, goal] = pin.goal(profile);
    if (cur >= goal) earned.push(pin.id);
  }
  return earned;
}

// ---------------- catalog ----------------
export const EFFECTS = [
  { id: 'fx-gold', name: 'Gold Dust Trail', color: '#ffd24a', price: 500 },
  { id: 'fx-neon', name: 'Neon Pulse Trail', color: '#ff2bd6', price: 500 },
  { id: 'fx-sakura', name: 'Sakura Petal Trail', color: '#ff8fb8', price: 600 },
  { id: 'fx-flame', name: 'Flame Step Trail', color: '#ff6a00', price: 600 },
];
export const VICTORIES = [
  { id: 'vic-laceup', name: 'Lace Up (victory)', price: 450 },
  { id: 'vic-sneakerflex', name: 'Sneaker Flex (victory)', price: 600 },
  { id: 'vic-slide', name: 'Slide Step (victory)', price: 600 },
];
export const ARENA_SKINS = [
  { id: 'arena-night', name: 'Flagship After Dark (arena skin)', arena: 'flagship', price: 800 },
  { id: 'arena-gold', name: 'Golden Dome (arena skin)', arena: 'dome', price: 900 },
];

export function catalog() {
  const items = [];
  for (const f of ROSTER) {
    if (f.unlock.price && f.unlock.type !== 'boss') items.push({ id: 'fighter-' + f.id, type: 'fighter', fighter: f.id, name: f.name, price: f.unlock.price });
    for (const c of f.sneaker.colorways) if (c.price) items.push({ id: `shoe-${f.id}-${c.id}`, type: 'sneaker', fighter: f.id, skin: c.id, name: `${f.sneaker.name} “${c.name}”`, price: c.price, colors: c });
    for (const o of f.look.outfits) if (o.price) items.push({ id: `outfit-${f.id}-${o.id}`, type: 'outfit', fighter: f.id, outfit: o.id, name: `${f.name} — ${o.name}`, price: o.price, colors: o });
  }
  for (const e of EFFECTS) items.push({ ...e, type: 'effect' });
  for (const v of VICTORIES) items.push({ ...v, type: 'victory' });
  for (const a of ARENA_SKINS) items.push({ ...a, type: 'arena' });
  return items;
}
export const CATALOG = catalog();
export const CATALOG_MAP = Object.fromEntries(CATALOG.map((i) => [i.id, i]));

// Everything is unlocked for every player: all fighters, sneakers, outfits, effects, victories and arena skins.
const ALL_FIGHTERS = ROSTER.map((f) => f.id);
const ALL_ITEMS = CATALOG.filter((i) => i.type !== 'fighter').map((i) => i.id);
export function unlockAll(p) {
  if (!p) return p;
  for (const f of ALL_FIGHTERS) if (!p.fighters.includes(f)) p.fighters.push(f);
  for (const i of ALL_ITEMS) if (!p.items.includes(i)) p.items.push(i);
  return p;
}

// everything is unlocked: any real colourway / outfit is owned
export function ownsSkin(profile, fighter, skin) {
  return !!(FIGHTERS[fighter] && FIGHTERS[fighter].sneaker.colorways.some((c) => c.id === skin));
}
export function ownsOutfit(profile, fighter, outfit) {
  return !!(FIGHTERS[fighter] && FIGHTERS[fighter].look.outfits.some((o) => o.id === outfit));
}

// ---------------- profile ----------------
export function newProfile(id, username, seed) {
  return {
    id, username, seed: seed >>> 0, created: 0,
    coins: 300, points: 0, wins: 0, losses: 0, careerWins: 0, careerLosses: 0, mpWins: 0, mpLosses: 0,
    careerIndex: 0, bossWins: 0, bestCombo: 0, perfects: 0, ultKOs: 0, parries: 0, dailyDone: 0,
    fighters: [...ALL_FIGHTERS],
    items: [...ALL_ITEMS], pins: [], rating: 1000, ratedGames: 0,
    selected: { fighter: 'streetking', skins: {}, outfits: {}, effect: null, victory: null, arenaSkin: null },
    daily: { day: '', progress: {}, claimed: [] },
    history: [], upgrades: {}, custom: {}, bestScore: 0, kills: 0,
  };
}

export function careerLevel(p) {
  return 1 + Math.floor(Math.sqrt(p.points / 150));
}

export function rankName(rating) {
  if (rating >= 1600) return 'SOLE LEGEND';
  if (rating >= 1450) return 'DIAMOND LACE';
  if (rating >= 1300) return 'GOLD SOLE';
  if (rating >= 1150) return 'SILVER STITCH';
  if (rating >= 1000) return 'BRONZE TOE';
  return 'FRESH KICKS';
}

export function elo(ra, rb, scoreA, k = 32) {
  const ea = 1 / (1 + Math.pow(10, (rb - ra) / 400));
  return Math.round(k * (scoreA - ea));
}

// ---------------- rewards ----------------
// stats: sim match stats for the player slot; tier & stage from the server-issued ticket.
export function careerRewards({ won, stats, stage, boss, frames, encore }) {
  const stg = Math.min(stage, CAREER.length - 1);
  if (!won) return { coins: 15, points: 20 + stats.hits * 2, lines: [['Fight bonus', 15]] };
  const lines = [];
  let coins = 50 + 25 * stg;
  let points = 100 * (stg + 1);
  lines.push(['Victory', coins]);
  if (stats.perfect) { coins += 40 * stats.perfect; points += 150 * stats.perfect; lines.push(['Perfect round', 40 * stats.perfect]); }
  if (stats.maxCombo >= 5) { const b = Math.min(100, stats.maxCombo * 5); coins += b; points += stats.maxCombo * 15; lines.push([`${stats.maxCombo}-hit combo`, b]); }
  if (stats.parries) { coins += stats.parries * 5; lines.push(['Parries', stats.parries * 5]); }
  if (stats.ultKO) { coins += 30; points += 100; lines.push(['Ultimate finish', 30]); }
  if (frames < 60 * 70) { coins += 25; points += 80; lines.push(['Speed win', 25]); }
  if (boss) { coins += 500; points += 1500; lines.push(['BOSS DEFEATED', 500]); }
  if (encore) { coins = Math.round(coins * 0.6); }
  return { coins, points, lines };
}

export function mpRewards({ won, stats, place = won ? 1 : 2, n = 2 }) {
  const matchPoints = Math.round((stats.points || 0) / 10);
  if (won) return { coins: 120 + Math.min(60, stats.maxCombo * 4) + (n - 2) * 15, points: 250 + stats.hits * 3 + matchPoints, matchPoints };
  // brawls: the higher you place, the more you earn
  const bonus = Math.max(0, n - place) * 12;
  return { coins: 30 + bonus, points: 40 + stats.hits * 2 + matchPoints, matchPoints };
}

// ---------------- daily challenges ----------------
const DAILY_POOL = [
  { id: 'win3', text: 'Win 3 career fights', stat: 'careerWins', goal: 3, coins: 150 },
  { id: 'combo8', text: 'Land an 8-hit combo', stat: 'combo', goal: 8, coins: 150 },
  { id: 'special10', text: 'Use 10 special moves', stat: 'specials', goal: 10, coins: 120 },
  { id: 'parry3', text: 'Parry 3 attacks', stat: 'parries', goal: 3, coins: 180 },
  { id: 'perfect1', text: 'Win a round flawlessly', stat: 'perfect', goal: 1, coins: 200 },
  { id: 'ult2', text: 'Land 2 ultimates', stat: 'ults', goal: 2, coins: 160 },
  { id: 'throw4', text: 'Land 4 throws', stat: 'throws', goal: 4, coins: 120 },
  { id: 'mp1', text: 'Win an online match', stat: 'mpWins', goal: 1, coins: 220 },
  { id: 'counter5', text: 'Land 5 counter hits', stat: 'counters', goal: 5, coins: 140 },
];
export function dailyFor(day) {
  const r = makeRng(hashString('daily' + day));
  const pool = [...DAILY_POOL];
  const out = [];
  for (let i = 0; i < 3; i++) out.push(pool.splice(r.int(pool.length), 1)[0]);
  return out;
}
export function dayKey(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}
// Update daily progress from validated match stats; returns completed challenge ids.
export function applyDaily(profile, day, stats, extra = {}) {
  if (profile.daily.day !== day) profile.daily = { day, progress: {}, claimed: [] };
  const done = [];
  for (const c of dailyFor(day)) {
    if (profile.daily.claimed.includes(c.id)) continue;
    let inc = 0;
    if (c.stat === 'careerWins') inc = extra.careerWin ? 1 : 0;
    else if (c.stat === 'mpWins') inc = extra.mpWin ? 1 : 0;
    else if (c.stat === 'combo') inc = stats.maxCombo >= c.goal ? c.goal : 0;
    else inc = stats[c.stat] || 0;
    const cur = (profile.daily.progress[c.id] || 0) + inc;
    profile.daily.progress[c.id] = Math.min(cur, c.goal);
    if (cur >= c.goal) { profile.daily.claimed.push(c.id); done.push(c); }
  }
  return done;
}

// Apply validated match stats to lifetime profile stats (shared by server + offline mode).
export function applyStats(p, stats) {
  p.bestCombo = Math.max(p.bestCombo, stats.maxCombo);
  p.perfects += stats.perfect;
  p.parries += stats.parries;
  if (stats.ultKO) p.ultKOs++;
  p.bestScore = Math.max(p.bestScore || 0, stats.points || 0);
  p.kills = (p.kills || 0) + (stats.kills || 0);
}

export function fighterUnlockedByCareer(p) {
  const out = [];
  for (const f of ROSTER) {
    if (p.fighters.includes(f.id)) continue;
    if (f.unlock.type === 'career' && p.careerIndex >= stageStart(f.unlock.stage + 1)) out.push(f.id);
    if (f.unlock.type === 'boss' && p.bossWins > 0) out.push(f.id);
  }
  return out;
}

export function publicProfile(p) {
  unlockAll(p);
  const games = p.wins + p.losses;
  return {
    id: p.id, username: p.username, coins: p.coins, points: p.points, wins: p.wins, losses: p.losses,
    careerWins: p.careerWins, careerLosses: p.careerLosses, mpWins: p.mpWins, mpLosses: p.mpLosses,
    careerIndex: p.careerIndex, bossWins: p.bossWins, bestCombo: p.bestCombo, perfects: p.perfects, ultKOs: p.ultKOs, parries: p.parries,
    dailyDone: p.dailyDone, fighters: p.fighters, items: p.items, pins: p.pins, rating: p.rating, ratedGames: p.ratedGames,
    selected: p.selected, daily: p.daily, level: careerLevel(p), rank: rankName(p.rating), winRate: games ? Math.round((p.wins / games) * 100) : 0,
    history: (p.history || []).slice(-10), upgrades: p.upgrades || {}, custom: p.custom || {}, bestScore: p.bestScore || 0, kills: p.kills || 0,
  };
}

export { FIGHTERS };
