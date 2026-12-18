// Procedural arenas, all built around sneakers and the Asian Footwears Championship.
// Kept deliberately clean: realistic floors, neutral light, a few strong set pieces.
import * as THREE from 'three';
import { ARENA_RADIUS } from '../../shared/core.js';
import { ROSTER } from '../../shared/fighters.js';
import { buildSneaker, buildSneakerLow, mat } from './models.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BRAND } from '../brand.js';

export const ARENAS = {
  flagship: { name: 'AF FLAGSHIP STORE', desc: 'The Asian Footwears flagship — bright oak floors and walls of sneakers.', sky: '#a89f92', floor: 'oak', ring: '#b8860b', key: '#fff4e4', sky2: '#ffffff', ground: '#8a7a66', music: 0 },
  market: { name: 'ROOFTOP AT DUSK', desc: 'A city rooftop at sunset. Concrete, skyline and limited drops.', sky: 'dusk', floor: 'concrete', ring: '#ff7a3d', key: '#ffd7b0', sky2: '#ffd9c0', ground: '#5a5560', music: 1 },
  factory: { name: 'SOLE PRESS FACTORY', desc: 'Where the soles are pressed. Steel, conveyors and shoe boxes.', sky: '#3a342e', floor: 'factory', ring: '#ff8a2a', key: '#ffe6c8', sky2: '#f2e6d8', ground: '#5a5048', music: 2 },
  dome: { name: 'CHAMPIONSHIP DOME', desc: 'Sold-out stadium. The Golden Sneaker trophy waits on its pedestal.', sky: '#141a28', floor: 'court', ring: '#1f6feb', key: '#ffffff', sky2: '#e8f0ff', ground: '#4a4a52', music: 3 },
  throne: { name: 'THE OBSIDIAN THRONE', desc: "EMPEROR SOLE's hall. A giant golden sneaker throne. Final boss arena.", sky: '#1e1512', floor: 'marble', ring: '#d4a017', key: '#ffe2b8', sky2: '#ffe8cc', ground: '#4a3830', music: 4 },
};
export const ARENA_SKIN = {
  'arena-night': { base: 'flagship', sky: '#2a2a34', key: '#e6ecff', sky2: '#dfe6ff', ground: '#444455', ring: '#3a7bd5', night: true },
  'arena-gold': { base: 'dome', ring: '#d4a017', key: '#fff3d6', sky2: '#fff0d0' },
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function textPlane(text, { w = 4, h = 1, color = '#fff', bg = null, font = 'bold 110px Bebas Neue, Oswald, Impact, sans-serif', sub = null, lit = false }) {
  const tex = canvasTex(1024, 256, (g, W, H) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(text, W / 2, sub ? H * 0.42 : H / 2);
    if (sub) { g.font = 'bold 44px Oswald, Impact, sans-serif'; g.globalAlpha = 0.85; g.fillText(sub, W / 2, H * 0.82); }
  });
  const m = lit
    ? new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7, side: THREE.DoubleSide })
    : new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

// ---------- floors ----------
function floorTexture(kind, ring) {
  seed = 11;
  return canvasTex(2048, 2048, (g, W, H) => {
    if (kind === 'oak' || kind === 'court') {
      const base = kind === 'oak' ? [196, 160, 118] : [214, 176, 128];
      const pw = 96;
      for (let x = 0; x < W; x += pw) {
        let y = -rnd() * 600;
        while (y < H) {
          const len = 500 + rnd() * 700;
          const k = 0.88 + rnd() * 0.2;
          g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
          g.fillRect(x, y, pw, len);
          // grain
          g.globalAlpha = 0.12;
          for (let i = 0; i < 14; i++) {
            g.strokeStyle = rnd() > 0.5 ? '#5a3a1a' : '#f5deb8';
            g.lineWidth = 1 + rnd() * 2;
            const gx = x + rnd() * pw;
            g.beginPath(); g.moveTo(gx, y); g.bezierCurveTo(gx + (rnd() - 0.5) * 20, y + len * 0.3, gx + (rnd() - 0.5) * 20, y + len * 0.7, gx + (rnd() - 0.5) * 10, y + len); g.stroke();
          }
          g.globalAlpha = 0.5;
          g.fillStyle = '#3a2614';
          g.fillRect(x, y, pw, 2);
          g.globalAlpha = 1;
          y += len;
        }
        g.globalAlpha = 0.45; g.fillStyle = '#3a2614'; g.fillRect(x, 0, 2, H); g.globalAlpha = 1;
      }
    } else if (kind === 'concrete' || kind === 'factory') {
      g.fillStyle = kind === 'concrete' ? '#8d8a86' : '#7a756e';
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 2600; i++) {
        const r = 4 + rnd() * 40;
        g.globalAlpha = 0.035 + rnd() * 0.04;
        g.fillStyle = rnd() > 0.5 ? '#ffffff' : '#000000';
        g.beginPath(); g.arc(rnd() * W, rnd() * H, r, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 0.35; g.strokeStyle = '#4a4744'; g.lineWidth = 3;
      const step = kind === 'concrete' ? 256 : 512;
      for (let x = 0; x <= W; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      for (let y = 0; y <= H; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      if (kind === 'factory') {
        // safety lines
        g.globalAlpha = 0.8; g.strokeStyle = '#e0b020'; g.lineWidth = 18;
        g.strokeRect(70, 70, W - 140, H - 140);
      }
      g.globalAlpha = 1;
    } else if (kind === 'marble') {
      g.fillStyle = '#2a2422'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 70; i++) {
        g.globalAlpha = 0.08 + rnd() * 0.12;
        g.strokeStyle = rnd() > 0.3 ? '#d8cfc4' : '#b08a4a';
        g.lineWidth = 1 + rnd() * 3;
        let x = rnd() * W, y = rnd() * H;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (rnd() - 0.3) * 260; y += (rnd() - 0.5) * 260; g.lineTo(x, y); }
        g.stroke();
      }
      g.globalAlpha = 0.5; g.strokeStyle = '#120e0c'; g.lineWidth = 4;
      for (let x = 0; x <= W; x += 512) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      for (let y = 0; y <= H; y += 512) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.globalAlpha = 1;
    }
    // fighting circle and a subtle brand mark
    const cx = W / 2, cy = H / 2;
    g.strokeStyle = ring; g.globalAlpha = 0.85; g.lineWidth = 16;
    g.beginPath(); g.arc(cx, cy, W * 0.445, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 0.35; g.lineWidth = 6;
    g.beginPath(); g.arc(cx, cy, W * 0.15, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = kind === "marble" ? 0.12 : 0.17; g.fillStyle = ring;
    g.font = 'bold 150px Bebas Neue, Oswald, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(BRAND.name.toUpperCase(), cx, cy - 30);
    g.font = 'bold 60px Oswald, Impact, sans-serif';
    g.fillText('SOLE FIGHTERS CHAMPIONSHIP', cx, cy + 70);
    g.globalAlpha = 1;
  });
}

function skyTexture(top, mid, bottom) {
  const t = canvasTex(16, 512, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, top); gr.addColorStop(0.55, mid); gr.addColorStop(1, bottom);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

export function buildArena(scene, id, skinId) {
  const base = ARENAS[id] || ARENAS.flagship;
  const cfg = { ...base, ...(skinId && ARENA_SKIN[skinId] && ARENA_SKIN[skinId].base === id ? ARENA_SKIN[skinId] : {}) };
  const group = new THREE.Group();
  const updaters = [];
  if (cfg.sky === 'dusk') {
    scene.background = skyTexture('#2b3a67', '#c77a63', '#f3b27a');
    scene.fog = new THREE.Fog('#d79a7a', 30, 90);
  } else {
    scene.background = new THREE.Color(cfg.sky);
    scene.fog = new THREE.Fog(cfg.sky, 24, 60);
  }

  // lights: soft sky/ground fill + one shadow-casting key that follows the fighters
  group.add(new THREE.HemisphereLight(cfg.sky2, cfg.ground, 0.45));
  const key = new THREE.DirectionalLight(cfg.key, 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const sc = key.shadow.camera;
  sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6; sc.near = 1; sc.far = 30;
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 3;
  key.userData.off = new THREE.Vector3(3.5, 10, 5);
  key.position.copy(key.userData.off);
  group.add(key, key.target);

  // floor
  const floorTex = floorTexture(cfg.floor, cfg.ring);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 1.4, 96), new THREE.MeshStandardMaterial({ map: floorTex, roughness: cfg.floor === 'marble' ? 0.22 : cfg.floor === 'court' ? 0.35 : 0.6, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);
  const outerCol = { oak: '#7d6a55', concrete: '#6f6c69', factory: '#57524c', court: '#2a2f3a', marble: '#1a1614' }[cfg.floor];
  const outer = new THREE.Mesh(new THREE.RingGeometry(ARENA_RADIUS + 1.4, 60, 96), new THREE.MeshStandardMaterial({ color: outerCol, roughness: 0.85 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.005; outer.receiveShadow = true;
  group.add(outer);
  // a low padded edge around the ring
  const edge = new THREE.Mesh(new THREE.TorusGeometry(ARENA_RADIUS + 0.55, 0.07, 10, 128), new THREE.MeshStandardMaterial({ color: cfg.ring, roughness: 0.45, emissive: cfg.ring, emissiveIntensity: 0.25 }));
  edge.rotation.x = Math.PI / 2; edge.position.y = 0.06; edge.receiveShadow = true;
  group.add(edge);

  const builders = { flagship: flagshipDecor, market: marketDecor, factory: factoryDecor, dome: domeDecor, throne: throneDecor };
  (builders[id] || flagshipDecor)(group, cfg, updaters);
  // environment reflections stay subtle on set pieces so the fighters stand out
  group.traverse((o) => { if (o.isMesh && o.material && 'envMapIntensity' in o.material) o.material.envMapIntensity = o.material.metalness > 0.5 ? 0.8 : 0.3; });
  mergeArena(group);
  scene.add(group);
  return {
    group, cfg, key,
    update(dt, t) { for (const u of updaters) u(dt, t); },
    dispose() { scene.remove(group); group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); },
  };
}

function shoeBox(i) {
  const g = new THREE.Group();
  const boxM = mat(i % 2 ? '#c0392b' : '#e8e2d6', { rough: 0.75 });
  const lidM = mat('#1f1f22', { rough: 0.6 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.4), boxM);
  b.position.y = 0.11; b.castShadow = true; b.receiveShadow = true; g.add(b);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.06, 0.42), lidM);
  lid.position.y = 0.24; lid.castShadow = true; g.add(lid);
  return g;
}

// Bake all static decor of an arena into one mesh per distinct material (shadow flags and textures
// kept); animated pieces are flagged userData.dynamic and left alone. Hundreds of draw calls -> a few dozen.
function mergeArena(group) {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const remove = [];
  const visit = (o) => {
    if (o.userData.dynamic) return; // keep animated subtrees as they are
    if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material) && o.geometry.attributes.position) {
      const m = o.material;
      const key = [m.uuid === undefined ? '' : m.type, m.color && m.color.getHexString(), m.emissive && m.emissive.getHexString(), m.emissiveIntensity, m.roughness, m.metalness, m.side, m.transparent, m.opacity,
        m.map && m.map.uuid, m.envMapIntensity, o.castShadow, o.receiveShadow, m.depthWrite, m.toneMapped].join('|');
      let b = buckets.get(key);
      if (!b) { b = { mat: m, cast: o.castShadow, recv: o.receiveShadow, geos: [] }; buckets.set(key, b); }
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.clearGroups();
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
      b.geos.push(g);
      remove.push(o);
    }
    for (const c of o.children) visit(c);
  };
  for (const c of [...group.children]) visit(c);
  for (const o of remove) o.parent.remove(o);
  for (const b of buckets.values()) {
    if (b.geos.length < 2) { // nothing gained: put the single mesh back as-is
      const mesh = new THREE.Mesh(b.geos[0], b.mat); mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; group.add(mesh); continue;
    }
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.recv;
    group.add(mesh);
  }
}

// Merge every mesh under `src` into one mesh per distinct material look (static decor only):
// hundreds of draw calls become a handful.
function mergeStatic(src, into) {
  src.updateMatrixWorld(true);
  const buckets = new Map();
  src.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    const key = [m.type, m.color && m.color.getHexString(), m.emissive && m.emissive.getHexString(), m.emissiveIntensity, m.roughness, m.metalness, m.side].join('|');
    let b = buckets.get(key);
    if (!b) { b = { mat: m, geos: [] }; buckets.set(key, b); }
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups();
    g.applyMatrix4(o.matrixWorld);
    b.geos.push(g);
  });
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = false; mesh.receiveShadow = false;
    into.add(mesh);
  }
}

function sneakerWall(group, radius, from, to, rows, cfg) {
  const wallM = mat(cfg.night ? '#3a3a46' : '#b9b0a3', { rough: 0.9 });
  const shelfM = mat(cfg.night ? '#22222a' : '#c9a77c', { rough: 0.55 });
  const lightM = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff4e0', emissiveIntensity: 1.2 });
  const colorways = ROSTER.flatMap((f) => f.sneaker.colorways.map((c) => [c, f.sneaker.style]));
  let n = 0;
  const cols = 11;
  const shoes = new THREE.Group(); // built low-detail, then merged into a few meshes (one per material)
  for (let r = 0; r < rows; r++) {
    const y = 1.2 + r * 0.95;
    for (let c = 0; c < cols; c++) {
      const a = from + ((to - from) * (c + 0.5)) / cols;
      const [col, style] = colorways[n++ % colorways.length];
      const s = buildSneakerLow(col, style, 1.7, 1, 'tiny');
      s.position.set(Math.cos(a) * radius, y + 0.17, Math.sin(a) * radius);
      s.rotation.y = -a - Math.PI / 2 + 0.6;
      shoes.add(s);
    }
    const shelf = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.2, radius + 0.2, 0.05, 64, 1, true, -to + Math.PI / 2, to - from), shelfM);
    shelf.position.y = y; shelf.material.side = THREE.DoubleSide;
    group.add(shelf);
    const strip = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.45, radius + 0.45, 0.02, 64, 1, true, -to + Math.PI / 2, to - from), lightM);
    strip.position.y = y + 0.85; strip.material.side = THREE.DoubleSide;
    group.add(strip);
  }
  mergeStatic(shoes, group);
  const hgt = rows * 0.95 + 2.4;
  const back = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.5, radius + 0.5, hgt, 64, 1, true, -to + Math.PI / 2, to - from), wallM);
  back.position.y = hgt / 2;
  back.material.side = THREE.DoubleSide;
  back.receiveShadow = true;
  group.add(back);
}

function banner(group, text, sub, x, y, z, ry, w, color, bg) {
  const b = textPlane(text, { w, h: w / 4, color, bg, sub, lit: true });
  b.position.set(x, y, z);
  b.rotation.y = ry;
  group.add(b);
  return b;
}

function crowdTexture(dark) {
  seed = 5;
  const t = canvasTex(2048, 256, (g, W, H) => {
    g.fillStyle = dark; g.fillRect(0, 0, W, H);
    const cols = ['#d9d4cc', '#3b5fa8', '#b23a3a', '#2c2c30', '#e0b04a', '#6c8f6c', '#8a8aa0'];
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 160; i++) {
        const x = (i + rnd() * 0.6) * (W / 160), y = 70 + row * 70 + rnd() * 8;
        g.fillStyle = cols[(rnd() * cols.length) | 0];
        g.beginPath(); g.ellipse(x, y + 26, 8, 22, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = ['#e0b896', '#8d5a3b', '#c99a6e', '#5a3a26'][(rnd() * 4) | 0];
        g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
      }
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  return t;
}

function flagshipDecor(group, cfg) {
  sneakerWall(group, 12.5, Math.PI * 1.08, Math.PI * 1.92, 3, cfg);
  sneakerWall(group, 12.5, Math.PI * 0.08, Math.PI * 0.92, 3, cfg);
  banner(group, BRAND.name.toUpperCase(), 'FLAGSHIP STORE', 0, 4.6, -12.2, 0, 5, cfg.night ? '#ffffff' : '#1d1d1f', cfg.night ? 'rgba(30,30,40,0.9)' : 'rgba(255,255,255,0.95)');
  // ceiling with light panels
  const ceiling = new THREE.Mesh(new THREE.CircleGeometry(30, 48), mat(cfg.night ? '#1d1d24' : '#cfc8bd', { rough: 0.95 }));
  ceiling.rotation.x = Math.PI / 2; ceiling.position.y = 6.4;
  group.add(ceiling);
  const panelM = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff6e8', emissiveIntensity: cfg.night ? 0.7 : 0.9 });
  for (let i = -2; i <= 2; i++) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.04, 9), panelM);
    p.position.set(i * 3, 6.35, 0);
    group.add(p);
  }
  // display benches with boxed sneakers
  for (const sx of [-1, 1]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.8), mat(cfg.night ? '#2a2a33' : '#d9c3a5', { rough: 0.6 }));
    bench.position.set(sx * 7.5, 0.225, -8.4); bench.rotation.y = sx * 0.5; bench.castShadow = true; bench.receiveShadow = true;
    group.add(bench);
    for (let k = 0; k < 2; k++) { const b = shoeBox(k); b.position.set(sx * 7.5 + (k - 0.5) * 0.9 * Math.cos(sx * 0.5), 0.45, -8.4 + (k - 0.5) * 0.9 * -Math.sin(sx * 0.5)); b.rotation.y = sx * 0.5; group.add(b); }
  }
}

function marketDecor(group, cfg) {
  // distant skyline with lit windows
  const winTex = canvasTex(256, 512, (g, W, H) => {
    g.fillStyle = '#1d2235'; g.fillRect(0, 0, W, H);
    seed = 3;
    for (let y = 10; y < H; y += 22) for (let x = 10; x < W; x += 26) {
      if (rnd() > 0.55) { g.fillStyle = rnd() > 0.5 ? '#ffd49a' : '#f6e7c8'; g.globalAlpha = 0.5 + rnd() * 0.5; g.fillRect(x, y, 12, 12); }
    }
    g.globalAlpha = 1;
  });
  seed = 9;
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rnd() * 0.1;
    const r = 48 + rnd() * 14;
    const h = 10 + rnd() * 22;
    const w = 4 + rnd() * 4;
    const t = winTex.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / 5, h / 10);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 4), new THREE.MeshStandardMaterial({ color: '#2a3048', emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.45, roughness: 0.9 }));
    b.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
    b.lookAt(0, h / 2 - 2, 0);
    group.add(b);
  }
  // rooftop parapet
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 1.1, 96, 1, true), mat('#9a948c', { rough: 0.9 }));
  wall.position.y = 0.55; wall.material.side = THREE.DoubleSide; wall.receiveShadow = true;
  group.add(wall);
  const cap = new THREE.Mesh(new THREE.TorusGeometry(14, 0.12, 6, 96), mat('#b5afa6', { rough: 0.8 }));
  cap.rotation.x = Math.PI / 2; cap.position.y = 1.1;
  group.add(cap);
  // water tank and AC units
  const tank = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3, 24), mat('#6b5a48', { rough: 0.85 }));
  body.position.y = 4; body.castShadow = true; tank.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.75, 0.9, 24), mat('#4a3e33'));
  roof.position.y = 5.95; tank.add(roof);
  for (let k = 0; k < 4; k++) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.5, 8), mat('#3a3a3a', { metal: 0.6, rough: 0.5 })); leg.position.set(Math.cos(k * Math.PI / 2 + 0.78) * 1.2, 1.25, Math.sin(k * Math.PI / 2 + 0.78) * 1.2); tank.add(leg); }
  tank.position.set(-9, 0, -9); group.add(tank);
  for (const [x, z] of [[9.5, -7], [10.5, 4]]) {
    const ac = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 1.4), mat('#c9c5be', { rough: 0.6, metal: 0.3 }));
    ac.position.set(x, 0.5, z); ac.castShadow = true; group.add(ac);
  }
  // two signs on the parapet
  const s1 = textPlane(BRAND.name.toUpperCase(), { w: 5, h: 1.25, color: '#ffb347' });
  s1.position.set(0, 2.2, -13.9); group.add(s1);
  const s2 = textPlane('DROP NIGHT', { w: 4, h: 1, color: '#ff6b8b' });
  s2.position.set(0, 2.1, 13.9); s2.rotation.y = Math.PI; group.add(s2);
  // string lights (small warm bulbs)
  const bulbM = new THREE.MeshStandardMaterial({ color: '#fff1c8', emissive: '#ffd27a', emissiveIntensity: 2 });
  const bulbG = new THREE.SphereGeometry(0.05, 8, 6);
  const N = 90;
  const inst = new THREE.InstancedMesh(bulbG, bulbM, N);
  const d = new THREE.Object3D();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const sag = Math.abs(Math.sin(a * 5)) * 0.5;
    d.position.set(Math.cos(a) * 13.6, 3.6 - sag, Math.sin(a) * 13.6);
    d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
  }
  group.add(inst);
}

function factoryDecor(group, cfg, updaters) {
  const steel = mat('#7c7a78', { metal: 0.6, rough: 0.45 });
  const beamM = mat('#3d4a5c', { metal: 0.4, rough: 0.55 });
  // conveyor around the floor carrying shoe boxes
  const belt = new THREE.Mesh(new THREE.TorusGeometry(11.5, 0.45, 4, 96), mat('#2a2826', { rough: 0.8 }));
  belt.rotation.x = Math.PI / 2; belt.position.y = 0.85; belt.scale.z = 0.25; belt.receiveShadow = true;
  group.add(belt);
  const boxes = [];
  for (let i = 0; i < 18; i++) { const b = shoeBox(i); b.scale.setScalar(0.8); b.userData.dynamic = true; group.add(b); boxes.push(b); }
  updaters.push((dt, t) => boxes.forEach((b, i) => { const a = (i / boxes.length) * Math.PI * 2 + t * 0.06; b.position.set(Math.cos(a) * 11.5, 0.95, Math.sin(a) * 11.5); b.rotation.y = -a; }));
  // sole presses
  for (let i = 0; i < 2; i++) {
    const press = new THREE.Group();
    for (const x of [-1.6, 1.6]) { const col = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 0.5), steel); col.position.set(x, 3, 0); col.castShadow = true; press.add(col); }
    const head = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.8, 1.5), mat('#d4a017', { metal: 0.3, rough: 0.5 }));
    head.position.y = 4.5; head.castShadow = true; head.userData.dynamic = true; press.add(head);
    const soleS = new THREE.Shape(); soleS.absellipse(0, 0, 1.2, 0.45, 0, Math.PI * 2);
    const sole = new THREE.Mesh(new THREE.ExtrudeGeometry(soleS, { depth: 0.25, bevelEnabled: false }), mat('#e0603a', { rough: 0.6 }));
    sole.rotation.x = -Math.PI / 2; sole.position.y = 0.4; press.add(sole);
    const a = i === 0 ? Math.PI * 1.25 : Math.PI * 1.75;
    press.position.set(Math.cos(a) * 14, 0, Math.sin(a) * 14);
    press.lookAt(0, 0, 0);
    group.add(press);
    updaters.push((dt, t) => { head.position.y = 2.6 + Math.abs(Math.sin(t * 0.8 + i * 1.7)) * 1.9; });
  }
  // structural columns and roof beams
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9, 0.6), beamM);
    p.position.set(Math.cos(a) * 17, 4.5, Math.sin(a) * 17); p.castShadow = true;
    group.add(p);
  }
  for (let i = -2; i <= 2; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(36, 0.5, 0.4), beamM);
    b.position.set(0, 8.6, i * 6); group.add(b);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.5), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffe4c0', emissiveIntensity: 1.5 }));
    lamp.position.set(0, 8.3, i * 6); group.add(lamp);
  }
  const back = new THREE.Mesh(new THREE.CylinderGeometry(19, 19, 10, 64, 1, true), mat('#5a554e', { rough: 0.95 }));
  back.position.y = 5; back.material.side = THREE.BackSide; group.add(back);
  banner(group, 'SOLE PRESS NO.7', BRAND.name.toUpperCase() + ' MANUFACTURING', 0, 3.4, -18.5, 0, 7, '#f2e6d8', 'rgba(40,36,32,0.95)');
}

function domeDecor(group, cfg) {
  // tiered stands with a painted crowd
  const tex = crowdTexture('#1c2130');
  for (let r = 0; r < 5; r++) {
    const rad = 12.5 + r * 1.1;
    const step = new THREE.Mesh(new THREE.CylinderGeometry(rad + 0.55, rad + 0.55, 0.5, 96, 1, true), mat('#2a3142', { rough: 0.9 }));
    step.position.y = r * 0.9 + 0.25; step.material.side = THREE.DoubleSide; group.add(step);
    const t = tex.clone(); t.needsUpdate = true; t.offset.x = r * 0.13;
    const crowd = new THREE.Mesh(new THREE.CylinderGeometry(rad + 0.9, rad + 0.9, 1.2, 96, 1, true), new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, side: THREE.BackSide }));
    crowd.position.y = r * 0.9 + 1.1; group.add(crowd);
  }
  // big screens
  for (const [a, txt] of [[0, 'SOLE FIGHTERS'], [Math.PI, 'CHAMPIONSHIP']]) {
    const s = textPlane(txt, { w: 8, h: 2, color: '#ffffff', bg: 'rgba(16,28,52,1)', sub: BRAND.name.toUpperCase() });
    s.position.set(Math.sin(a) * 19, 8.5, Math.cos(a) * 19);
    s.lookAt(0, 8.5, 0);
    group.add(s);
  }
  // trophy: golden sneaker on a pedestal
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 1.5, 32), mat('#e8e4dc', { rough: 0.3 }));
  ped.position.set(0, 0.75, -10.6); ped.castShadow = true; group.add(ped);
  const gold = { upper: '#d4a017', accent: '#ffe27a', sole: '#b8860b', lace: '#fff1b8', glow: '#ffd700' };
  const trophy = buildSneakerLow(gold, 'high', 4);
  trophy.position.set(0, 1.95, -10.6);
  trophy.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.metalness = 1; o.material.roughness = 0.22; } });
  group.add(trophy);
  // roof and light rig
  const roof = new THREE.Mesh(new THREE.SphereGeometry(32, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat('#0f1420'));
  roof.material.side = THREE.BackSide; group.add(roof);
  const rig = new THREE.Mesh(new THREE.TorusGeometry(7, 0.12, 8, 64), mat('#2a2a2e', { metal: 0.7 }));
  rig.rotation.x = Math.PI / 2; rig.position.y = 9; group.add(rig);
  const lampM = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffffff', emissiveIntensity: 2 });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const l = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 0.3, 12), lampM); l.position.set(Math.cos(a) * 7, 8.8, Math.sin(a) * 7); group.add(l); }
}

function throneDecor(group, cfg, updaters) {
  const stone = mat('#3a302c', { rough: 0.35, metal: 0.1 });
  const goldM = mat('#d4a017', { metal: 0.95, rough: 0.28 });
  const big = buildSneakerLow({ upper: '#141416', accent: '#d4a017', sole: '#d4a017', lace: '#ffd24a', glow: '#ff7a2e' }, 'chunky', 16);
  big.rotation.y = Math.PI / 2;
  big.position.set(0, 1.3, -15.5);
  group.add(big);
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 5, 0.6, 48), stone);
  dais.position.set(0, 0.3, -15.5); dais.receiveShadow = true; group.add(dais);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 10, 20), stone);
    c.position.set(Math.cos(a) * 13.5, 5, Math.sin(a) * 13.5); c.castShadow = true;
    group.add(c);
    const capM = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.3, 1.5), goldM);
    capM.position.set(Math.cos(a) * 13.5, 10, Math.sin(a) * 13.5);
    group.add(capM);
    if (i % 2 === 0) {
      const bx = Math.cos(a) * 11.2, bz = Math.sin(a) * 11.2;
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.2, 10), goldM);
      stand.position.set(bx, 0.6, bz); group.add(stand);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.22, 0.35, 16), goldM);
      bowl.position.set(bx, 1.35, bz); group.add(bowl);
      const fire = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 12), new THREE.MeshStandardMaterial({ color: '#ffb347', emissive: '#ff7a1a', emissiveIntensity: 2.2, transparent: true, opacity: 0.9 }));
      fire.position.set(bx, 1.9, bz); fire.userData.dynamic = true; group.add(fire);
      updaters.push((dt, t) => { fire.scale.set(1 + Math.sin(t * 11 + i) * 0.06, 1 + Math.sin(t * 7 + i) * 0.15, 1); });
    }
  }
  const back = new THREE.Mesh(new THREE.CylinderGeometry(18, 18, 12, 64, 1, true), mat('#2a201c', { rough: 0.9 }));
  back.position.y = 6; back.material.side = THREE.BackSide; group.add(back);
  banner(group, 'EMPEROR SOLE', 'RULER OF THE OBSIDIAN THRONE', 0, 9, -17.5, 0, 8, '#ffd24a', 'rgba(30,18,14,0.95)');
}
