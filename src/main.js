import './styles.css';
import { Renderer3D } from './render/scene.js';
import { initInput, buildTouchControls, resetTouch } from './game/input.js';
import { initAudio, unlockAudio, setVolumes } from './game/audio.js';
import { connectBackend, serverReachable } from './game/backend.js';
import { preloadKayKit } from './render/kaykit.js';
import { preloadRigged } from './render/rigged.js';
import { unlockAll } from '../shared/progression.js';
import { findLogo } from './brand.js';
import { screens } from './ui/screens.js';

const SETTINGS_KEY = 'sf_settings_v1';

class App {
  constructor() {
    this.uiRoot = document.getElementById('ui');
    this.hudRoot = document.getElementById('hud');
    this.touchRoot = document.getElementById('touch');
    this.toastRoot = document.getElementById('toasts');
    let s = {};
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { /* ignore */ }
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.settings = { music: 0.5, sfx: 0.8, announcer: true, quality: coarse ? 'low' : 'high', touch: coarse ? 'on' : 'auto', dummy: 'stand', infiniteMeter: false, ...s };
    this.r3d = new Renderer3D(document.getElementById('gl'), this.settings.quality);
    this.session = null;
    this.screen = null;
    this.last = performance.now();
    initInput();
    buildTouchControls(this.touchRoot);
    this.updateTouch(false);
    const firstGesture = () => { initAudio(this.settings); unlockAudio(); };
    window.addEventListener('pointerdown', firstGesture);
    window.addEventListener('keydown', firstGesture);
    window.addEventListener('keydown', (e) => this.navKeys(e));
    requestAnimationFrame((t) => this.loop(t));
  }
  saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    setVolumes(this.settings);
  }
  // everything is unlocked for everyone: whatever a saved profile or an older server says, the game
  // always sees every fighter, sneaker, outfit, effect and arena skin as owned
  get profile() { const p = this.backend && this.backend.profile; return p ? unlockAll(p) : p; }
  updateTouch(inMatch) {
    const on = this.settings.touch === 'on' || (this.settings.touch === 'auto' && matchMedia('(pointer: coarse)').matches);
    this.touchRoot.classList.toggle('show', !!(inMatch && on));
    if (!inMatch) resetTouch();
  }
  loop(t) {
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    this.watchPerformance(t - this.lastRaw, dt);
    this.lastRaw = t;
    try {
      if (this.session) this.session.tick(dt);
      else this.r3d.frame(dt, null);
      if (this.screen && this.screen.tick) this.screen.tick(dt);
    } catch (e) { console.error(e); }
    requestAnimationFrame((tt) => this.loop(tt));
  }
  // Adaptive quality: during matches, if frames average slower than ~45 fps for 2 seconds, step the
  // renderer down a level (bloom -> resolution -> shadows) until it runs smoothly.
  watchPerformance(rawMs, dt) {
    if (!this.session || document.hidden || !(rawMs > 0) || rawMs > 250) { this.perf = null; return; }
    const p = this.perf || (this.perf = { sum: 0, n: 0, t: 0 });
    p.sum += rawMs; p.n++; p.t += dt;
    if (p.t < 2) return;
    const avg = p.sum / p.n;
    this.perf = null;
    if (avg > 22 && this.r3d.level < 4) {
      this.r3d.applyLevel(this.r3d.level + 1);
      console.info(`[perf] ${avg.toFixed(1)} ms/frame — quality level ${this.r3d.level}`);
    }
  }
  go(name, params = {}) {
    if (this.screen && this.screen.leave) this.screen.leave();
    this.uiRoot.innerHTML = '';
    this.uiRoot.className = 'ui screen-' + name;
    this.screen = screens[name](this, params) || {};
    const first = this.uiRoot.querySelector('[autofocus], [data-nav]');
    if (first && !matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
  }
  toast(msg, cls = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + cls;
    d.innerHTML = msg;
    this.toastRoot.appendChild(d);
    setTimeout(() => d.classList.add('out'), 2800);
    setTimeout(() => d.remove(), 3400);
  }
  navKeys(e) {
    if (this.session && !this.session.paused) return;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const items = [...this.uiRoot.querySelectorAll('[data-nav]')].filter((el) => el.offsetParent !== null && !el.disabled);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const dir = e.code === 'ArrowUp' || e.code === 'ArrowLeft' ? -1 : 1;
    const next = items[(i + dir + items.length) % items.length];
    next.focus();
    e.preventDefault();
  }
}

(async () => {
  const app = new App();
  window.__app = app;
  app.go('splash');
  const [backend] = await Promise.all([connectBackend(), findLogo(), preloadKayKit(), preloadRigged()]);
  app.backend = backend;
  app.ready = true;
  if (app.screen && app.screen.onReady) app.screen.onReady();
  // offline because the server was down at load: when it comes back, switch to online (never mid-match)
  if (!backend.online && backend.serverWasDown) {
    const poll = setInterval(async () => {
      if (app.session || !(await serverReachable())) return;
      clearInterval(poll);
      app.toast('Game server is back — reconnecting…');
      setTimeout(() => location.reload(), 1200);
    }, 5000);
  }
})();
