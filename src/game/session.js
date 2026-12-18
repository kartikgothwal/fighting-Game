// Runs one match: local simulation (career / local versus / training), online rollback
// (peer-to-peer rooms: net.rb predicts and re-simulates locally) or online snapshot playback
// (WebSocket game server).
import { createMatch, step, matchPlayers } from '../../shared/sim.js';
import { FIGHTERS } from '../../shared/fighters.js';
import { IN } from '../../shared/core.js';
import { ARENAS } from '../render/arena.js';
import { Hud } from '../ui/hud.js';
import { pollPlayer } from './input.js';
import { sfx, announce, playMusic, setIntensity } from './audio.js';

const DT = 1 / 60;

export class MatchSession {
  constructor(app, { mode, cfg, names, labels, net = null, slot = 0, arenaSkin = null, onEnd }) {
    this.app = app;
    this.mode = mode; // 'career' | 'local' | 'online' | 'training'
    this.cfg = cfg;
    this.names = names;
    this.net = net;
    this.slot = slot;
    this.onEnd = onEnd;
    this.paused = false;
    this.ended = false;
    this.acc = 0;
    this.inputLog = [];
    this.snaps = [];
    this.lastSent = -1;
    this.sendT = 0;
    const players = matchPlayers(cfg);
    const fighters = players.map((p, i) => ({ slot: i, id: p.fighter, skin: p.skin || 'og', outfit: p.outfit || 'base', boss: !!p.boss, effect: p.effect || null, victory: p.victory || null, custom: p.custom || null, fx: i ? -1 : 1, fz: 0 }));
    this.fighters = fighters;
    this.players = players;
    this.you = mode === 'online' ? slot : 0;
    app.r3d.setupMatch({ arena: cfg.arena, arenaSkin, fighters, you: this.you });
    this.hud = new Hud(app.hudRoot, { names, fighters, labels, you: this.you, r3d: app.r3d });
    playMusic(ARENAS[cfg.arena] ? ARENAS[cfg.arena].music : 0, 1);
    if (mode === 'online' && net.p2p && net.rb) {
      // rollback: the local simulation is the view, our own inputs show up immediately
      this.rb = net.rb;
      this.view = this.rb.core.s;
      this.rb.onEvents = (evs, s) => { this.view = s; this.handleEvents(evs); };
      if (this.rb.core.frame === 0) this.handleEvents(this.view.events); // intro
      if (app.pendingEnd) { const m = app.pendingEnd; app.pendingEnd = null; setTimeout(() => this.finishOnline(m), 0); }
    } else if (mode === 'online') {
      this.view = null;
      net.on('snap', (m) => {
        this.snaps.push({ at: performance.now(), s: m.s, ev: m.ev, fired: false });
        // a hidden tab doesn't render: don't let a backlog of stale frames (and their sounds) pile up
        if (this.snaps.length > 90) this.snaps.splice(0, this.snaps.length - 30);
      });
      // the match may have ended while the VS screen was showing
      if (app.pendingEnd) { const m = app.pendingEnd; app.pendingEnd = null; setTimeout(() => this.finishOnline(m), 0); }
    } else {
      this.sim = createMatch(cfg);
      this.handleEvents(this.sim.events);
    }
  }

  handleEvents(evs) {
    if (!evs || !evs.length) return;
    const s = this.sim || this.view;
    this.app.r3d.events(evs, s);
    if (s) this.hud.events(evs, s);
    for (const e of evs) {
      switch (e.t) {
        case 'intro': announce(this.players.length > 2 ? `${this.players.length} fighter brawl` : `${FIGHTERS[this.players[0].fighter].name.toLowerCase()} versus ${FIGHTERS[this.players[1].fighter].name.toLowerCase()}`); break;
        case 'round': sfx('bell'); announce(e.final ? 'Final round' : `Round ${e.n}`); setIntensity(e.final ? 1.2 : 1); break;
        case 'fight': announce('Fight!', { pitch: 0.5, rate: 1.1 }); break;
        case 'hit': sfx(e.heavy || e.final ? 'hitHeavy' : 'hit'); break;
        case 'block': sfx('block'); break;
        case 'parry': sfx('parry'); break;
        case 'counter': sfx('counter'); break;
        case 'special': sfx('special'); break;
        case 'proj': sfx('proj'); break;
        case 'ult': sfx('ult'); break;
        case 'move': sfx(e.kind === 'normal' ? 'whoosh' : 'whooshHeavy'); break;
        case 'land': if (e.heavy) sfx('land'); break;
        case 'step': case 'dodge': sfx('step'); break;
        case 'jump': sfx('jump'); break;
        case 'grab': sfx('grab'); break;
        case 'tech': sfx('block'); break;
        case 'cooldown': sfx('deny'); break;
        case 'ko': sfx('ko'); announce(e.winner < 0 ? 'Double K.O.' : 'K.O.!', { pitch: 0.4, rate: 0.8 }); break;
        case 'timeup': sfx('ko'); announce('Time!'); break;
        case 'roundWin': if (e.perfect) announce('Perfect!'); break;
        case 'match': { const w = (this.sim || this.view).f[e.winner]; announce(`${(this.players.length > 2 ? this.names[e.winner] || w.name : w.name).toLowerCase()} wins`); break; }
        case 'power': sfx('ult'); break;
        case 'burst': sfx('hitHeavy'); break;
        case 'powerReady': sfx('counter'); break;
        case 'loot': sfx('coin'); break;
        case 'lootDrop': sfx('pin'); break;
        case 'elim': sfx('ko'); break;
        case 'phase2': announce('The emperor awakens'); break;
      }
    }
  }

  // Called each animation frame.
  tick(dt) {
    if (this.ended) return;
    if (this.mode === 'online') return this.tickOnline(dt);
    if (this.paused) { this.app.r3d.frame(0, this.sim); return; }
    const s = this.sim;
    // KO slow motion (visual pacing only — the simulation is unaffected)
    const slow = s.phase === 'ko' && s.pf < 50 ? 0.3 : 1;
    this.acc += Math.min(dt, 0.1) * slow;
    let n = 0;
    while (this.acc >= DT && n < 4) {
      this.acc -= DT; n++;
      const p1 = pollPlayer('p1', { solo: this.mode !== 'local' });
      let p2 = 0;
      if (this.mode === 'local') p2 = pollPlayer('p2').bits;
      const inputs = s.f.map(() => 0);
      inputs[0] = p1.bits;
      if (this.mode === 'local') inputs[1] = p2;
      if (this.mode === 'training') inputs[1] = this.trainingDummy();
      step(s, inputs);
      if (this.mode === 'career') this.inputLog.push(inputs[0]);
      this.handleEvents(s.events);
      if (s.over) { this.finish(); return; }
    }
    this.app.r3d.frame(dt, s);
    this.hud.update(dt, s);
  }

  trainingDummy() {
    const s = this.sim;
    const d = this.app.settings.dummy || 'stand';
    s.f[1].hp = s.f[1].hp < s.f[1].maxHp * 0.25 && s.f[1].st === 'idle' ? s.f[1].maxHp : s.f[1].hp;
    s.f[0].meter = this.app.settings.infiniteMeter ? 100 : s.f[0].meter;
    if (s.phase === 'fight') s.timer = 60 * 60;
    if (d === 'block') return s.f[1].side < 0 ? IN.LEFT : IN.RIGHT;
    if (d === 'crouch') return IN.DOWN | (s.f[1].side < 0 ? IN.LEFT : IN.RIGHT);
    if (d === 'jump') return s.frame % 60 < 2 ? IN.UP : 0;
    return 0;
  }

  tickRollback(dt) {
    const rb = this.rb;
    const p = pollPlayer('p1', { solo: true });
    if (this.slot >= 0) rb.setLocal(p.bits, p.pressed);
    rb.update();
    const s = rb.core.s;
    this.view = s;
    this.app.r3d.frame(dt, s);
    this.hud.update(dt, s);
  }

  tickOnline(dt) {
    if (this.rb) return this.tickRollback(dt);
    // send local input every frame it changes (plus a heartbeat); spectators only watch
    const p = pollPlayer('p1', { solo: true });
    this.sendT += dt;
    if (this.slot >= 0 && (p.bits !== this.lastSent || p.pressed || this.sendT > 0.1)) {
      this.net.send({ t: 'in', b: p.bits, p: p.pressed });
      this.lastSent = p.bits; this.sendT = 0;
    }
    // interpolate between snapshots ~50ms behind the newest
    const now = performance.now() - 50;
    while (this.snaps.length >= 2 && this.snaps[1].at <= now) {
      const old = this.snaps.shift();
      if (!old.fired) { this.view = old.s; this.handleEvents(old.ev); old.fired = true; }
    }
    const a = this.snaps[0];
    if (!a) { if (this.view) this.app.r3d.frame(dt, this.view); return; }
    if (!a.fired) { this.view = a.s; this.handleEvents(a.ev); a.fired = true; }
    let v = a.s;
    const b = this.snaps[1];
    if (b) {
      const k = Math.max(0, Math.min(1, (now - a.at) / Math.max(1, b.at - a.at)));
      v = { ...b.s, f: b.s.f.map((fb, i) => { const fa = a.s.f[i]; return { ...fb, x: fa.x + (fb.x - fa.x) * k, z: fa.z + (fb.z - fa.z) * k, y: fa.y + (fb.y - fa.y) * k }; }), camN: { x: a.s.camN.x + (b.s.camN.x - a.s.camN.x) * k, z: a.s.camN.z + (b.s.camN.z - a.s.camN.z) * k } };
    }
    this.view = v;
    this.app.r3d.frame(dt, v);
    this.hud.update(dt, v);
  }

  togglePause() {
    if (this.mode === 'online') return false;
    this.paused = !this.paused;
    return this.paused;
  }

  finish() {
    if (this.ended) return;
    this.ended = true;
    const s = this.sim;
    this.onEnd({ winner: s.winner, stats: s.stats, frames: s.frame, inputs: this.inputLog, sim: s });
  }

  // online: server says the match is over
  finishOnline(msg) {
    if (this.ended) return;
    this.ended = true;
    this.net.off('snap');
    if (this.rb) this.rb.onEvents = null;
    this.onEnd(msg);
  }

  dispose() {
    this.ended = true;
    if (this.net) this.net.off('snap');
    if (this.rb) this.rb.onEvents = null;
    this.app.hudRoot.innerHTML = '';
  }
}
