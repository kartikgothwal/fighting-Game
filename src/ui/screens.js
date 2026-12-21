// All menu screens and match flows.
import { ROSTER, FIGHTERS, movesFor } from '../../shared/fighters.js';
import { rleEncode } from '../../shared/core.js';
import { AI_TIERS } from '../../shared/ai.js';
import {
  CAREER, CAREER_TOTAL, careerPosition, stageStart, PINS, PIN_MAP, CATALOG, CATALOG_MAP, EFFECTS, VICTORIES, ARENA_SKINS, dailyFor, dayKey, rankName,
} from '../../shared/progression.js';
import { careerCfg } from '../../shared/service.js';
import { POWERS, LOOT, PALETTE } from '../../shared/powers.js';
import { MAX_ROUNDS } from '../../shared/core.js';
import { ARENAS } from '../render/arena.js';
import { skinColors } from '../render/models.js';
import { MatchSession } from '../game/session.js';
import { Net } from '../game/net.js';
import { P2PNet } from '../game/p2p.js';
import { sfx, playMusic, stopMusic, announce, unlockAudio } from '../game/audio.js';
import { KEYMAPS } from '../game/input.js';
import { brandMark, BRAND } from '../brand.js';
import { pinSVG, sneakerSVG } from './art.js';

const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (root, sel) => root.querySelector(sel);
const $$ = (root, sel) => [...root.querySelectorAll(sel)];
const PLAYABLE = ROSTER;
const STAT_LABELS = [['health', 'HEALTH', 120], ['attack', 'ATTACK', 100], ['defense', 'DEFENSE', 100], ['speed', 'SPEED', 100], ['special', 'SPECIAL', 100]];
const MOVE_DESC = {
  streetking: { s1: '4-hit rushing punch combo ending in a launcher.', s2: 'Leaping double stomp. Overhead — must be blocked standing. Hits downed foes.', s3: 'Armored front kick that splats foes on the wall.', ult: 'Dash punch into a 10-hit street beatdown.' },
  velocity: { s1: '6-kick flurry that carries forward.', s2: 'Invincible lightning dash into a strike.', s3: 'Rising anti-air kick into a diving sole. Jumps over lows.', ult: '14-hit tornado of kicks.' },
  goldensole: { s1: 'Armored double-fist slam. Absorbs one hit.', s2: 'Stomp shockwave. Low, wide, hits downed foes.', s3: 'Unblockable command grab. Beats crouching and blocking.', ult: 'Armored charge into a crushing golden barrage.' },
  neonstriker: { s1: 'Energy projectile.', s2: 'Tracking electric dash — hits sidesteppers.', s3: 'Charged spin kick: huge stun, wall splat.', ult: 'Long-range neon overdrive beam.' },
  shadowstep: { s1: 'Counter stance: absorb a hit, vanish behind, strike.', s2: 'Invincible flank dash with a tracking strike.', s3: 'Teleport behind the opponent and strike.', ult: 'Thousand-shadow assault.' },
  goldenlegend: { s1: '5-hit championship string.', s2: 'Rising crescent launcher.', s3: 'Parry stance that answers with a palm strike.', ult: 'The Ultimate Sole: 11-hit title finisher.' },
  monsoon: { s1: 'Double spin: low then mid, tracks sidesteps.', s2: 'Rolling ground wave projectile (low).', s3: 'Invincible backflip launcher.', ult: '13-hit typhoon of kicks.' },
  warrior: { s1: 'Five-hit dual-blade flurry that carries forward.', s2: 'Invincible lunging thrust that wall-splats.', s3: 'Rising crossed slash that launches.', ult: '12-hit blade storm.' },
  wyrm: { s1: 'Armored overhead greatsword cleave — block it standing.', s2: 'Breathes a fireball across the arena.', s3: 'Spinning low tail sweep that knocks down and hits downed foes.', ult: 'Greatsword barrage ending in an inferno.' },
  emperor: { s1: 'Armored throne charge with wall splat.', s2: 'Quake stomp + travelling shockwave (low).', s3: 'Long-reach tracking lace whip that pulls you in.', ult: 'Sole Dominion.' },
};

function initials(name) { return name.split(' ').map((w) => w[0]).join(''); }
function selSkin(p, fid) { return (p && p.selected.skins[fid]) || 'og'; }
function selOutfit(p, fid) { return (p && p.selected.outfits[fid]) || 'base'; }
function owns() { return true; } // everything is unlocked
function ownsOutfit() { return true; }
function unlockText(f) {
  const u = f.unlock;
  if (u.type === 'career') return `Clear career stage ${u.stage + 1} (${CAREER[u.stage].name}) or buy for ${u.price} coins`;
  if (u.type === 'shop') return `Buy in the shop for ${u.price} coins`;
  if (u.type === 'boss') return 'Defeat EMPEROR SOLE in career mode';
  return '';
}
function fighterSel(app, fid) {
  const p = app.profile;
  return { fighter: fid, skin: selSkin(p, fid), outfit: selOutfit(p, fid), effect: p ? p.selected.effect : null, victory: p ? p.selected.victory : null, custom: customFor(p, fid) };
}
// navigator.clipboard only exists on https/localhost; LAN addresses (http://192.168…) need the fallback
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    ok ? resolve() : reject(new Error('copy failed'));
  });
}
const inviteCode = () => new URLSearchParams(location.search).get('room');
function customFor(p, fid) { return (p && p.custom && p.custom[fid]) || null; }

function topbar(app, back = 'menu') {
  const p = app.profile;
  const mode = app.backend && app.backend.online ? '<span class="mode on">ONLINE</span>' : '<span class="mode on" title="Online rooms connect players directly (peer-to-peer)">ONLINE · P2P</span>';
  return `<header class="topbar">
    ${back ? `<button class="btn ghost back" data-back data-nav>◀ BACK</button>` : '<span></span>'}
    <div class="tb-brand">${brandMark('sm')} <b>SOLE FIGHTERS</b></div>
    <div class="tb-right">${p ? `<span class="tb-name">${h(p.username)}</span>` : ''}${mode}</div>
  </header>`;
}
function bindBack(app, root, back = 'menu', params) {
  const b = $(root, '[data-back]');
  if (b) b.onclick = () => { sfx('click'); typeof back === 'function' ? back() : app.go(back, params); };
}
function onEsc(fn) {
  const k = (e) => { if (e.code === 'Escape') fn(); };
  window.addEventListener('keydown', k);
  return () => window.removeEventListener('keydown', k);
}

// ============================================================ SPLASH
function splash(app) {
  const root = app.uiRoot;
  root.innerHTML = `<div class="splash">
    <div class="splash-brand"><span class="brand-slot">${brandMark('xl')}</span><small>PRESENTS</small></div>
    <h1 class="game-title"><span class="t1">SOLE</span><span class="t2">FIGHTERS</span></h1>
    <p class="tagline">THE ${h(BRAND.name.toUpperCase())} CHAMPIONSHIP</p>
    <div class="press">LOADING…</div>
    <p class="legal">Fighter models: KayKit by Kay Lousberg (CC0) · “Warrior Toy” by 3dhdscan (CC BY 4.0, Sketchfab) · Infernal Wyrm (supplied). Original sneakers, music and arenas.</p>
  </div>`;
  app.r3d.showcase({ fighters: [{ id: 'streetking', skin: 'og' }, { id: 'velocity', skin: 'og' }], vs: true, orbit: 0.25 });
  let ready = false;
  const go = (e) => {
    if (!ready) return;
    if (e && e.preventDefault) e.preventDefault();
    unlockAudio();
    sfx('bell');
    window.removeEventListener('keydown', go);
    root.removeEventListener('pointerdown', go);
    app.go(app.profile ? (inviteCode() ? 'online' : 'menu') : 'register');
  };
  return {
    onReady() {
      ready = true;
      app.r3d.showcase({ fighters: [{ id: 'streetking', skin: 'og' }, { id: 'goldenlegend', skin: 'og' }], vs: true, orbit: 0.25 }); // now with the loaded models
      $(root, '.brand-slot').innerHTML = brandMark('xl');
      const tap = matchMedia('(pointer: coarse)').matches ? 'TAP' : 'PRESS ANY KEY';
      $(root, '.press').textContent = inviteCode() ? `${tap} TO JOIN ROOM ${inviteCode().toUpperCase()}` : matchMedia('(pointer: coarse)').matches ? 'TAP TO START' : 'PRESS ANY KEY';
      window.addEventListener('keydown', go);
      root.addEventListener('pointerdown', go);
    },
    leave() { window.removeEventListener('keydown', go); },
  };
}

// ============================================================ REGISTER
function register(app) {
  const root = app.uiRoot;
  const online = app.backend.online;
  root.innerHTML = `<div class="panel center-panel">
    <h2>CREATE YOUR FIGHTER PROFILE</h2>
    <p class="muted">${online ? 'Your profile, coins, pins and rankings are stored on the game server. Rewards are verified there.' : 'Offline mode: the game server is not reachable, so this profile is saved on this device only and does not appear on leaderboards. Start the server with <code>npm run dev</code> for online play.'}</p>
    <form class="reg">
      <input name="u" maxlength="16" placeholder="Username (3-16 characters)" autocomplete="off" autofocus>
      <button class="btn primary" type="submit">START CAREER</button>
    </form>
    <p class="err"></p>
  </div>`;
  app.r3d.showcase({ fighters: [{ id: 'goldenlegend', skin: 'og' }], sneaker: { colors: skinColors('goldenlegend', 'og'), style: 'high' } });
  $(root, 'form').onsubmit = async (e) => {
    e.preventDefault();
    const u = e.target.u.value;
    try { await app.backend.register(u); sfx('coin'); app.go(inviteCode() && app.backend.online ? 'online' : 'menu'); }
    catch (err) { $(root, '.err').textContent = err.message; sfx('deny'); }
  };
}

// ============================================================ MENU
function menu(app) {
  const root = app.uiRoot;
  const p = app.profile;
  playMusic(5, 0.5);
  const fid = p.fighters.includes(p.selected.fighter) ? p.selected.fighter : p.fighters[0];
  const f = FIGHTERS[fid];
  const pos = careerPosition(p.careerIndex);
  const stageName = pos.stage < CAREER.length ? CAREER[pos.stage].name : 'ENCORE';
  root.innerHTML = `${topbar(app, null)}
  <div class="menu simple">
    <nav class="menu-list">
      <div class="menu-logo">${brandMark('md')}<h1 class="game-title sm"><span class="t1">SOLE</span><span class="t2">FIGHTERS</span></h1></div>
      <form class="name-edit" title="Your name in online rooms"><span>PLAYING AS</span><input name="u" value="${h(p.username)}" maxlength="16" autocomplete="off"><button class="btn sm" data-nav>SAVE</button></form>
      <button class="menu-btn big" data-go="online" data-nav><b>PLAY ONLINE</b><small>Create a room in one tap · share the code · any number of friends</small></button>
      <button class="menu-btn" data-go="bots" data-nav><b>BRAWL VS BOTS</b><small>You against up to 7 computer fighters</small></button>
      <button class="menu-btn" data-go="career" data-nav><b>CAREER</b><small>${h(stageName)} · fight ${Math.min(p.careerIndex + 1, CAREER_TOTAL)}/${CAREER_TOTAL}</small></button>
      <button class="menu-btn" data-go="local" data-nav><b>2 PLAYERS</b><small>Two players on one keyboard or two gamepads</small></button>
      <div class="menu-row">
        <button class="menu-btn sm" data-go="howto" data-nav>CONTROLS</button>
        <button class="menu-btn sm" data-go="garage" data-nav>CUSTOMISE</button>
        <button class="menu-btn sm" data-go="training" data-nav>PRACTICE</button>
        <button class="menu-btn sm" data-go="settings" data-nav>SETTINGS</button>
      </div>
    </nav>
    <aside class="menu-side">
      <div class="card feature">
        <div class="eyebrow">YOUR FIGHTER</div>
        <div class="feature-name">${h(f.name)}</div>
        <div class="muted">${h(f.style)}</div>
        <div class="feature-shoe">${sneakerSVG(skinColors(fid, selSkin(p, fid)), f.sneaker.style, 170)}<span>${h(f.sneaker.name)}</span></div>
      </div>
      <div class="card keys">
        <div class="eyebrow">CONTROLS</div>
        <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move anywhere (360°) · move away = block</div>
        <div><kbd>Space</kbd> jump · <kbd>Q</kbd> crouch · <kbd>Shift</kbd> dodge</div>
        <div><kbd>J</kbd> punch · <kbd>K</kbd> kick · <kbd>L</kbd> special · <kbd>I</kbd> power</div>
      </div>
    </aside>
  </div>`;
  app.r3d.showcase({ fighters: [{ ...fighterSel(app, fid), id: fid }], sneaker: null, menu: true, orbit: 0.12 });
  $$(root, '[data-go]').forEach((b) => {
    b.onmouseenter = () => sfx('hover');
    b.onclick = () => {
      sfx('click');
      const g = b.dataset.go;
      if (g === 'local') app.go('select', { mode: 'local' });
      else if (g === 'training') app.go('select', { mode: 'training' });
      else if (g === 'bots') app.go('select', { mode: 'bots' });
      else app.go(g);
    };
  });
  $(root, '.name-edit').onsubmit = async (e) => {
    e.preventDefault();
    try { await app.backend.rename(e.target.u.value); sfx('coin'); app.toast('Name saved'); app.go('menu'); }
    catch (err) { sfx('deny'); app.toast(h(err.message), 'err'); }
  };
}

// ============================================================ CAREER
function career(app) {
  const root = app.uiRoot;
  const p = app.profile;
  const pos = careerPosition(p.careerIndex);
  let idx = 0;
  const stages = CAREER.map((st, si) => {
    const start = idx; idx += st.fights;
    const nodes = Array.from({ length: st.fights }, (_, k) => {
      const n = start + k;
      const cls = n < p.careerIndex ? 'done' : n === p.careerIndex ? 'cur' : 'lock';
      return `<i class="node ${cls} ${st.boss ? 'boss' : ''}" title="Fight ${n + 1}">${st.boss ? '♛' : n < p.careerIndex ? '✓' : n + 1}</i>`;
    }).join('');
    const unlocks = ROSTER.filter((f) => f.unlock.type === 'career' && f.unlock.stage === si).map((f) => f.name);
    const state = si < pos.stage ? 'cleared' : si === pos.stage ? 'current' : 'locked';
    return `<div class="stage ${state}">
      <div class="stage-h"><b>STAGE ${si + 1}</b><span>${h(st.name)}</span><em class="tier">${AI_TIERS[st.tier].label} AI</em></div>
      <div class="stage-nodes">${nodes}</div>
      <div class="stage-blurb">${h(st.blurb)}${st.boss ? ' <b class="gold">Boss reward: +500 coins and the GOLDEN SOLE pin.</b>' : ''}</div>
    </div>`;
  }).join('');
  const cur = pos.stage < CAREER.length ? CAREER[pos.stage] : null;
  const tier = cur ? AI_TIERS[cur.tier] : AI_TIERS.sole;
  root.innerHTML = `${topbar(app)}
  <div class="career">
    <div class="ladder">${stages}${pos.done ? '<div class="stage current"><div class="stage-h"><b>ENCORE</b><span>ENDLESS CHAMPIONSHIP DEFENCE</span><em class="tier">MAX AI</em></div><div class="stage-blurb">You have conquered the ladder. Keep defending the title for points and coins.</div></div>' : ''}</div>
    <div class="career-side card">
      <div class="eyebrow">NEXT FIGHT</div>
      <h2>${cur ? h(cur.name) : 'ENCORE'}</h2>
      <p>Fight ${p.careerIndex + 1}${pos.done ? '' : ` of ${CAREER_TOTAL}`} · Opponent AI: <b>${tier.label}</b></p>
      <ul class="ai-traits">
        <li>Reaction time ≈ ${Math.round((tier.react / 60) * 1000)} ms</li>
        <li>Blocks ${Math.round(tier.block * 100)}% of readable attacks</li>
        <li>Punishes ${Math.round(tier.punish * 100)}% of unsafe moves</li>
        <li>${tier.sidestep > 0.2 ? 'Sidesteps linear attacks' : 'Rarely sidesteps'} · ${tier.parry > 0 ? 'Parries' : 'No parries'} · ${tier.adapt > 0.5 ? 'Learns your habits' : tier.adapt > 0 ? 'Some adaptation' : 'No adaptation'}</li>
        <li>Combo depth: ${tier.combo} · Mistakes: ${Math.round(tier.mistake * 100)}%</li>
      </ul>
      <p class="muted small">Your opponent is chosen by the ${app.backend.online ? 'server' : 'game'} and revealed on the VS screen. Wins are verified by replaying your inputs ${app.backend.online ? 'on the server' : 'locally'} before rewards are granted.</p>
      <button class="btn primary xl" data-fight data-nav autofocus>FIGHT ▶</button>
      <div class="career-stats">
        <div><b>${p.careerWins}</b><span>WINS</span></div><div><b>${p.careerLosses}</b><span>LOSSES</span></div><div><b>${p.bestCombo}</b><span>BEST COMBO</span></div><div><b>${p.bossWins}</b><span>BOSSES</span></div>
      </div>
    </div>
  </div>`;
  bindBack(app, root);
  app.r3d.showcase({ arena: cur ? cur.venue : 'dome', orbit: 0.08 });
  $(root, '[data-fight]').onclick = () => { sfx('click'); app.go('select', { mode: 'career' }); };
  const cur$ = $(root, '.stage.current');
  if (cur$) cur$.scrollIntoView({ block: 'center' });
}

// ============================================================ CHARACTER SELECT
function select(app, params) {
  const root = app.uiRoot;
  const p = app.profile;
  const mode = params.mode;
  const pool = PLAYABLE.filter((f) => mode !== 'career' || !f.boss || p.fighters.includes(f.id));
  let cursor = Math.max(0, pool.findIndex((f) => f.id === p.selected.fighter));
  let who = 0; // local versus: 0 then 1
  const picks = [];
  const cos = [{}, {}]; // per-player cosmetic overrides
  playMusic(5, 0.8);

  function render() {
    const f = pool[cursor];
    const unlocked = p.fighters.includes(f.id);
    const c = cos[who][f.id] || { skin: selSkin(p, f.id), outfit: selOutfit(p, f.id) };
    cos[who][f.id] = c;
    const moves = movesFor(f.id);
    const desc = MOVE_DESC[f.id] || {};
    const title = mode === 'local' ? `PLAYER ${who + 1} — CHOOSE YOUR FIGHTER` : 'CHOOSE YOUR FIGHTER';
    root.innerHTML = `${topbar(app, 'menu')}
    <div class="select">
      <div class="sel-title">${title}${mode === 'local' && who === 1 ? ` <span class="muted">(P1: ${h(FIGHTERS[picks[0].fighter].name)})</span>` : ''}</div>
      <div class="roster">${pool.map((x, i) => {
        const lock = !p.fighters.includes(x.id);
        const cc = skinColors(x.id, selSkin(p, x.id));
        return `<button class="tile ${i === cursor ? 'sel' : ''} ${lock ? 'locked' : ''}" data-i="${i}" data-nav style="--c:${cc.upper};--g:${cc.glow}">
          <span class="tile-badge">${h(initials(x.name))}</span><span class="tile-name">${h(x.name)}</span>${lock ? '<span class="lock">🔒</span>' : ''}</button>`;
      }).join('')}</div>
      <div class="sel-detail card">
        <div class="sel-name">${h(f.name)} <small>${h(f.title)}</small></div>
        <div class="muted">${h(f.style)}</div>
        <p class="bio">${h(f.bio)}</p>
        <div class="stats">${STAT_LABELS.map(([k, l, max]) => `<div class="stat"><span>${l}</span><div class="bar"><i style="width:${(f.stats[k] / max) * 100}%"></i></div><b>${f.stats[k]}</b></div>`).join('')}</div>
        <div class="moves">
          ${['s1', 's2', 's3'].map((k) => `<div class="mv"><kbd>${h(moves[k].input.replace('SP', 'SPECIAL').replace('f+', '→ + ').replace('b+', '← + '))}</kbd><b>${h(moves[k].name)}</b><span>${h(desc[k] || '')} · CD ${(moves[k].cooldown / 60).toFixed(1)}s</span></div>`).join('')}
          <div class="mv ult"><kbd>ULTIMATE</kbd><b>${h(moves.ult.name)}</b><span>${h(desc.ult || '')} Needs a full Sole Meter.</span></div>
          <div class="mv"><kbd>COMBO</kbd><b>${h(moves.sig.name)}</b><span>LP, LP, HP signature string</span></div>
          <div class="mv pwr" style="--c:${POWERS[f.id].color}"><kbd>POWER</kbd><b>${h(POWERS[f.id].name)}</b><span>${h(POWERS[f.id].desc)}. Hold CHARGE to fill (heals a little), tap when full.</span></div>
        </div>
        ${who === 0 ? '<button class="btn sm" data-garage data-nav>CUSTOMISE COLOURS</button>' : ''}
        <div class="shoe-block">
          <div class="eyebrow">SIGNATURE SNEAKER · ${h(f.sneaker.name)}</div>
          <div class="chips">${f.sneaker.colorways.map((cw) => { const own = owns(p, f.id, cw.id); return `<button class="chip ${c.skin === cw.id ? 'on' : ''} ${own ? '' : 'locked'}" data-skin="${cw.id}" title="${h(cw.name)}${own ? '' : ` — ${cw.price} coins in the shop`}"><i style="background:linear-gradient(135deg,${cw.upper} 50%,${cw.accent} 50%)"></i>${h(cw.name)}${own ? '' : ' 🔒'}</button>`; }).join('')}</div>
          <div class="chips">${f.look.outfits.map((o) => { const own = ownsOutfit(p, f.id, o.id); return `<button class="chip ${c.outfit === o.id ? 'on' : ''} ${own ? '' : 'locked'}" data-outfit="${o.id}"><i style="background:linear-gradient(135deg,${o.topColor} 50%,${o.trim} 50%)"></i>${h(o.name || 'Default outfit')}${own ? '' : ' 🔒'}</button>`; }).join('')}</div>
        </div>
        ${unlocked ? `<button class="btn primary xl" data-confirm data-nav>${mode === 'local' && who === 0 ? 'CONFIRM P1 ▶' : 'CONFIRM ▶'}</button>` : `<div class="locked-note">🔒 ${h(unlockText(f))}</div>`}
      </div>
    </div>`;
    bindBack(app, root, () => { if (mode === 'local' && who === 1) { who = 0; picks.length = 0; render(); } else app.go(mode === 'career' ? 'career' : 'menu'); });
    $$(root, '.tile').forEach((t) => {
      t.onclick = () => {
        const i = +t.dataset.i;
        if (i === cursor && p.fighters.includes(pool[i].id)) return confirm();
        cursor = i; sfx('hover'); render(); $(root, `.tile[data-i="${i}"]`).focus();
      };
      t.ondblclick = () => confirm();
    });
    $$(root, '[data-skin]').forEach((b) => b.onclick = () => {
      if (!owns(p, f.id, b.dataset.skin)) { sfx('deny'); app.toast(`Unlock this colourway in the SHOP`); return; }
      c.skin = b.dataset.skin; sfx('click');
      if (who === 0) app.backend.select({ forFighter: f.id, skin: c.skin }).catch(() => {});
      render(); preview();
    });
    $$(root, '[data-outfit]').forEach((b) => b.onclick = () => {
      if (!ownsOutfit(p, f.id, b.dataset.outfit)) { sfx('deny'); app.toast('Unlock this outfit in the SHOP'); return; }
      c.outfit = b.dataset.outfit; sfx('click');
      if (who === 0) app.backend.select({ forFighter: f.id, outfit: c.outfit }).catch(() => {});
      render(); preview();
    });
    const cf = $(root, '[data-confirm]');
    if (cf) cf.onclick = confirm;
    const gb = $(root, '[data-garage]');
    if (gb) gb.onclick = () => app.go('garage', { fighter: f.id, back: { to: 'select', params: { mode } } });
    preview();
  }
  let lastPrev = '';
  function preview() {
    const f = pool[cursor];
    const c = cos[who][f.id];
    const key = f.id + c.skin + c.outfit;
    if (key === lastPrev) return;
    lastPrev = key;
    app.r3d.showcase({ fighters: [{ id: f.id, skin: c.skin, outfit: c.outfit, boss: false, custom: who === 0 ? customFor(p, f.id) : null }], sneaker: { colors: skinColors(f.id, c.skin), style: f.sneaker.style } });
  }
  async function confirm() {
    const f = pool[cursor];
    if (!p.fighters.includes(f.id)) { sfx('deny'); app.toast(unlockText(f)); return; }
    sfx('bell');
    const c = cos[who][f.id];
    const pick = { fighter: f.id, skin: c.skin, outfit: c.outfit, effect: p.selected.effect, victory: p.selected.victory, custom: who === 0 ? customFor(p, f.id) : null };
    if (who === 0) app.backend.select({ fighter: f.id }).catch(() => {});
    announce(f.name.toLowerCase());
    if (mode === 'local') {
      picks[who] = pick;
      if (who === 0) { who = 1; lastPrev = ''; render(); return; }
      app.go('arenaSelect', { then: (arena) => runLocal(app, picks, arena) });
    } else if (mode === 'training') {
      app.go('arenaSelect', { then: (arena) => runTraining(app, pick, arena) });
    } else if (mode === 'career') {
      runCareer(app, pick);
    } else if (mode === 'bots') {
      app.go('brawlSetup', { pick });
    }
  }
  render();
}

// ============================================================ ARENA SELECT
function arenaSelect(app, params) {
  const root = app.uiRoot;
  const ids = Object.keys(ARENAS);
  let cur = 0;
  function render() {
    root.innerHTML = `${topbar(app)}
    <div class="arenas">
      <div class="sel-title">SELECT ARENA</div>
      <div class="arena-list">${ids.map((id, i) => `<button class="arena-card ${i === cur ? 'sel' : ''}" data-i="${i}" data-nav><b>${h(ARENAS[id].name)}</b><span>${h(ARENAS[id].desc)}</span></button>`).join('')}
      <button class="arena-card" data-random data-nav><b>RANDOM</b><span>Let the sneaker gods decide.</span></button></div>
      <button class="btn primary xl" data-go data-nav>FIGHT HERE ▶</button>
    </div>`;
    bindBack(app, root, 'menu');
    $$(root, '.arena-card[data-i]').forEach((b) => {
      b.onclick = () => { if (+b.dataset.i === cur) return done(); cur = +b.dataset.i; sfx('hover'); render(); show(); $(root, `.arena-card[data-i="${cur}"]`).focus(); };
      b.onfocus = () => { if (+b.dataset.i !== cur) { cur = +b.dataset.i; $$(root, '.arena-card').forEach((x) => x.classList.toggle('sel', x.dataset.i == cur)); show(); } };
    });
    $(root, '[data-random]').onclick = () => { cur = Math.floor(Math.random() * ids.length); done(); };
    $(root, '[data-go]').onclick = done;
  }
  function show() { app.r3d.showcase({ arena: ids[cur], arenaSkin: arenaSkinFor(app, ids[cur]), orbit: 0.15 }); }
  function done() { sfx('bell'); params.then(ids[cur]); }
  render(); show();
}
function arenaSkinFor(app, arena) {
  const sk = app.profile && app.profile.selected.arenaSkin;
  const item = sk && ARENA_SKINS.find((a) => a.id === sk);
  return item && item.arena === arena ? sk : null;
}

// ============================================================ VS SCREEN
function vs(app, params) {
  const root = app.uiRoot;
  if (params.fighters.length > 2) return vsBrawl(app, params);
  const [a, b] = params.fighters;
  const fa = FIGHTERS[a.fighter], fb = FIGHTERS[b.fighter];
  root.innerHTML = `<div class="vs">
    <div class="vs-side l" style="--c:${skinColors(a.fighter, a.skin).glow}"><div class="vs-name">${h(fa.name)}</div><div class="vs-title">${h(fa.title)}</div><div class="vs-player">${h(params.names[0])}</div><div class="vs-shoe">${h(fa.sneaker.name)}</div></div>
    <div class="vs-mid"><div class="vs-v">VS</div><div class="vs-sub">${h(params.sub || '')}</div><div class="vs-arena">${h(ARENAS[params.arena].name)}</div></div>
    <div class="vs-side r" style="--c:${skinColors(b.fighter, b.skin).glow}"><div class="vs-name">${h(fb.name)}${b.boss ? ' <em>BOSS</em>' : ''}</div><div class="vs-title">${h(fb.title)}</div><div class="vs-player">${h(params.names[1])}</div><div class="vs-shoe">${h(fb.sneaker.name)}</div></div>
  </div>`;
  app.r3d.showcase({ fighters: [{ id: a.fighter, skin: a.skin, outfit: a.outfit }, { id: b.fighter, skin: b.skin, outfit: b.outfit, boss: b.boss }], vs: true, orbit: 0.3 });
  sfx('ult');
  announce(`${fa.name.toLowerCase()}. versus. ${fb.name.toLowerCase()}`);
  stopMusic();
  const t = setTimeout(() => params.then(), params.wait || 3200);
  return { leave() { clearTimeout(t); } };
}

function vsBrawl(app, params) {
  const root = app.uiRoot;
  const fs = params.fighters;
  root.innerHTML = `<div class="vs brawl-vs">
    <div class="vs-mid"><div class="vs-v">BRAWL</div><div class="vs-sub">${fs.length} FIGHTERS · ${h(params.sub || '')}</div><div class="vs-arena">${h(ARENAS[params.arena].name)}</div></div>
    <div class="brawl-grid">${fs.map((f, i) => `<div class="bg-card ${i === (params.you ?? 0) ? 'you' : ''}" style="--c:${skinColors(f.fighter, f.skin).glow};animation-delay:${0.08 * i}s"><b>${h(FIGHTERS[f.fighter].name)}</b><span>${h(params.names[i] || '')}</span></div>`).join('')}</div>
  </div>`;
  app.r3d.showcase({ fighters: fs.slice(0, 6).map((f) => ({ id: f.fighter, skin: f.skin, outfit: f.outfit, custom: f.custom })), vs: true, orbit: 0.3 });
  sfx('ult');
  announce(`${fs.length} fighter brawl. last one standing`);
  stopMusic();
  const t = setTimeout(() => params.then(), params.wait || 3400);
  return { leave() { clearTimeout(t); } };
}

// ============================================================ BRAWL VS BOTS SETUP
function brawlSetup(app, params) {
  const root = app.uiRoot;
  const p = app.profile;
  const st = app.brawlPrefs = app.brawlPrefs || { bots: 3, tier: 'skilled', arena: 'flagship' };
  const tiers = ['rookie', 'skilled', 'elite', 'champion', 'legend'];
  function render() {
    root.innerHTML = `${topbar(app)}
    <div class="page brawl-setup"><div class="card">
      <h2>BRAWL VS BOTS</h2>
      <p class="muted">Free-for-all: everyone fights everyone. Last one standing wins the round, ${MAX_ROUNDS} rounds max, 2 minutes each. Loot drops appear at random — walk over one to grab its ability.</p>
      <div class="eyebrow">OPPONENTS</div>
      <div class="chips">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button class="chip ${st.bots === n ? 'on' : ''}" data-bots="${n}">${n} BOT${n > 1 ? 'S' : ''}</button>`).join('')}</div>
      <div class="eyebrow">BOT SKILL</div>
      <div class="chips">${tiers.map((t) => `<button class="chip ${st.tier === t ? 'on' : ''}" data-tier="${t}">${h(AI_TIERS[t].label)}</button>`).join('')}</div>
      <div class="eyebrow">ARENA</div>
      <div class="chips">${Object.keys(ARENAS).map((a) => `<button class="chip ${st.arena === a ? 'on' : ''}" data-arena="${a}">${h(ARENAS[a].name)}</button>`).join('')}</div>
      <button class="btn primary xl" data-go data-nav>START BRAWL ▶</button>
    </div></div>`;
    bindBack(app, root, () => app.go('select', { mode: 'bots' }));
    $$(root, '[data-bots]').forEach((b) => b.onclick = () => { st.bots = +b.dataset.bots; sfx('click'); render(); });
    $$(root, '[data-tier]').forEach((b) => b.onclick = () => { st.tier = b.dataset.tier; sfx('click'); render(); });
    $$(root, '[data-arena]').forEach((b) => b.onclick = () => { st.arena = b.dataset.arena; sfx('click'); render(); app.r3d.showcase({ arena: st.arena, orbit: 0.12 }); });
    $(root, '[data-go]').onclick = () => { sfx('bell'); runBots(app, params.pick, st); };
  }
  render();
  app.r3d.showcase({ arena: st.arena, orbit: 0.12 });
  void p;
}

// ============================================================ MATCH
function matchScreen(app, params) {
  const root = app.uiRoot;
  root.innerHTML = `<button class="pause-btn" title="Pause (Esc)">❚❚</button><div class="pause-menu"></div>${params.online ? '<div class="net-info"></div>' : ''}`;
  app.updateTouch(true);
  const session = new MatchSession(app, { ...params, onEnd: (res) => { cleanup(); app.session = null; session.dispose(); app.updateTouch(false); params.onEnd(res); } });
  app.session = session;
  const pm = $(root, '.pause-menu');
  const togglePause = () => {
    if (params.online) {
      // online matches never pause; this menu only lets you leave (leaving mid-match counts as a loss)
      const open = !pm.classList.contains('show');
      pm.classList.toggle('show', open);
      if (open) {
        pm.innerHTML = `<div class="panel"><h2>${(params.slot ?? 0) < 0 ? 'SPECTATING' : 'MATCH MENU'}</h2><p class="muted small">Online matches keep running.</p>
          <button class="btn primary" data-resume data-nav>BACK TO MATCH</button>
          <button class="btn danger" data-quit data-nav>${(params.slot ?? 0) < 0 ? 'STOP WATCHING' : 'LEAVE MATCH (counts as a loss)'}</button></div>`;
        $(pm, '[data-resume]').onclick = togglePause;
        $(pm, '[data-quit]').onclick = () => { cleanup(); session.dispose(); app.session = null; app.updateTouch(false); params.onQuit ? params.onQuit() : app.go('menu'); };
      }
      return;
    }
    const paused = session.togglePause();
    pm.classList.toggle('show', paused);
    if (paused) {
      pm.innerHTML = `<div class="panel"><h2>PAUSED</h2>
        <button class="btn primary" data-resume data-nav>RESUME</button>
        <button class="btn" data-moves data-nav>MOVE LIST</button>
        ${params.mode === 'training' ? `<label>Dummy <select data-dummy>${['stand', 'block', 'crouch', 'jump'].map((d) => `<option ${app.settings.dummy === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label><label><input type="checkbox" data-meter ${app.settings.infiniteMeter ? 'checked' : ''}> Infinite meter</label>` : ''}
        <button class="btn danger" data-quit data-nav>${params.mode === 'career' ? 'FORFEIT (no rewards)' : 'QUIT'}</button>
        <div class="movelist"></div></div>`;
      $(pm, '[data-resume]').onclick = togglePause;
      $(pm, '[data-resume]').focus();
      $(pm, '[data-quit]').onclick = () => { cleanup(); session.dispose(); app.session = null; app.updateTouch(false); params.onQuit ? params.onQuit() : app.go('menu'); };
      $(pm, '[data-moves]').onclick = () => { $(pm, '.movelist').innerHTML = moveListHTML((params.cfg.players ? params.cfg.players[Math.max(0, params.slot || 0)] : params.cfg.p1).fighter); };
      const dd = $(pm, '[data-dummy]'); if (dd) dd.onchange = () => { app.settings.dummy = dd.value; app.saveSettings(); };
      const dm = $(pm, '[data-meter]'); if (dm) dm.onchange = () => { app.settings.infiniteMeter = dm.checked; app.saveSettings(); };
    }
  };
  $(root, '.pause-btn').onclick = togglePause;
  const offEsc = onEsc(togglePause);
  let pingT = null;
  if (params.online) {
    const ni = $(root, '.net-info');
    pingT = setInterval(() => { params.net.ping(); ni.textContent = params.net.p2p ? (params.net.room ? 'YOU ARE HOSTING · keep this tab open' : `PING ${Math.round(params.net.rtt)} ms`) : `PING ${Math.round(params.net.rtt)} ms · server-authoritative`; }, 1000);
  }
  function cleanup() { offEsc(); if (pingT) clearInterval(pingT); }
  return { leave() { cleanup(); }, session };
}

function moveListHTML(fid) {
  const m = movesFor(fid);
  const rows = [
    ['PUNCH (mash)', `Jab → Jab → ${m.sig.name} — your signature combo`],
    ['KICK (mash)', `Toe Tap → ${m.kickfin.name}`],
    ['→ + PUNCH / KICK', 'Stride Punch · Roundhouse'],
    ['Crouch + PUNCH / KICK', 'Sole Launcher (sends them flying) · Floor Sweep (knockdown)'],
    ['← + PUNCH / KICK', 'Insole Hook · Push Kick'],
    ['PUNCH + KICK', 'Throw (press PUNCH or KICK when grabbed to escape)'],
    ['SPECIAL', m.s1.name], ['→ + SPECIAL', m.s2.name], ['← + SPECIAL', m.s3.name],
    ['SPECIAL (meter full)', `ULTIMATE: ${m.ult.name}`],
    ['Move away from them', 'Block (crouch + away for low attacks)'],
    ['W / S (or ↑ ↓)', 'Walk into / out of the screen — circle your opponent'],
    ['DODGE', 'Invincible backstep'],
    ['Hold POWER', 'Charge your power bar + regain a little HP (you can\'t block)'],
    ['Tap POWER (bar full)', `${POWERS[fid].name}: ${POWERS[fid].desc}`],
  ];
  return `<table>${rows.map(([a, b]) => `<tr><td><kbd>${h(a)}</kbd></td><td>${h(b)}</td></tr>`).join('')}</table>`;
}

// ---------- flows ----------
async function runCareer(app, pick) {
  let ticket;
  try { ticket = await app.backend.careerTicket(pick.fighter); }
  catch (e) { app.toast(h(e.message), 'err'); app.go('career'); return; }
  const cfg = { ...careerCfg(ticket) };
  cfg.p1 = { ...cfg.p1, skin: pick.skin, outfit: pick.outfit, effect: pick.effect, victory: pick.victory, custom: pick.custom || null };
  const pos = careerPosition(ticket.index);
  const stage = CAREER[Math.min(pos.stage, CAREER.length - 1)];
  const opp = FIGHTERS[ticket.opp.fighter];
  cfg.p2 = { ...cfg.p2, skin: ticket.opp.boss ? (ticket.opp.tier === 'sole' ? 'blood' : 'og') : opp.sneaker.colorways[ticket.index % 3].id };
  const names = [app.profile.username, `${AI_TIERS[ticket.opp.tier].label} AI`];
  app.go('vs', {
    fighters: [cfg.p1, cfg.p2], names, arena: cfg.arena, sub: pos.done ? 'ENCORE' : `${stage.name} · FIGHT ${pos.fight + 1}/${stage.fights}`,
    then: () => app.go('match', {
      mode: 'career', cfg, names, labels: ['YOU', 'CPU'], arenaSkin: arenaSkinFor(app, cfg.arena),
      onQuit: () => app.go('career'),
      onEnd: async (res) => {
        app.go('results', { mode: 'career', pending: true, res, pick, cfg });
        try {
          const v = await app.backend.careerResult(ticket.id, rleEncode(res.inputs));
          app.go('results', { mode: 'career', res, verified: v, pick, cfg });
        } catch (e) {
          app.go('results', { mode: 'career', res, error: e.message, pick, cfg });
        }
      },
    }),
  });
}

function runLocal(app, picks, arena) {
  const cfg = { p1: picks[0], p2: picks[1], seed: (Math.random() * 2 ** 31) | 0, arena, mode: 'versus', ai: [null, null] };
  const names = ['PLAYER 1', 'PLAYER 2'];
  app.go('vs', { fighters: [cfg.p1, cfg.p2], names, arena, sub: 'LOCAL VERSUS', then: () => app.go('match', { mode: 'local', cfg, names, labels: ['P1', 'P2'], arenaSkin: arenaSkinFor(app, arena), onEnd: (res) => app.go('results', { mode: 'local', res, cfg, picks, arena }) }) });
}

function runBots(app, pick, st) {
  const pool = ROSTER.filter((f) => f.id !== 'emperor');
  const rnd = (n) => Math.floor(Math.random() * n);
  const players = [{ ...pick, ai: null }];
  for (let i = 0; i < st.bots; i++) {
    const f = pool[(rnd(pool.length) + i) % pool.length];
    players.push({ fighter: f.id, skin: f.sneaker.colorways[rnd(f.sneaker.colorways.length)].id, outfit: 'base', ai: st.tier });
  }
  const cfg = { players, seed: (Math.random() * 2 ** 31) | 0, arena: st.arena, mode: 'bots' };
  const names = [app.profile.username, ...players.slice(1).map((pl, i) => `BOT ${i + 1}`)];
  const labels = ['YOU', ...players.slice(1).map(() => AI_TIERS[st.tier].label)];
  const go = () => app.go('match', { mode: 'bots', cfg, names, labels, arenaSkin: arenaSkinFor(app, st.arena), onQuit: () => app.go('menu'), onEnd: (res) => app.go('results', { mode: 'bots', res, cfg, names, pick, st }) });
  app.go('vs', { fighters: players, names, arena: st.arena, sub: `${AI_TIERS[st.tier].label} BOTS`, then: go });
}

function runTraining(app, pick, arena) {
  const dummy = ROSTER.find((f) => f.id !== pick.fighter && !f.boss).id;
  const cfg = { p1: pick, p2: { fighter: dummy }, seed: 7, arena, mode: 'training', ai: [null, null] };
  app.go('match', { mode: 'training', cfg, names: [app.profile.username, 'DUMMY'], labels: ['YOU', 'TRAINING'], onEnd: () => app.go('menu') });
}

// ============================================================ RESULTS
function results(app, params) {
  const root = app.uiRoot;
  const { res, mode } = params;
  playMusic(5, 0.6);
  if (params.pending) {
    root.innerHTML = `<div class="results"><div class="panel center-panel"><h2>${res.winner === 0 ? 'VICTORY' : 'DEFEAT'}</h2><p class="muted">${app.backend.online ? 'Verifying the match on the server (replaying your inputs)…' : 'Verifying the match…'}</p><div class="spinner"></div></div></div>`;
    return;
  }
  const stats = res.stats || [];
  const youSlot = mode === 'online' ? params.slot : 0;
  const s = stats[youSlot] || {};
  const won = mode === 'online' ? youSlot >= 0 && params.winner === youSlot : res.winner === 0;
  const n = stats.length;
  const standings = res.standings || (res.sim ? res.sim.f.map((f) => ({ slot: f.slot, name: (params.names || [])[f.slot] || f.name, fighter: f.id, pts: f.pts, wins: res.sim.wins[f.slot], place: res.sim.stats[f.slot].place, kills: res.sim.stats[f.slot].kills })).sort((a, b) => a.place - b.place) : null);
  const ord = (k) => `${k}${['th', 'st', 'nd', 'rd'][k % 100 > 10 && k % 100 < 14 ? 0 : Math.min(k % 10, 4) % 4] || 'th'}`;
  const title = mode === 'local' ? `PLAYER ${res.winner + 1} WINS` : won ? 'VICTORY' : n > 2 && s.place ? `${ord(s.place)} PLACE` : youSlot < 0 ? 'MATCH OVER' : 'DEFEAT';
  let rewardsHTML = '';
  let after = null;
  if (mode === 'career') {
    if (params.error) rewardsHTML = `<div class="warn">Result not accepted: ${h(params.error)}. No rewards granted.</div>`;
    else {
      const v = params.verified;
      after = v;
      rewardsHTML = `
        <div class="verify ${app.backend.online ? 'ok' : 'off'}">${app.backend.online ? '✔ SERVER-VERIFIED RESULT' : '✔ VERIFIED (OFFLINE — not ranked)'}</div>
        <div class="rewards">${v.rewards.lines.map(([l, c]) => `<div class="rw"><span>${h(l)}</span><b>+${c} ◎</b></div>`).join('')}
          ${v.rewards.matchPoints ? `<div class="rw"><span>Match score ${Math.round(s.points || 0).toLocaleString('en-US')} → points</span><b>+${v.rewards.matchPoints}</b></div>` : ''}
          <div class="rw total"><span>SOLE COINS</span><b class="count" data-to="${v.rewards.coins}">0</b></div>
          <div class="rw total"><span>POINTS</span><b class="count" data-to="${v.rewards.points}">0</b></div>
          ${v.daily.map((d) => `<div class="rw gold"><span>DAILY: ${h(d.text)}</span><b>+${d.coins} ◎</b></div>`).join('')}
        </div>
        ${v.stageCleared ? `<div class="banner gold">STAGE CLEARED!</div>` : ''}
        ${v.newFighters.map((f) => `<div class="banner">NEW FIGHTER UNLOCKED: ${h(FIGHTERS[f].name)}</div>`).join('')}
        <div class="new-pins">${v.newPins.map((id) => `<div class="new-pin">${pinSVG(PIN_MAP[id], true, 110)}<b>${h(PIN_MAP[id].name)}</b><span>${h(PIN_MAP[id].desc)}</span></div>`).join('')}</div>`;
    }
  } else if (mode === 'online') {
    const r = params.result;
    if (r) {
      after = r;
      rewardsHTML = `<div class="verify ok">✔ SERVER-AUTHORITATIVE MATCH${params.forfeit ? ' · DECIDED BY FORFEIT' : ''}${r.players > 2 ? ` · ${ord(r.place)} OF ${r.players}` : ''}</div>
        <div class="rewards">
          <div class="rw total"><span>SOLE COINS</span><b class="count" data-to="${r.rewards.coins}">0</b></div>
          <div class="rw total"><span>POINTS</span><b class="count" data-to="${r.rewards.points}">0</b></div>
          <div class="rw"><span>RATING</span><b>${r.ratingDelta >= 0 ? '+' : ''}${r.ratingDelta} → ${r.profile.rating} (${h(r.profile.rank)})</b></div>
          ${r.farmLimited ? '<div class="rw dim"><span>Repeated matches vs the same rival (or very short games) earn no rewards.</span></div>' : ''}
          ${r.daily.map((d) => `<div class="rw gold"><span>DAILY: ${h(d.text)}</span><b>+${d.coins} ◎</b></div>`).join('')}
        </div>
        <div class="new-pins">${r.newPins.map((id) => `<div class="new-pin">${pinSVG(PIN_MAP[id], true, 110)}<b>${h(PIN_MAP[id].name)}</b></div>`).join('')}</div>`;
    } else rewardsHTML = `<p class="muted">${youSlot < 0 ? 'You watched this match — you will be in the next one. Head back to the room.' : 'No rewards for this match.'}</p>`;
  } else {
    rewardsHTML = `<p class="muted">${mode === 'bots' ? 'Bot brawls are for fun and practice — coins and ranked points come from Career and Online.' : 'Local matches are for fun and practice — rewards come from Career and Online.'}</p>`;
  }
  if (after && after.profile) app.backend.profile = after.profile;
  const statRow = (label, k) => `<tr><td>${label}</td>${stats.map((x) => `<td>${typeof x[k] === 'boolean' ? (x[k] ? '✔' : '—') : Math.round(x[k] || 0).toLocaleString('en-US')}</td>`).join('')}</tr>`;
  const table = n > 2 && standings
    ? `<table class="res-stats standings"><tr><th>#</th><th>FIGHTER</th><th>PLAYER</th><th>ROUNDS</th><th>KOs</th><th>POINTS</th></tr>
        ${standings.map((r) => `<tr class="${r.slot === youSlot ? 'me' : ''}"><td>${r.place}</td><td>${h(FIGHTERS[r.fighter].name)}</td><td>${h(r.name)}</td><td>${r.wins}</td><td>${r.kills}</td><td>${Math.round(r.pts).toLocaleString('en-US')}</td></tr>`).join('')}</table>`
    : `<table class="res-stats"><tr><th></th><th>${mode === 'local' ? 'P1' : youSlot === 0 ? 'YOU' : 'P1'}</th><th>${mode === 'local' ? 'P2' : youSlot === 1 ? 'YOU' : 'OPPONENT'}</th></tr>
        ${statRow('Rounds won', 'rounds')}${statRow('Match points', 'points')}${statRow('Max combo', 'maxCombo')}${statRow('Damage', 'dmg')}${statRow('Hits', 'hits')}${statRow('Specials', 'specials')}${statRow('Powers used', 'powers')}${statRow('Loot grabbed', 'loot')}${statRow('Parries', 'parries')}${statRow('Ultimate KO', 'ultKO')}</table>`;
  root.innerHTML = `<div class="results">
    <div class="panel">
      <h1 class="res-title ${won ? 'win' : 'lose'}">${h(title)}</h1>
      ${table}
      ${rewardsHTML}
      <div class="res-btns">${resultButtons(mode, won, params)}</div>
    </div>
  </div>`;
  // animate counters
  $$(root, '.count').forEach((el) => {
    const to = +el.dataset.to; let v = 0;
    const step = () => { v = Math.min(to, v + Math.max(1, Math.ceil(to / 40))); el.textContent = '+' + v; if (v < to) { if (v % 5 === 0) sfx('coin'); requestAnimationFrame(step); } };
    setTimeout(step, 400);
  });
  if (after && after.newPins && after.newPins.length) setTimeout(() => sfx('pin'), 900);
  const btn = (sel, fn) => { const b = $(root, sel); if (b) b.onclick = () => { sfx('click'); fn(); }; };
  btn('[data-next]', () => runCareer(app, params.pick));
  btn('[data-change]', () => app.go('select', { mode: 'career' }));
  btn('[data-career]', () => app.go('career'));
  btn('[data-menu]', () => { if (mode === 'online' && params.leaveRoom) params.leaveRoom(); app.go('menu'); });
  btn('[data-rematch]', () => (mode === 'bots' ? runBots(app, params.pick, params.st) : runLocal(app, params.picks, params.arena)));
  btn('[data-garage]', () => app.go('garage', { fighter: params.pick.fighter }));
  btn('[data-reselect-bots]', () => app.go('select', { mode: 'bots' }));
  btn('[data-reselect]', () => app.go('select', { mode: 'local' }));
  btn('[data-room]', () => app.go('online', { resume: true }));
  const first = $(root, '.res-btns button'); if (first) first.focus();
}
function resultButtons(mode, won, params) {
  if (mode === 'career') return `<button class="btn primary" data-next data-nav>${won ? 'NEXT FIGHT ▶' : 'RETRY ▶'}</button><button class="btn" data-change data-nav>CHANGE FIGHTER</button><button class="btn" data-career data-nav>CAREER MAP</button><button class="btn ghost" data-menu data-nav>MENU</button>`;
  if (mode === 'local') return `<button class="btn primary" data-rematch data-nav>REMATCH</button><button class="btn" data-reselect data-nav>CHARACTER SELECT</button><button class="btn ghost" data-menu data-nav>MENU</button>`;
  if (mode === 'bots') return `<button class="btn primary" data-rematch data-nav>REMATCH</button><button class="btn" data-reselect-bots data-nav>CHANGE FIGHTER</button><button class="btn" data-garage data-nav>CUSTOMISE</button><button class="btn ghost" data-menu data-nav>MENU</button>`;
  return `<button class="btn primary" data-room data-nav>BACK TO ROOM (REMATCH)</button><button class="btn ghost" data-menu data-nav>LEAVE</button>`;
}

// ============================================================ COLLECTION
function collection(app, params = {}) {
  const root = app.uiRoot;
  const p = app.profile;
  const tab = params.tab || 'pins';
  const pinsHTML = PINS.map((pin) => {
    const got = p.pins.includes(pin.id);
    const [cur, goal] = pin.goal(p);
    return `<div class="pin-card ${got ? 'got' : ''}">${pinSVG(pin, got, 96)}<b>${h(pin.name)}</b><span>${h(pin.desc)}</span>${got ? '<em>UNLOCKED</em>' : `<div class="bar"><i style="width:${Math.min(100, (cur / goal) * 100)}%"></i></div><small>${Math.min(cur, goal)} / ${goal}</small>`}</div>`;
  }).join('');
  const shoesHTML = ROSTER.map((f) => `<div class="shoe-group"><div class="eyebrow">${h(f.name)} · ${h(f.sneaker.name)}</div><div class="shoe-row">${f.sneaker.colorways.map((c) => {
    const own = owns(p, f.id, c.id);
    return `<div class="shoe-card ${own ? 'got' : ''}">${sneakerSVG(c, f.sneaker.style, 150)}<b>${h(c.name)}</b><span>${own ? 'OWNED' : `◎ ${c.price} · SHOP`}</span></div>`;
  }).join('')}</div></div>`).join('');
  root.innerHTML = `${topbar(app)}
  <div class="page">
    <div class="tabs"><button class="tab ${tab === 'pins' ? 'on' : ''}" data-tab="pins" data-nav>SNEAKER PINS (${p.pins.length}/${PINS.length})</button><button class="tab ${tab === 'shoes' ? 'on' : ''}" data-tab="shoes" data-nav>SNEAKER COLLECTION</button></div>
    ${tab === 'pins' ? `<div class="pin-grid">${pinsHTML}</div>` : `<div class="shoes">${shoesHTML}</div>`}
  </div>`;
  bindBack(app, root);
  $$(root, '[data-tab]').forEach((b) => b.onclick = () => app.go('collection', { tab: b.dataset.tab }));
  app.r3d.showcase({ fighters: [], sneaker: { colors: skinColors(p.selected.fighter, selSkin(p, p.selected.fighter)), style: FIGHTERS[p.selected.fighter].sneaker.style }, orbit: 0.1 });
}

// ============================================================ SHOP
function shop(app, params = {}) {
  const root = app.uiRoot;
  const p = app.profile;
  const tab = params.tab || 'fighter';
  const tabs = [['fighter', 'FIGHTERS'], ['sneaker', 'SNEAKERS'], ['outfit', 'OUTFITS'], ['effect', 'EFFECTS'], ['victory', 'VICTORY ANIMS'], ['arena', 'ARENA SKINS']];
  const items = CATALOG.filter((i) => i.type === tab);
  const owned = (i) => (i.type === 'fighter' ? p.fighters.includes(i.fighter) : p.items.includes(i.id));
  const art = (i) => {
    if (i.type === 'sneaker') return sneakerSVG(i.colors, FIGHTERS[i.fighter].sneaker.style, 150);
    if (i.type === 'fighter') { const c = skinColors(i.fighter, 'og'); return `<div class="shop-badge" style="--c:${c.upper};--g:${c.glow}">${h(initials(i.name))}</div>`; }
    if (i.type === 'outfit') return `<div class="shop-swatch" style="background:linear-gradient(135deg,${i.colors.topColor} 55%,${i.colors.trim} 55% 70%,${i.colors.pants} 70%)"></div>`;
    if (i.type === 'effect') return `<div class="shop-fx" style="--c:${i.color}"><i></i><i></i><i></i><i></i></div>`;
    return `<div class="shop-swatch icon">${i.type === 'victory' ? '🏆' : '🏟'}</div>`;
  };
  root.innerHTML = `${topbar(app)}
  <div class="page">
    <p class="muted">All items are cosmetic or roster unlocks earned with in-game Sole Coins. Nothing here changes fighter stats — every match stays fair.</p>
    <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-tab="${k}" data-nav>${l}</button>`).join('')}</div>
    <div class="shop-grid">${items.map((i) => {
      const own = owned(i);
      const f = i.fighter ? FIGHTERS[i.fighter] : null;
      const note = i.type === 'fighter' && f.unlock.type === 'career' ? `<small>or clear career stage ${f.unlock.stage + 1}</small>` : '';
      return `<div class="shop-card ${own ? 'own' : ''}">${art(i)}<b>${h(i.name)}</b>${note}<button class="btn ${own ? 'ghost' : 'primary'}" data-buy="${i.id}" ${own ? 'disabled' : ''} data-nav>${own ? 'OWNED' : `◎ ${i.price}`}</button></div>`;
    }).join('')}</div>
  </div>`;
  bindBack(app, root);
  $$(root, '[data-tab]').forEach((b) => b.onclick = () => app.go('shop', { tab: b.dataset.tab }));
  $$(root, '[data-buy]').forEach((b) => b.onclick = async () => {
    const item = CATALOG_MAP[b.dataset.buy];
    if (p.coins < item.price) { sfx('deny'); app.toast('Not enough Sole Coins — win fights and daily challenges to earn more', 'err'); return; }
    try {
      const r = await app.backend.buy(item.id);
      sfx('coin');
      app.toast(`Unlocked <b>${h(item.name)}</b>`);
      for (const pid of r.newPins || []) { sfx('pin'); app.toast(`PIN EARNED: <b>${h(PIN_MAP[pid].name)}</b>`, 'gold'); }
      if (item.type === 'effect') await app.backend.select({ effect: item.id });
      if (item.type === 'victory') await app.backend.select({ victory: item.id });
      if (item.type === 'arena') await app.backend.select({ arenaSkin: item.id });
      if (item.type === 'sneaker') await app.backend.select({ forFighter: item.fighter, skin: item.skin });
      if (item.type === 'outfit') await app.backend.select({ forFighter: item.fighter, outfit: item.outfit });
      app.go('shop', { tab });
    } catch (e) { sfx('deny'); app.toast(h(e.message), 'err'); }
  });
  const first = items[0];
  if (first && first.type === 'sneaker') app.r3d.showcase({ fighters: [], sneaker: { colors: first.colors, style: FIGHTERS[first.fighter].sneaker.style } });
  else if (first && first.fighter) app.r3d.showcase({ fighters: [{ id: first.fighter, skin: 'og' }], menu: true });
}

// ============================================================ GARAGE (colour customisation)
function garage(app, params = {}) {
  const root = app.uiRoot;
  let fid = params.fighter && app.profile.fighters.includes(params.fighter) ? params.fighter : (app.profile.fighters.includes(app.profile.selected.fighter) ? app.profile.selected.fighter : app.profile.fighters[0]);
  let lastPrev = '';
  function render() {
    const p = app.profile;
    const f = FIGHTERS[fid];
    const cur = customFor(p, fid) || {};
    const pw = POWERS[fid];
    const baseOf = f.look.outfits.find((o) => o.id === selOutfit(p, fid)) || f.look.outfits[0];
    const sw = (k, list, def) => `<div class="pal"><span>${{ top: 'TOP', pants: 'PANTS', hair: 'HAIR' }[k]}</span><button class="sw def ${!cur[k] ? 'on' : ''}" data-c="${k}" data-v="" title="Outfit default" style="--s:${def}"></button>${list.map((c) => `<button class="sw ${cur[k] === c ? 'on' : ''}" data-c="${k}" data-v="${c}" style="--s:${c}"></button>`).join('')}</div>`;
    root.innerHTML = `${topbar(app)}
    <div class="page garage">
      <div class="roster mini">${ROSTER.map((x) => `<button class="tile ${x.id === fid ? 'sel' : ''} ${p.fighters.includes(x.id) ? '' : 'locked'}" data-f="${x.id}" style="--c:${skinColors(x.id, selSkin(p, x.id)).upper};--g:${skinColors(x.id, 'og').glow}"><span class="tile-badge">${h(initials(x.name))}</span><span class="tile-name">${h(x.name)}</span></button>`).join('')}</div>
      <div class="garage-cols">
        <div class="card">
          <div class="eyebrow">CUSTOMISE · FREE · SHOWN IN EVERY MODE</div>
          <h2>${h(f.name)}</h2>
          ${sw('top', PALETTE.top, baseOf.topColor)}${sw('pants', PALETTE.pants, baseOf.pants)}${sw('hair', PALETTE.hair, f.look.hairColor)}
          <div class="eyebrow" style="margin-top:12px">SNEAKERS & OUTFIT</div>
          <div class="chips">${f.sneaker.colorways.map((cw) => { const own = owns(p, fid, cw.id); return `<button class="chip ${selSkin(p, fid) === cw.id ? 'on' : ''} ${own ? '' : 'locked'}" data-skin="${cw.id}"><i style="background:linear-gradient(135deg,${cw.upper} 50%,${cw.accent} 50%)"></i>${h(cw.name)}${own ? '' : ' 🔒'}</button>`; }).join('')}</div>
          <div class="chips">${f.look.outfits.map((o) => { const own = ownsOutfit(p, fid, o.id); return `<button class="chip ${selOutfit(p, fid) === o.id ? 'on' : ''} ${own ? '' : 'locked'}" data-outfit="${o.id}"><i style="background:linear-gradient(135deg,${o.topColor} 50%,${o.trim} 50%)"></i>${h(o.name || 'Default outfit')}${own ? '' : ' 🔒'}</button>`; }).join('')}</div>
          <div class="mv pwr" style="--c:${pw.color}"><kbd>POWER</kbd><b>${h(pw.name)}</b><span>${h(pw.desc)}</span></div>
        </div>
      </div>
    </div>`;
    bindBack(app, root, () => (params.back ? app.go(params.back.to, params.back.params) : app.go('menu')));
    $$(root, '[data-f]').forEach((b) => b.onclick = () => { fid = b.dataset.f; sfx('click'); render(); });
    $$(root, '[data-c]').forEach((b) => b.onclick = async () => {
      const next = { ...cur, [b.dataset.c]: b.dataset.v || undefined };
      Object.keys(next).forEach((k) => next[k] === undefined && delete next[k]);
      try { await app.backend.customize(fid, next); sfx('click'); render(); } catch (e) { sfx('deny'); app.toast(h(e.message), 'err'); }
    });
    $$(root, '[data-skin]').forEach((b) => b.onclick = async () => { if (!owns(p, fid, b.dataset.skin)) { sfx('deny'); app.toast('Unlock this colourway in the SHOP'); return; } await app.backend.select({ forFighter: fid, skin: b.dataset.skin }).catch(() => {}); sfx('click'); render(); });
    $$(root, '[data-outfit]').forEach((b) => b.onclick = async () => { if (!ownsOutfit(p, fid, b.dataset.outfit)) { sfx('deny'); app.toast('Unlock this outfit in the SHOP'); return; } await app.backend.select({ forFighter: fid, outfit: b.dataset.outfit }).catch(() => {}); sfx('click'); render(); });
    const key = fid + selSkin(p, fid) + selOutfit(p, fid) + JSON.stringify(cur);
    if (key !== lastPrev) {
      lastPrev = key;
      app.r3d.showcase({ fighters: [{ id: fid, skin: selSkin(p, fid), outfit: selOutfit(p, fid), custom: customFor(p, fid) }], sneaker: { colors: skinColors(fid, selSkin(p, fid)), style: f.sneaker.style } });
    }
  }
  render();
}

// ============================================================ PROFILE
function profile(app) {
  const root = app.uiRoot;
  const p = app.profile;
  const pos = careerPosition(p.careerIndex);
  const opt = (list, cur, none) => `<option value="">${none}</option>` + list.filter((x) => p.items.includes(x.id)).map((x) => `<option value="${x.id}" ${cur === x.id ? 'selected' : ''}>${h(x.name)}</option>`).join('');
  root.innerHTML = `${topbar(app)}
  <div class="page profile">
    <div class="card prof-head">
      <div class="prof-avatar" style="--c:${skinColors(p.selected.fighter, selSkin(p, p.selected.fighter)).upper}">${h(p.username.slice(0, 2).toUpperCase())}</div>
      <div><h2>${h(p.username)}</h2><div class="muted">Career level ${p.level} · ${h(p.rank)} (${p.rating}) · ${app.backend.online ? 'Online profile' : 'Offline profile (this device)'}</div>
      <form class="rename"><input name="u" value="${h(p.username)}" maxlength="16"><button class="btn sm">RENAME</button></form></div>
    </div>
    <div class="prof-grid">
      ${[['TOTAL WINS', p.wins], ['TOTAL LOSSES', p.losses], ['WIN RATE', p.winRate + '%'], ['POINTS', p.points], ['BEST MATCH SCORE', (p.bestScore || 0).toLocaleString('en-US')], ['KNOCKOUTS', p.kills || 0], ['SOLE COINS', p.coins], ['CAREER', pos.stage < CAREER.length ? CAREER[pos.stage].name : 'ENCORE'], ['CAREER W/L', `${p.careerWins}/${p.careerLosses}`], ['ONLINE W/L', `${p.mpWins}/${p.mpLosses}`], ['RANKING', `${p.rank} · ${p.rating}`], ['BEST COMBO', p.bestCombo], ['PERFECT ROUNDS', p.perfects], ['PARRIES', p.parries]].map(([l, v]) => `<div class="stat-card"><b>${h(v)}</b><span>${l}</span></div>`).join('')}
    </div>
    <div class="card"><div class="eyebrow">EQUIPPED</div>
      <div class="equip">
        <label>Main fighter <select data-sel="fighter">${p.fighters.map((f) => `<option value="${f}" ${p.selected.fighter === f ? 'selected' : ''}>${h(FIGHTERS[f].name)}</option>`).join('')}</select></label>
        <label>Hit trail effect <select data-sel="effect">${opt(EFFECTS, p.selected.effect, 'Sneaker glow (default)')}</select></label>
        <label>Victory animation <select data-sel="victory">${opt(VICTORIES, p.selected.victory, 'Fighter default')}</select></label>
        <label>Arena skin <select data-sel="arenaSkin">${opt(ARENA_SKINS, p.selected.arenaSkin, 'Standard arenas')}</select></label>
      </div>
    </div>
    <div class="card"><div class="eyebrow">PINS (${p.pins.length}/${PINS.length})</div><div class="pin-row">${PINS.map((x) => pinSVG(x, p.pins.includes(x.id), 56)).join('')}</div></div>
    <div class="card"><div class="eyebrow">UNLOCKED FIGHTERS (${p.fighters.length}/${ROSTER.length})</div><div class="chips">${ROSTER.map((f) => `<span class="chip ${p.fighters.includes(f.id) ? 'on' : 'locked'}">${h(f.name)}</span>`).join('')}</div></div>
    <div class="card"><div class="eyebrow">RECENT MATCHES</div>${(p.history || []).slice().reverse().map((m) => `<div class="hist ${m.won ? 'w' : 'l'}"><b>${m.won ? 'WIN' : m.place && m.players > 2 ? `#${m.place}/${m.players}` : 'LOSS'}</b><span>${m.mode.toUpperCase()} vs ${h(m.vsName || FIGHTERS[m.vs]?.name || m.vs)}${m.tier ? ' (' + AI_TIERS[m.tier].label + ')' : ''}</span><span>combo ${m.combo}</span><span class="muted">${new Date(m.t).toLocaleString()}</span></div>`).join('') || '<span class="muted">No matches yet</span>'}</div>
    <button class="btn ghost" data-signout>SWITCH PROFILE</button>
  </div>`;
  bindBack(app, root);
  $(root, '.rename').onsubmit = async (e) => { e.preventDefault(); try { await app.backend.rename(e.target.u.value); sfx('coin'); app.go('profile'); } catch (err) { app.toast(h(err.message), 'err'); } };
  $$(root, '[data-sel]').forEach((s) => s.onchange = async () => { try { await app.backend.select({ [s.dataset.sel]: s.value || null }); sfx('click'); app.go('profile'); } catch (err) { app.toast(h(err.message), 'err'); } });
  $(root, '[data-signout]').onclick = () => { if (confirm(app.backend.online ? 'Sign out? You will need this browser\'s saved token to return to this profile.' : 'Switch profile? This offline profile stays saved on this device.')) { app.backend.signOut(); app.go('register'); } };
  app.r3d.showcase({ fighters: [{ ...fighterSel(app, p.selected.fighter), id: p.selected.fighter, anim: 'win' }], menu: true });
}

// ============================================================ LEADERBOARDS
function leaderboards(app, params = {}) {
  const root = app.uiRoot;
  const tab = params.tab || 'daily';
  const tabs = [['daily', 'DAILY'], ['weekly', 'WEEKLY'], ['alltime', 'ALL-TIME'], ['score', 'BEST MATCH SCORE'], ['career', 'CAREER'], ['ranked', 'MULTIPLAYER RANK']];
  root.innerHTML = `${topbar(app)}
  <div class="page">
    <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-tab="${k}" data-nav>${l}</button>`).join('')}</div>
    <div class="card lb">${app.backend.online ? '<div class="spinner"></div>' : '<p>Leaderboards need the game server. You are playing offline, so results stay on this device. Run <code>npm run dev</code> (or deploy the server) to compete.</p>'}</div>
  </div>`;
  bindBack(app, root);
  $$(root, '[data-tab]').forEach((b) => b.onclick = () => app.go('leaderboards', { tab: b.dataset.tab }));
  if (!app.backend.online) return;
  const unit = { daily: 'pts', weekly: 'pts', alltime: 'pts', score: 'match pts', career: 'fights cleared', ranked: 'rating' }[tab];
  app.backend.leaderboard(tab).then((rows) => {
    const me = app.profile.username;
    $(root, '.lb').innerHTML = rows.length ? `<table class="lb-t">${rows.map((r, i) => `<tr class="${r.name === me ? 'me' : ''}"><td class="rk">${i + 1}</td><td>${h(r.name)}${tab === 'ranked' ? ` <small>${h(rankName(r.value))}</small>` : ''}</td><td class="muted">${h(r.sub)}</td><td class="val">${r.value} <small>${unit}</small></td></tr>`).join('')}</table>` : '<p class="muted">No entries yet — be the first!</p>';
  }).catch((e) => { $(root, '.lb').textContent = e.message; });
  app.r3d.showcase({ arena: 'dome', orbit: 0.06 });
}

// ============================================================ ONLINE
function online(app, params = {}) {
  const root = app.uiRoot;
  playMusic(5, 0.9);
  const p = app.profile;
  let room = null, slot = 0, queueN = -1;
  // joining a room (invite link or JOIN button): show a loader until we're in, or until a clear error
  let joining = null; // { code, t0 }
  let joinTimer = null;
  const joinLoader = (code) => `<div class="join-overlay" role="alertdialog" aria-busy="true" aria-label="Joining room ${h(code)}">
      <div class="panel center-panel join-loader">
        <div class="eyebrow">JOINING ROOM</div>
        <div class="room-code">${h(code)}</div>
        <div class="spinner"></div>
        <p class="jl-step">Finding the room…</p>
        <div class="jl-bar"><i></i></div>
        <button class="btn ghost" data-cancel-join data-nav>CANCEL</button>
      </div></div>`;
  function startJoin(code) {
    code = String(code || '').trim().toUpperCase();
    if (!code) return;
    joining = { code, t0: performance.now() };
    render();
    app.net.send({ t: 'join', code });
    clearInterval(joinTimer);
    joinTimer = setInterval(() => {
      if (!joining) return clearInterval(joinTimer);
      const el = $(root, '.jl-step');
      if (!el) return;
      const sec = (performance.now() - joining.t0) / 1000;
      el.textContent = sec < 3 ? 'Finding the room…' : sec < 9 ? 'Connecting to the host…' : sec < 20 ? 'Still connecting — some networks take a little longer…' : 'Trying once more…';
    }, 500);
  }
  function endJoin() { joining = null; clearInterval(joinTimer); }
  let myPick = fighterSel(app, p.fighters.includes(p.selected.fighter) ? p.selected.fighter : p.fighters[0]);
  let shown = '';
  const ensureNet = async () => {
    // with a game server: server-run matches over WebSocket; without one (e.g. Vercel): peer-to-peer rooms
    if (app.net && app.net.ws && app.net.ws.readyState === 1) return app.net;
    app.net = app.backend.online ? new Net(app.backend.token) : new P2PNet({ name: p.username, sel: myPick });
    await app.net.connect();
    return app.net;
  };
  function render() {
    if (!room && joining) {
      root.innerHTML = joinLoader(joining.code);
      $(root, '[data-cancel-join]').onclick = () => {
        endJoin();
        if (app.net && app.net.close) app.net.close();
        app.net = null;
        ensureNet().then((net) => { bind(net); render(); });
      };
      return;
    }
    if (!room) {
      root.innerHTML = `${topbar(app)}
      <div class="page online">
        <div class="card play-online"><h2>PLAY ONLINE</h2>
          <button class="btn primary xl" data-create data-nav>CREATE ROOM</button>
          <form class="join big"><input name="code" placeholder="ENTER CODE" maxlength="5" autocomplete="off" autocapitalize="characters"><button class="btn xl" data-nav>JOIN</button></form>
          ${app.backend.online ? '<button class="btn" data-brawl data-nav>JUMP INTO ANY OPEN ROOM</button>' : ''}
          <p class="status muted">Create a room and send the code or link to your friends — any number of players, everyone fights at once.</p>
        </div>
      </div>`;
      bindBack(app, root, () => { leave(); app.go('menu'); });
      const status = (t) => { const el = $(root, '.status'); if (el) el.textContent = t; };
      $(root, '[data-create]').onclick = () => { status('Creating your room…'); app.net.send({ t: 'create' }); };
      const jb = $(root, '[data-brawl]'); if (jb) jb.onclick = () => app.net.send({ t: 'brawl' });
      $(root, '.join').onsubmit = (e) => { e.preventDefault(); startJoin(e.target.code.value); };
      if (shown !== 'lobby') { shown = 'lobby'; app.r3d.showcase({ fighters: [{ ...myPick, id: myPick.fighter }], menu: true }); }
      return;
    }
    const me = room.players[slot];
    if (!me) return;
    const others = room.players.filter((_, i) => i !== slot);
    const link = `${location.origin}${location.pathname}?room=${room.code}`;
    const nReady = room.players.filter((pl) => pl.ready && pl.connected && !pl.host).length;
    const nConn = room.players.filter((pl) => pl.connected).length;
    const pcard = (pl, i) => `<div class="pcard ${pl.ready ? 'ready' : ''} ${i === slot ? 'me' : ''}" style="--c:${skinColors(pl.sel.fighter, pl.sel.skin).glow}"><div class="eyebrow">${i === slot ? 'YOU' : ''}${pl.host ? (i === slot ? ' · HOST' : 'HOST') : ''}&nbsp;</div><b>${h(pl.name)}</b>${pl.rank ? `<span class="muted">${h(pl.rank)} · ${pl.rating}</span>` : ''}<div class="pc-f">${h(FIGHTERS[pl.sel.fighter].name)}</div>${sneakerSVG(skinColors(pl.sel.fighter, pl.sel.skin), FIGHTERS[pl.sel.fighter].sneaker.style, 96)}<div class="pc-s">${room.state === 'match' ? (pl.playing ? '⚔ FIGHTING' : '👁 WATCHING') : pl.ready ? '✔ READY' : pl.connected ? 'choosing…' : 'disconnected'}</div></div>`;
    root.innerHTML = `${topbar(app)}
    <div class="page room">
      <div class="room-head card"><div><div class="eyebrow">${room.quick ? 'RANKED 1v1' : room.public ? 'PUBLIC BRAWL ROOM' : 'PRIVATE ROOM'} · ${room.players.length} PLAYER${room.players.length === 1 ? '' : 'S'}${room.quick ? '' : ' · NO LIMIT'}</div><div class="room-code">${room.code}</div></div>
        <div class="room-share">${room.quick ? '' : `<button class="btn" data-copy data-nav>COPY INVITE LINK</button>${navigator.share ? '<button class="btn" data-share>SHARE</button>' : ''}`}<button class="btn ghost" data-leave data-nav>LEAVE ROOM</button></div></div>
      <div class="room-players grid">${room.players.map(pcard).join('')}${others.length ? '' : `<div class="pcard empty"><b>Waiting for players…</b><span class="muted">Share code <b>${room.code}</b></span></div>`}</div>
      <div class="card room-pick">
        <div class="eyebrow">YOUR FIGHTER</div>
        <div class="roster mini">${ROSTER.map((f) => `<button class="tile ${me.sel.fighter === f.id ? 'sel' : ''}" data-f="${f.id}" style="--c:${skinColors(f.id, selSkin(p, f.id)).upper};--g:${skinColors(f.id, 'og').glow}"><span class="tile-badge">${h(initials(f.name))}</span><span class="tile-name">${h(f.name)}</span></button>`).join('')}</div>
        <div class="eyebrow">ARENA ${me.host ? '(you pick)' : '(host picks)'}</div>
        <div class="chips">${Object.keys(ARENAS).map((a) => `<button class="chip ${room.arena === a ? 'on' : ''}" data-arena="${a}" ${me.host ? '' : 'disabled'}>${h(ARENAS[a].name)}</button>`).join('')}</div>
        ${room.state === 'match' ? '<p class="gold">A match is in progress — you will be in the next one.</p>'
          : room.quick ? `<button class="btn primary xl" data-ready data-nav>${me.ready ? 'CANCEL READY' : 'READY ▶'}</button>`
          : me.host ? `<button class="btn primary xl" data-start data-nav ${nConn >= 2 ? '' : 'disabled'}>START MATCH · ${nConn} PLAYER${nConn === 1 ? "" : "S"} ▶</button>`
          : `<button class="btn primary xl" data-ready data-nav>${me.ready ? 'CANCEL READY' : 'I\'M READY ✔'}</button>`}
        <p class="muted small">${room.quick ? 'The match starts when both players are ready.' : me.host ? `${nReady}/${nConn - 1 || 0} others ready. Wait for everyone who opened your invite link, then press START — everyone in the room fights at once.` : 'The host starts the match when everyone has joined. Everyone in the room fights at once.'}</p>
      </div>
    </div>`;
    bindBack(app, root, () => { leave(); app.go('menu'); });
    const c = $(root, '[data-copy]'); if (c) c.onclick = () => copyText(link).then(() => app.toast('Invite link copied'), () => app.toast(`Invite link: ${h(link)}`));
    const sh = $(root, '[data-share]'); if (sh) sh.onclick = () => navigator.share({ title: 'Sole Fighters', text: `Join my SOLE FIGHTERS brawl — room ${room.code}`, url: link }).catch(() => {});
    $(root, '[data-leave]').onclick = () => { app.net.send({ t: 'leave' }); room = null; render(); };
    $$(root, '[data-f]').forEach((b) => b.onclick = () => { myPick = fighterSel(app, b.dataset.f); sfx('click'); app.net.send({ t: 'select', ...myPick }); });
    $$(root, '[data-skin]').forEach((b) => b.onclick = () => { myPick = { ...fighterSel(app, me.sel.fighter), skin: b.dataset.skin }; sfx('click'); app.net.send({ t: 'select', ...myPick }); });
    $$(root, '[data-arena]').forEach((b) => b.onclick = () => app.net.send({ t: 'arena', arena: b.dataset.arena }));
    const rb = $(root, '[data-ready]'); if (rb) rb.onclick = () => { sfx('click'); app.net.send({ t: 'ready', v: !me.ready }); };
    const sb = $(root, '[data-start]'); if (sb) sb.onclick = () => { sfx('bell'); app.net.send({ t: 'start' }); };
    // the cards already show every player's fighter + sneaker: keep the 3D backdrop calm (arena only)
    const key = 'arena:' + room.arena;
    if (shown !== key) { shown = key; app.r3d.showcase({ arena: room.arena, orbit: 0.06 }); }
  }
  function leave() { if (app.net) { app.net.send({ t: 'leave' }); app.net.send({ t: 'cancelQuick' }); } }
  function bind(net) {
    net.on('room', (m) => { endJoin(); room = m; slot = m.slot; queueN = -1; app.lastRoom = m; if (app.screen === screenObj) render(); });
    net.on('queue', (m) => { queueN = m.n; if (!room && app.screen === screenObj) render(); });
    net.on('error', (m) => {
      sfx('deny'); app.toast(h(m.msg), 'err');
      if (joining && !room) { endJoin(); if (app.screen === screenObj) { render(); const st = $(root, '.status'); if (st) st.textContent = m.msg; } }
      if (/room not found/i.test(m.msg) && room) { room = null; app.lastRoom = null; if (app.screen === screenObj) render(); }
    });
    net.on('left', () => { room = null; app.lastRoom = null; if (app.screen === screenObj) render(); });
    net.on('start', (m) => {
      app.pendingEnd = null;
      const cfg = m.cfg;
      const names = m.names;
      const players = cfg.players || [cfg.p1, cfg.p2];
      const labels = players.map((_, i) => (i === m.slot ? 'YOU' : `P${i + 1}`));
      const go = () => app.go('match', {
        mode: 'online', cfg, names, labels, net, slot: m.slot, online: true, arenaSkin: null,
        onEnd: (res) => app.go('results', { mode: 'online', res: { stats: res.stats, standings: res.standings }, result: res.result, winner: res.winner, forfeit: res.forfeit, slot: m.slot, leaveRoom: leave }),
        onQuit: () => { leave(); app.go('menu'); },
      });
      if (m.resume) go(); else app.go('vs', { fighters: players, names, you: m.slot, arena: cfg.arena, sub: players.length > 2 ? 'ONLINE BRAWL · 3 ROUNDS MAX' : 'ONLINE · BEST OF 3', wait: 2600, then: go });
    });
    net.on('end', (m) => { if (app.session && app.session.mode === 'online') app.session.finishOnline(m); else app.pendingEnd = m; });
    net.on('closed', () => { if (app.screen === screenObj) app.toast('Connection lost — reconnecting…', 'err'); });
    net.on('welcome', (m) => { app.backend.profile = m.profile; });
  }
  const screenObj = { leave() { clearInterval(joinTimer); } };
  const linkCode = !params.resume && new URLSearchParams(location.search).get('room');
  root.innerHTML = linkCode ? joinLoader(linkCode.toUpperCase()) : `${topbar(app)}<div class="panel center-panel"><h2>CONNECTING…</h2><div class="spinner"></div></div>`;
  ensureNet().then((net) => {
    bind(net);
    if (linkCode) { history.replaceState(null, '', location.pathname); startJoin(linkCode); return; }
    if (params.resume && app.lastRoom) { room = app.lastRoom; slot = app.lastRoom.slot; net.send({ t: 'join', code: app.lastRoom.code }); }
    render();
  }).catch((e) => {
    root.innerHTML = `${topbar(app)}<div class="panel center-panel"><h2>CAN'T CONNECT</h2><p>${h(e.message)}</p></div>`;
    bindBack(app, root);
  });
  return screenObj;
}

// ============================================================ SETTINGS / HOW TO
function settings(app) {
  const root = app.uiRoot;
  const s = app.settings;
  root.innerHTML = `${topbar(app)}
  <div class="page settings"><div class="card">
    <label>Music volume <input type="range" min="0" max="1" step="0.05" value="${s.music}" data-k="music"></label>
    <label>Effects volume <input type="range" min="0" max="1" step="0.05" value="${s.sfx}" data-k="sfx"></label>
    <label>Announcer voice <input type="checkbox" ${s.announcer ? 'checked' : ''} data-k="announcer"></label>
    <label>Graphics quality <select data-k="quality"><option value="high" ${s.quality === 'high' ? 'selected' : ''}>High (shadows + bloom)</option><option value="low" ${s.quality === 'low' ? 'selected' : ''}>Performance (mobile)</option></select></label>
    <label>Touch controls <select data-k="touch"><option value="auto" ${s.touch === 'auto' ? 'selected' : ''}>Auto</option><option value="on" ${s.touch === 'on' ? 'selected' : ''}>Always on</option><option value="off" ${s.touch === 'off' ? 'selected' : ''}>Off</option></select></label>
  </div></div>`;
  bindBack(app, root);
  $$(root, '[data-k]').forEach((el) => el.onchange = el.oninput = () => {
    const k = el.dataset.k;
    s[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
    app.saveSettings();
    if (k === 'quality') app.r3d.setQuality(s.quality);
  });
}

function howto(app) {
  const root = app.uiRoot;
  const k = (arr) => arr.map((c) => `<kbd>${h(c.replace('Key', '').replace('Numpad', 'Num').replace('ShiftLeft', 'L-Shift').replace('ShiftRight', 'R-Shift'))}</kbd>`).join(' / ');
  const rows = [['Move left / right (away from your opponent = block)', 'LEFT', 'RIGHT'], ['Move into / out of the screen — circle around them (360°)', 'IN_', 'OUT'], ['Jump', 'UP'], ['Crouch (crouch + away = low block)', 'DOWN'], ['PUNCH — mash for a combo', 'PUNCH'], ['KICK — mash for a combo', 'KICK'], ['SPECIAL (+ → / ← for variants) · ULTIMATE when the meter is full', 'SP'], ['POWER — hold to charge + heal, tap when full', 'CHARGE'], ['DODGE (invincible backstep)', 'DODGE']];
  root.innerHTML = `${topbar(app)}
  <div class="page howto">
    <div class="card"><h2>CONTROLS</h2>
      <table><tr><th>Action</th><th>Player 1</th><th>Player 2 (local)</th></tr>
      ${rows.map(([l, a, b]) => `<tr><td>${l}</td><td>${k([...(KEYMAPS.p1[a] || []), ...(a !== b ? (KEYMAPS.p1[b] || []) : [])])}${{ LEFT: ' or arrows (1 player)', IN_: ' or ↑ ↓ (1 player)', DOWN: ' or Right Ctrl', PUNCH: ' or Z', KICK: ' or X', SP: ' or C', CHARGE: ' or V' }[a] || ''}</td><td>${k([...(KEYMAPS.p2[a] || []), ...(a !== b ? (KEYMAPS.p2[b] || []) : [])])}</td></tr>`).join('')}
      <tr><td>Throw</td><td><kbd>J</kbd>+<kbd>K</kbd></td><td><kbd>Num1</kbd>+<kbd>Num2</kbd></td></tr>
      <tr><td>Pause</td><td colspan="2"><kbd>Esc</kbd></td></tr></table>
      <p class="muted">Gamepad: stick moves in any direction · X punch · A kick · B special · Y power · LB jump · RB dodge · LT crouch · RT block/parry. Touch: on-screen stick + PUNCH, KICK, SPECIAL, POWER and DODGE buttons appear automatically on phones and tablets.</p>
    </div>
    <div class="card"><h2>FIGHTING BASICS</h2><ul class="tips">
      <li><b>High / mid / low:</b> highs whiff on crouching fighters, lows must be blocked crouching, mids and overheads (jump attacks, Heel Drop) must be blocked standing.</li>
      <li><b>Combos are automatic:</b> keep pressing PUNCH (or KICK) and your fighter strings the hits together. ↓ + PUNCH launches — follow up while they are in the air.</li>
      <li><b>Counter hits:</b> hitting an opponent during their attack startup deals 20% more damage and extra stun.</li>
      <li><b>Blocking:</b> just hold away from your opponent. Crouch while holding back to block low sweeps.</li>
      <li><b>Throws</b> (PUNCH + KICK) beat blocking. Press PUNCH or KICK the moment you're grabbed to escape.</li>
      <li><b>Specials</b> have cooldowns (shown under your health bar). Your <b>Sole Meter</b> fills as you deal and take damage — when it is full, SPECIAL fires your <b>Ultimate</b>.</li>
      <li><b>Stun:</b> taking heavy damage quickly makes you dizzy — mash buttons to recover faster.</li>
      <li><b>Rounds:</b> 2 minutes each, best of 3, never more than ${MAX_ROUNDS} rounds. Time out = most health wins the round. Ties are settled by match points.</li>
      <li><b>Power:</b> hold CHARGE to fill your power bar and regain a little health (up to 30% per round) — you can't block while charging. When it's full, tap CHARGE to unleash your fighter's own power: a shockwave plus a timed boost.</li>
      <li><b>Loot drops</b> fall at random times. Walk over one to grab its ability: Speed Laces, Golden Soles (+damage), Lace Shield, Fresh Insole (heal), Hype Drop (meter + power) or Shock Stomp.</li>
      <li><b>Brawls:</b> in rooms with 3+ players everyone fights at once. You lock on to the nearest rival; get knocked out and you watch the rest of the round. Last one standing takes it.</li>
      <li><b>Points:</b> damage, knockouts, round wins, parries, counters, loot and powers all score points — they feed the leaderboards.</li>
      <li><b>Bots get smarter, not just tougher:</b> higher tiers react faster, block, sidestep, punish, parry and learn your habits.</li>
    </ul></div>
  </div>`;
  bindBack(app, root);
}

export const screens = { splash, register, menu, career, select, arenaSelect, vs, brawlSetup, garage, match: matchScreen, results, collection, shop, profile, leaderboards, online, settings, howto };
