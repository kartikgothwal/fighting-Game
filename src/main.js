import './styles.css';
import { Renderer3D } from './render/scene.js';
import { initInput, buildTouchControls, resetTouch } from './game/input.js';
import { initAudio, unlockAudio, setVolumes } from './game/audio.js';
import { connectBackend, serverReachable } from './game/backend.js';
import { preloadKayKit } from './render/kaykit.js';
import { preloadWyrm } from './render/wyrm.js';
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
  get profile() { return this.backend && this.backend.profile; }
  updateTouch(inMatch) {
    const on = this.settings.touch === 'on' || (this.settings.touch === 'auto' && matchMedia('(pointer: coarse)').matches);
    this.touchRoot.classList.toggle('show', !!(inMatch && on));
    if (!inMatch) resetTouch();
  }
  loop(t) {
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    try {
      if (this.session) this.session.tick(dt);
      else this.r3d.frame(dt, null);
      if (this.screen && this.screen.tick) this.screen.tick(dt);
    } catch (e) { console.error(e); }
    requestAnimationFrame((tt) => this.loop(tt));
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
  const [backend] = await Promise.all([connectBackend(), findLogo(), preloadKayKit(), preloadWyrm()]);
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
