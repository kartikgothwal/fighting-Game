// In-match HUD: health bars, round pips, timer, Sole Meter, special cooldowns, combos, announcements.
import { FIGHTERS, movesFor } from '../../shared/fighters.js';
import { FPS, ROUNDS_TO_WIN } from '../../shared/core.js';
import { skinColors } from '../render/models.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Hud {
  constructor(root, { names, fighters, labels = ['P1', 'P2'] }) {
    this.root = root;
    this.trail = [1, 1];
    this.lastHp = [null, null];
    this.combo = [{ n: 0, dmg: 0, t: 0 }, { n: 0, dmg: 0, t: 0 }];
    const side = (i) => {
      const f = fighters[i];
      const def = FIGHTERS[f.id];
      const c = skinColors(f.id, f.skin);
      const sp = ['s1', 's2', 's3'].map((k) => {
        const m = movesFor(f.id)[k];
        return `<div class="cd" data-cd="${k}" title="${esc(m.name)} (${esc(m.input.replace('SP', 'SPECIAL'))})"><span class="cd-key">${esc(m.input.replace('SP', 'S').replace('+', ''))}</span><span class="cd-fill"></span><span class="cd-name">${esc(m.name)}</span></div>`;
      }).join('');
      return `
      <div class="hud-side hud-${i}" style="--accent:${c.glow}">
        <div class="hud-top">
          <div class="hud-badge" style="background:${c.upper};border-color:${c.glow}">${esc(def.name.split(' ').map((w) => w[0]).join(''))}</div>
          <div class="hud-namewrap">
            <div class="hud-name">${esc(def.name)}${f.boss ? ' <em>BOSS</em>' : ''}</div>
            <div class="hud-player">${esc(labels[i])} · ${esc(names[i])}</div>
          </div>
          <div class="hud-pips">${Array.from({ length: ROUNDS_TO_WIN }, () => '<i></i>').join('')}</div>
        </div>
        <div class="hp"><div class="hp-trail"></div><div class="hp-fill"></div><div class="hp-num"></div></div>
        <div class="meter"><div class="meter-fill"></div><span>SOLE METER</span></div>
        <div class="cds">${sp}</div>
        <div class="combo"><b></b><span></span></div>
      </div>`;
    };
    root.innerHTML = `
      <div class="hud">
        ${side(0)}
        <div class="hud-timer"><div class="t">60</div><div class="r">ROUND 1</div></div>
        ${side(1)}
      </div>
      <div class="announce"><div class="big"></div><div class="small"></div></div>
      <div class="cutin"><div class="cutin-inner"><div class="cutin-name"></div><div class="cutin-move"></div></div></div>
      <div class="popups"></div>
      <div class="flash"></div>`;
    this.el = {
      sides: [0, 1].map((i) => root.querySelector('.hud-' + i)),
      timer: root.querySelector('.hud-timer .t'),
      round: root.querySelector('.hud-timer .r'),
      big: root.querySelector('.announce .big'),
      small: root.querySelector('.announce .small'),
      cutin: root.querySelector('.cutin'),
      popups: root.querySelector('.popups'),
      flash: root.querySelector('.flash'),
    };
    this.parts = this.el.sides.map((s) => ({
      fill: s.querySelector('.hp-fill'), trail: s.querySelector('.hp-trail'), num: s.querySelector('.hp-num'),
      meter: s.querySelector('.meter-fill'), meterBox: s.querySelector('.meter'), pips: [...s.querySelectorAll('.hud-pips i')],
      cds: Object.fromEntries([...s.querySelectorAll('[data-cd]')].map((e) => [e.dataset.cd, e])),
      combo: s.querySelector('.combo'), comboN: s.querySelector('.combo b'), comboT: s.querySelector('.combo span'),
    }));
    this.annT = 0;
  }

  announce(big, small = '', dur = 1.3, cls = '') {
    this.el.big.textContent = big;
    this.el.small.textContent = small;
    const a = this.root.querySelector('.announce');
    a.className = 'announce show ' + cls;
    void a.offsetWidth;
    this.annT = dur;
  }
  popup(text, side, cls = '') {
    const d = document.createElement('div');
    d.className = `popup p${side} ${cls}`;
    d.textContent = text;
    this.el.popups.appendChild(d);
    setTimeout(() => d.remove(), 1200);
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

  events(evs, s) {
    for (const e of evs) {
      switch (e.t) {
        case 'round': this.announce(e.final ? 'FINAL ROUND' : `ROUND ${e.n}`, '', 1.1); break;
        case 'fight': this.announce('FIGHT!', '', 0.8, 'fight'); break;
        case 'ko': this.announce(e.winner < 0 ? 'DOUBLE K.O.' : 'K.O.', '', 1.8, 'ko'); this.flash('#fff'); break;
        case 'timeup': this.announce('TIME!', '', 1.5, 'ko'); break;
        case 'roundWin': {
          const f = s.f[e.who];
          const perfect = f.hp >= f.maxHp;
          this.announce(perfect ? 'PERFECT' : `${f.name}`, perfect ? `${f.name} WINS THE ROUND` : 'WINS THE ROUND', 1.6, perfect ? 'perfect' : '');
          break;
        }
        case 'match': this.announce(`${s.f[e.winner].name}`, 'WINS THE MATCH', 3, 'match'); break;
        case 'counter': this.popup('COUNTER!', e.who, 'gold'); break;
        case 'parry': this.popup('PARRY!', e.who, 'white'); break;
        case 'tech': this.popup('THROW ESCAPE', e.who); break;
        case 'armor': this.popup('ARMOR', e.who, 'gold'); break;
        case 'dizzy': this.popup('DIZZY!', 1 - e.who, 'gold'); break;
        case 'wall': this.popup('WALL SPLAT!', 1 - e.who, 'gold'); break;
        case 'grab': this.popup(e.name.toUpperCase(), e.who); break;
        case 'special': this.popup(e.name.toUpperCase(), e.who, 'special'); break;
        case 'cooldown': this.popup('ON COOLDOWN', e.who, 'dim'); break;
        case 'phase2': this.announce('EMPEROR AWAKENS', 'Boss phase 2 — faster specials, tougher armor', 2, 'boss'); this.flash('#ff4d2e'); break;
        case 'ult': {
          const f = s.f[e.who];
          this.cutin(f.name, e.name, skinColors(f.id, f.skin).glow);
          this.flash(skinColors(f.id, f.skin).glow);
          break;
        }
        case 'hit': {
          if (e.counter && !e.cine) this.popup('COUNTER HIT', e.who, 'gold');
          const c = this.combo[e.who];
          c.n = e.combo; c.dmg = (e.combo <= 1 ? 0 : c.dmg) + e.dmg; c.t = 1.6;
          break;
        }
      }
    }
  }

  update(dt, s) {
    if (this.annT > 0) { this.annT -= dt; if (this.annT <= 0) this.root.querySelector('.announce').classList.remove('show'); }
    this.el.timer.textContent = Math.ceil(s.timer / FPS);
    this.el.timer.classList.toggle('low', s.timer < 10 * FPS);
    this.el.round.textContent = `ROUND ${s.round}`;
    for (let i = 0; i < 2; i++) {
      const f = s.f[i], p = this.parts[i];
      const r = Math.max(0, f.hp / f.maxHp);
      if (this.trail[i] < r) this.trail[i] = r;
      if (this.lastHp[i] !== null && f.hp < this.lastHp[i]) this.trailDelay = 0.5;
      this.trail[i] += (r - this.trail[i]) * Math.min(1, dt * 2.2);
      this.lastHp[i] = f.hp;
      p.fill.style.transform = `scaleX(${r})`;
      p.trail.style.transform = `scaleX(${this.trail[i]})`;
      p.fill.classList.toggle('low', r < 0.25);
      p.num.textContent = `${Math.ceil(f.hp)} / ${f.maxHp}`;
      p.meter.style.transform = `scaleX(${f.meter / 100})`;
      p.meterBox.classList.toggle('full', f.meter >= 100);
      p.pips.forEach((e, k) => e.classList.toggle('on', s.wins[i] > k));
      for (const k of ['s1', 's2', 's3']) {
        const m = movesFor(f.id)[k];
        const left = f.cd[k] || 0;
        const el = p.cds[k];
        el.style.setProperty('--p', left > 0 ? 1 - left / m.cooldown : 1);
        el.classList.toggle('ready', left <= 0);
      }
      const c = this.combo[i];
      if (c.t > 0) c.t -= dt;
      const show = c.t > 0 && c.n >= 2;
      p.combo.classList.toggle('show', show);
      if (show) { p.comboN.textContent = `${c.n} HITS`; p.comboT.textContent = `${Math.round(c.dmg)} DMG`; }
    }
  }
}
