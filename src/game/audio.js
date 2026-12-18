// Procedural audio: original SFX + generative music per arena + speech-synth announcer.
let ctx, master, sfxGain, musicGain, noiseBuf;
const settings = { music: 0.5, sfx: 0.8, announcer: true };

export function initAudio(s) {
  Object.assign(settings, s || {});
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
  comp.connect(master);
  sfxGain = ctx.createGain(); sfxGain.gain.value = settings.sfx; sfxGain.connect(comp);
  musicGain = ctx.createGain(); musicGain.gain.value = settings.music * 0.45; musicGain.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function unlockAudio() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
export function setVolumes(s) {
  Object.assign(settings, s);
  if (sfxGain) sfxGain.gain.value = settings.sfx;
  if (musicGain) musicGain.gain.value = settings.music * 0.45;
}

function noise(t, dur, { freq = 1000, q = 1, type = 'bandpass', gain = 0.5, sweep = null, dest = sfxGain } = {}) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}
function tone(t, dur, { freq = 440, type = 'sine', gain = 0.3, to = null, dest = sfxGain, attack = 0.005 } = {}) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}

export function sfx(name, opts = {}) {
  if (!ctx) return;
  const t = ctx.currentTime;
  switch (name) {
    case 'whoosh': noise(t, 0.16, { freq: 600, sweep: 2400, q: 0.8, gain: 0.18 }); break;
    case 'whooshHeavy': noise(t, 0.28, { freq: 300, sweep: 1600, q: 0.7, gain: 0.25 }); break;
    case 'hit':
      tone(t, 0.12, { freq: 170, to: 60, type: 'sine', gain: 0.7 });
      noise(t, 0.08, { freq: 2200, q: 0.6, gain: 0.35 });
      break;
    case 'hitHeavy':
      tone(t, 0.25, { freq: 120, to: 40, type: 'sine', gain: 0.9 });
      tone(t, 0.12, { freq: 260, to: 90, type: 'square', gain: 0.12 });
      noise(t, 0.18, { freq: 1200, q: 0.5, gain: 0.5 });
      break;
    case 'block':
      noise(t, 0.06, { freq: 4000, q: 3, gain: 0.3, type: 'highpass' });
      tone(t, 0.08, { freq: 900, type: 'triangle', gain: 0.12 });
      break;
    case 'parry':
      tone(t, 0.4, { freq: 1320, type: 'sine', gain: 0.35 }); tone(t, 0.4, { freq: 1980, type: 'sine', gain: 0.2 });
      noise(t, 0.1, { freq: 6000, q: 2, gain: 0.2, type: 'highpass' });
      break;
    case 'special':
      tone(t, 0.35, { freq: 220, to: 880, type: 'sawtooth', gain: 0.1 });
      noise(t, 0.35, { freq: 400, sweep: 5000, q: 1.5, gain: 0.2 });
      break;
    case 'proj': tone(t, 0.3, { freq: 900, to: 300, type: 'square', gain: 0.08 }); noise(t, 0.3, { freq: 3000, q: 4, gain: 0.15 }); break;
    case 'ult':
      [110, 165, 220, 330].forEach((f, i) => tone(t + i * 0.04, 1.2, { freq: f, type: 'sawtooth', gain: 0.07, attack: 0.05 }));
      noise(t, 1.0, { freq: 200, sweep: 8000, q: 0.7, gain: 0.3 });
      tone(t + 0.6, 0.6, { freq: 80, to: 30, gain: 0.8 });
      break;
    case 'ko':
      tone(t, 1.2, { freq: 90, to: 25, gain: 1 }); noise(t, 0.8, { freq: 500, q: 0.4, gain: 0.5, sweep: 80 });
      break;
    case 'land': tone(t, 0.15, { freq: 90, to: 40, gain: 0.5 }); noise(t, 0.12, { freq: 400, q: 0.5, gain: 0.2 }); break;
    case 'step': noise(t, 0.05, { freq: 1800, q: 2, gain: 0.08 }); break;
    case 'jump': noise(t, 0.12, { freq: 800, sweep: 2000, gain: 0.1 }); break;
    case 'grab': noise(t, 0.1, { freq: 700, q: 1, gain: 0.25 }); tone(t, 0.1, { freq: 200, gain: 0.2 }); break;
    case 'counter': tone(t, 0.25, { freq: 660, to: 1320, type: 'triangle', gain: 0.2 }); noise(t, 0.2, { freq: 3000, gain: 0.25 }); break;
    case 'click': tone(t, 0.05, { freq: 1200, type: 'square', gain: 0.05 }); break;
    case 'hover': tone(t, 0.03, { freq: 1800, type: 'sine', gain: 0.03 }); break;
    case 'coin': tone(t, 0.08, { freq: 1568, type: 'square', gain: 0.06 }); tone(t + 0.07, 0.2, { freq: 2093, type: 'square', gain: 0.06 }); break;
    case 'pin': [523, 659, 784, 1047, 1319].forEach((f, i) => tone(t + i * 0.09, 0.4, { freq: f, type: 'triangle', gain: 0.15 })); break;
    case 'bell': tone(t, 1.5, { freq: 880, type: 'sine', gain: 0.3 }); tone(t, 1.5, { freq: 1760 * 1.01, type: 'sine', gain: 0.1 }); break;
    case 'deny': tone(t, 0.15, { freq: 200, type: 'square', gain: 0.06 }); break;
  }
}

// ---------- announcer ----------
export function announce(text, { pitch = 0.6, rate = 0.95 } = {}) {
  if (!settings.announcer || !('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.pitch = pitch; u.rate = rate; u.volume = Math.min(1, settings.sfx + 0.2);
    const v = speechSynthesis.getVoices().find((x) => /en(-|_)(US|GB)/.test(x.lang) && /male|Daniel|Alex|Fred|Google UK English Male/i.test(x.name)) || speechSynthesis.getVoices().find((x) => x.lang.startsWith('en'));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch { /* speech not available */ }
}

// ---------- generative music ----------
const SONGS = [
  { bpm: 112, root: 45, scale: [0, 3, 5, 7, 10], bass: [0, 0, 7, 5, 0, 0, 3, 5], lead: 'triangle', swing: 0.1 }, // flagship: smooth funk
  { bpm: 128, root: 50, scale: [0, 2, 3, 7, 8], bass: [0, 0, 12, 0, 8, 7, 3, 0], lead: 'square', swing: 0 }, // night market: synthwave
  { bpm: 140, root: 40, scale: [0, 1, 5, 7, 8], bass: [0, 0, 0, 1, 0, 0, 7, 6], lead: 'sawtooth', swing: 0 }, // factory: industrial
  { bpm: 132, root: 47, scale: [0, 2, 4, 7, 9], bass: [0, 7, 9, 7, 5, 4, 2, 4], lead: 'square', swing: 0 }, // dome: anthem
  { bpm: 120, root: 38, scale: [0, 1, 3, 6, 7], bass: [0, 0, 1, 0, 6, 0, 3, 1], lead: 'sawtooth', swing: 0 }, // throne: ominous
  { bpm: 96, root: 48, scale: [0, 2, 4, 7, 9], bass: [0, 0, 5, 5, 7, 7, 4, 4], lead: 'triangle', swing: 0.15 }, // menu
];
let musicTimer = null, step = 0, nextT = 0, song = null, intensity = 1;
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export function playMusic(idx, inten = 1) {
  if (!ctx) return;
  intensity = inten;
  if (song === SONGS[idx] && musicTimer) return;
  stopMusic();
  song = SONGS[idx] || SONGS[0];
  step = 0;
  nextT = ctx.currentTime + 0.1;
  musicTimer = setInterval(schedule, 25);
}
export function setIntensity(v) { intensity = v; }
export function stopMusic() { if (musicTimer) clearInterval(musicTimer); musicTimer = null; song = null; }

function schedule() {
  if (!song) return;
  const s16 = 60 / song.bpm / 4;
  while (nextT < ctx.currentTime + 0.12) {
    const t = nextT + (step % 2 ? s16 * song.swing : 0);
    const bar = Math.floor(step / 16);
    const i = step % 16;
    const d = musicGain;
    // drums
    if (i % 4 === 0) tone(t, 0.18, { freq: 120, to: 40, gain: 0.55, dest: d });
    if (i === 4 || i === 12) noise(t, 0.12, { freq: 1800, q: 0.7, gain: 0.25, dest: d });
    if (intensity > 0.5 || i % 2 === 0) noise(t, 0.03, { freq: 8000, q: 1, gain: i % 4 === 2 ? 0.1 : 0.05, type: 'highpass', dest: d });
    // bass
    if (i % 2 === 0) {
      const n = song.root - 12 + song.bass[(i / 2) % 8] + (bar % 4 === 3 ? 5 : 0);
      tone(t, s16 * 1.8, { freq: midi(n), type: 'sawtooth', gain: 0.09, dest: d, attack: 0.01 });
    }
    // pad chord every bar
    if (i === 0) {
      const deg = [0, 3, 4, 2][bar % 4];
      for (const k of [0, 2, 4]) tone(t, s16 * 15, { freq: midi(song.root + 12 + song.scale[(deg + k) % 5] + (deg + k >= 5 ? 12 : 0)), type: 'triangle', gain: 0.025, dest: d, attack: 0.3 });
    }
    // lead arpeggio when intense
    if (intensity >= 1 && (i % 3 === 0 || i === 14)) {
      const deg = (i * 7 + bar * 3) % 5;
      tone(t, s16 * 1.2, { freq: midi(song.root + 24 + song.scale[deg]), type: song.lead, gain: 0.025, dest: d });
    }
    step++;
    nextT += s16;
  }
}
