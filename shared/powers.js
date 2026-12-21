// Character powers (charged by holding CHARGE), loot drops and career-only stat upgrades.
// Plain data shared by the simulation, the server and the UI.

// Every fighter charges a POWER bar by holding CHARGE (heals a little while charging).
// When the bar is full, a fresh CHARGE press unleashes that fighter's own power:
// a shockwave around them plus a timed buff.
//  burst: { r: radius, dmg, launch }   buff: multipliers active for `dur` frames
//  dmg: outgoing damage x, def: incoming damage x, spd: walk/dash speed x, cd: cooldown speed x,
//  steal: fraction of damage dealt healed back, regen: fraction of max HP per second
export const POWERS = {
  streetking:   { name: 'CROWN RUSH', desc: 'Shockwave, then +30% damage for 8s', color: '#ff3b30', burst: { r: 2.3, dmg: 10 }, buff: { dmg: 1.3 }, dur: 480 },
  velocity:     { name: 'AFTERBURN', desc: '+50% speed and 2x faster specials for 8s', color: '#3de0ff', burst: { r: 1.9, dmg: 7 }, buff: { spd: 1.5, cd: 2 }, dur: 480 },
  goldensole:   { name: 'GOLD PLATING', desc: 'Take 45% less damage for 9s', color: '#ffd24a', burst: { r: 2.1, dmg: 9 }, buff: { def: 0.55 }, dur: 540 },
  neonstriker:  { name: 'OVERCLOCK', desc: 'Resets specials, 3x faster cooldowns for 8s', color: '#39ff88', burst: { r: 2.0, dmg: 8 }, buff: { cd: 3 }, reset: true, dur: 480 },
  shadowstep:   { name: 'SOUL STEAL', desc: 'Hits heal you for 40% of their damage for 8s', color: '#a066ff', burst: { r: 2.0, dmg: 8 }, buff: { steal: 0.4 }, dur: 480 },
  goldenlegend: { name: 'LEGACY', desc: 'Heal 20% HP, +15% damage for 8s', color: '#f5f0e6', burst: { r: 2.0, dmg: 8 }, heal: 0.2, buff: { dmg: 1.15 }, dur: 480 },
  monsoon:      { name: 'TYPHOON', desc: 'Huge launching shockwave around you', color: '#4da3ff', burst: { r: 3.3, dmg: 16, launch: true }, buff: {}, dur: 0 },
  warrior:      { name: 'TWIN TEMPEST', desc: 'Blade storm around you, then +35% speed and 2x faster specials for 8s', color: '#38e0d0', burst: { r: 2.2, dmg: 9 }, buff: { spd: 1.35, cd: 2 }, dur: 480 },
  wyrm:         { name: 'DRAGONFIRE', desc: 'Fiery shockwave, then +25% damage and 25% less damage taken for 7s', color: '#ff3b1a', burst: { r: 2.6, dmg: 12 }, buff: { dmg: 1.25, def: 0.75 }, dur: 420 },
  emperor:      { name: 'IMPERIAL DECREE', desc: 'Regenerate HP, take 30% less damage for 8s', color: '#ff4d2e', burst: { r: 2.4, dmg: 10 }, buff: { regen: 0.03, def: 0.7 }, dur: 480 },
};

export const POWER_MAX = 100;
export const CHARGE_RATE = 0.45; // power per frame while charging (≈3.7s to fill)
export const CHARGE_HEAL = 0.04; // fraction of max HP per second while charging
export const CHARGE_HEAL_CAP = 0.3; // max fraction of max HP healed by charging per round

// Loot drops: appear at random times during a round; walk over one to take it.
// dur > 0: timed ability (frames). dur 0: instant.
export const LOOT = {
  boost:  { name: 'SPEED LACES', desc: '+45% speed for 10s', color: '#3de0ff', dur: 600 },
  gold:   { name: 'GOLDEN SOLES', desc: '+35% damage for 10s', color: '#ffd24a', dur: 600 },
  shield: { name: 'LACE SHIELD', desc: 'Absorbs the next 35 damage (12s)', color: '#7cf29a', dur: 720 },
  insole: { name: 'FRESH INSOLE', desc: 'Heals 30% HP', color: '#ff6b9a', dur: 0 },
  hype:   { name: 'HYPE DROP', desc: 'Full Sole Meter and +50 Power', color: '#b06bff', dur: 0 },
  quake:  { name: 'SHOCK STOMP', desc: 'Shockwave hits everyone near you', color: '#ff8a3d', dur: 0 },
};
export const LOOT_KINDS = Object.keys(LOOT);

// Career / vs-bot stat upgrades bought with coins. Online always uses base stats.
export const UPGRADE_MAX = 5;
export const UPGRADES = [
  { id: 'hp', name: 'TOUGH SOLES', desc: '+5% max HP per level', base: 120 },
  { id: 'atk', name: 'HEAVY TOE', desc: '+4% damage per level', base: 140 },
  { id: 'def', name: 'PADDED COLLAR', desc: '-3.5% damage taken per level', base: 140 },
  { id: 'spd', name: 'LIGHT LACES', desc: '+4% walk speed per level', base: 100 },
  { id: 'pwr', name: 'POWER CELL', desc: '+15% charge speed per level', base: 110 },
];
export const UPGRADE_MAP = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));
export function upgradeCost(id, level) {
  // cost of buying `level` (1..UPGRADE_MAX)
  return UPGRADE_MAP[id].base * level + 40 * level * level;
}
export function cleanUpgrades(up) {
  const o = {};
  for (const u of UPGRADES) {
    const v = up && Number.isInteger(up[u.id]) ? up[u.id] : 0;
    o[u.id] = Math.max(0, Math.min(UPGRADE_MAX, v));
  }
  return o;
}

// Free cosmetic colour customisation (any player, any mode). Only palette colours are accepted.
export const PALETTE = {
  top: ['#c4161c', '#141414', '#f2f2f2', '#1f4fd1', '#0e8a5f', '#7a2fd0', '#e0a100', '#ff6b9a', '#2a2f3a', '#ff7a1a', '#18b6c9', '#6b4a2b'],
  pants: ['#1a1a1a', '#2a2f3a', '#3b4a6b', '#e8e2d6', '#5a4632', '#7a7a7a', '#14304f', '#3d2a52'],
  hair: ['#111111', '#3a2414', '#7a4a22', '#d8b25a', '#e8e2d6', '#b4322a', '#2b6bd6', '#ff6b9a', '#39ff88'],
};
export function cleanCustom(c) {
  if (!c || typeof c !== 'object') return null;
  const o = {};
  for (const k of Object.keys(PALETTE)) if (PALETTE[k].includes(c[k])) o[k] = c[k];
  return Object.keys(o).length ? o : null;
}
