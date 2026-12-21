// In-match HUD: health, power and Sole Meter bars, round pips, the 2-minute timer, points,
// active abilities, special cooldowns, combos and announcements.
// 1v1 uses the classic two-sided layout; brawls (3+ fighters) show your panel plus a live scoreboard,
// a knock-out feed and name tags above every fighter.
import { FIGHTERS, movesFor } from '../../shared/fighters.js';
import { FPS, ROUNDS_TO_WIN } from '../../shared/core.js';
import { POWERS, LOOT } from '../../shared/powers.js';
import { skinColors } from '../render/models.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (frames) => { const s = Math.max(0, Math.ceil(frames / FPS)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtPts = (n) => Math.round(n).toLocaleString('en-US');

export class Hud {
  constructor(root, { names, fighters, labels = [], you = 0, r3d = null }) {
    this.root = root;
    this.r3d = r3d;
    this.n = fighters.length;
    this.brawl = this.n > 2;
    this.you = you;
    this.focus = you >= 0 ? you : 0; // fighter shown in the big panel
    this.names = names;
    this.fighters = fighters;
    this.trail = fighters.map(() => 1);
    this.lastHp = fighters.map(() => null);
    this.combo = fighters.map(() => ({ n: 0, dmg: 0, t: 0 }));
    const side = (i, k) => {
      const f = fighters[i];
      const def = FIGHTERS[f.id];
      const c = skinColors(f.id, f.skin);
      const sp = ['s1', 's2', 's3'].map((key) => {
        const m = movesFor(f.id)[key];
        return `<div class="cd" data-cd="${key}" title="${esc(m.name)} (${esc(m.input.replace('SP', 'SPECIAL'))})"><span class="cd-key">${esc(m.input.replace('SP', 'S').replace('+', ''))}</span><span class="cd-fill"></span><span class="cd-name">${esc(m.name)}</span></div>`;
      }).join('');
      const pw = POWERS[f.id];
      return `
      <div class="hud-side hud-${k}" style="--accent:${c.glow};--pw:${pw.color}">
        <div class="hud-top">
          <div class="hud-badge" style="background:${c.upper};border-color:${c.glow}">${esc(def.name.split(' ').map((w) => w[0]).join(''))}</div>
          <div class="hud-namewrap">
            <div class="hud-name">${esc(def.name)}${f.boss ? ' <em>BOSS</em>' : ''}</div>
            <div class="hud-player">${esc(labels[i] || `P${i + 1}`)} · ${esc(names[i] || '')}</div>
          </div>
          <div class="hud-pips">${Array.from({ length: ROUNDS_TO_WIN }, () => '<i></i>').join('')}</div>
        </div>
        <div class="hp"><div class="hp-trail"></div><div class="hp-fill"></div><div class="hp-num"></div></div>
        <div class="bars2">
          <div class="meter"><div class="meter-fill"></div><span>SOLE METER</span></div>
          <div class="power" title="${esc(pw.name)}: ${esc(pw.desc)}"><div class="power-fill"></div><span>POWER · ${esc(pw.name)}</span></div>
        </div>
        <div class="hud-row"><div class="cds">${sp}</div><div class="buffs"></div><div class="pts"><b>0</b> PTS</div></div>
        <div class="combo"><b></b><span></span></div>
      </div>`;
    };
    const board = this.brawl ? `<div class="board">${fighters.map((f, i) => {
      const c = skinColors(f.id, f.skin);
      return `<div class="brow ${i === you ? 'you' : ''}" data-row="${i}" style="--c:${c.glow}"><i class="dot"></i><span class="bn">${esc(names[i] || FIGHTERS[f.id].name)}</span><span class="bw"></span><span class="bhp"><u></u></span><span class="bp">0</span></div>`;
    }).join('')}<div class="feed"></div></div>` : '';
    const tags = this.brawl ? `<div class="tags">${fighters.map((f, i) => {
      const c = skinColors(f.id, f.skin);
      return `<div class="tag ${i === you ? 'you' : ''}" data-tag="${i}" style="--c:${c.glow}"><b>${esc(i === you ? 'YOU' : names[i] || FIGHTERS[f.id].name)}</b><span><u></u></span></div>`;
    }).join('')}</div>` : '';
    root.innerHTML = `
      ${tags}
      <div class="hud ${this.brawl ? 'brawl' : ''}">
        ${side(this.brawl ? this.focus : 0, 0)}
        <div class="hud-timer"><div class="t">2:00</div><div class="r">ROUND 1 / 3</div>${this.brawl ? `<div class="left"></div>` : ''}</div>
        ${this.brawl ? board : side(1, 1)}
      </div>
      <div class="announce"><div class="big"></div><div class="small"></div></div>
      <div class="cutin"><div class="cutin-inner"><div class="cutin-name"></div><div class="cutin-move"></div></div></div>
      <div class="popups"></div>
      <div class="flash"></div>
      ${you >= 0 ? `<div class="ctrl-hint"><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>move 360°</span><span><kbd>Space</kbd>jump</span><span><kbd>Q</kbd>crouch</span><span>move away = <b>block</b></span><span><kbd>J</kbd>punch</span><span><kbd>K</kbd>kick</span><span><kbd>L</kbd>special</span><span><kbd>I</kbd>power</span><span><kbd>Shift</kbd>dodge</span><span class="muted">arrows + Z X C V also work</span></div>` : ''}`;
    this.sideSlots = this.brawl ? [this.focus] : [0, 1];
    this.el = {
      sides: this.sideSlots.map((_, k) => root.querySelector('.hud-' + k)),
      timer: root.querySelector('.hud-timer .t'),
      round: root.querySelector('.hud-timer .r'),
      left: root.querySelector('.hud-timer .left'),
      big: root.querySelector('.announce .big'),
      small: root.querySelector('.announce .small'),
      cutin: root.querySelector('.cutin'),
      popups: root.querySelector('.popups'),
      flash: root.querySelector('.flash'),
      feed: root.querySelector('.feed'),
      rows: [...root.querySelectorAll('[data-row]')].map((r) => ({ el: r, hp: r.querySelector('.bhp u'), pts: r.querySelector('.bp'), wins: r.querySelector('.bw') })),
      tags: [...root.querySelectorAll('[data-tag]')].map((t) => ({ el: t, hp: t.querySelector('u') })),
    };
    this.parts = this.el.sides.map((s) => ({
      fill: s.querySelector('.hp-fill'), trail: s.querySelector('.hp-trail'), num: s.querySelector('.hp-num'),
      meter: s.querySelector('.meter-fill'), meterBox: s.querySelector('.meter'), pips: [...s.querySelectorAll('.hud-pips i')],
      power: s.querySelector('.power-fill'), powerBox: s.querySelector('.power'), buffs: s.querySelector('.buffs'), pts: s.querySelector('.pts b'),
      cds: Object.fromEntries([...s.querySelectorAll('[data-cd]')].map((e) => [e.dataset.cd, e])),
      combo: s.querySelector('.combo'), comboN: s.querySelector('.combo b'), comboT: s.querySelector('.combo span'),
    }));
    this.annT = 0;
    this.hintEl = root.querySelector('.ctrl-hint');
    this.hintT = 0;
    this.buffKey = this.sideSlots.map(() => '');
  }

  // which on-screen side (0 left / 1 right) shows fighter `who`, or -1 if it has no panel
  sideOf(who) { return this.sideSlots.indexOf(who); }

  announce(big, small = '', dur = 1.3, cls = '') {
    this.el.big.textContent = big;
    this.el.small.textContent = small;
    const a = this.root.querySelector('.announce');
    a.className = 'announce show ' + cls;
    void a.offsetWidth;
    this.annT = dur;
  }
  popup(text, who, cls = '') {
    const side = this.sideOf(who);
    if (side < 0) return; // brawl: only your own popups get the big treatment
    const d = document.createElement('div');
    d.className = `popup p${side} ${cls}`;
    d.textContent = text;
    this.el.popups.appendChild(d);
    setTimeout(() => d.remove(), 1200);
  }
  feed(html) {
    if (!this.el.feed) return;
    const d = document.createElement('div');
    d.innerHTML = html;
    this.el.feed.prepend(d);
    while (this.el.feed.children.length > 4) this.el.feed.lastChild.remove();
    setTimeout(() => d.classList.add('old'), 4000);
  }
  cutin(name, move, color) {
    const c = this.el.cutin;
    c.querySelector('.cutin-name').textContent = name;
    c.querySelector('.cutin-move').textContent = move;
    c.style.setProperty('--c', color);
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
  }
  flash(color = '#fff') {
    const f = this.el.flash;
    f.style.background = color;
    f.classList.remove('show'); void f.offsetWidth; f.classList.add('show');
  }
  label(s, i) { return this.brawl ? (this.names[i] || s.f[i].name) : s.f[i].name; }

  events(evs, s) {
    for (const e of evs) {
      switch (e.t) {
        case 'round': this.announce(e.final ? 'FINAL ROUND' : `ROUND ${e.n}`, this.brawl ? `${s.f.length}-FIGHTER BRAWL · LAST ONE STANDING` : '', 1.1); break;
        case 'fight': this.announce('FIGHT!', '', 0.8, 'fight'); break;
        case 'ko': this.announce(e.winner < 0 ? 'DOUBLE K.O.' : 'K.O.', '', 1.8, 'ko'); this.flash('#fff'); break;
        case 'timeup': this.announce('TIME!', '', 1.5, 'ko'); break;
        case 'roundWin': {
          const f = s.f[e.who];
          const perfect = f.hp >= f.maxHp;
          this.announce(perfect ? 'PERFECT' : this.label(s, e.who).toUpperCase(), perfect ? `${this.label(s, e.who)} WINS THE ROUND` : 'WINS THE ROUND', 1.6, perfect ? 'perfect' : '');
          break;
        }
        case 'match': this.announce(this.label(s, e.winner).toUpperCase(), 'WINS THE MATCH', 3, 'match'); break;
        case 'counter': this.popup('COUNTER!', e.who, 'gold'); break;
        case 'parry': this.popup('PARRY!', e.who, 'white'); break;
        case 'tech': this.popup('THROW ESCAPE', e.who); break;
        case 'armor': this.popup('ARMOR', e.who, 'gold'); break;
        case 'dizzy': this.popup('DIZZY!', this.brawl ? e.who : 1 - e.who, 'gold'); break;
        case 'wall': this.popup('WALL SPLAT!', this.brawl ? e.who : 1 - e.who, 'gold'); break;
        case 'grab': this.popup(e.name.toUpperCase(), e.who); break;
        case 'special': this.popup(e.name.toUpperCase(), e.who, 'special'); break;
        case 'cooldown': this.popup('ON COOLDOWN', e.who, 'dim'); break;
        case 'powerReady': this.popup('POWER READY — TAP POWER', e.who, 'power'); break;
        case 'power': {
          if (!this.brawl || e.who === this.focus) { this.cutin(this.label(s, e.who), e.name, e.color); this.flash(e.color); }
          else this.feed(`<b style="color:${e.color}">${esc(this.label(s, e.who))}</b> unleashed ${esc(e.name)}`);
          break;
        }
        case 'loot': {
          const L = LOOT[e.k];
          this.popup(`${L.name}!`, e.who, 'loot');
          if (this.brawl && e.who !== this.focus) this.feed(`<b>${esc(this.label(s, e.who))}</b> grabbed <b style="color:${L.color}">${esc(L.name)}</b>`);
          break;
        }
        case 'lootDrop': if (!this.annT || this.annT <= 0) this.announce('LOOT DROP!', LOOT[e.k].name + ' — walk over it to grab it', 1.4, 'loot'); break;
        case 'shieldBreak': this.popup('SHIELD BROKEN', e.who, 'dim'); break;
        case 'elim': {
          const by = e.by >= 0 ? this.label(s, e.by) : null;
          this.feed(by ? `<b>${esc(by)}</b> ✕ <s>${esc(this.label(s, e.who))}</s>` : `<s>${esc(this.label(s, e.who))}</s> is out`);
          if (e.who === this.you) this.announce('ELIMINATED', e.left > 1 ? `${e.left} fighters left — watch the rest of the round` : '', 2, 'ko');
          else if (e.by === this.you && this.you >= 0) this.popup('KNOCKOUT! +300', this.you, 'gold');
          break;
        }
        case 'ult': {
          const f = s.f[e.who];
          if (this.brawl && e.who !== this.focus) { this.feed(`<b>${esc(this.label(s, e.who))}</b> ULTIMATE: ${esc(e.name)}`); break; }
          this.cutin(this.label(s, e.who), e.name, skinColors(f.id, f.skin).glow);
          this.flash(skinColors(f.id, f.skin).glow);
          break;
        }
        case 'hit': {
          if (e.counter && !e.cine) this.popup('COUNTER HIT', e.who, 'gold');
          const c = this.combo[e.who];
          if (!c) break;
          c.n = e.combo; c.dmg = (e.combo <= 1 ? 0 : c.dmg) + e.dmg; c.t = 1.6;
          break;
        }
      }
    }
  }

  update(dt, s) {
    // controls hint: visible through the intro and the first 15 seconds of fighting
    if (this.hintEl) { if (s.phase === 'fight') this.hintT += dt; this.hintEl.classList.toggle('fade', this.hintT > 15); }
    if (this.annT > 0) { this.annT -= dt; if (this.annT <= 0) this.root.querySelector('.announce').classList.remove('show'); }
    this.el.timer.textContent = fmtTime(s.timer);
    this.el.timer.classList.toggle('low', s.timer < 10 * FPS);
    this.el.round.textContent = `ROUND ${s.round} / 3`;
    if (this.el.left) { const n = s.f.filter((f) => !f.out).length; this.el.left.textContent = `${n} / ${s.f.length} STANDING`; }
    this.sideSlots.forEach((i, k) => {
      const f = s.f[i], p = this.parts[k];
      if (!f) return;
      const r = Math.max(0, f.hp / f.maxHp);
      if (this.trail[i] < r) this.trail[i] = r;
      this.trail[i] += (r - this.trail[i]) * Math.min(1, dt * 2.2);
      this.lastHp[i] = f.hp;
      p.fill.style.transform = `scaleX(${r})`;
      p.trail.style.transform = `scaleX(${this.trail[i]})`;
      p.fill.classList.toggle('low', r < 0.25);
      p.num.textContent = `${Math.ceil(f.hp)} / ${f.maxHp}`;
      p.meter.style.transform = `scaleX(${f.meter / 100})`;
      p.meterBox.classList.toggle('full', f.meter >= 100);
      const pw = f.power || 0;
      p.power.style.transform = `scaleX(${pw / 100})`;
      p.powerBox.classList.toggle('full', pw >= 100);
      p.powerBox.classList.toggle('charging', f.st === 'charge');
      p.pts.textContent = fmtPts(f.pts || 0);
      p.pips.forEach((e, n) => e.classList.toggle('on', s.wins[i] > n));
      for (const key of ['s1', 's2', 's3']) {
        const m = movesFor(f.id)[key];
        const left = f.cd[key] || 0;
        const el = p.cds[key];
        el.style.setProperty('--p', left > 0 ? 1 - left / m.cooldown : 1);
        el.classList.toggle('ready', left <= 0);
      }
      // active abilities
      const buffs = [];
      if (f.pw && f.pw.t > 0) buffs.push([POWERS[f.id].name, POWERS[f.id].color, f.pw.t]);
      if (f.lb && f.lb.t > 0) buffs.push([LOOT[f.lb.k].name + (f.lb.k === 'shield' ? ` ${Math.ceil(f.shield)}` : ''), LOOT[f.lb.k].color, f.lb.t]);
      const key = buffs.map((b) => b[0] + Math.ceil(b[2] / 60)).join('|');
      if (key !== this.buffKey[k]) {
        this.buffKey[k] = key;
        p.buffs.innerHTML = buffs.map(([n, c, t]) => `<span style="--c:${c}">${esc(n)} <i>${Math.ceil(t / 60)}s</i></span>`).join('');
      }
      const c = this.combo[i];
      if (c.t > 0) c.t -= dt;
      const show = c.t > 0 && c.n >= 2;
      p.combo.classList.toggle('show', show);
      if (show) { p.comboN.textContent = `${c.n} HITS`; p.comboT.textContent = `${Math.round(c.dmg)} DMG`; }
    });
    if (this.brawl) {
      // scoreboard sorted by round wins then points
      const order = s.f.map((f, i) => i).sort((a, b) => s.wins[b] - s.wins[a] || (s.f[b].pts || 0) - (s.f[a].pts || 0) || a - b);
      order.forEach((i, rank) => {
        const r = this.el.rows[i], f = s.f[i];
        r.el.style.order = rank;
        r.el.classList.toggle('out', !!f.out);
        r.hp.style.transform = `scaleX(${Math.max(0, f.hp / f.maxHp)})`;
        r.pts.textContent = fmtPts(f.pts || 0);
        r.wins.textContent = '●'.repeat(s.wins[i]);
      });
      // floating name tags above heads
      if (this.r3d) s.f.forEach((f, i) => {
        const t = this.el.tags[i];
        const hp = this.r3d.headPos(i);
        const p = hp && this.r3d.project(hp.x, hp.y + 0.38, hp.z);
        const vis = !!p && !f.out && s.phase !== 'intro';
        t.el.style.display = vis ? '' : 'none';
        if (vis) {
          t.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
          t.hp.style.transform = `scaleX(${Math.max(0, f.hp / f.maxHp)})`;
        }
      });
    }
  }
}
