// Keyboard (two players), gamepads and touch controls -> simulation input bitmasks.
import { IN } from '../../shared/core.js';

export const KEYMAPS = {
  p1: {
    LEFT: ['KeyA'], RIGHT: ['KeyD'], UP: ['KeyW', 'Space'], DOWN: ['KeyS'],
    LP: ['KeyU'], HP: ['KeyI'], LK: ['KeyJ'], HK: ['KeyK'], SP: ['KeyO'], BL: ['KeyL'], ULT: ['KeyP'],
    SSU: ['KeyQ'], SSD: ['KeyE'], DODGE: ['ShiftLeft'],
  },
  // single-player also accepts arrow keys for movement
  p1solo: { LEFT: ['ArrowLeft'], RIGHT: ['ArrowRight'], UP: ['ArrowUp'], DOWN: ['ArrowDown'] },
  p2: {
    LEFT: ['ArrowLeft'], RIGHT: ['ArrowRight'], UP: ['ArrowUp'], DOWN: ['ArrowDown'],
    LP: ['Numpad4', 'Comma'], HP: ['Numpad5', 'Period'], LK: ['Numpad1', 'KeyM'], HK: ['Numpad2', 'Slash'],
    SP: ['Numpad6', 'Semicolon'], BL: ['Numpad3', 'Quote'], ULT: ['Numpad9', 'BracketRight'],
    SSU: ['Numpad8', 'BracketLeft'], SSD: ['Numpad7', 'Backslash'], DODGE: ['Numpad0', 'ShiftRight'],
  },
};

const down = new Set();
let touchBits = 0;
let touchPressed = 0;
const keyPressed = { p1: 0, p1solo: 0, p2: 0 };

function bitsForKey(map, code) {
  let b = 0;
  for (const [name, codes] of Object.entries(map)) if (codes.includes(code)) b |= IN[name];
  return b;
}

export function initInput() {
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (!down.has(e.code)) {
      keyPressed.p1 |= bitsForKey(KEYMAPS.p1, e.code);
      keyPressed.p1solo |= bitsForKey(KEYMAPS.p1solo, e.code);
      keyPressed.p2 |= bitsForKey(KEYMAPS.p2, e.code);
    }
    down.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', (e) => down.delete(e.code));
  window.addEventListener('blur', () => down.clear());
}

function keyBits(map) {
  let b = 0;
  for (const [name, codes] of Object.entries(map)) for (const c of codes) if (down.has(c)) { b |= IN[name]; break; }
  return b;
}

function padBits(pad) {
  if (!pad) return 0;
  const B = (i) => pad.buttons[i] && pad.buttons[i].pressed;
  const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0, ry = pad.axes[3] || 0;
  let b = 0;
  if (B(14) || ax < -0.45) b |= IN.LEFT;
  if (B(15) || ax > 0.45) b |= IN.RIGHT;
  if (B(12) || ay < -0.6) b |= IN.UP;
  if (B(13) || ay > 0.55) b |= IN.DOWN;
  if (B(2)) b |= IN.LP;
  if (B(3)) b |= IN.HP;
  if (B(0)) b |= IN.LK;
  if (B(1)) b |= IN.HK;
  if (B(5)) b |= IN.SP;
  if (B(4)) b |= IN.BL;
  if (B(7)) b |= IN.ULT;
  if (B(6)) b |= IN.DODGE;
  if (ry < -0.6 || B(10)) b |= IN.SSU;
  if (ry > 0.6 || B(11)) b |= IN.SSD;
  return b;
}
function pads() {
  return (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean);
}

// Returns { bits, pressed } where pressed = buttons newly pressed since last poll (so very short taps are never lost).
const prevPad = [0, 0];
export function pollPlayer(which, { solo = false } = {}) {
  let bits;
  const ps = pads();
  if (which === 'p1') {
    bits = keyBits(KEYMAPS.p1) | (solo ? keyBits(KEYMAPS.p1solo) : 0) | touchBits | padBits(ps[0]);
    if (solo && ps[1]) bits |= padBits(ps[1]);
  } else {
    bits = keyBits(KEYMAPS.p2) | padBits(ps[1]);
  }
  const idx = which === 'p1' ? 0 : 1;
  const pb = which === 'p1' ? padBits(ps[0]) : padBits(ps[1]);
  const padPressed = pb & ~prevPad[idx];
  prevPad[idx] = pb;
  let pressed = keyPressed[which] | padPressed;
  if (which === 'p1') {
    if (solo) pressed |= keyPressed.p1solo;
    keyPressed.p1solo = 0;
    pressed |= touchPressed; touchPressed = 0;
  }
  keyPressed[which] = 0;
  return { bits: bits | pressed, pressed };
}

export function anyKeyDown() { return down.size > 0; }

// ---------------- touch controls ----------------
export function buildTouchControls(root) {
  root.innerHTML = `
    <div class="tc-stick" data-stick><div class="tc-knob"></div></div>
    <div class="tc-buttons">
      <button data-b="SSU" class="tc-s">SS▲</button><button data-b="SSD" class="tc-s">SS▼</button><button data-b="DODGE" class="tc-s">DODGE</button>
      <button data-b="LP">LP</button><button data-b="HP">HP</button><button data-b="SP" class="tc-sp">SP</button>
      <button data-b="LK">LK</button><button data-b="HK">HK</button><button data-b="BL" class="tc-bl">BLK</button>
      <button data-b="GRAB" class="tc-s">GRAB</button><button data-b="ULT" class="tc-ult">ULT</button>
    </div>`;
  const held = new Map();
  const update = () => {
    let b = 0;
    for (const v of held.values()) b |= v;
    const newly = b & ~touchBits;
    touchPressed |= newly;
    touchBits = b;
  };
  root.querySelectorAll('[data-b]').forEach((btn) => {
    const name = btn.dataset.b;
    const bit = name === 'GRAB' ? IN.LP | IN.LK : IN[name];
    const on = (e) => { e.preventDefault(); for (const t of e.changedTouches || [e]) held.set('b' + (t.identifier ?? 'm') + name, bit); btn.classList.add('on'); update(); };
    const off = (e) => { e.preventDefault(); for (const [k] of held) if (k.endsWith(name)) held.delete(k); btn.classList.remove('on'); update(); };
    btn.addEventListener('touchstart', on, { passive: false });
    btn.addEventListener('touchend', off, { passive: false });
    btn.addEventListener('touchcancel', off, { passive: false });
    btn.addEventListener('mousedown', on);
    btn.addEventListener('mouseup', off);
    btn.addEventListener('mouseleave', off);
  });
  const stick = root.querySelector('[data-stick]');
  const knob = stick.querySelector('.tc-knob');
  let sid = null;
  const move = (t) => {
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = t.clientX - cx, dy = t.clientY - cy;
    const len = Math.hypot(dx, dy), max = r.width / 2;
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let b = 0;
    const dead = max * 0.3;
    if (dx < -dead) b |= IN.LEFT;
    if (dx > dead) b |= IN.RIGHT;
    if (dy < -dead * 1.6) b |= IN.UP;
    if (dy > dead) b |= IN.DOWN;
    held.set('stick', b);
    update();
  };
  stick.addEventListener('touchstart', (e) => { e.preventDefault(); sid = e.changedTouches[0].identifier; move(e.changedTouches[0]); }, { passive: false });
  stick.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === sid) move(t); }, { passive: false });
  const end = (e) => { for (const t of e.changedTouches) if (t.identifier === sid) { sid = null; held.delete('stick'); knob.style.transform = ''; update(); } };
  stick.addEventListener('touchend', end);
  stick.addEventListener('touchcancel', end);
}
export function resetTouch() { touchBits = 0; touchPressed = 0; }
