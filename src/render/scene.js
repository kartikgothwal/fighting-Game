// Three.js renderer: showcase stages (menus, select, VS) and live matches.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FIGHTERS, movesFor } from '../../shared/fighters.js';
import { EFFECTS } from '../../shared/progression.js';
import { LOOT, POWERS } from '../../shared/powers.js';
import { buildFighter, buildSneaker, buildSneakerLow, skinColors } from './models.js';
import { targetPose, lerpPose, JOINTS } from './anim.js';
import { buildArena, ARENAS } from './arena.js';
import { riggedReady, isRigged, createRiggedFighter } from './rigged.js';
import { kaykitReady, createKayKitFighter, clipNamed, impactOf, reachOf, crouchTime, attackClipName, ULT_CLIPS } from './kaykit.js';
import { Particles, Rings, Shake } from './vfx.js';

const D2R = Math.PI / 180;
const VFX_COLOR = { fire: '#ff5a1f', wind: '#bdf6ff', lightning: '#3ef0ff', gold: '#ffd24a', quake: '#d9a066', neon: '#ff2bd6', shadow: '#a066ff', water: '#22d3ee' };

const smoothstep = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const firstHitFrame = (m) => (m.hits && m.hits.length ? m.hits[0].at : m.grab ? m.grab.at : m.projectile ? m.projectile.at : Math.round(m.total * 0.4));

class FighterView {
  constructor(scene, f) {
    this.def = FIGHTERS[f.id];
    const rigged = isRigged(f.id) && riggedReady(f.id);
    this.kk = kaykitReady() && !isRigged(f.id);
    this.model = rigged
      ? createRiggedFighter(f.id, { colors: skinColors(f.id, f.skin), buildSneaker: buildSneakerLow })
      : this.kk
      ? createKayKitFighter(f.id, { skin: f.skin, boss: f.boss, custom: f.custom, colors: skinColors(f.id, f.skin), buildSneaker: buildSneakerLow })
      : buildFighter(f.id, { skin: f.skin, outfit: f.outfit, boss: f.boss, custom: f.custom });
    this.actions = {};
    this.cur = null; this.curAct = null; this.lastSt = null; this.lastStf = 0; this.lastMf = 0;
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
    if (this.kk) return this.applyKK(f, t, dt, extra);
    const target = targetPose(f, this.def, t, extra);
    const snappy = f.st === 'attack' || f.st === 'ultSeq' || f.st === 'throwing';
    const k = snappy ? 1 - Math.exp(-dt * 40) : 1 - Math.exp(-dt * 16);
    this.pose = this.pose ? lerpPose(this.pose, target, k, this.pose) : target;
    const p = this.pose;
    const J = this.model.J;
    // heavy caped knight: damp hip/torso twist so the cape doesn't swing like a door; limbs stay full
    const damp = this.model.damp || null;
    for (const j of JOINTS) {
      const r = p[j];
      const k = damp && damp[j] !== undefined ? damp[j] : 1;
      J[j].rotation.set(r[0] * D2R * k, r[1] * D2R * k, r[2] * D2R * k);
    }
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
  // ---- KayKit animated fighters ----
  play(name, { loop = true, speed = 1, fade = 0.14, time = null, restart = false } = {}) {
    const fam = this.model.fam;
    const clip = clipNamed(fam, name);
    let act = this.actions[name];
    if (!act) act = this.actions[name] = this.model.mixer.clipAction(clip);
    if (this.cur !== name || restart) {
      act.reset();
      act.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      act.clampWhenFinished = !loop;
      act.enabled = true;
      act.setEffectiveWeight(1);
      act.play();
      if (this.curAct && this.curAct !== act) act.crossFadeFrom(this.curAct, fade, false);
      this.cur = name; this.curAct = act;
    }
    if (time !== null) { act.setEffectiveTimeScale(0); act.time = Math.max(0, Math.min(time, clip.duration - 0.001)); }
    else act.setEffectiveTimeScale(speed);
    return clip;
  }
  applyKK(f, t, dt, extra) {
    const m = this.model;
    const fam = m.fam;
    m.root.position.set(f.x, f.y, f.z);
    const wantYaw = Math.atan2(f.fx, f.fz);
    let dy = wantYaw - this.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * (1 - Math.exp(-dt * (f.st === 'attack' ? 30 : 18)));
    m.root.rotation.y = this.yaw;
    const st = f.st;
    const entered = st !== this.lastSt;
    const rehit = (st === 'hitstun' || st === 'blockstun') && (f.stf || 0) > this.lastStf;
    const idleName = fam === 'skeleton' ? 'Idle_Combat' : 'Unarmed_Idle';
    const prog = (total) => 1 - (f.stf || 0) / total;
    let lunge = 0;
    switch (st) {
      case 'attack': {
        const mv = movesFor(f.id)[f.mv];
        if (!mv) { this.play(idleName); break; }
        const name = attackClipName(f.id, f.mv);
        const clip = clipNamed(fam, name);
        const imp = impactOf(fam, name, clip);
        const at = Math.max(1, firstHitFrame(mv));
        const mf = f.mf || 0;
        // impact of the animation lands exactly on the frame the move becomes active
        const time = mf <= at ? (mf / at) * imp : imp + ((mf - at) / Math.max(1, mv.total - at)) * (clip.duration - imp);
        this.play(name, { loop: false, time, fade: 0.06, restart: entered || mf < this.lastMf });
        // short chibi limbs: lunge the body forward so the strike visibly reaches the distance the
        // simulation hits at — builds up to the impact frame, holds while active, eases back after
        const h = mv.hits && mv.hits[0];
        if (h) {
          // close the distance only up to the target's visible surface (chibi bodies are wide)
          const animReach = reachOf(fam, name, m.H);
          let gap = Math.max(0, h.reach + h.radius * 0.4 - animReach);
          if (extra.tgtDist !== undefined) gap = Math.min(gap, Math.max(0, extra.tgtDist - 0.3 * (m.H / 1.82) - animReach));
          const end = at + (h.len || 2);
          const k = mf < at ? smoothstep((mf - at * 0.35) / (at * 0.65)) : mf <= end ? 1 : 1 - smoothstep((mf - end) / 12);
          lunge = gap * k;
        }
        break;
      }
      case 'idle':
        if (f.guard === 1) this.play('Blocking', { fade: 0.08 });
        else if (f.walking === 2) this.play(f.strafe > 0 ? 'Running_Strafe_Left' : 'Running_Strafe_Right', { speed: 0.85 }); // circling the target
        else if (f.walking > 0) this.play('Walking_A', { speed: 1.35 });
        else if (f.walking < 0) this.play('Walking_Backwards', { speed: 1.2 });
        else this.play(idleName);
        break;
      case 'crouch': this.play('PickUp', { time: crouchTime(fam), fade: 0.1 }); break;
      case 'blockstun': this.play('Block_Hit', { loop: false, restart: entered || rehit, fade: 0.05 }); break;
      case 'hitstun': case 'parried': case 'wall':
        this.play((f.stf + f.slot) % 2 ? 'Hit_A' : 'Hit_B', { loop: false, restart: entered || rehit, fade: 0.04, speed: 1.3 }); break;
      case 'ultVictim': this.play('Hit_A', { speed: 1.8 }); break;
      case 'dizzy': this.play('Hit_B', { speed: 0.45 }); break;
      case 'thrown': this.play('Hit_B', { loop: false, speed: 0.6 }); break;
      case 'air': case 'ko': this.play('Death_A', { loop: false, speed: 1.35, fade: 0.08 }); break;
      case 'down': if (this.cur !== 'Death_A') this.play('Lie_Idle'); break;
      case 'getup': { const c = clipNamed(fam, 'Lie_StandUp'); this.play('Lie_StandUp', { time: prog(22) * c.duration, fade: 0.08 }); break; }
      case 'sidestep': { const n = (f.ssDir || 1) > 0 ? 'Dodge_Left' : 'Dodge_Right'; this.play(n, { time: prog(18) * clipNamed(fam, n).duration, fade: 0.06 }); break; }
      case 'dash': this.play('Running_A', { speed: 1.5, fade: 0.08 }); break;
      case 'backdash': this.play('Dodge_Backward', { time: prog(20) * clipNamed(fam, 'Dodge_Backward').duration, fade: 0.06 }); break;
      case 'prejump': this.play('Jump_Start', { loop: false, speed: 2, fade: 0.06 }); break;
      case 'jump': this.play('Jump_Idle', { fade: 0.1 }); break;
      case 'land': this.play('Jump_Land', { loop: false, speed: 1.6, fade: 0.06 }); break;
      case 'throwing': this.play('Throw', { time: Math.min(1, (extra.throwT || 0) / 30) * clipNamed(fam, 'Throw').duration, fade: 0.06 }); break;
      case 'ultSeq': {
        const ct = extra.cineT || 0;
        const name = ULT_CLIPS[Math.floor(ct / 9) % ULT_CLIPS.length];
        const c = clipNamed(fam, name);
        this.play(name, { time: ((ct % 9) / 9) * c.duration * 0.75, fade: 0.04 });
        break;
      }
      case 'charge': this.play('Spellcasting', { speed: 1.2 }); break;
      case 'power': this.play('Spellcast_Raise', { time: Math.min(1, (f.stf || 0) / 30) * clipNamed(fam, 'Spellcast_Raise').duration, fade: 0.06 }); break;
      case 'win': this.play('Cheer'); break;
      case 'lose': this.play('PickUp', { time: crouchTime(fam), fade: 0.3 }); break;
      case 'intro': this.play(fam === 'skeleton' ? 'Taunt' : 'Cheer', { loop: false, speed: 1.1 }); break;
      default: this.play(idleName);
    }
    this.lastSt = st; this.lastStf = f.stf || 0; this.lastMf = f.mf || 0;
    this.lunge = (this.lunge || 0) + (lunge - (this.lunge || 0)) * (1 - Math.exp(-dt * 30));
    m.model.position.z = this.lunge;
    m.mixer.update(dt);
    // hit flash
    if (this.flash > 0) {
      this.flash -= dt;
      const v = Math.max(0, this.flash / 0.12);
      for (const mt of m.mats) mt.emissive.setRGB(v * 0.45, v * 0.16, v * 0.1);
    }
    m.model.visible = !(f.invuln > 0 && f.st === 'attack' && Math.floor(t * 30) % 2 === 0 && this.def.id === 'shadowstep');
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
    this.applyLevel(q === 'high' ? 0 : 3);
  }
  // Quality ladder (adaptive: the game steps down by itself when frames take too long)
  //  0: sharp (up to 1.75x), shadows, bloom   1: 1.5x, shadows   2: 1.25x, small shadows
  //  3: 1x, no shadows                          4: 0.8x, no shadows
  applyLevel(level) {
    this.level = Math.max(0, Math.min(4, level));
    const mobile = matchMedia('(pointer: coarse)').matches;
    const dpr = window.devicePixelRatio || 1;
    const cap = [mobile ? 1.5 : 1.75, 1.5, 1.25, 1, 0.8][this.level];
    this.renderer.setPixelRatio(Math.min(dpr, cap));
    const shadows = this.level <= 2;
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); });
    }
    const key = this.arena && this.arena.key;
    if (key && key.shadow) { const sz = this.level >= 2 ? 1024 : 2048; if (key.shadow.mapSize.x !== sz) { key.shadow.mapSize.set(sz, sz); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } } }
    this.composer = null;
    if (this.level === 0) {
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
    for (const o of this.matchObjs || []) this.scene.remove(o);
    this.matchObjs = [];
    for (const o of (this.loots || new Map()).values()) this.scene.remove(o);
    this.loots = new Map();
    this.markers = [];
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
    this.camera.fov = this.portrait ? 58 : 40; this.camera.updateProjectionMatrix();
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
      const view = new FighterView(this.scene, { slot: i, id: f.id, skin: f.skin, outfit: f.outfit, boss: f.boss, effect: f.effect, victory: f.victory, custom: f.custom, fx: 0, fz: 1 });
      let x = n === 1 ? (sneaker ? -0.15 : 0) : (i === 0 ? -1.3 : 1.3);
      let z = 0;
      let fx = n === 1 ? 0.25 : (i === 0 ? 0.55 : -0.55);
      if (n > 2) { const k = i - (n - 1) / 2; x = k * 1.15; z = -Math.abs(k) * 0.45; fx = -k * 0.25; }
      view.home = { x, z, fx, fz: 1 };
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
  setupMatch({ arena, arenaSkin, fighters, you = -1 }) {
    this.clearWorld();
    this.mode = 'match';
    this.arena = buildArena(this.scene, arena, arenaSkin);
    this.views = fighters.map((f) => new FighterView(this.scene, f));
    this.cineT = 0;
    this.koT = 0;
    this.lastHitLevel = fighters.map(() => 'mid');
    this.camPos.set(0, 2.2, 9);
    this.camLook.set(0, 1, 0);
    this.you = you;
    this.loots = new Map();
    // ground ring under each fighter: gold for you, team colour (sneaker glow) for everyone else in brawls
    this.markers = this.views.map((v, i) => {
      if (fighters.length <= 2 && i !== you) return null;
      const col = i === you ? '#ffd24a' : v.model.colors.glow;
      const m = new THREE.Mesh(new THREE.RingGeometry(0.42, i === you ? 0.52 : 0.47, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: i === you ? 0.85 : 0.45, toneMapped: false, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      this.scene.add(m);
      this.matchObjs.push(m);
      return m;
    });
    this.auras = this.views.map(() => null);
  }

  // world -> screen pixels (for name tags); null when behind the camera
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
  }
  headPos(i) {
    const v = this.views[i];
    if (!v) return null;
    const p = new THREE.Vector3();
    v.model.J.head.getWorldPosition(p);
    return p;
  }

  lootMesh(it) {
    const L = LOOT[it.k];
    const g = new THREE.Group();
    const col = new THREE.Color(L.color);
    const sn = buildSneakerLow({ upper: L.color, accent: '#111111', sole: '#f2f2f2', lace: '#ffffff', glow: L.color }, 'low', 0.9);
    sn.position.y = 0.55;
    g.add(sn);
    const box = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), new THREE.MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.55, toneMapped: false }));
    box.position.y = 0.6; g.add(box);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 3.2, 20, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.12, toneMapped: false, side: THREE.DoubleSide, depthWrite: false }));
    beam.position.y = 1.6; g.add(beam);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
    const light = new THREE.PointLight(col, 3, 4); light.position.y = 0.8; g.add(light);
    g.userData = { sn, box, ring, col: L.color };
    this.scene.add(g);
    return g;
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
        case 'burst': {
          const c = e.color || '#ffffff';
          this.rings.spawn(e.x, 0.05, e.z, { color: c, size: e.r * 2, life: 0.55 });
          this.rings.spawn(e.x, 0.9, e.z, { color: c, size: e.r * 1.6, life: 0.4 });
          this.particles.emit(e.x, 0.3, e.z, { n: 70, color: c, speed: e.r * 2.4, size: 0.2, life: 0.6, up: 1.5, grav: 3 });
          this.shake.add(0.22);
          break;
        }
        case 'power': {
          const v = this.views[e.who];
          if (!v) break;
          const p = v.model.root.position;
          for (let i = 0; i < 3; i++) this.rings.spawn(p.x, 0.05 + i * 0.6, p.z, { color: e.color, size: 1.6 + i * 0.5, life: 0.7 });
          this.particles.emit(p.x, 1, p.z, { n: 80, color: e.color, speed: 3, size: 0.18, life: 0.8, up: 3 });
          break;
        }
        case 'powerReady': {
          const v = this.views[e.who];
          if (!v) break;
          const p = v.model.root.position;
          this.rings.spawn(p.x, 0.05, p.z, { color: POWERS[v.def.id].color, size: 1.4, life: 0.5 });
          break;
        }
        case 'loot': {
          const c = LOOT[e.k].color;
          this.particles.emit(e.x, 0.6, e.z, { n: 50, color: c, speed: 3, size: 0.16, life: 0.7, up: 2.5 });
          this.rings.spawn(e.x, 0.05, e.z, { color: c, size: 2.2, life: 0.5 });
          break;
        }
        case 'lootDrop': {
          const c = LOOT[e.k].color;
          this.particles.emit(e.x, 3, e.z, { n: 30, color: c, speed: 1.5, size: 0.14, life: 1, grav: 4 });
          break;
        }
        case 'shieldBreak': {
          const v = this.views[e.who];
          if (!v) break;
          const p = v.model.root.position;
          this.particles.emit(p.x, 1, p.z, { n: 40, color: '#7cf29a', speed: 4, size: 0.16, life: 0.5 });
          break;
        }
        case 'elim': {
          const v = this.views[e.who];
          if (!v) break;
          const p = v.model.root.position;
          this.particles.emit(p.x, 1, p.z, { n: 60, color: v.trailColor, speed: 4, size: 0.2, life: 0.8, up: 2 });
          this.shake.add(0.2);
          break;
        }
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
    if (key && this.mode === 'match' && this.views.length >= 2) {
      let mx = 0, mz = 0;
      for (const v of this.views) { mx += v.model.root.position.x; mz += v.model.root.position.z; }
      mx /= this.views.length; mz /= this.views.length;
      key.position.set(mx + key.userData.off.x, key.userData.off.y, mz + key.userData.off.z);
      key.target.position.set(mx, 0, mz);
    }
  }

  frameShowcase(dt, t) {
    const s = this.show;
    for (const v of this.views) {
      const h = v.home;
      const age = t - v.introStart;
      const fake = { slot: v.slot, id: v.def.id, x: h.x, y: 0, z: h.z, fx: h.fx, fz: h.fz, st: v.anim === 'win' ? 'win' : 'idle', stf: 0, guard: 0, walking: 0, crouch: false };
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
    if (s.vs) { const wide = this.views.length > 2 ? 1 + (this.views.length - 2) * 0.28 : 1; target = new THREE.Vector3(Math.sin(ang) * 1.2, 1.5, 5.5 * wide); look = new THREE.Vector3(0, 1.1, 0); }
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
    // fighters
    s.f.forEach((f, i) => {
      const v = this.views[i];
      const tg = s.f[f.tgt];
      const extra = { tgtDist: tg && tg !== f ? Math.hypot(tg.x - f.x, tg.z - f.z) : undefined, lastHitLevel: this.lastHitLevel[i], victory: v.victory, introT: s.phase === 'intro' ? (s.pf / 170) * 1.4 : 2, throwT: s.throwSeq && s.throwSeq.attacker === i ? s.throwSeq.t : 0, cineT: s.cine ? s.cine.t : 0 };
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
          for (let k = 0; k < 3; k++) { const sn = buildSneakerLow(v.model.colors, v.def.sneaker.style, 0.8); sn.userData.k = k; v.dizzy.add(sn); }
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
      // charging: energy rising around the body; full power: a steady glow at the feet
      const pc = POWERS[f.id].color;
      if (f.st === 'charge') {
        for (let k = 0; k < 3; k++) { const a = Math.random() * Math.PI * 2, r = 0.5 + Math.random() * 0.3; this.particles.emit(p.x + Math.cos(a) * r, 0.05, p.z + Math.sin(a) * r, { n: 1, color: pc, speed: 0.1, size: 0.12, life: 0.7, up: 2.6 }); }
        if (Math.random() < 0.08) this.rings.spawn(p.x, 0.04, p.z, { color: pc, size: 1.2, life: 0.4 });
      } else if (f.power >= 100 && !f.out && Math.random() < 0.35) {
        const a = Math.random() * Math.PI * 2;
        this.particles.emit(p.x + Math.cos(a) * 0.45, 0.05, p.z + Math.sin(a) * 0.45, { n: 1, color: pc, speed: 0.1, size: 0.09, life: 0.6, up: 1.2 });
      }
      // active power / loot buffs
      if (f.pw && f.pw.t > 0 && Math.random() < 0.5) this.particles.emit(p.x + (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 1.5, p.z + (Math.random() - 0.5) * 0.6, { n: 1, color: pc, speed: 0.3, size: 0.1, life: 0.5, up: 0.8 });
      if (f.lb && f.lb.t > 0 && Math.random() < 0.4) this.particles.emit(p.x + (Math.random() - 0.5) * 0.7, 0.2 + Math.random() * 1.6, p.z + (Math.random() - 0.5) * 0.7, { n: 1, color: LOOT[f.lb.k].color, speed: 0.2, size: 0.09, life: 0.5, up: 0.6 });
      // shield bubble
      let aura = this.auras && this.auras[i];
      const wantShield = f.lb && f.lb.k === 'shield' && f.lb.t > 0 && f.shield > 0;
      if (wantShield && !aura) {
        aura = new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 16), new THREE.MeshBasicMaterial({ color: '#7cf29a', transparent: true, opacity: 0.16, toneMapped: false, depthWrite: false }));
        aura.scale.y = 1.25;
        this.scene.add(aura); this.matchObjs.push(aura); this.auras[i] = aura;
      }
      if (aura) { aura.visible = wantShield; aura.position.set(p.x, 1.0 + f.y, p.z); aura.material.opacity = 0.1 + 0.06 * Math.sin(t * 8); }
      const mk = this.markers && this.markers[i];
      if (mk) { mk.position.set(p.x, 0.025, p.z); mk.visible = !f.out; }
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

    // loot drops
    const lseen = new Set();
    for (const it of s.loot || []) {
      lseen.add(it.id);
      let o = this.loots.get(it.id);
      if (!o) { o = this.lootMesh(it); this.loots.set(it.id, o); }
      o.position.set(it.x, Math.sin(t * 3 + it.id) * 0.06, it.z);
      o.userData.sn.rotation.y = t * 2;
      o.userData.box.rotation.y = -t * 1.3; o.userData.box.rotation.x = t * 0.7;
      o.visible = it.t > 120 || Math.floor(t * 8) % 2 === 0; // blink before it disappears
      if (Math.random() < 0.15) this.particles.emit(it.x + (Math.random() - 0.5) * 0.5, 0.1, it.z + (Math.random() - 0.5) * 0.5, { n: 1, color: o.userData.col, speed: 0.1, size: 0.08, life: 0.8, up: 1.5 });
    }
    for (const [id, o] of this.loots) if (!lseen.has(id)) { this.scene.remove(o); this.loots.delete(id); }

    // camera: frame every fighter still standing
    const live = s.f.filter((f) => !f.out);
    const cam = live.length ? live : s.f;
    let maxY = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const f of cam) { x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); z0 = Math.min(z0, f.z); z1 = Math.max(z1, f.z); maxY = Math.max(maxY, f.y); }
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; // centre of the group, so everyone fits
    let sep = 0;
    for (let i = 0; i < cam.length; i++) for (let j = i + 1; j < cam.length; j++) sep = Math.max(sep, Math.hypot(cam[i].x - cam[j].x, cam[i].z - cam[j].z));
    const n = s.camN;
    const many = cam.length > 2;
    let dist = Math.min(many ? 15 : 10, Math.max(this.portrait ? 6 : 4.8, 3.1 + sep * (many ? 1.15 : 1.0)));
    if (this.portrait) dist *= 1.25;
    // stay inside the arena walls: trade lost distance for height (a steeper, top-down view)
    let lift = 0;
    const CR = 11.8, mn = mx * n.x + mz * n.z;
    const dmax = -mn + Math.sqrt(Math.max(0, mn * mn - (mx * mx + mz * mz) + CR * CR));
    if (dist > dmax) { lift = (dist - dmax) * 0.5; dist = Math.max(2.5, dmax); }
    const wantFov = (this.portrait ? 58 : 40) + (many ? Math.min(14, sep * 1.2) : 0);
    if (Math.abs(this.camera.fov - wantFov) > 0.05) { this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, dt * 2); this.camera.updateProjectionMatrix(); }
    let target = new THREE.Vector3(mx + n.x * dist, 1.45 + lift + sep * (many ? 0.16 : 0.07) + maxY * 0.4, mz + n.z * dist);
    let look = new THREE.Vector3(mx, 1.0 + maxY * 0.4, mz);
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
      const cnt = Math.min(s.f.length, 4);
      const wi = Math.min(cnt - 1, Math.floor(k * cnt));
      const who = s.f[wi];
      const ang = Math.atan2(who.fx, who.fz) + (wi % 2 ? 0.3 : -0.3);
      target = new THREE.Vector3(who.x + Math.sin(ang) * 2.6, 1.5, who.z + Math.cos(ang) * 2.6);
      look = new THREE.Vector3(who.x, 1.25, who.z);
      rate = (k * cnt) % 1 < 0.1 ? 30 : 4;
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
