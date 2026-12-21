// Fighter roster: stats, looks (for the procedural 3D models) and frame data for every move.
// Frames are 60 fps. A move's frame counter starts at 1.
// hit: { at, len, dmg, level: high|mid|low|over, reach, radius, h, kb, ks (hitstun), bs (blockstun),
//        launch (vertical velocity), kd (knockdown), wall (wall splat), otg (hits downed), crumple }

const H = 1.5, M = 1.05, L = 0.28, O = 1.3;

function hit(o) {
  return {
    len: 2, level: 'mid', reach: 1.0, radius: 0.32, h: M, kb: 0.04, ks: 20, bs: 14,
    launch: 0, kd: false, wall: false, otg: false, crumple: false, ...o,
  };
}

// Build the shared normal-move set for one archetype.
// fs: frame scale (<1 faster), rs: reach scale, ds: damage scale.
function normals({ fs = 1, rs = 1, ds = 1, sig, kick }) {
  const F = (n) => Math.max(1, Math.round(n * fs));
  const mv = (id, name, total, hits, extra = {}) => ({ id, name, kind: 'normal', total, hits, ...extra });
  const m = {};
  const jabAt = F(8);
  m.jab = mv('jab', 'Lace Jab', jabAt + 2 + F(13), [hit({ at: jabAt, dmg: 5 * ds, level: 'high', reach: 0.95 * rs, h: H, ks: 19, bs: 15, kb: 0.025 })], { anim: 'jab', chains: { LP: 'jab2', HP: 'cross' } });
  const j2 = F(8);
  m.jab2 = mv('jab2', 'Double Lace', j2 + 2 + F(15), [hit({ at: j2, dmg: 6 * ds, level: 'high', reach: 1.0 * rs, h: H, ks: 20, bs: 14, kb: 0.03 })], { anim: 'cross', chains: { HP: sig.id, HK: 'kickfin' } });
  const cr = F(12);
  m.cross = mv('cross', 'Heel Cross', cr + 3 + F(17), [hit({ at: cr, len: 3, dmg: 10 * ds, level: 'mid', reach: 1.05 * rs, h: M + 0.15, ks: 22, bs: 13, kb: 0.06 })], { anim: 'cross', chains: { HK: 'kickfin' } });
  const hp = F(13);
  m.power = mv('power', 'Insole Hook', hp + 3 + F(19), [hit({ at: hp, len: 3, dmg: 11 * ds, level: 'mid', reach: 1.05 * rs, h: M + 0.1, ks: 23, bs: 12, kb: 0.07 })], { anim: 'hook', chains: { HK: 'kickfin' } });
  const lk = F(11);
  m.lowkick = mv('lowkick', 'Toe Tap', lk + 2 + F(16), [hit({ at: lk, dmg: 6 * ds, level: 'low', reach: 1.05 * rs, h: L, ks: 19, bs: 13, kb: 0.03 })], { anim: 'lowkick', chains: { HK: 'kickfin' } });
  const hk = F(16);
  m.roundhouse = mv('roundhouse', 'Outsole Roundhouse', hk + 4 + F(22), [hit({ at: hk, len: 4, dmg: 13 * ds, level: 'high', reach: 1.25 * rs, radius: 0.38, h: H - 0.05, ks: 26, bs: 12, kb: 0.11 })], { anim: 'roundhouse', tracking: true });
  // crouching
  const dlp = F(9);
  m.cjab = mv('cjab', 'Crouch Jab', dlp + 2 + F(12), [hit({ at: dlp, dmg: 4 * ds, level: 'low', reach: 0.95 * rs, h: 0.45, ks: 17, bs: 13, kb: 0.02 })], { anim: 'cjab', crouch: true });
  const up = F(15);
  m.uppercut = mv('uppercut', 'Sole Launcher', up + 3 + F(26), [hit({ at: up, len: 3, dmg: 12 * ds, level: 'mid', reach: 0.95 * rs, radius: 0.4, h: 1.2, ks: 30, bs: 10, kb: 0.02, launch: 0.2 })], { anim: 'uppercut', crouch: true, antiAir: true });
  const dlk = F(12);
  m.sweep = mv('sweep', 'Ankle Snap', dlk + 2 + F(17), [hit({ at: dlk, dmg: 7 * ds, level: 'low', reach: 1.15 * rs, h: 0.22, ks: 20, bs: 12, kb: 0.035 })], { anim: 'sweep', crouch: true });
  const dhk = F(17);
  m.bigsweep = mv('bigsweep', 'Floor Sweep', dhk + 4 + F(28), [hit({ at: dhk, len: 4, dmg: 12 * ds, level: 'low', reach: 1.3 * rs, radius: 0.4, h: 0.22, ks: 40, bs: 10, kb: 0.05, kd: true })], { anim: 'bigsweep', crouch: true, spin: 360 });
  // forward variants
  const fhp = F(15);
  m.lunge = mv('lunge', 'Stride Punch', fhp + 3 + F(19), [hit({ at: fhp, len: 3, dmg: 12 * ds, level: 'mid', reach: 1.1 * rs, h: M + 0.15, ks: 24, bs: 13, kb: 0.09 })], { anim: 'lunge', move: [{ from: 3, to: fhp, fwd: 0.05 }] });
  const fhk = F(21);
  m.axe = mv('axe', 'Heel Drop', fhk + 3 + F(22), [hit({ at: fhk, len: 3, dmg: 14 * ds, level: 'over', reach: 1.15 * rs, radius: 0.4, h: 1.0, ks: 28, bs: 12, kb: 0.05, kd: true })], { anim: 'axe' });
  const flk = F(13);
  m.frontkick = mv('frontkick', 'Push Kick', flk + 3 + F(18), [hit({ at: flk, len: 3, dmg: 9 * ds, level: 'mid', reach: 1.2 * rs, h: M, ks: 22, bs: 15, kb: 0.15 })], { anim: 'frontkick' });
  // air
  m.airpunch = mv('airpunch', 'Sky Jab', 40, [hit({ at: F(6), len: 8, dmg: 8 * ds, level: 'over', reach: 0.9 * rs, h: 0.9, ks: 22, bs: 12, kb: 0.04 })], { anim: 'airpunch', air: true });
  m.airkick = mv('airkick', 'Flying Sole', 40, [hit({ at: F(8), len: 8, dmg: 11 * ds, level: 'over', reach: 1.05 * rs, radius: 0.4, h: 0.6, ks: 24, bs: 12, kb: 0.07 })], { anim: 'airkick', air: true });
  // throw
  m.throw = { id: 'throw', name: 'Lace Lock Throw', kind: 'throw', total: 32, grab: { at: 10, range: 1.05, dmg: 14 * ds, techWindow: 14 }, anim: 'grab' };
  // string finishers
  m[sig.id] = mv(sig.id, sig.name, sig.at + sig.len + sig.rec, [hit({ at: sig.at, len: sig.len, dmg: sig.dmg * ds, level: sig.level || 'mid', reach: (sig.reach || 1.1) * rs, radius: 0.4, h: sig.h || M, ks: 30, bs: 10, kb: sig.kb || 0.12, launch: sig.launch || 0, kd: !!sig.kd })], { anim: sig.anim, spin: sig.spin || 0, signature: true });
  const kf = kick || { name: 'Lace Breaker', at: 15, dmg: 12, anim: 'spinkick', spin: 360 };
  m.kickfin = mv('kickfin', kf.name, F(kf.at) + 3 + F(24), [hit({ at: F(kf.at), len: 3, dmg: kf.dmg * ds, level: kf.level || 'mid', reach: 1.25 * rs, radius: 0.42, h: kf.h || M + 0.1, ks: 30, bs: 11, kb: 0.15, kd: true })], { anim: kf.anim, spin: kf.spin || 0 });
  return m;
}

const sp = (o) => ({ kind: 'special', hits: [], ...o });
const ult = (o) => ({ kind: 'ultimate', meter: 100, ...o });

export const ROSTER = [
  {
    id: 'streetking', name: 'STREET KING', title: 'The Block Boss', style: 'Street Brawler — Aggressive Power',
    bio: 'Grew up hustling limited drops outside the flagship store. Hits like a fresh pair of high-tops slamming a box lid.',
    stats: { health: 108, attack: 86, defense: 62, speed: 60, special: 70 },
    unlock: { type: 'default' },
    sneaker: { name: 'AF KING HI', style: 'high', colorways: [
      { id: 'og', name: 'Crimson Crown', upper: '#c4161c', accent: '#111111', sole: '#f2f2f2', lace: '#ffffff', glow: '#ff3b30' },
      { id: 'blk', name: 'Midnight Royal', upper: '#141414', accent: '#d4a017', sole: '#202020', lace: '#d4a017', glow: '#ffd24a', price: 350 },
      { id: 'ice', name: 'Ice Court', upper: '#e8f4ff', accent: '#5aa9ff', sole: '#9fd3ff', lace: '#ffffff', glow: '#7cc4ff', price: 500 },
    ] },
    look: { skin: '#8d5a3b', hair: 'flat', hairColor: '#111', top: 'hoodie', topColor: '#1d1d1f', trim: '#c4161c', pants: '#2a2a2e', build: { h: 1.0, w: 1.12 }, acc: 'chain', outfits: [{ id: 'base', topColor: '#1d1d1f', trim: '#c4161c', pants: '#2a2a2e' }, { id: 'alt', name: 'Varsity Red', topColor: '#8e0f14', trim: '#f2f2f2', pants: '#111', price: 400 }] },
    walk: 1.0,
    normals: normals({ fs: 1.0, rs: 1.0, ds: 1.05, sig: { id: 'sig', name: 'Block Party Hook', at: 14, len: 3, rec: 22, dmg: 13, anim: 'hook', kb: 0.16, kd: true }, kick: { name: 'Curb Stomp', at: 16, dmg: 13, anim: 'stomp' } }),
    specials: {
      s1: sp({ id: 's1', name: 'Street Rampage', input: 'SP', total: 60, cooldown: 240, anim: 'rampage', move: [{ from: 6, to: 36, fwd: 0.055 }],
        hits: [hit({ at: 12, dmg: 4, level: 'mid', reach: 0.95, h: 1.2, ks: 24, bs: 10, kb: 0.0 }), hit({ at: 18, dmg: 4, level: 'mid', reach: 0.95, h: 1.2, ks: 24, bs: 10, kb: 0 }), hit({ at: 25, dmg: 6, level: 'mid', reach: 1.0, h: 1.2, ks: 26, bs: 10, kb: 0 }), hit({ at: 33, len: 3, dmg: 10, level: 'mid', reach: 1.0, radius: 0.45, h: 1.3, ks: 30, bs: 8, launch: 0.19, kb: 0.03 })], vfx: 'fire' }),
      s2: sp({ id: 's2', name: 'Double Sole Crusher', input: 'f+SP', total: 58, cooldown: 300, anim: 'crusher', move: [{ from: 4, to: 22, fwd: 0.06, up: 0.19 }],
        hits: [hit({ at: 22, len: 3, dmg: 9, level: 'over', reach: 0.8, radius: 0.5, h: 0.9, ks: 20, bs: 12, kb: 0.02 }), hit({ at: 32, len: 4, dmg: 12, level: 'over', reach: 0.75, radius: 0.55, h: 0.6, ks: 40, bs: 12, kb: 0.06, kd: true, otg: true })], vfx: 'shock' }),
      s3: sp({ id: 's3', name: 'Power Kick', input: 'b+SP', total: 50, cooldown: 240, anim: 'powerkick', armor: [6, 17], move: [{ from: 10, to: 18, fwd: 0.05 }],
        hits: [hit({ at: 18, len: 4, dmg: 18, level: 'mid', reach: 1.3, radius: 0.45, h: 1.0, ks: 40, bs: 14, kb: 0.26, kd: true, wall: true })], vfx: 'fire' }),
    },
    ultimate: ult({ id: 'ult', name: 'KING OF THE BLOCK', total: 70, anim: 'ultdash', invuln: [1, 14], move: [{ from: 6, to: 16, fwd: 0.2 }],
      hits: [hit({ at: 14, len: 4, dmg: 6, level: 'mid', reach: 1.1, radius: 0.5, h: 1.1, ks: 60, bs: 16, kb: 0 })], cinematic: { hits: 10, every: 7, dmg: 3.2, final: 14 }, vfx: 'fire' }),
    victory: 'flex', aiCombos: [['LP', 'LP', 'HP'], ['HP', 'HK'], ['d+HP', 'w14', 'LP', 'LP', 'HP'], ['d+HP', 'w12', 'SP']],
  },
  {
    id: 'velocity', name: 'VELOCITY', title: 'The Lightning Lace', style: 'Taekwondo Speedster — Fast Martial Artist',
    bio: 'Former track sprinter turned kick artist. Laces tied double, always first off the line.',
    stats: { health: 88, attack: 64, defense: 52, speed: 95, special: 72 },
    unlock: { type: 'default' },
    sneaker: { name: 'AF VELO RUN', style: 'runner', colorways: [
      { id: 'og', name: 'Volt Cyan', upper: '#16d1e6', accent: '#ffffff', sole: '#f5f5f5', lace: '#0a3a4a', glow: '#3ef0ff' },
      { id: 'sun', name: 'Sunset Sprint', upper: '#ff7a1a', accent: '#ffd23f', sole: '#fff3e0', lace: '#3a1400', glow: '#ffb03b', price: 350 },
      { id: 'sak', name: 'Sakura Pace', upper: '#ffc0d9', accent: '#ff4f8b', sole: '#ffffff', lace: '#ff4f8b', glow: '#ff7fb0', price: 500 },
    ] },
    look: { skin: '#e7b98f', hair: 'ponytail', hairColor: '#1b1b2a', top: 'crop', topColor: '#0f2f3f', trim: '#16d1e6', pants: '#1a1a24', build: { h: 0.95, w: 0.9 }, acc: 'headband', female: true, outfits: [{ id: 'base', topColor: '#0f2f3f', trim: '#16d1e6', pants: '#1a1a24' }, { id: 'alt', name: 'Track Day', topColor: '#f5f5f5', trim: '#ff3b30', pants: '#222', price: 400 }] },
    walk: 1.0,
    normals: normals({ fs: 0.85, rs: 1.0, ds: 0.92, sig: { id: 'sig', name: 'Flash Heel', at: 12, len: 3, rec: 18, dmg: 11, anim: 'roundhouse', h: 1.3, kb: 0.14, kd: true, spin: 360 }, kick: { name: 'Triple Tempo Kick', at: 12, dmg: 11, anim: 'spinkick', spin: 360 } }),
    specials: {
      s1: sp({ id: 's1', name: 'Turbo Storm', input: 'SP', total: 54, cooldown: 230, anim: 'storm', move: [{ from: 4, to: 34, fwd: 0.035 }],
        hits: [9, 13, 17, 21, 25].map((a) => hit({ at: a, len: 2, dmg: 2.6, level: 'mid', reach: 1.1, h: 1.2, ks: 22, bs: 9, kb: 0 })).concat([hit({ at: 31, len: 3, dmg: 7, level: 'mid', reach: 1.2, radius: 0.45, h: 1.3, ks: 32, bs: 8, kb: 0.14, kd: true })]), vfx: 'wind' }),
      s2: sp({ id: 's2', name: 'Lightning Step', input: 'f+SP', total: 38, cooldown: 180, anim: 'dashstrike', invuln: [1, 11], move: [{ from: 1, to: 11, fwd: 0.21 }],
        hits: [hit({ at: 12, len: 3, dmg: 10, level: 'mid', reach: 1.0, h: 1.2, ks: 28, bs: 12, kb: 0.1 })], vfx: 'lightning' }),
      s3: sp({ id: 's3', name: 'Airborne Kick', input: 'b+SP', total: 52, cooldown: 230, anim: 'airborne', move: [{ from: 3, to: 3, up: 0.2 }, { from: 3, to: 30, fwd: 0.03 }], lowInvuln: [3, 30],
        hits: [hit({ at: 7, len: 4, dmg: 8, level: 'mid', reach: 0.9, radius: 0.45, h: 1.6, ks: 30, bs: 10, launch: 0.16, kb: 0.02 }), hit({ at: 26, len: 6, dmg: 10, level: 'over', reach: 0.95, radius: 0.5, h: 0.6, ks: 34, bs: 12, kb: 0.1, kd: true })], vfx: 'lightning' }),
    },
    ultimate: ult({ id: 'ult', name: 'MACH SOLE TORNADO', total: 66, anim: 'ultspin', invuln: [1, 12], move: [{ from: 5, to: 13, fwd: 0.18 }],
      hits: [hit({ at: 12, len: 4, dmg: 5, level: 'mid', reach: 1.1, radius: 0.5, h: 1.2, ks: 60, bs: 16, kb: 0 })], cinematic: { hits: 14, every: 5, dmg: 2.4, final: 12 }, vfx: 'lightning' }),
    victory: 'spin', aiCombos: [['LK', 'HK'], ['LP', 'LP', 'HK'], ['d+HP', 'w12', 'LK', 'HK'], ['LP', 'LP', 'HP']],
  },
  {
    id: 'goldensole', name: 'GOLDEN SOLE', title: 'The Heavy Heel', style: 'Heavyweight Wrestler — Raw Power',
    bio: 'Wears the heaviest gold platform soles ever stitched. Every step is an earthquake.',
    stats: { health: 120, attack: 95, defense: 85, speed: 32, special: 60 },
    unlock: { type: 'default' },
    sneaker: { name: 'AF GOLD BLOCK', style: 'chunky', colorways: [
      { id: 'og', name: 'Bullion', upper: '#d4a017', accent: '#1a1a1a', sole: '#f7e7a1', lace: '#1a1a1a', glow: '#ffd700' },
      { id: 'onyx', name: 'Onyx Vault', upper: '#2a2a2a', accent: '#d4a017', sole: '#d4a017', lace: '#d4a017', glow: '#ffcf40', price: 350 },
      { id: 'jade', name: 'Jade Temple', upper: '#1f8a5b', accent: '#e8d48a', sole: '#e8d48a', lace: '#ffffff', glow: '#5af0a6', price: 500 },
    ] },
    look: { skin: '#c98a5a', hair: 'bun', hairColor: '#0d0d0d', top: 'tank', topColor: '#d4a017', trim: '#1a1a1a', pants: '#1a1a1a', build: { h: 1.08, w: 1.45 }, acc: 'belt', outfits: [{ id: 'base', topColor: '#d4a017', trim: '#1a1a1a', pants: '#1a1a1a' }, { id: 'alt', name: 'Vault Black', topColor: '#222', trim: '#d4a017', pants: '#3a2a0a', price: 400 }] },
    walk: 0.95,
    normals: normals({ fs: 1.15, rs: 1.08, ds: 1.12, sig: { id: 'sig', name: 'Gold Bar Slam', at: 18, len: 4, rec: 24, dmg: 16, anim: 'hammer', kb: 0.1, kd: true }, kick: { name: 'Platform Stomp', at: 18, dmg: 15, anim: 'stomp' } }),
    specials: {
      s1: sp({ id: 's1', name: 'Golden Smash', input: 'SP', total: 58, cooldown: 270, anim: 'hammer', armor: [1, 21],
        hits: [hit({ at: 22, len: 4, dmg: 20, level: 'mid', reach: 1.2, radius: 0.55, h: 1.0, ks: 42, bs: 14, kb: 0.2, kd: true, wall: true })], vfx: 'gold' }),
      s2: sp({ id: 's2', name: 'Ground Breaker', input: 'f+SP', total: 58, cooldown: 300, anim: 'stomp',
        hits: [hit({ at: 20, len: 4, dmg: 12, level: 'low', reach: 1.3, radius: 1.1, h: 0.2, ks: 40, bs: 14, kb: 0.08, kd: true, otg: true })], vfx: 'quake' }),
      s3: sp({ id: 's3', name: 'Heavy Impact', input: 'b+SP', total: 52, cooldown: 300, anim: 'grab', grab: { at: 12, range: 1.15, dmg: 24, techWindow: 0, command: true }, vfx: 'gold' }),
    },
    ultimate: ult({ id: 'ult', name: 'GOLDEN AVALANCHE', total: 76, anim: 'ultslam', invuln: [1, 16], armor: [1, 20], move: [{ from: 6, to: 16, fwd: 0.15 }],
      hits: [hit({ at: 16, len: 4, dmg: 8, level: 'mid', reach: 1.2, radius: 0.55, h: 1.1, ks: 60, bs: 18, kb: 0 })], cinematic: { hits: 7, every: 10, dmg: 4.5, final: 18 }, vfx: 'gold' }),
    victory: 'flex', aiCombos: [['HP', 'HK'], ['LP', 'LP', 'HP'], ['d+HP', 'w14', 'HP', 'HK']],
  },
  {
    id: 'neonstriker', name: 'NEON STRIKER', title: 'The Voltage Vandal', style: 'Energy Fighter — Special Abilities',
    bio: 'A tech-wear tinkerer who wired her soles with reactive neon cells. Charges up with every step.',
    stats: { health: 95, attack: 62, defense: 58, speed: 70, special: 96 },
    unlock: { type: 'default' },
    sneaker: { name: 'AF NEON VOLT', style: 'runner', colorways: [
      { id: 'og', name: 'Voltage', upper: '#1b1033', accent: '#ff2bd6', sole: '#39ff88', lace: '#39ff88', glow: '#ff2bd6' },
      { id: 'cy', name: 'Cyber Lime', upper: '#0b1a12', accent: '#b6ff00', sole: '#00e5ff', lace: '#b6ff00', glow: '#b6ff00', price: 350 },
      { id: 'uv', name: 'Ultraviolet', upper: '#2a0a5e', accent: '#8a5cff', sole: '#ffffff', lace: '#c7a8ff', glow: '#9b6bff', price: 500 },
    ] },
    look: { skin: '#f1c9a5', hair: 'spiky', hairColor: '#ff2bd6', top: 'jacket', topColor: '#1b1033', trim: '#39ff88', pants: '#121212', build: { h: 0.97, w: 0.95 }, acc: 'visor', female: true, outfits: [{ id: 'base', topColor: '#1b1033', trim: '#39ff88', pants: '#121212' }, { id: 'alt', name: 'Arcade White', topColor: '#eeeeee', trim: '#ff2bd6', pants: '#333', price: 400 }] },
    walk: 1.0,
    normals: normals({ fs: 0.95, rs: 1.0, ds: 0.95, sig: { id: 'sig', name: 'Circuit Breaker', at: 13, len: 3, rec: 20, dmg: 12, anim: 'palm', kb: 0.14, kd: true }, kick: { name: 'Static Spin', at: 14, dmg: 12, anim: 'spinkick', spin: 360 } }),
    specials: {
      s1: sp({ id: 's1', name: 'Neon Blast', input: 'SP', total: 42, cooldown: 140, anim: 'blast', projectile: { at: 14, speed: 0.19, life: 70, hit: hit({ dmg: 10, level: 'mid', radius: 0.42, h: 1.2, ks: 26, bs: 14, kb: 0.08 }) }, vfx: 'neon' }),
      s2: sp({ id: 's2', name: 'Electric Dash', input: 'f+SP', total: 42, cooldown: 190, anim: 'dashstrike', tracking: true, move: [{ from: 4, to: 16, fwd: 0.17 }],
        hits: [hit({ at: 7, len: 10, dmg: 11, level: 'mid', reach: 0.8, radius: 0.45, h: 1.1, ks: 30, bs: 10, kb: 0.12 })], vfx: 'neon' }),
      s3: sp({ id: 's3', name: 'Energy Kick', input: 'b+SP', total: 56, cooldown: 240, anim: 'energykick', spin: 360,
        hits: [hit({ at: 24, len: 4, dmg: 17, level: 'mid', reach: 1.35, radius: 0.5, h: 1.1, ks: 44, bs: 14, kb: 0.22, kd: true, wall: true, stun: 30 })], vfx: 'neon' }),
    },
    ultimate: ult({ id: 'ult', name: 'NEON OVERDRIVE', total: 70, anim: 'ultblast', invuln: [1, 14],
      hits: [hit({ at: 14, len: 5, dmg: 6, level: 'mid', reach: 2.4, radius: 0.7, h: 1.1, ks: 60, bs: 16, kb: 0 })], cinematic: { hits: 12, every: 6, dmg: 2.7, final: 14 }, vfx: 'neon' }),
    victory: 'point', aiCombos: [['LP', 'HP', 'HK'], ['d+HP', 'w12', 'f+SP'], ['LP', 'LP', 'HP']],
  },
  {
    id: 'shadowstep', name: 'SHADOW STEP', title: 'The Silent Sole', style: 'Ninjutsu — Evasion & Counters',
    bio: 'Nobody hears him coming. His split-toe soles leave no print, only an afterimage.',
    stats: { health: 92, attack: 70, defense: 60, speed: 88, special: 78 },
    unlock: { type: 'career', stage: 1, price: 800 },
    sneaker: { name: 'AF SHADE LOW', style: 'low', colorways: [
      { id: 'og', name: 'Eclipse', upper: '#141018', accent: '#7c3aed', sole: '#0b0b0b', lace: '#7c3aed', glow: '#a066ff' },
      { id: 'ash', name: 'Ash Ghost', upper: '#9a9aa3', accent: '#e4e4e7', sole: '#3f3f46', lace: '#18181b', glow: '#e4e4e7', price: 350 },
      { id: 'blood', name: 'Blood Moon', upper: '#2b0b0b', accent: '#e11d48', sole: '#111', lace: '#e11d48', glow: '#ff3366', price: 500 },
    ] },
    look: { skin: '#d9a77c', hair: 'hood', hairColor: '#141018', top: 'gi', topColor: '#141018', trim: '#7c3aed', pants: '#141018', build: { h: 1.0, w: 0.95 }, acc: 'mask', outfits: [{ id: 'base', topColor: '#141018', trim: '#7c3aed', pants: '#141018' }, { id: 'alt', name: 'Snow Shinobi', topColor: '#e5e7eb', trim: '#0ea5e9', pants: '#cbd5e1', price: 400 }] },
    walk: 1.0,
    normals: normals({ fs: 0.9, rs: 1.0, ds: 0.97, sig: { id: 'sig', name: 'Dusk Palm', at: 12, len: 3, rec: 20, dmg: 12, anim: 'palm', kb: 0.12, kd: true }, kick: { name: 'Crescent Shade', at: 13, dmg: 12, anim: 'spinkick', spin: 360 } }),
    specials: {
      s1: sp({ id: 's1', name: 'Phantom Counter', input: 'SP', total: 40, cooldown: 200, anim: 'counter', counter: [3, 28], counterHit: hit({ dmg: 16, level: 'mid', ks: 50, bs: 0, kb: 0.15, kd: true }), counterTeleport: true, vfx: 'shadow' }),
      s2: sp({ id: 's2', name: 'Shadow Dash', input: 'f+SP', total: 40, cooldown: 190, anim: 'dashstrike', invuln: [1, 12], tracking: true, flank: { at: 9 },
        hits: [hit({ at: 14, len: 3, dmg: 12, level: 'mid', reach: 1.0, radius: 0.45, h: 1.1, ks: 30, bs: 11, kb: 0.1 })], vfx: 'shadow' }),
      s3: sp({ id: 's3', name: 'Silent Strike', input: 'b+SP', total: 48, cooldown: 260, anim: 'silent', invuln: [1, 15], teleport: { at: 12 },
        hits: [hit({ at: 20, len: 3, dmg: 15, level: 'mid', reach: 1.0, radius: 0.45, h: 1.2, ks: 40, bs: 10, kb: 0.12, kd: true })], vfx: 'shadow' }),
    },
    ultimate: ult({ id: 'ult', name: 'THOUSAND SHADOWS', total: 66, anim: 'ultdash', invuln: [1, 14], move: [{ from: 4, to: 14, fwd: 0.22 }],
      hits: [hit({ at: 13, len: 4, dmg: 5, level: 'mid', reach: 1.1, radius: 0.5, h: 1.1, ks: 60, bs: 16, kb: 0 })], cinematic: { hits: 12, every: 6, dmg: 2.8, final: 14 }, vfx: 'shadow' }),
    victory: 'bow', aiCombos: [['LP', 'LP', 'HP'], ['LK', 'HK'], ['d+HP', 'w12', 'LP', 'LP', 'HK']],
  },
  {
    id: 'goldenlegend', name: 'GOLDEN LEGEND', title: 'The Reigning Champion', style: 'Championship All-Rounder — Balanced',
    bio: 'Three-time Asian Footwears Champion. Wears the white-and-gold grails only champions are given.',
    stats: { health: 104, attack: 76, defense: 74, speed: 72, special: 76 },
    unlock: { type: 'career', stage: 3, price: 1500 },
    sneaker: { name: 'AF LEGEND ONE', style: 'high', colorways: [
      { id: 'og', name: 'Champion White', upper: '#f7f7f2', accent: '#d4a017', sole: '#d4a017', lace: '#d4a017', glow: '#ffe27a' },
      { id: 'roy', name: 'Royal Navy', upper: '#13275e', accent: '#d4a017', sole: '#f7f7f2', lace: '#ffffff', glow: '#ffd24a', price: 350 },
      { id: 'plat', name: 'Platinum', upper: '#cfd6dd', accent: '#7f8c99', sole: '#ffffff', lace: '#ffffff', glow: '#e8f1ff', price: 500 },
    ] },
    look: { skin: '#b07850', hair: 'fade', hairColor: '#e2c27a', top: 'suit', topColor: '#f7f7f2', trim: '#d4a017', pants: '#f0ede4', build: { h: 1.04, w: 1.02 }, acc: 'medal', outfits: [{ id: 'base', topColor: '#f7f7f2', trim: '#d4a017', pants: '#f0ede4' }, { id: 'alt', name: 'Title Defense', topColor: '#13275e', trim: '#d4a017', pants: '#0d1b40', price: 400 }] },
    walk: 1.0,
    normals: normals({ fs: 0.97, rs: 1.02, ds: 1.0, sig: { id: 'sig', name: 'Title Hook', at: 13, len: 3, rec: 21, dmg: 13, anim: 'hook', kb: 0.14, kd: true }, kick: { name: 'Podium Kick', at: 15, dmg: 13, anim: 'spinkick', spin: 360 } }),
    specials: {
      s1: sp({ id: 's1', name: 'Champion Combo', input: 'SP', total: 64, cooldown: 260, anim: 'champion', move: [{ from: 6, to: 40, fwd: 0.04 }],
        hits: [hit({ at: 10, dmg: 4, reach: 0.95, h: 1.3, ks: 24, bs: 10, kb: 0 }), hit({ at: 16, dmg: 4, reach: 0.95, h: 1.3, ks: 24, bs: 10, kb: 0 }), hit({ at: 23, dmg: 5, reach: 1.0, h: 1.1, ks: 24, bs: 10, kb: 0 }), hit({ at: 31, dmg: 6, reach: 1.05, h: 1.1, ks: 26, bs: 10, kb: 0 }), hit({ at: 41, len: 3, dmg: 10, reach: 1.15, radius: 0.5, h: 1.2, ks: 40, bs: 8, kb: 0.18, kd: true })], vfx: 'gold' }),
      s2: sp({ id: 's2', name: 'Royal Kick', input: 'f+SP', total: 46, cooldown: 200, anim: 'royalkick',
        hits: [hit({ at: 13, len: 4, dmg: 13, level: 'mid', reach: 1.15, radius: 0.48, h: 1.3, ks: 34, bs: 10, launch: 0.21, kb: 0.02 })], vfx: 'gold' }),
      s3: sp({ id: 's3', name: 'Crown Guard', input: 'b+SP', total: 36, cooldown: 220, anim: 'counter', counter: [2, 20], counterHit: hit({ dmg: 13, level: 'mid', ks: 50, bs: 0, kb: 0.2, kd: true }), vfx: 'gold' }),
    },
    ultimate: ult({ id: 'ult', name: 'ULTIMATE SOLE', total: 70, anim: 'ultdash', invuln: [1, 14], move: [{ from: 5, to: 14, fwd: 0.18 }],
      hits: [hit({ at: 14, len: 4, dmg: 6, level: 'mid', reach: 1.1, radius: 0.5, h: 1.1, ks: 60, bs: 16, kb: 0 })], cinematic: { hits: 11, every: 6, dmg: 3.0, final: 15 }, vfx: 'gold' }),
    victory: 'trophy', aiCombos: [['LP', 'LP', 'HP'], ['HP', 'HK'], ['f+SP', 'w14', 'LP', 'LP', 'HP'], ['d+HP', 'w12', 'LP', 'LP', 'HK']],
  },
  {
    id: 'monsoon', name: 'MONSOON', title: 'The Tide Runner', style: 'Capoeira Flow — Spinning Kicks',
    bio: 'Learned to fight barefoot on monsoon rooftops, then discovered grip. Never stops moving.',
    stats: { health: 98, attack: 72, defense: 64, speed: 82, special: 80 },
    unlock: { type: 'shop', price: 2000 },
    sneaker: { name: 'AF TIDE RUNNER', style: 'low', colorways: [
      { id: 'og', name: 'Riptide', upper: '#0e7490', accent: '#67e8f9', sole: '#ecfeff', lace: '#ecfeff', glow: '#22d3ee' },
      { id: 'cor', name: 'Coral Reef', upper: '#fb7185', accent: '#fde68a', sole: '#fff7ed', lace: '#7c2d12', glow: '#fda4af', price: 350 },
      { id: 'storm', name: 'Storm Front', upper: '#334155', accent: '#e2e8f0', sole: '#0f172a', lace: '#e2e8f0', glow: '#94a3b8', price: 500 },
    ] },
    look: { skin: '#7a4b2e', hair: 'locs', hairColor: '#1a120b', top: 'tank', topColor: '#0e7490', trim: '#67e8f9', pants: '#e2e8f0', build: { h: 1.02, w: 0.98 }, acc: 'wristbands', outfits: [{ id: 'base', topColor: '#0e7490', trim: '#67e8f9', pants: '#e2e8f0' }, { id: 'alt', name: 'Carnival', topColor: '#facc15', trim: '#16a34a', pants: '#14532d', price: 400 }] },
    walk: 1.0,
    normals: normals({ fs: 0.93, rs: 1.05, ds: 0.98, sig: { id: 'sig', name: 'Wave Breaker', at: 13, len: 3, rec: 20, dmg: 12, anim: 'roundhouse', kb: 0.14, kd: true, spin: 360 }, kick: { name: 'Meia Lua', at: 14, dmg: 12, anim: 'spinkick', spin: 360 } }),
    specials: {
      s1: sp({ id: 's1', name: 'Riptide Spin', input: 'SP', total: 50, cooldown: 200, anim: 'riptide', spin: 720, tracking: true,
        hits: [hit({ at: 12, len: 3, dmg: 7, level: 'low', reach: 1.2, radius: 0.5, h: 0.3, ks: 26, bs: 10, kb: 0 }), hit({ at: 26, len: 4, dmg: 10, level: 'mid', reach: 1.25, radius: 0.5, h: 1.2, ks: 34, bs: 10, kb: 0.15, kd: true })], vfx: 'water' }),
      s2: sp({ id: 's2', name: 'Tidal Wave', input: 'f+SP', total: 44, cooldown: 180, anim: 'wave', projectile: { at: 16, speed: 0.16, life: 75, ground: true, hit: hit({ dmg: 9, level: 'low', radius: 0.5, h: 0.3, ks: 28, bs: 12, kb: 0.06 }) }, vfx: 'water' }),
      s3: sp({ id: 's3', name: 'Undertow', input: 'b+SP', total: 46, cooldown: 220, anim: 'flipkick', invuln: [1, 8], move: [{ from: 2, to: 2, up: 0.17 }, { from: 2, to: 24, fwd: -0.03 }],
        hits: [hit({ at: 8, len: 4, dmg: 11, level: 'mid', reach: 0.9, radius: 0.5, h: 1.6, ks: 32, bs: 10, launch: 0.2, kb: 0.02 })], vfx: 'water' }),
    },
    ultimate: ult({ id: 'ult', name: 'TYPHOON', total: 68, anim: 'ultspin', invuln: [1, 13], move: [{ from: 5, to: 13, fwd: 0.17 }],
      hits: [hit({ at: 13, len: 4, dmg: 5, level: 'mid', reach: 1.1, radius: 0.55, h: 1.1, ks: 60, bs: 16, kb: 0 })], cinematic: { hits: 13, every: 5, dmg: 2.6, final: 13 }, vfx: 'water' }),
    victory: 'spin', aiCombos: [['LK', 'HK'], ['LP', 'LP', 'HP'], ['b+SP', 'w14', 'LK', 'HK']],
  },
  {
    id: 'emperor', name: 'EMPEROR SOLE', title: 'The Final Boss', style: 'Imperial Grandmaster — Boss',
    bio: 'Owner of the legendary Obsidian Throne sneakers. Nobody has taken them off his feet. Yet.',
    stats: { health: 116, attack: 90, defense: 80, speed: 64, special: 92 },
    bossHealth: 150,
    unlock: { type: 'boss', price: 0 },
    boss: true,
    sneaker: { name: 'AF OBSIDIAN THRONE', style: 'chunky', colorways: [
      { id: 'og', name: 'Obsidian', upper: '#0b0b0f', accent: '#d4a017', sole: '#d4a017', lace: '#ffd24a', glow: '#ffb800' },
      { id: 'blood', name: 'Imperial Red', upper: '#5a0a0a', accent: '#ffd24a', sole: '#111', lace: '#ffd24a', glow: '#ff4d2e', price: 800 },
      { id: 'white', name: 'Ivory Throne', upper: '#f4f1ea', accent: '#111', sole: '#d4a017', lace: '#111', glow: '#ffe9a3', price: 800 },
    ] },
    look: { skin: '#a8714a', hair: 'long', hairColor: '#e5e5e5', top: 'robe', topColor: '#121212', trim: '#d4a017', pants: '#121212', build: { h: 1.12, w: 1.2 }, acc: 'crown', outfits: [{ id: 'base', topColor: '#121212', trim: '#d4a017', pants: '#121212' }, { id: 'alt', name: 'Red Dynasty', topColor: '#6b0f0f', trim: '#ffd24a', pants: '#1a0505', price: 600 }] },
    walk: 1.0,
    normals: normals({ fs: 1.02, rs: 1.1, ds: 1.08, sig: { id: 'sig', name: 'Scepter Strike', at: 14, len: 4, rec: 22, dmg: 15, anim: 'hammer', kb: 0.15, kd: true }, kick: { name: 'Imperial Heel', at: 16, dmg: 14, anim: 'axe' } }),
    specials: {
      s1: sp({ id: 's1', name: 'Throne Rush', input: 'SP', total: 54, cooldown: 220, anim: 'rush', armor: [1, 24], move: [{ from: 6, to: 26, fwd: 0.13 }],
        hits: [hit({ at: 14, len: 12, dmg: 16, level: 'mid', reach: 0.95, radius: 0.5, h: 1.1, ks: 40, bs: 12, kb: 0.2, kd: true, wall: true })], vfx: 'gold' }),
      s2: sp({ id: 's2', name: 'Quake Stomp', input: 'f+SP', total: 54, cooldown: 240, anim: 'stomp',
        hits: [hit({ at: 20, len: 3, dmg: 10, level: 'low', reach: 0.6, radius: 0.9, h: 0.2, ks: 36, bs: 12, kb: 0.08, kd: true, otg: true })], projectile: { at: 21, speed: 0.17, life: 60, ground: true, hit: hit({ dmg: 10, level: 'low', radius: 0.55, h: 0.3, ks: 30, bs: 12, kb: 0.06 }) }, vfx: 'quake' }),
      s3: sp({ id: 's3', name: 'Lace Whip', input: 'b+SP', total: 48, cooldown: 200, anim: 'whip', tracking: true,
        hits: [hit({ at: 18, len: 4, dmg: 14, level: 'mid', reach: 2.5, radius: 0.45, h: 1.1, ks: 36, bs: 10, kb: -0.12 })], vfx: 'gold' }),
    },
    ultimate: ult({ id: 'ult', name: 'SOLE DOMINION', total: 78, anim: 'ultslam', invuln: [1, 16], move: [{ from: 6, to: 16, fwd: 0.18 }],
      hits: [hit({ at: 16, len: 4, dmg: 7, level: 'mid', reach: 1.2, radius: 0.55, h: 1.1, ks: 60, bs: 18, kb: 0 })], cinematic: { hits: 9, every: 8, dmg: 4, final: 18 }, vfx: 'gold' }),
    victory: 'throne', aiCombos: [['LP', 'LP', 'HP'], ['HP', 'HK'], ['d+HP', 'w14', 'SP'], ['b+SP', 'w8', 'LP', 'LP', 'HP']],
  },
  {
    id: 'warrior', name: 'TWIN BLADE', title: 'The Wandering Knight', style: 'Dual Swords — Fast Combos',
    bio: 'A travelling knight with a blade in each hand. Never the strongest in the room, always the quickest.',
    stats: { health: 98, attack: 80, defense: 60, speed: 84, special: 76 },
    unlock: { type: 'default' },
    sneaker: { name: 'AF TWINSTEP', style: 'runner', colorways: [
      { id: 'og', name: 'Steel Teal', upper: '#d9dcd6', accent: '#1f8a8a', sole: '#2a2a2a', lace: '#f2f2f2', glow: '#38e0d0' },
      { id: 'night', name: 'Night Watch', upper: '#1b2230', accent: '#c0c6cc', sole: '#0f0f0f', lace: '#c0c6cc', glow: '#7fb3ff', price: 400 },
      { id: 'gild', name: 'Gilded', upper: '#f4efe2', accent: '#d4a017', sole: '#d4a017', lace: '#111', glow: '#ffd24a', price: 400 },
    ] },
    look: { skin: '#c9a27c', hair: 'hood', hairColor: '#cfd3cf', top: 'suit', topColor: '#d9dcd6', trim: '#1f8a8a', pants: '#2b2f33', build: { h: 1.02, w: 1.0 }, acc: 'visor', outfits: [{ id: 'base', topColor: '#d9dcd6', trim: '#1f8a8a', pants: '#2b2f33' }] },
    walk: 1.08,
    normals: normals({ fs: 0.9, rs: 1.12, ds: 0.94, sig: { id: 'sig', name: 'Crossed Blades', at: 12, len: 4, rec: 18, dmg: 13, anim: 'cross', kb: 0.12, reach: 1.15 }, kick: { name: 'Pommel Kick', at: 13, dmg: 11, anim: 'frontkick' } }),
    specials: {
      s1: sp({ id: 's1', name: 'Blade Flurry', input: 'SP', total: 50, cooldown: 190, anim: 'rush', move: [{ from: 4, to: 20, fwd: 0.07 }],
        hits: [6, 11, 16, 21, 26].map((at, i) => hit({ at, len: 2, dmg: i === 4 ? 7 : 3.5, level: 'mid', reach: 1.1, h: 1.15, ks: 22, bs: 8, kb: i === 4 ? 0.12 : 0.02 })), vfx: 'wind' }),
      s2: sp({ id: 's2', name: 'Lunging Pierce', input: 'f+SP', total: 44, cooldown: 200, anim: 'dashstrike', invuln: [2, 10], move: [{ from: 3, to: 14, fwd: 0.16 }],
        hits: [hit({ at: 14, len: 4, dmg: 13, level: 'mid', reach: 1.0, radius: 0.4, h: 1.15, ks: 30, bs: 12, kb: 0.15, wall: true })], vfx: 'wind' }),
      s3: sp({ id: 's3', name: 'Rising Cross', input: 'b+SP', total: 46, cooldown: 200, anim: 'uppercut',
        hits: [hit({ at: 12, len: 4, dmg: 12, level: 'mid', reach: 1.0, radius: 0.45, h: 1.2, ks: 34, bs: 10, kb: 0.03, launch: 0.2 })], vfx: 'wind' }),
    },
    ultimate: ult({ id: 'ult', name: 'THOUSAND CUTS', total: 76, anim: 'ultdash', invuln: [1, 14], move: [{ from: 5, to: 14, fwd: 0.2 }],
      hits: [hit({ at: 14, len: 4, dmg: 6, level: 'mid', reach: 1.2, radius: 0.5, h: 1.1, ks: 60, bs: 18, kb: 0 })], cinematic: { hits: 12, every: 6, dmg: 3, final: 16 }, vfx: 'wind' }),
    victory: 'point', aiCombos: [['LP', 'LP', 'HP'], ['LK', 'HK'], ['SP'], ['f+SP'], ['b+SP', 'w14', 'LP', 'LP', 'HP']],
  },
  {
    id: 'wyrm', name: 'INFERNAL WYRM', title: 'The Dragon Knight', style: 'Greatsword Juggernaut — Long Reach',
    bio: 'A knight sealed inside dragon-forged armour. His greatsword out-reaches everyone, and his breath still burns.',
    stats: { health: 112, attack: 92, defense: 74, speed: 52, special: 86 },
    unlock: { type: 'default' },
    sneaker: { name: 'AF NEMESIS', style: 'chunky', colorways: [
      { id: 'og', name: 'Infernal', upper: '#121014', accent: '#c4161c', sole: '#1a1a1a', lace: '#ff3b1a', glow: '#ff2a0a' },
      { id: 'ash', name: 'Ashen', upper: '#3a3a3e', accent: '#ff7a1a', sole: '#111', lace: '#ffb347', glow: '#ff7a1a', price: 400 },
      { id: 'void', name: 'Void Scale', upper: '#0b0f1a', accent: '#8a2be2', sole: '#0b0b0b', lace: '#b06bff', glow: '#a066ff', price: 400 },
    ] },
    look: { skin: '#8a5a3a', hair: 'hood', hairColor: '#111111', top: 'suit', topColor: '#141216', trim: '#c4161c', pants: '#141216', build: { h: 1.08, w: 1.15 }, acc: 'mask', outfits: [{ id: 'base', topColor: '#141216', trim: '#c4161c', pants: '#141216' }] },
    walk: 0.95,
    normals: normals({ fs: 1.06, rs: 1.22, ds: 1.06, sig: { id: 'sig', name: 'Wyrmfang Cleave', at: 15, len: 4, rec: 22, dmg: 15, anim: 'hammer', kb: 0.16, kd: true, reach: 1.25 }, kick: { name: 'Scale Breaker', at: 15, dmg: 13, anim: 'axe' } }),
    specials: {
      s1: sp({ id: 's1', name: 'Dragon Cleave', input: 'SP', total: 50, cooldown: 210, anim: 'hammer', armor: [6, 18], move: [{ from: 4, to: 16, fwd: 0.07 }],
        hits: [hit({ at: 18, len: 4, dmg: 17, level: 'over', reach: 1.35, radius: 0.5, h: 1.1, ks: 40, bs: 12, kb: 0.14, kd: true })], vfx: 'fire' }),
      s2: sp({ id: 's2', name: 'Infernal Breath', input: 'f+SP', total: 46, cooldown: 230, anim: 'blast',
        projectile: { at: 16, speed: 0.2, life: 70, hit: hit({ dmg: 12, level: 'mid', radius: 0.5, h: 1.2, ks: 28, bs: 12, kb: 0.08 }) }, vfx: 'fire' }),
      s3: sp({ id: 's3', name: 'Tail Sweep', input: 'b+SP', total: 44, cooldown: 190, anim: 'bigsweep', spin: 360,
        hits: [hit({ at: 14, len: 4, dmg: 12, level: 'low', reach: 1.4, radius: 0.55, h: 0.25, ks: 40, bs: 10, kb: 0.07, kd: true, otg: true })], vfx: 'fire' }),
    },
    ultimate: ult({ id: 'ult', name: 'NEMESIS INFERNO', total: 80, anim: 'ultslam', invuln: [1, 16], move: [{ from: 6, to: 16, fwd: 0.16 }],
      hits: [hit({ at: 16, len: 4, dmg: 7, level: 'mid', reach: 1.3, radius: 0.55, h: 1.1, ks: 60, bs: 18, kb: 0 })], cinematic: { hits: 9, every: 8, dmg: 4, final: 19 }, vfx: 'fire' }),
    victory: 'throne', aiCombos: [['LP', 'LP', 'HP'], ['HP', 'HK'], ['d+HP', 'w14', 'SP'], ['f+SP'], ['b+SP', 'w8', 'LP', 'HP']],
  },
];

export const FIGHTERS = Object.fromEntries(ROSTER.map((f) => [f.id, f]));

// Fully resolved move table for a fighter (normals + specials + ultimate).
const moveCache = new Map();
export function movesFor(id) {
  if (moveCache.has(id)) return moveCache.get(id);
  const f = FIGHTERS[id];
  const all = { ...f.normals, s1: f.specials.s1, s2: f.specials.s2, s3: f.specials.s3, ult: f.ultimate };
  for (const k of Object.keys(all)) {
    const m = all[k];
    if (!m.total) {
      const last = (m.hits || []).reduce((a, h) => Math.max(a, h.at + h.len), 1);
      m.total = last + 20;
    }
    m.id = k;
  }
  moveCache.set(id, all);
  return all;
}

export function fighterMaxHp(id, asBoss) {
  const f = FIGHTERS[id];
  return asBoss && f.bossHealth ? f.bossHealth : f.stats.health;
}

export function walkSpeed(id) {
  const s = FIGHTERS[id].stats.speed;
  return 0.026 + (s / 100) * 0.03;
}
