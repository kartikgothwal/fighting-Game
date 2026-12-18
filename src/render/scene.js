// Three.js renderer: showcase stages (menus, select, VS) and live matches.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FIGHTERS, movesFor } from '../../shared/fighters.js';
import { EFFECTS } from '../../shared/progression.js';
import { buildFighter, buildSneaker, skinColors } from './models.js';
import { targetPose, lerpPose, JOINTS } from './anim.js';
import { buildArena, ARENAS } from './arena.js';
import { Particles, Rings, Shake } from './vfx.js';

const D2R = Math.PI / 180;
const VFX_COLOR = { fire: '#ff5a1f', wind: '#bdf6ff', lightning: '#3ef0ff', gold: '#ffd24a', quake: '#d9a066', neon: '#ff2bd6', shadow: '#a066ff', water: '#22d3ee' };

class FighterView {
  constructor(scene, f) {
    this.def = FIGHTERS[f.id];
    this.model = buildFighter(f.id, { skin: f.skin, outfit: f.outfit, boss: f.boss });
    this.slot = f.slot;
    this.victory = f.victory;
    const eff = f.effect && EFFECTS.find((e) => e.id === f.effect);
    this.trailColor = eff ? eff.color : this.model.colors.glow;
    this.effectId = f.effect;
    scene.add(this.model.root);
    this.pose = null;
    this.flash = 0;
    this.ends = ['lHand', 'rHand', 'lToe', 'rToe'].map((k) => ({ k, prev: new THREE.Vector3(), cur: new THREE.Vector3() }));
    this.dizzy = null;
    this.yaw = Math.atan2(f.fx, f.fz);
  }
  apply(f, t, dt, extra) {
    const target = targetPose(f, this.def, t, extra);
    const snappy = f.st === 'attack' || f.st === 'ultSeq' || f.st === 'throwing';
    const k = snappy ? 1 - Math.exp(-dt * 40) : 1 - Math.exp(-dt * 16);
    this.pose = this.pose ? lerpPose(this.pose, target, k, this.pose) : target;
    const p = this.pose;
    const J = this.model.J;
    for (const j of JOINTS) { const r = p[j]; J[j].rotation.set(r[0] * D2R, r[1] * D2R, r[2] * D2R); }
    const root = this.model.root;
    root.position.set(f.x, f.y, f.z);
    const wantYaw = Math.atan2(f.fx, f.fz);
    let dy = wantYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * (1 - Math.exp(-dt * 25));
    root.rotation.y = this.yaw;
    const body = this.model.body;
    body.position.y = p.y;
    body.rotation.set(p.rx * D2R, p.ry * D2R, p.rz * D2R, 'YXZ');
    // hit flash
    if (this.flash > 0) {
      this.flash -= dt;
      const v = Math.max(0, this.flash / 0.12);
      for (const m of this.model.mats) m.emissive.setRGB(v * 1.2, v * 0.5, v * 0.4);
    }
    const inv = f.invuln > 0 && f.st !== 'getup';
    this.model.root.traverse((o) => { if (o.isMesh && o.material.transparent !== undefined) { /* keep cheap */ } });
    this.model.body.visible = !(inv && f.st === 'attack' && Math.floor(t * 30) % 2 === 0 && this.def.id === 'shadowstep');
  }
  updateEnds() {
    this.model.root.updateMatrixWorld(true);
    for (const e of this.ends) { e.prev.copy(e.cur); this.model.J[e.k].getWorldPosition(e.cur); }
  }
  hit() { this.flash = 0.12; }
  dispose(scene) { scene.remove(this.model.root); }
}

export class Renderer3D {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    // image-based lighting: soft studio reflections on skin, cloth and sneakers
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(this.renderer), 0.04).texture;
    pmrem.dispose();
    // camera-relative fill and rim lights keep faces readable from every angle
    this.camFill = new THREE.DirectionalLight('#fff6ee', 0.6);
    this.camRim = new THREE.DirectionalLight('#e8f0ff', 1.3);
    this.scene.add(this.camFill, this.camFill.target, this.camRim, this.camRim.target);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    this.camera.position.set(0, 2, 7);
    this.particles = new Particles(this.scene);
    this.rings = new Rings(this.scene);
    this.shake = new Shake();
    this.views = [];
    this.projs = new Map();
    this.time = 0;
    this.camPos = new THREE.Vector3(0, 2, 7);
    this.camLook = new THREE.Vector3(0, 1, 0);
    this.mode = 'none';
    this.setQuality(quality);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }
  setQuality(q) {
    this.quality = q;
    const mobile = matchMedia('(pointer: coarse)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q === 'high' ? (mobile ? 1.5 : 2) : 1));
    this.renderer.shadowMap.enabled = q === 'high';
    this.composer = null;
    if (q === 'high') {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.35, 1.05);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 58 : 40;
    this.camera.updateProjectionMatrix();
    if (this.composer) this.composer.setSize(w, h);
    this.portrait = w < h;
  }

  clearWorld() {
    for (const v of this.views) v.dispose(this.scene);
    this.views = [];
    if (this.arena) { this.arena.dispose(); this.arena = null; }
    if (this.stage) { this.scene.remove(this.stage); this.stage = null; }
    for (const p of this.projs.values()) this.scene.remove(p.mesh);
    this.projs.clear();
    this.particles.clear();
    this.rings.clear();
    if (this.auraParts) this.auraParts = null;
  }

  // ---------- showcase (menus / select / vs) ----------
  showcase({ fighters = [], sneaker = null, arena = null, arenaSkin = null, orbit = 0.15, vs = false, menu = false } = {}) {
    this.clearWorld();
    this.mode = 'showcase';
    this.show = { fighters, sneaker, orbit, vs, menu };
    if (arena) {
      this.arena = buildArena(this.scene, arena, arenaSkin);
    } else {
      this.scene.background = new THREE.Color('#1c1a1f');
      this.scene.fog = new THREE.Fog('#1c1a1f', 12, 32);
      const st = new THREE.Group();
      const hemi = new THREE.HemisphereLight('#ffffff', '#3a3530', 0.8);
      st.add(hemi);
      const spot = new THREE.SpotLight('#fff4e6', 90, 22, 0.55, 0.6);
      spot.position.set(2.5, 8, 5); spot.castShadow = true; spot.target.position.set(0, 0, 0);
      spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0002; spot.shadow.normalBias = 0.02;
      st.add(spot, spot.target);
      const rim = new THREE.DirectionalLight('#ffd89a', 1.2); rim.position.set(-4, 3, -5); st.add(rim);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.25, 64), new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.35, metalness: 0.3 }));
      disc.position.y = -0.125; disc.receiveShadow = true; st.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.03, 8, 80), new THREE.MeshBasicMaterial({ color: '#d4a017', toneMapped: false }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; st.add(ring);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 32), new THREE.MeshStandardMaterial({ color: '#17151a', roughness: 0.85 }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = -0.25; floor.receiveShadow = true; st.add(floor);
      this.stage = st;
      this.scene.add(st);
    }
    const n = fighters.length;
    fighters.forEach((f, i) => {
      const fx = vs ? (i === 0 ? 1 : -1) : 0;
      const view = new FighterView(this.scene, { slot: i, id: f.id, skin: f.skin, outfit: f.outfit, boss: f.boss, effect: f.effect, victory: f.victory, fx: 0, fz: 1 });
      const x = n === 1 ? (sneaker ? -0.15 : 0) : (i === 0 ? -1.3 : 1.3);
      view.home = { x, z: 0, fx: n === 1 ? 0.25 : (i === 0 ? 0.55 : -0.55), fz: 1 };
      view.introStart = this.time;
      view.anim = f.anim || 'idle';
      this.views.push(view);
    });
    if (sneaker) {
      const sc = n ? 1.9 : 3.4;
      const s = buildSneaker(sneaker.colors, sneaker.style, sc);
      s.position.set(n ? 1.0 : 0, 0.56 + 0.1 * sc, 0.5);
      this.showSneaker = s;
      (this.stage || this.scene).add(s);
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.55, 24), new THREE.MeshStandardMaterial({ color: '#1b1620', metalness: 0.6, roughness: 0.3 }));
      ped.position.set(n ? 1.0 : 0, 0.27, 0.5);
      (this.stage || this.scene).add(ped);
    } else this.showSneaker = null;
  }

  // ---------- match ----------
  setupMatch({ arena, arenaSkin, fighters }) {
    this.clearWorld();
    this.mode = 'match';
    this.arena = buildArena(this.scene, arena, arenaSkin);
    this.views = fighters.map((f) => new FighterView(this.scene, f));
    this.cineT = 0;
    this.koT = 0;
    this.lastHitLevel = ['mid', 'mid'];
    this.camPos.set(0, 2.2, 9);
    this.camLook.set(0, 1, 0);
  }

  // Handle simulation events for visual effects.
  events(evs, view) {
    for (const e of evs) {
      switch (e.t) {
        case 'hit': {
          const att = this.views[e.who], vic = this.views[e.d];
          if (vic) vic.hit();
          this.lastHitLevel[e.d] = e.level;
          const col = e.kind === 'ultimate' ? (VFX_COLOR[movesFor(att.def.id).ult.vfx] || '#fff') : e.heavy ? '#ffd24a' : '#ffffff';
          const tc = att ? att.trailColor : '#fff';
          this.particles.emit(e.x, e.y, e.z, { n: e.heavy ? 34 : 16, color: col, speed: e.heavy ? 6 : 4, size: e.heavy ? 0.22 : 0.14, life: 0.35 });
          this.particles.emit(e.x, e.y, e.z, { n: 10, color: tc, speed: 3, size: 0.12, life: 0.5 });
          this.rings.spawn(e.x, e.y, e.z, { color: e.counter ? '#ff3b30' : col, size: e.heavy ? 1.6 : 0.9, life: 0.25, flat: false, face: this.camera.position });
          this.shake.add(e.heavy ? 0.12 : 0.04);
          if (e.final) { this.shake.add(0.35); this.rings.spawn(e.x, 0.05, e.z, { color: col, size: 5, life: 0.6 }); }
          break;
        }
        case 'block':
          this.particles.emit(e.x, e.y, e.z, { n: 12, color: '#5ab0ff', speed: 3, size: 0.12, life: 0.25 });
          this.rings.spawn(e.x, e.y, e.z, { color: '#5ab0ff', size: 0.7, life: 0.2, flat: false, face: this.camera.position });
          break;
        case 'parry':
          this.particles.emit(e.x, e.y, e.z, { n: 30, color: '#ffffff', speed: 6, size: 0.16, life: 0.4 });
          this.rings.spawn(e.x, e.y, e.z, { color: '#ffffff', size: 2, life: 0.35, flat: false, face: this.camera.position });
          this.shake.add(0.08);
          break;
        case 'counter':
        case 'armor':
          this.particles.emit(e.x, e.y, e.z, { n: 26, color: e.t === 'armor' ? '#ffd24a' : '#a066ff', speed: 5, size: 0.18, life: 0.4 });
          this.rings.spawn(e.x, e.y, e.z, { color: e.t === 'armor' ? '#ffd24a' : '#a066ff', size: 1.5, life: 0.3, flat: false, face: this.camera.position });
          break;
        case 'special': {
          const v = this.views[e.who];
          const c = VFX_COLOR[e.vfx] || v.trailColor;
          const p = v.model.root.position;
          this.particles.emit(p.x, 1, p.z, { n: 30, color: c, speed: 3, size: 0.16, life: 0.5, up: 1.5 });
          this.rings.spawn(p.x, 0.05, p.z, { color: c, size: 1.8, life: 0.4 });
          if (e.vfx === 'quake') this.pendingQuake = { who: e.who, t: 0.3 };
          break;
        }
        case 'ult': {
          const v = this.views[e.who];
          const c = VFX_COLOR[e.vfx] || v.trailColor;
          const p = v.model.root.position;
          for (let i = 0; i < 4; i++) this.rings.spawn(p.x, 0.05 + i * 0.5, p.z, { color: c, size: 2.5 + i * 0.4, life: 0.8 });
          this.particles.emit(p.x, 1, p.z, { n: 120, color: c, speed: 5, size: 0.2, life: 0.9, up: 3 });
          this.cineWho = e.who;
          this.cineT = 0;
          this.shake.add(0.15);
          break;
        }
        case 'teleport': {
          const c = this.views[e.who].trailColor;
          this.particles.emit(e.x, 1, e.z, { n: 40, color: c, speed: 3, size: 0.2, life: 0.5 });
          break;
        }
        case 'land':
          if (e.heavy) { this.particles.emit(e.x, 0.1, e.z, { n: 18, color: '#b8a58a', speed: 2.5, size: 0.2, life: 0.5, up: 1 }); this.shake.add(0.06); }
          break;
        case 'wall':
          this.particles.emit(e.x, e.y, e.z, { n: 30, color: '#ffffff', speed: 4, size: 0.2, life: 0.5 }); this.shake.add(0.2);
          break;
        case 'clash':
          this.particles.emit(e.x, e.y, e.z, { n: 40, color: '#ffffff', speed: 6, size: 0.2, life: 0.5 });
          break;
        case 'dizzy': case 'phase2': {
          const v = this.views[e.who];
          const p = v.model.root.position;
          this.particles.emit(p.x, 1.8, p.z, { n: 30, color: e.t === 'phase2' ? '#ff4d2e' : '#ffd24a', speed: 2, size: 0.18, life: 0.8, up: 1 });
          if (e.t === 'phase2') this.rings.spawn(p.x, 0.05, p.z, { color: '#ff4d2e', size: 6, life: 1 });
          break;
        }
        case 'ko':
          this.koT = 0.001;
          this.shake.add(0.3);
          break;
      }
    }
  }

  // ---------- per-frame ----------
  frame(dt, view) {
    this.time += dt;
    const t = this.time;
    if (this.arena) this.arena.update(dt, t);
    if (this.mode === 'showcase') this.frameShowcase(dt, t);
    else if (this.mode === 'match' && view) this.frameMatch(dt, t, view);
    this.particles.update(dt);
    this.rings.update(dt);
    this.updateCamLights();
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }

  updateCamLights() {
    const c = this.camera.position, l = this.camLook;
    const back = new THREE.Vector3().subVectors(l, c).setY(0).normalize();
    const side = new THREE.Vector3(-back.z, 0, back.x);
    this.camFill.position.set(c.x + side.x * 2, c.y + 2.5, c.z + side.z * 2);
    this.camFill.target.position.copy(l);
    this.camRim.position.set(l.x + back.x * 6 - side.x * 3, l.y + 5, l.z + back.z * 6 - side.z * 3);
    this.camRim.target.position.copy(l);
    const key = this.arena && this.arena.key;
    if (key && this.mode === 'match' && this.views.length === 2) {
      const a = this.views[0].model.root.position, b = this.views[1].model.root.position;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      key.position.set(mx + key.userData.off.x, key.userData.off.y, mz + key.userData.off.z);
      key.target.position.set(mx, 0, mz);
    }
  }

  frameShowcase(dt, t) {
    const s = this.show;
    for (const v of this.views) {
      const h = v.home;
      const age = t - v.introStart;
      const fake = { slot: v.slot, id: v.def.id, x: h.x, y: 0, z: h.z, fx: h.fx, fz: h.fz, st: age < 1.6 && !s.menu ? 'intro' : v.anim === 'win' ? 'win' : 'idle', stf: 0, guard: 0, walking: 0, crouch: false };
      v.apply(fake, t, dt, { introT: age * 0.75, victory: v.victory });
      v.updateEnds();
      if (s.menu) {
        const sp = v.ends[3];
        if (Math.random() < 0.3) this.particles.emit(sp.cur.x, sp.cur.y, sp.cur.z, { n: 1, color: v.trailColor, speed: 0.3, size: 0.08, life: 0.8, up: 0.4 });
      }
    }
    if (this.showSneaker) this.showSneaker.rotation.y = t * 0.7;
    const ang = t * s.orbit;
    let target, look;
    if (s.vs) { target = new THREE.Vector3(Math.sin(ang) * 1.2, 1.5, 5.5); look = new THREE.Vector3(0, 1.1, 0); }
    else if (s.menu) { target = new THREE.Vector3(Math.sin(ang) * 3.5, 1.6, 4.6 + Math.cos(ang) * 0.6); look = new THREE.Vector3(0.6, 1.0, 0); }
    else if (this.arena && !this.views.length) { target = new THREE.Vector3(Math.sin(ang) * 10, 3.5, Math.cos(ang) * 10); look = new THREE.Vector3(0, 1.2, 0); }
    else { target = new THREE.Vector3(this.showSneaker ? 0.38 : 0, 1.35, this.portrait ? 6.8 : 5.3); look = new THREE.Vector3(this.showSneaker ? 0.38 : 0, 1.0, 0); }
    if (this.portrait && !s.vs) target.z += 1.5;
    this.camPos.lerp(target, 1 - Math.exp(-dt * 3));
    this.camLook.lerp(look, 1 - Math.exp(-dt * 3));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  frameMatch(dt, t, s) {
    const [A, B] = s.f;
    // fighters
    s.f.forEach((f, i) => {
      const v = this.views[i];
      const extra = { lastHitLevel: this.lastHitLevel[i], victory: v.victory, introT: s.phase === 'intro' ? (s.pf / 170) * 1.4 : 2, throwT: s.throwSeq && s.throwSeq.attacker === i ? s.throwSeq.t : 0, cineT: s.cine ? s.cine.t : 0 };
      v.apply(f, t, dt, extra);
      v.updateEnds();
      // sneaker / limb trails during attacks
      if (f.st === 'attack' || f.st === 'ultSeq' || f.st === 'dash' || (f.st === 'sidestep')) {
        for (const e of v.ends) {
          const sp = e.cur.distanceTo(e.prev) / Math.max(dt, 0.001);
          if (sp > 3.5 && sp < 60) {
            const n = e.k.endsWith('Toe') ? 3 : 2;
            for (let k = 0; k < n; k++) {
              const a = k / n;
              this.particles.emit(e.prev.x + (e.cur.x - e.prev.x) * a, e.prev.y + (e.cur.y - e.prev.y) * a, e.prev.z + (e.cur.z - e.prev.z) * a, { n: 1, color: v.trailColor, speed: 0.2, size: e.k.endsWith('Toe') ? 0.16 : 0.1, life: 0.22 });
            }
            if (v.effectId === 'fx-sakura' && Math.random() < 0.3) this.particles.emit(e.cur.x, e.cur.y, e.cur.z, { n: 1, color: '#ffc0d9', speed: 0.8, size: 0.12, life: 1.2, grav: 0.6 });
            if (v.effectId === 'fx-flame' && Math.random() < 0.5) this.particles.emit(e.cur.x, e.cur.y, e.cur.z, { n: 1, color: '#ff9a3a', speed: 0.5, size: 0.14, life: 0.5, up: 1.5 });
          }
        }
      }
      // dizzy sneakers orbiting the head
      if (f.st === 'dizzy') {
        if (!v.dizzy) {
          v.dizzy = new THREE.Group();
          for (let k = 0; k < 3; k++) { const sn = buildSneaker(v.model.colors, v.def.sneaker.style, 0.8); sn.userData.k = k; v.dizzy.add(sn); }
          this.scene.add(v.dizzy);
        }
        const hp = new THREE.Vector3(); v.model.J.head.getWorldPosition(hp);
        v.dizzy.position.set(hp.x, hp.y + 0.35, hp.z);
        v.dizzy.children.forEach((sn) => { const a = t * 4 + (sn.userData.k * Math.PI * 2) / 3; sn.position.set(Math.cos(a) * 0.32, Math.sin(t * 6 + sn.userData.k) * 0.04, Math.sin(a) * 0.32); sn.rotation.y = -a; });
      } else if (v.dizzy) { this.scene.remove(v.dizzy); v.dizzy = null; }
      // boss phase-2 aura & ultimate-ready glow
      const p = v.model.root.position;
      if (f.phase2 && Math.random() < 0.6) this.particles.emit(p.x + (Math.random() - 0.5) * 0.6, Math.random() * 1.8, p.z + (Math.random() - 0.5) * 0.6, { n: 1, color: '#ff4d2e', speed: 0.3, size: 0.14, life: 0.7, up: 1.2 });
      if (f.meter >= 100 && Math.random() < 0.25) this.particles.emit(p.x + (Math.random() - 0.5) * 0.5, 0.1, p.z + (Math.random() - 0.5) * 0.5, { n: 1, color: v.trailColor, speed: 0.2, size: 0.1, life: 0.8, up: 1.4 });
      if (f.st === 'attack') {
        const m = movesFor(f.id)[f.mv];
        if (m && m.counter && f.mf >= m.counter[0] && f.mf <= m.counter[1] && Math.random() < 0.6) this.particles.emit(p.x, 1.2, p.z, { n: 2, color: '#a066ff', speed: 1.2, size: 0.12, life: 0.3 });
        if (m && m.armor && f.mf >= m.armor[0] && f.mf <= m.armor[1] && Math.random() < 0.5) this.particles.emit(p.x, 1.0 + Math.random(), p.z, { n: 1, color: '#ffd24a', speed: 1, size: 0.12, life: 0.3 });
      }
    });
    // quake shockwave visuals
    if (this.pendingQuake) {
      this.pendingQuake.t -= dt;
      if (this.pendingQuake.t <= 0) {
        const p = this.views[this.pendingQuake.who].model.root.position;
        this.rings.spawn(p.x, 0.05, p.z, { color: '#d9a066', size: 3.5, life: 0.5 });
        this.particles.emit(p.x, 0.1, p.z, { n: 40, color: '#b8a58a', speed: 4, size: 0.22, life: 0.6, up: 2, grav: 6 });
        this.shake.add(0.2);
        this.pendingQuake = null;
      }
    }
    // projectiles
    const seen = new Set();
    for (const pr of s.proj) {
      seen.add(pr.id);
      let o = this.projs.get(pr.id);
      if (!o) {
        const owner = this.views[pr.owner];
        const def = FIGHTERS[pr.fighter];
        const col = new THREE.Color(VFX_COLOR[movesFor(pr.fighter)[pr.fighter === 'neonstriker' ? 's1' : 's2'].vfx] || owner.trailColor);
        const mesh = new THREE.Mesh(pr.ground ? new THREE.SphereGeometry(0.45, 16, 10) : new THREE.IcosahedronGeometry(0.28, 1), new THREE.MeshBasicMaterial({ color: col, toneMapped: false, transparent: true, opacity: 0.9 }));
        if (pr.ground) mesh.scale.set(1.4, 0.45, 0.9);
        const light = new THREE.PointLight(col, 6, 5);
        mesh.add(light);
        this.scene.add(mesh);
        o = { mesh, col: '#' + col.getHexString(), def };
        this.projs.set(pr.id, o);
      }
      o.mesh.position.set(pr.x, pr.ground ? 0.25 : 1.1, pr.z);
      o.mesh.rotation.y += dt * 8;
      this.particles.emit(pr.x, pr.ground ? 0.2 : 1.1, pr.z, { n: 3, color: o.col, speed: 0.8, size: 0.18, life: 0.35 });
    }
    for (const [id, o] of this.projs) if (!seen.has(id)) { this.particles.emit(o.mesh.position.x, o.mesh.position.y, o.mesh.position.z, { n: 20, color: o.col, speed: 4, size: 0.18, life: 0.4 }); this.scene.remove(o.mesh); this.projs.delete(id); }

    // camera
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
    const sep = Math.hypot(A.x - B.x, A.z - B.z);
    const n = s.camN;
    let dist = Math.min(10, Math.max(this.portrait ? 6 : 4.8, 3.1 + sep * 1.0));
    if (this.portrait) dist *= 1.25;
    let target = new THREE.Vector3(mx + n.x * dist, 1.45 + sep * 0.07 + Math.max(A.y, B.y) * 0.4, mz + n.z * dist);
    let look = new THREE.Vector3(mx, 1.0 + Math.max(A.y, B.y) * 0.4, mz);
    let rate = 5;
    const cineActive = (s.freeze > 0 || s.cine) && this.cineWho !== undefined;
    if (cineActive) {
      this.cineT += dt;
      const a = this.views[this.cineWho].model.root.position;
      const f = s.f[this.cineWho];
      const ang = Math.atan2(f.fx, f.fz) + 0.9 + this.cineT * 0.6;
      target = new THREE.Vector3(a.x + Math.sin(ang) * 2.8, 1.3, a.z + Math.cos(ang) * 2.8);
      look = new THREE.Vector3(a.x + f.fx * 0.4, 1.15, a.z + f.fz * 0.4);
      rate = 7;
    } else if (s.phase === 'intro') {
      const k = s.pf / 170;
      const who = k < 0.5 ? A : B;
      const ang = Math.atan2(who.fx, who.fz) + (k < 0.5 ? -0.3 : 0.3);
      target = new THREE.Vector3(who.x + Math.sin(ang) * 2.6, 1.5, who.z + Math.cos(ang) * 2.6);
      look = new THREE.Vector3(who.x, 1.25, who.z);
      rate = k % 0.5 < 0.05 ? 30 : 4;
    } else if (s.phase === 'matchEnd' && s.winner >= 0) {
      const w = s.f[s.winner];
      const ang = Math.atan2(w.fx, w.fz) + 0.5 + this.time * 0.2;
      target = new THREE.Vector3(w.x + Math.sin(ang) * 3, 1.5, w.z + Math.cos(ang) * 3);
      look = new THREE.Vector3(w.x, 1.1, w.z);
      rate = 2;
    } else if (s.phase === 'ko' && s.pf < 70) {
      dist *= 0.75;
      target = new THREE.Vector3(mx + n.x * dist, 1.2, mz + n.z * dist);
      rate = 3;
    }
    this.camPos.lerp(target, 1 - Math.exp(-dt * rate));
    this.camLook.lerp(look, 1 - Math.exp(-dt * rate));
    const sh = this.shake.offset(dt);
    this.camera.position.set(this.camPos.x + sh[0], this.camPos.y + sh[1], this.camPos.z + sh[2]);
    this.camera.lookAt(this.camLook);
  }
}

export { ARENAS, skinColors };
