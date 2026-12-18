// Procedural fighters and sneakers (original designs).
// Each fighter is a single smooth skinned body (torso, arms, legs as continuous skinned tubes
// with anatomical cross-sections), a sculpted head with eyes, brows, nose, lips and ears,
// gloved fists, hair shells and clothing bands. The joint names and rest positions match the
// animation system in anim.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FIGHTERS } from '../../shared/fighters.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!opts.unique && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.65, metalness: opts.metal ?? 0.05, emissive: opts.emissive || '#000', emissiveIntensity: opts.ei ?? 1, flatShading: !!opts.flat });
  if (!opts.unique) matCache.set(key, m);
  return m;
}

// ---------- shared procedural textures ----------
let fabricTex = null;
function fabricBump() {
  if (fabricTex) return fabricTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const weave = ((x >> 1) + (y >> 1)) % 2 ? 150 : 110;
    const v = weave + (rnd() - 0.5) * 50;
    const i = (y * 256 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  fabricTex = new THREE.CanvasTexture(c);
  fabricTex.wrapS = fabricTex.wrapT = THREE.RepeatWrapping;
  return fabricTex;
}

function skinMaterial(color) {
  return new THREE.MeshPhysicalMaterial({
    color, roughness: 0.5, metalness: 0, sheen: 0.35, sheenRoughness: 0.5,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffcfb0'), 0.6), clearcoat: 0.06, clearcoatRoughness: 0.5, envMapIntensity: 0.7,
  });
}
function clothMaterial(color, { rough = 0.82, sheen = 0.6, bump = true } = {}) {
  return new THREE.MeshPhysicalMaterial({
    color, roughness: rough, metalness: 0, sheen, sheenRoughness: 0.7,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35), envMapIntensity: 0.6,
    bumpMap: bump ? fabricBump() : null, bumpScale: 0.35,
  });
}

function mesh(geo, material, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (parent) parent.add(m);
  return m;
}

export function skinColors(fid, skinId) {
  const f = FIGHTERS[fid];
  return f.sneaker.colorways.find((c) => c.id === skinId) || f.sneaker.colorways[0];
}

const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const gauss = (v, w) => Math.exp(-(v * v) / (w * w));

// Catmull-Rom sample of keyframed profiles: keys = [[y, ...values]] sorted by y descending.
function sampleProfile(keys, y) {
  if (y >= keys[0][0]) return keys[0].slice(1);
  const last = keys[keys.length - 1];
  if (y <= last[0]) return last.slice(1);
  let i = 0;
  while (i < keys.length - 2 && y < keys[i + 1][0]) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(keys.length - 1, i + 2)];
  const t = (k1[0] - y) / (k1[0] - k2[0]);
  const out = [];
  for (let j = 1; j < k1.length; j++) {
    const p0 = k0[j], p1 = k1[j], p2 = k2[j], p3 = k3[j];
    const t2 = t * t, t3 = t2 * t;
    out.push(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3));
  }
  return out;
}

// Weights along a vertical bone chain. chain: [{ idx, origin }] top to bottom (origin = joint height).
function chainWeights(y, chain, w = 0.035) {
  let i = chain.findIndex((c) => y >= c.origin);
  if (i < 0) i = chain.length - 1;
  const res = new Map([[chain[i].idx, 1]]);
  // blend with the bone above near this bone's top boundary
  if (i > 0) {
    const top = chain[i - 1].origin;
    if (top - y < w) { const f = 0.5 * (1 - (top - y) / w); res.set(chain[i].idx, 1 - f); res.set(chain[i - 1].idx, f); }
  }
  // blend with the bone below near this bone's own origin
  if (i + 1 < chain.length && y - chain[i].origin < w) {
    const f = 0.5 * (1 - (y - chain[i].origin) / w);
    res.set(chain[i].idx, (res.get(chain[i].idx) || 1) - f);
    res.set(chain[i + 1].idx, f);
  }
  return [...res.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
}

// Build a skinned tube from rings. ring: { y, cx, cz, rx, rzF, rzB, bump(a)->extra, m, w:[[bone,wt]] }
function skinnedTube(rings, segs, materials) {
  const S = segs;
  const pos = [], uv = [], si = [], sw = [], idx = [];
  let v = 0;
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    if (i > 0) v += Math.abs(rings[i - 1].y - r.y) * 6;
    for (let k = 0; k <= S; k++) {
      const a = (k / S) * Math.PI * 2;
      const s = Math.sin(a), c = Math.cos(a);
      const e = r.bump ? r.bump(a) : 0;
      const rz = c >= 0 ? r.rzF : r.rzB;
      pos.push(r.cx + s * (r.rx + e), r.y, r.cz + c * (rz + e));
      uv.push(k / S * 4, v);
      const w = r.w;
      for (let j = 0; j < 4; j++) { si.push(w[j] ? w[j][0] : 0); sw.push(w[j] ? w[j][1] : 0); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  // index with material groups (band material = material of its upper ring)
  let groupStart = 0, groupMat = rings[0].m;
  for (let i = 0; i < rings.length - 1; i++) {
    const m = rings[i].m;
    if (m !== groupMat) { geo.addGroup(groupStart, idx.length - groupStart, groupMat); groupStart = idx.length; groupMat = m; }
    for (let k = 0; k < S; k++) {
      const a = i * (S + 1) + k, b = a + 1, c = a + S + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  geo.addGroup(groupStart, idx.length - groupStart, groupMat);
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // weld the seam normals
  const n = geo.attributes.normal;
  for (let i = 0; i < rings.length; i++) {
    const a = i * (S + 1), b = a + S;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  const m = new THREE.SkinnedMesh(geo, materials);
  m.castShadow = true;
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

// ---------------- sneaker ----------------
// style: high | low | runner | chunky. Built along +Z (toe forward), origin at the ankle.
function footShape(len, width, heel = -0.085) {
  // top-view outline of a shoe, mapped so that shape y = -z (see rotation in extrudeUp)
  const toe = heel + len;
  const s = new THREE.Shape();
  const P = (x, z) => [x, -z];
  const hw = width / 2;
  s.moveTo(...P(0, heel));
  s.bezierCurveTo(...P(hw * 0.95, heel), ...P(hw * 0.92, heel + len * 0.18), ...P(hw * 0.86, heel + len * 0.35));
  s.bezierCurveTo(...P(hw * 0.8, heel + len * 0.5), ...P(hw * 1.08, heel + len * 0.68), ...P(hw * 1.02, heel + len * 0.82));
  s.bezierCurveTo(...P(hw * 0.95, toe + 0.005), ...P(-hw * 0.3, toe + 0.01), ...P(-hw * 0.85, heel + len * 0.86));
  s.bezierCurveTo(...P(-hw * 1.02, heel + len * 0.7), ...P(-hw * 0.82, heel + len * 0.5), ...P(-hw * 0.84, heel + len * 0.33));
  s.bezierCurveTo(...P(-hw * 0.9, heel + len * 0.16), ...P(-hw * 0.95, heel), ...P(0, heel));
  return s;
}
// detail level for sneakers: 'low' (feet in matches, shelves — about 8x fewer vertices) or 'high' (close-ups)
let SNEAKER_LOD = 'high';
function extrudeUp(shape, depth, bevel) {
  const low = SNEAKER_LOD !== 'high', tiny = SNEAKER_LOD === 'tiny';
  const g = new THREE.ExtrudeGeometry(shape, { depth, curveSegments: tiny ? 3 : low ? 7 : 20, bevelEnabled: !!bevel, bevelThickness: bevel ? bevel.t : 0, bevelSize: bevel ? bevel.s : 0, bevelSegments: bevel ? (low ? 1 : bevel.n || 3) : 0 });
  g.rotateX(-Math.PI / 2);
  return g;
}

// Lighter sneaker for gameplay distance: low-poly shapes, parts merged into one mesh per material.
// lod: 'low' (on fighters' feet) or 'tiny' (far-away shelves).
export function buildSneakerLow(colors, style = 'low', scale = 1, side = 1, lod = 'low') {
  SNEAKER_LOD = lod;
  let g;
  try { g = buildSneaker(colors, style, scale, side); } finally { SNEAKER_LOD = 'high'; }
  return mergeByMaterial(g);
}

// Collapse a group's meshes into one mesh per material (static parts only). Keeps the group's own transform.
export function mergeByMaterial(group) {
  const out = new THREE.Group();
  out.position.copy(group.position); out.quaternion.copy(group.quaternion); out.scale.copy(group.scale);
  group.position.set(0, 0, 0); group.quaternion.identity(); group.scale.set(1, 1, 1);
  group.updateMatrixWorld(true);
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    let b = buckets.get(o.material);
    if (!b) { b = { geos: [], cast: false }; buckets.set(o.material, b); }
    let gg = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
    if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2));
    gg.clearGroups();
    gg.applyMatrix4(o.matrixWorld);
    b.geos.push(gg);
    b.cast = b.cast || o.castShadow;
  });
  for (const [m, b] of buckets) {
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = b.cast;
    out.add(mesh);
  }
  return out;
}

export function buildSneaker(colors, style = 'low', scale = 1, side = 1) {
  const g = new THREE.Group();
  const upperM = new THREE.MeshStandardMaterial({ color: colors.upper, roughness: 0.5, metalness: 0.02 });
  const accentM = new THREE.MeshStandardMaterial({ color: colors.accent, roughness: 0.42, metalness: 0.05 });
  const soleM = new THREE.MeshStandardMaterial({ color: colors.sole, roughness: 0.62 });
  const laceM = new THREE.MeshStandardMaterial({ color: colors.lace, roughness: 0.75 });
  const glowM = new THREE.MeshStandardMaterial({ color: colors.glow, emissive: colors.glow, emissiveIntensity: 0.9, roughness: 0.4 });
  const outM = new THREE.MeshStandardMaterial({ color: '#1c1c1e', roughness: 0.92 });
  const L = style === 'runner' ? 0.32 : 0.305;
  const W = style === 'chunky' ? 0.128 : 0.115;
  const soleH = style === 'chunky' ? 0.06 : style === 'runner' ? 0.04 : 0.032;
  const upH = style === 'high' ? 0.1 : 0.075;
  const base = -0.1; // ground level relative to ankle origin
  const foot = footShape(L, W);
  // outsole (rubber) + midsole + glowing line
  mesh(extrudeUp(foot, 0.008, { t: 0.004, s: 0.004 }), outM, 0, base + 0.004, 0, g);
  mesh(extrudeUp(foot, soleH, { t: 0.008, s: 0.006, n: 4 }), soleM, 0, base + 0.014, 0, g);
  const line = mesh(extrudeUp(foot, 0.004, { t: 0.001, s: 0.0075 }), glowM, 0, base + 0.014 + soleH * 0.55, 0, g);
  line.castShadow = false;
  // upper: extruded foot shape, then sculpted down toward the toe
  const upGeo = extrudeUp(footShape(L * 0.96, W * 0.92, -0.08), upH, { t: 0.035, s: 0.016, n: 5 });
  const p = upGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), y = p.getY(i);
    const toeK = smooth((z - 0.02) / 0.19);
    let h = y * (1 - 0.62 * Math.pow(toeK, 1.1));
    if (style === 'high') h += Math.max(0, y) * 0.5 * (1 - smooth((z + 0.05) / 0.17));
    if (style === 'runner') h *= 1 - 0.12 * toeK;
    p.setY(i, h);
  }
  upGeo.computeVertexNormals();
  const upperY = base + 0.014 + soleH + 0.004;
  mesh(upGeo, upperM, 0, upperY, 0, g);
  // foxing band / mudguard in accent colour
  mesh(extrudeUp(footShape(L * 0.975, W * 0.95, -0.082), 0.016, { t: 0.004, s: 0.006 }), accentM, 0, upperY - 0.002, 0, g);
  // heel counter
  const hc = mesh(new THREE.CylinderGeometry(W * 0.47, W * 0.47, upH * 0.75, 18, 1, true, Math.PI * 0.6, Math.PI * 0.8), accentM, 0, upperY + upH * 0.38, -0.035, g);
  hc.material = accentM.clone(); hc.material.side = THREE.DoubleSide;
  hc.scale.z = 1.05;
  // padded ankle collar and the opening of the shoe
  const collarTop = upperY + (upH + 0.035) * (style === 'high' ? 1.47 : 1);
  const opening = mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.9 }), 0, collarTop + 0.002, -0.032, g);
  opening.rotation.x = -Math.PI / 2; opening.scale.set(W * 0.3, 0.052, 1); opening.castShadow = false;
  const collar = mesh(new THREE.TorusGeometry(1, 0.2, 8, 28), upperM, 0, collarTop - 0.002, -0.032, g);
  collar.rotation.x = Math.PI / 2; collar.scale.set(W * 0.33, 0.058, 0.05);
  // tongue
  const tongue = mesh(new RoundedBoxGeometry(W * 0.5, 0.012, 0.11, 2, 0.005), upperM, 0, upperY + upH * 0.95, 0.035, g);
  tongue.rotation.x = -0.55;
  // laces across the vamp
  for (let i = 0; i < 5; i++) {
    const z = 0.035 + i * 0.026;
    const zk = 1 - 0.62 * Math.pow(smooth((z - 0.02) / 0.19), 1.1);
    const yTop = upperY + (upH + 0.035) * zk * (style === 'high' ? 1 + 0.5 * (1 - smooth((z + 0.05) / 0.17)) : 1) + 0.002;
    const lc = mesh(new THREE.CapsuleGeometry(0.0045, W * 0.55, 2, 6), laceM, 0, yTop, z, g);
    lc.rotation.z = Math.PI / 2; lc.rotation.y = (i % 2 ? 0.18 : -0.18);
    lc.castShadow = false;
  }
  // dual stride stripes (original mark) on both sides
  const stripe = new THREE.Shape();
  stripe.moveTo(-0.075, -0.018); stripe.lineTo(0.04, 0.03); stripe.lineTo(0.068, 0.03); stripe.lineTo(-0.047, -0.018);
  const stripeGeo = new THREE.ShapeGeometry(stripe);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const st = mesh(stripeGeo, accentM, sx * (W * 0.44 + 0.02), upperY + upH * 0.42, -0.005 + k * 0.045, g);
      st.rotation.y = sx * Math.PI / 2;
      st.castShadow = false;
    }
  }
  if (style === 'chunky') {
    const wave = mesh(extrudeUp(foot, 0.01, { t: 0.002, s: 0.009 }), accentM, 0, base + 0.014 + soleH * 0.85, 0, g);
    wave.castShadow = false;
  }
  g.scale.setScalar(scale);
  return g;
}

// ---------------- fighter ----------------
const BONE_NAMES = ['hips', 'spine', 'chest', 'neck', 'head', 'lSh', 'lEl', 'lHand', 'rSh', 'rEl', 'rHand', 'lHip', 'lKnee', 'lAnk', 'rHip', 'rKnee', 'rAnk'];

export function buildFighter(fid, { skin = 'og', outfit = 'base', boss = false, custom = null } = {}) {
  const def = FIGHTERS[fid];
  const baseLook = def.look;
  const baseOf = baseLook.outfits.find((o) => o.id === outfit) || baseLook.outfits[0];
  // player colour customisation (palette-checked on the server) overrides outfit colours
  const of = { ...baseOf, ...(custom && custom.top ? { topColor: custom.top } : {}), ...(custom && custom.pants ? { pants: custom.pants } : {}) };
  const look = custom && custom.hair ? { ...baseLook, hairColor: custom.hair } : baseLook;
  const colors = skinColors(fid, skin);
  const H = look.build.h * (boss ? 1.06 : 1);
  const Wd = look.build.w;
  const fem = !!look.female;
  const sW = Math.sqrt(Wd);

  const skinM = skinMaterial(look.skin);
  const topM = clothMaterial(of.topColor, { rough: look.top === 'suit' ? 0.7 : 0.85 });
  const trimM = clothMaterial(of.trim, { rough: 0.6, sheen: 0.3, bump: false });
  const pantsM = clothMaterial(of.pants, { rough: 0.88 });
  const hairM = new THREE.MeshPhysicalMaterial({ color: look.hairColor, roughness: 0.55, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(look.hairColor).lerp(new THREE.Color('#ffffff'), 0.25), envMapIntensity: 0.5 });
  const gloveM = new THREE.MeshStandardMaterial({ color: '#17171a', roughness: 0.45, metalness: 0.05 });
  const goldM = new THREE.MeshStandardMaterial({ color: '#d4a017', metalness: 0.95, roughness: 0.28 });
  const allMats = [skinM, topM, trimM, pantsM, hairM, gloveM];
  const MATS = [skinM, topM, trimM, pantsM];
  const SKIN = 0, TOP = 1, TRIM = 2, PANTS = 3;

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  body.scale.setScalar(H);
  const J = {};
  const bones = [];
  const boneIdx = {};
  const joint = (name, parent, x, y, z) => {
    const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); parent.add(b);
    J[name] = b; boneIdx[name] = bones.length; bones.push(b); return b;
  };
  const hips = joint('hips', body, 0, 0.98, 0);
  const spine = joint('spine', hips, 0, 0.08, 0);
  const chest = joint('chest', spine, 0, 0.2, 0);
  const neck = joint('neck', chest, 0, 0.27, 0);
  const head = joint('head', neck, 0, 0.07, 0);
  const shX = (fem ? 0.19 : 0.205) * Wd;
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const sh = joint(s + 'Sh', chest, sx * shX, 0.2, 0);
    const el = joint(s + 'El', sh, 0, -0.28, 0);
    joint(s + 'Hand', el, 0, -0.26, 0);
  }
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const hp = joint(s + 'Hip', hips, sx * 0.095 * Wd, -0.05, 0);
    const kn = joint(s + 'Knee', hp, 0, -0.44, 0);
    joint(s + 'Ank', kn, 0, -0.43, 0);
  }
  const bi = (n) => boneIdx[n];
  const segs = 28;
  const parts = [];

  // ---- clothing layout per top style ----
  const top = look.top;
  const longSleeve = ['hoodie', 'jacket', 'suit', 'robe', 'gi'].includes(top);
  const sleeveless = top === 'tank' || top === 'crop';
  const loose = top === 'hoodie' || top === 'robe' || top === 'gi' ? 0.016 : top === 'jacket' || top === 'suit' ? 0.011 : 0.003;
  const torsoMat = (y) => {
    if (y > (sleeveless ? 1.47 : 1.505)) return SKIN;
    switch (top) {
      case 'crop': return y < 0.985 ? PANTS : y < 1.005 ? TRIM : y < 1.2 ? SKIN : TOP;
      case 'tank': return y < 0.985 ? PANTS : y < 1.0 ? TRIM : TOP;
      case 'gi': return y < 0.92 ? PANTS : TOP;
      case 'robe': return y < 0.9 ? PANTS : TOP;
      default: return y < 0.93 ? PANTS : y < 0.955 ? TRIM : TOP;
    }
  };
  const clothExtra = (y) => {
    const m = torsoMat(y);
    if (m === TOP || m === TRIM) return y > 1.46 ? loose * 0.5 : loose;
    if (m === PANTS) return 0.008;
    return 0;
  };

  // ---- torso (pelvis to neck) ----
  // [y, rx, rzF, rzB]
  const TM = [
    [1.68, 0.04, 0.04, 0.04], [1.62, 0.046, 0.045, 0.047], [1.56, 0.052, 0.05, 0.054], [1.515, 0.1, 0.06, 0.07],
    [1.485, 0.165, 0.082, 0.085], [1.44, 0.188, 0.108, 0.1], [1.37, 0.186, 0.122, 0.104], [1.29, 0.172, 0.118, 0.1],
    [1.2, 0.156, 0.108, 0.094], [1.12, 0.146, 0.1, 0.09], [1.04, 0.152, 0.1, 0.095], [0.98, 0.165, 0.098, 0.108],
    [0.92, 0.168, 0.092, 0.112], [0.87, 0.14, 0.078, 0.092], [0.845, 0.075, 0.05, 0.05], [0.835, 0.02, 0.02, 0.02],
  ];
  const TF = [
    [1.68, 0.034, 0.034, 0.034], [1.62, 0.04, 0.039, 0.041], [1.56, 0.045, 0.044, 0.048], [1.515, 0.09, 0.055, 0.063],
    [1.485, 0.145, 0.076, 0.078], [1.44, 0.165, 0.1, 0.09], [1.37, 0.16, 0.11, 0.094], [1.29, 0.148, 0.104, 0.09],
    [1.2, 0.13, 0.092, 0.084], [1.12, 0.122, 0.085, 0.08], [1.04, 0.145, 0.092, 0.094], [0.98, 0.17, 0.095, 0.112],
    [0.92, 0.172, 0.09, 0.116], [0.87, 0.142, 0.078, 0.094], [0.845, 0.075, 0.05, 0.05], [0.835, 0.02, 0.02, 0.02],
  ];
  const torsoChain = [{ idx: bi('head'), origin: 1.6 }, { idx: bi('neck'), origin: 1.53 }, { idx: bi('chest'), origin: 1.26 }, { idx: bi('spine'), origin: 1.06 }, { idx: bi('hips'), origin: -9 }];
  const torsoRings = [];
  for (let y = 1.68; y >= 0.834; y -= 0.011) {
    const [rx, rzF, rzB] = sampleProfile(fem ? TF : TM, y);
    const e = clothExtra(y);
    const chestK = gauss(y - 1.335, 0.055);
    const bump = (a) => {
      const s = Math.sin(a), c = Math.cos(a);
      if (c <= 0) return 0;
      // pecs / bust: two soft lobes on the front
      const lobes = gauss(Math.abs(s) - 0.42, 0.24) * c * c;
      return chestK * lobes * (fem ? 0.035 : 0.012) * (e > 0.008 ? 0.6 : 1);
    };
    torsoRings.push({ y, cx: 0, cz: 0, rx: (rx + e) * (Wd + (sW - Wd) * smooth((y - 1.46) / 0.08)), rzF: (rzF + e) * sW, rzB: (rzB + e) * sW, bump, m: torsoMat(y), w: chainWeights(y, torsoChain, 0.04) });
  }
  parts.push(skinnedTube(torsoRings, segs, MATS));

  // ---- arms ----
  // [dy from shoulder, radius]
  const ARM = [[0.075, 0.012], [0.06, 0.048], [0.035, 0.066], [0.0, 0.07], [-0.05, 0.062], [-0.12, 0.056], [-0.2, 0.048], [-0.255, 0.043], [-0.3, 0.045], [-0.36, 0.047], [-0.43, 0.039], [-0.5, 0.031], [-0.535, 0.028], [-0.55, 0.012]];
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const y0 = 1.46;
    const chain = [{ idx: bi(s + 'Sh'), origin: y0 - 0.28 }, { idx: bi(s + 'El'), origin: y0 - 0.54 }, { idx: bi(s + 'Hand'), origin: -9 }];
    const rings = [];
    const scale = (fem ? 0.84 : 1) * sW;
    for (let dy = 0.075; dy >= -0.551; dy -= 0.0105) {
      const [r] = sampleProfile(ARM, dy);
      let m = SKIN, e = 0;
      const upper = dy > -0.27;
      if (upper && !sleeveless) { m = TOP; e = loose * 0.8; }
      if (!upper && longSleeve) { m = TOP; e = loose * 0.7; if (dy < -0.49) { m = TRIM; e = loose * 0.5; } }
      if (!longSleeve && look.acc === 'wristbands' && dy < -0.45 && dy > -0.52) { m = TRIM; e = 0.008; }
      const muscle = (a) => {
        // biceps (front) and triceps (back) shaping
        const c = Math.cos(a), ss = Math.sin(a) * sx;
        const bic = gauss(dy + 0.13, 0.06) * Math.max(0, c) * 0.008 * (fem ? 0.4 : 1);
        const fore = gauss(dy + 0.35, 0.05) * Math.max(0, -ss) * 0.006;
        return (bic + fore) * (m === SKIN ? 1 : 0.3);
      };
      rings.push({ y: y0 + dy, cx: sx * shX, cz: 0, rx: (r + e) * scale, rzF: (r + e) * scale * 0.95, rzB: (r + e) * scale, bump: muscle, m, w: chainWeights(y0 + dy, chain, 0.035) });
    }
    parts.push(skinnedTube(rings, 20, MATS));
  }

  // ---- legs (trousers) ----
  // [y, r, front, back]
  const LEG = [[1.02, 0.03, 1, 1], [0.99, 0.085, 1, 1], [0.93, 0.094, 1.02, 1.05], [0.82, 0.09, 1.02, 1], [0.7, 0.082, 1, 0.97], [0.58, 0.072, 1, 0.95], [0.5, 0.066, 1.04, 0.95], [0.42, 0.066, 1, 1.04], [0.32, 0.066, 0.98, 1.08], [0.22, 0.062, 1, 1], [0.13, 0.064, 1.02, 1], [0.085, 0.068, 1.05, 1], [0.06, 0.066, 1.05, 1], [0.045, 0.03, 1, 1]];
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const chain = [{ idx: bi(s + 'Hip'), origin: 0.49 }, { idx: bi(s + 'Knee'), origin: 0.06 }, { idx: bi(s + 'Ank'), origin: -9 }];
    const rings = [];
    const scale = Wd * (fem ? 0.96 : 1);
    for (let y = 1.02; y >= 0.044; y -= 0.012) {
      const [r, f, b] = sampleProfile(LEG, y);
      // a little cloth bunching above the hem
      const wr = 1 + 0.035 * Math.max(0, Math.sin(y * 90)) * smooth((0.2 - y) / 0.1);
      const m = y < 0.085 ? TRIM : PANTS;
      rings.push({ y, cx: sx * 0.095 * Wd, cz: 0, rx: r * scale * wr, rzF: r * scale * f * wr, rzB: r * scale * b * wr, m, w: chainWeights(y, chain, 0.04) });
    }
    parts.push(skinnedTube(rings, 22, MATS));
  }

  for (const p of parts) body.add(p);
  // bind all skinned parts to the shared skeleton in the rest pose
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const p of parts) p.bind(skeleton, p.matrixWorld);

  // ---- head ----
  allMats.push(buildHead(look, head, { skinM, hairM, trimM, goldM, colors, fem }));

  // ---- hands (fingerless fight gloves) ----
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const hand = J[s + 'Hand'];
    const hs = (fem ? 0.9 : 1) * Math.pow(Wd, 0.25);
    const hg = new THREE.Group(); hg.scale.setScalar(hs); hand.add(hg);
    // fist: curled fingers (skin) with a padded glove over the back and knuckles
    mesh(new RoundedBoxGeometry(0.046, 0.08, 0.076, 4, 0.02), skinM, -sx * 0.004, -0.046, 0.002, hg);
    mesh(new RoundedBoxGeometry(0.03, 0.064, 0.08, 4, 0.013), gloveM, sx * 0.012, -0.048, 0.002, hg);
    mesh(new RoundedBoxGeometry(0.052, 0.026, 0.082, 4, 0.012), gloveM, 0, -0.08, 0.002, hg);
    const strap = mesh(new RoundedBoxGeometry(0.052, 0.02, 0.08, 3, 0.008), new THREE.MeshStandardMaterial({ color: colors.accent, roughness: 0.5 }), 0, -0.012, 0.002, hg);
    strap.castShadow = false;
    // finger creases on the palm side
    for (let k = 0; k < 3; k++) {
      const cr = mesh(new THREE.BoxGeometry(0.003, 0.05, 0.002), new THREE.MeshStandardMaterial({ color: new THREE.Color(look.skin).multiplyScalar(0.7), roughness: 0.6 }), -sx * 0.031, -0.058, -0.022 + k * 0.022, hg);
      cr.rotation.y = Math.PI / 2; cr.castShadow = false;
    }
    const thumb = mesh(new THREE.CapsuleGeometry(0.012, 0.03, 3, 8), skinM, -sx * 0.022, -0.045, 0.046, hg);
    thumb.rotation.x = 0.9; thumb.rotation.z = sx * 0.3;
  }

  // ---- sneakers ----
  const sneakers = [];
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const an = J[s + 'Ank'];
    const shoe = buildSneaker(colors, def.sneaker.style, 0.98 * Math.pow(Wd, 0.15), sx);
    shoe.position.y = 0.03;
    an.add(shoe);
    sneakers.push(shoe);
    J[s + 'Toe'] = new THREE.Object3D(); J[s + 'Toe'].position.set(0, -0.05, 0.24); an.add(J[s + 'Toe']);
  }

  // ---- outfit details ----
  if (top === 'hoodie') {
    const hood = mesh(new THREE.TorusGeometry(0.085, 0.032, 10, 24, Math.PI * 1.3), topM, 0, 0.245, -0.035, chest);
    hood.rotation.set(Math.PI / 2.4, 0, Math.PI * 1.35);
    hood.scale.set(Wd * 0.95, 1, 1);
    const pocket = mesh(new RoundedBoxGeometry(0.2 * Wd, 0.09, 0.02, 2, 0.008), topM, 0, -0.17, 0.115 * sW, chest);
    pocket.rotation.x = -0.08;
    for (const dx of [-0.03, 0.03]) mesh(new THREE.CapsuleGeometry(0.004, 0.08, 2, 6), trimM, dx, 0.17, 0.11 * sW, chest).rotation.x = -0.12;
  }
  if (top === 'jacket' || top === 'suit') {
    const col = mesh(new THREE.TorusGeometry(0.068, 0.02, 8, 20), trimM, 0, 0.27, -0.004, chest);
    col.rotation.x = Math.PI / 2; col.scale.set(1.15, 1, 1.05);
    const zip = mesh(new THREE.BoxGeometry(0.008, 0.36, 0.006), top === 'suit' ? goldM : trimM, 0, 0.07, 0.128 * sW, chest);
    zip.rotation.x = -0.06; zip.castShadow = false;
  }
  if (top === 'gi') {
    const belt = mesh(new THREE.TorusGeometry(0.165 * Wd, 0.018, 8, 32), trimM, 0, 0.03, 0, hips);
    belt.rotation.x = Math.PI / 2; belt.scale.y = 0.68;
    for (const dx of [-0.03, 0.03]) { const t = mesh(new THREE.BoxGeometry(0.03, 0.14, 0.012), trimM, dx, -0.04, 0.12, hips); t.rotation.z = dx * 3; }
    for (const sx of [-1, 1]) { const lap = mesh(new THREE.BoxGeometry(0.03, 0.26, 0.008), trimM, sx * 0.05, 0.14, 0.125 * sW, chest); lap.rotation.z = sx * 0.38; lap.rotation.x = -0.1; }
  }
  if (top === 'robe') {
    const cape = mesh(new THREE.CylinderGeometry(0.2 * Wd, 0.32 * Wd, 0.95, 24, 4, true, Math.PI * 0.55, Math.PI * 0.9), clothMaterial(of.trim, { rough: 0.6 }), 0, -0.22, -0.02, chest);
    cape.material.side = THREE.DoubleSide;
    const skirt = mesh(new THREE.CylinderGeometry(0.19 * Wd, 0.3 * Wd, 0.42, 28, 3, true), topM.clone(), 0, -0.2, 0, hips);
    skirt.material.side = THREE.DoubleSide;
    const sash = mesh(new THREE.TorusGeometry(0.17 * Wd, 0.022, 8, 32), goldM, 0, 0.02, 0, hips);
    sash.rotation.x = Math.PI / 2; sash.scale.y = 0.68;
  }
  if (top === 'tank' || top === 'crop') {
    // shoulder straps
    for (const sx of [-1, 1]) {
      const st = mesh(new THREE.TorusGeometry(0.06, 0.009, 6, 16, Math.PI), topM, sx * 0.1 * Wd, 0.2, 0, chest);
      st.rotation.y = Math.PI / 2; st.scale.set(1, 0.6, 1.6 * sW);
    }
  }
  if (look.acc === 'chain') { const c = mesh(new THREE.TorusGeometry(0.1, 0.007, 6, 28), goldM, 0, 0.22, 0.035, chest); c.rotation.x = 1.2; c.scale.set(Wd * 0.9, 1, 1); mesh(new RoundedBoxGeometry(0.036, 0.046, 0.01, 2, 0.004), goldM, 0, 0.135, 0.128 * sW, chest); }
  if (look.acc === 'belt') {
    const b = mesh(new THREE.TorusGeometry(0.17 * Wd, 0.028, 8, 32), new THREE.MeshStandardMaterial({ color: '#1a1410', roughness: 0.5 }), 0, 0.03, 0, hips);
    b.rotation.x = Math.PI / 2; b.scale.y = 0.66;
    mesh(new RoundedBoxGeometry(0.15, 0.1, 0.02, 2, 0.008), goldM, 0, 0.03, 0.115 * sW, hips);
  }
  if (look.acc === 'medal') {
    const m = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.006, 20), goldM, 0.06, 0.16, 0.13 * sW, chest); m.rotation.x = Math.PI / 2;
    mesh(new THREE.BoxGeometry(0.014, 0.06, 0.003), new THREE.MeshStandardMaterial({ color: '#c4161c' }), 0.06, 0.205, 0.128 * sW, chest);
  }

  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.baseEmissive = o.material.emissive ? o.material.emissive.clone() : null; } });
  return { root, body, J, sneakers, mats: allMats, colors, def, H };
}

// ---------------- head ----------------
const HEAD_C = new THREE.Vector3(0, 0.088, 0.01);
const HR = { x: 0.077, y: 0.118, z: 0.097 };

// Head mesh. `face` = carve the facial features (nose, lips, sockets...) into the surface; the hair
// shells use a lighter, featureless version. Directions (unit sphere) drive every feature, so the
// same function also paints skin-tone variation into vertex colours.
function sculptHead({ face = true, segW = 72, segH = 54 } = {}) {
  const geo = new THREE.SphereGeometry(1, segW, segH);
  const p = geo.attributes.position;
  const dirs = [];
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i), ny = p.getY(i), nz = p.getZ(i);
    dirs.push([nx, ny, nz]);
    let x = nx * HR.x, y = ny * HR.y, z = nz * HR.z;
    if (nz < 0) z *= 1.06; // fuller cranium
    if (ny > 0) { x *= 1 + 0.03 * ny; }
    if (ny < 0) { // jaw and chin taper
      const t = -ny;
      x *= 1 - 0.3 * t * t;
      z *= nz < 0 ? 1 - 0.5 * t : 1 - 0.1 * t;
    }
    const front = Math.max(0, nz);
    const ax = Math.abs(nx);
    // flatter face plane
    z *= 1 - 0.07 * front * front * (1 - Math.abs(ny));
    // brow ridge
    z += 0.007 * gauss(ny - 0.27, 0.08) * gauss(nx, 0.5) * Math.pow(front, 4);
    // eye sockets (deeper, so the eyes sit inside the head)
    z -= 0.011 * gauss(ax - 0.4, 0.15) * gauss(ny - 0.12, 0.1) * Math.pow(front, 2);
    // cheekbones (forward and out)
    x += Math.sign(nx) * 0.006 * gauss(ax - 0.62, 0.15) * gauss(ny + 0.08, 0.13) * front;
    z += 0.004 * gauss(ax - 0.5, 0.14) * gauss(ny + 0.1, 0.1) * front;
    // jawline: a defined angle below the ear, slimmer cheeks above it
    x += Math.sign(nx) * 0.004 * gauss(ny + 0.62, 0.1) * gauss(nz - 0.1, 0.45);
    x -= Math.sign(nx) * 0.003 * gauss(ny + 0.35, 0.1) * gauss(ax - 0.7, 0.2) * front;
    // muzzle / mouth area slightly forward
    z += 0.003 * gauss(nx, 0.32) * gauss(ny + 0.45, 0.17) * front;
    // chin
    z += 0.007 * gauss(nx, 0.22) * gauss(ny + 0.8, 0.1) * front;
    if (face && front > 0.2) {
      const fk = smooth((front - 0.2) / 0.3);
      // nose: bridge between the eyes down to a rounded tip, widening toward the nostrils
      const t = Math.max(0, Math.min(1, (0.14 - ny) / 0.34));
      const w = 0.055 + 0.065 * t;
      let nose = 0;
      if (ny > -0.215) nose = (0.002 + 0.017 * Math.pow(t, 1.5)) * Math.exp(-((nx / w) ** 2) * 1.6) * smooth((0.2 - ny) / 0.1);
      else nose = 0.02 * gauss(ny + 0.215, 0.032) * Math.exp(-((nx / 0.11) ** 2) * 1.6);
      nose += 0.006 * gauss(ax - 0.12, 0.045) * gauss(ny + 0.215, 0.045); // nostril wings
      nose -= 0.0035 * gauss(ax - 0.075, 0.03) * gauss(ny + 0.262, 0.02); // nostrils
      // philtrum ridges + groove
      const phil = 0.0005 * gauss(ax - 0.045, 0.025) * gauss(ny + 0.35, 0.05);
      // lips
      const upper = 0.0032 * gauss(ny + 0.428, 0.032) * gauss(nx, 0.2);
      const lower = 0.0038 * gauss(ny + 0.505, 0.036) * gauss(nx, 0.17);
      const line = -0.002 * gauss(ny + 0.464, 0.014) * gauss(nx, 0.2);
      const corners = -0.001 * gauss(ax - 0.24, 0.04) * gauss(ny + 0.46, 0.04);
      // smile lines from the nose wings to the mouth corners
      const fold = -0.0004 * gauss(ax - (0.17 + (-(ny) - 0.22) * 0.42), 0.05) * (ny < -0.22 && ny > -0.45 ? 1 : 0);
      // upper eyelid crease
      const crease = -0.0015 * gauss(ax - 0.4, 0.12) * gauss(ny - 0.2, 0.025);
      z += (nose + phil + upper + lower + line + corners + fold + crease) * fk;
    }
    // narrow the neck end
    if (ny < -0.86) { x *= 0.85; z *= 0.85; }
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return { geo, dirs };
}

// Natural skin-tone variation painted into vertex colours: warmer lips, cheeks and nose,
// darker around the eyes and under the jaw (soft fake occlusion).
function paintSkin(geo, dirs, skinHex, fem) {
  const base = new THREE.Color(skinHex);
  const lip = base.clone().lerp(new THREE.Color(fem ? '#b24a55' : '#93473f'), fem ? 0.5 : 0.35).multiplyScalar(0.92);
  const blush = base.clone().lerp(new THREE.Color('#d0675c'), 1);
  const cols = new Float32Array(dirs.length * 3);
  const c = new THREE.Color();
  for (let i = 0; i < dirs.length; i++) {
    const [nx, ny, nz] = dirs[i];
    const ax = Math.abs(nx), front = Math.max(0, nz);
    c.copy(base);
    c.lerp(blush, (0.14 * gauss(ax - 0.52, 0.16) * gauss(ny + 0.16, 0.12) + 0.1 * gauss(nx, 0.1) * gauss(ny + 0.2, 0.06)) * front);
    const lipK = Math.max(gauss(ny + 0.425, 0.028) * gauss(nx, 0.19), gauss(ny + 0.505, 0.032) * gauss(nx, 0.16)) * smooth(front * 3);
    c.lerp(lip, Math.min(1, lipK * 1.15));
    c.multiplyScalar(1 - 0.14 * gauss(ax - 0.4, 0.13) * gauss(ny - 0.15, 0.07) * front); // around the eyes
    c.multiplyScalar(1 - 0.12 * smooth((-ny - 0.7) / 0.25)); // under the jaw
    c.multiplyScalar(1 - 0.04 * smooth(-nz)); // back of the head a touch darker
    cols.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

function faceSurface(geo, x, y) {
  const p = geo.attributes.position;
  let best = -1, bz = 0;
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i) - x, dy = p.getY(i) - y, z = p.getZ(i);
    if (z <= 0) continue;
    const d = dx * dx + dy * dy;
    if (best < 0 || d < best) { best = d; bz = z; }
  }
  return bz;
}

// Hair / hood shell: a copy of the head pushed out along its normals, keeping only triangles that pass `keep`.
function shell(base, dirs, keep, inflate) {
  const geo = base.geo.clone();
  const p = geo.attributes.position, n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const d = dirs[i];
    const amt = typeof inflate === 'function' ? inflate(d[0], d[1], d[2]) : inflate;
    p.setXYZ(i, p.getX(i) + n.getX(i) * amt, p.getY(i) + n.getY(i) * amt, p.getZ(i) + n.getZ(i) * amt);
  }
  const idx = geo.index.array;
  const out = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (keep(...dirs[a]) && keep(...dirs[b]) && keep(...dirs[c])) out.push(a, b, c);
  }
  geo.setIndex(out);
  geo.computeVertexNormals();
  return geo;
}

function hairlineY(nx, nz) {
  let line = -0.52 + 1.2 * smooth((nz + 0.3) / 0.95);
  // sideburn/temple: lift the line smoothly at the sides instead of a hard step (no gaps)
  line = Math.max(line, line + (0.12 - line) * smooth((Math.abs(nx) - 0.62) / 0.16) * (nz > -0.4 ? 1 : 0));
  return line;
}
// keep a margin of triangles below the hairline: the shell dips under the skin there, so the
// visible hairline is the smooth curve where hair meets skin (not a jagged triangle edge)
function hairline(nx, ny, nz) { return ny > hairlineY(nx, nz) - 0.2; }
// hair thins toward the hairline, then sinks just below the scalp
const taper = (f) => (nx, ny, nz) => {
  const base = typeof f === 'function' ? f(nx, ny, nz) : f;
  const k = ny - hairlineY(nx, nz);
  if (k >= 0) return base * (0.12 + 0.88 * smooth(k / 0.2));
  return base * 0.12 * Math.max(0, 1 + k / 0.03) - 0.008 * smooth(-k / 0.04);
};

function buildHead(look, headBone, { skinM, hairM, trimM, goldM, colors, fem }) {
  const g = new THREE.Group();
  g.position.copy(HEAD_C);
  g.scale.setScalar(1.07); // slightly larger head reads more natural against the shoulders
  headBone.add(g);
  const face = sculptHead({ face: true, segW: 176, segH: 128 });
  paintSkin(face.geo, face.dirs, look.skin, fem);
  const headM = skinM.clone();
  headM.color = new THREE.Color('#ffffff');
  headM.vertexColors = true;
  headM.sheenColor = new THREE.Color(look.skin).lerp(new THREE.Color('#ffcfb0'), 0.6);
  const skull = mesh(face.geo, headM, 0, 0, 0, g);
  skull.receiveShadow = true;
  const base = sculptHead({ face: false }); // lighter featureless copy for hair shells
  const fz = (x, y) => faceSurface(face.geo, x, y);
  const skin = new THREE.Color(look.skin);
  // eyes
  const scleraM = new THREE.MeshStandardMaterial({ color: '#f1ece4', roughness: 0.25 });
  const irisM = new THREE.MeshPhysicalMaterial({ color: '#3a2414', roughness: 0.1, clearcoat: 1 });
  const pupilM = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.1 });
  const lidM = skinM.clone();
  lidM.color = new THREE.Color(look.skin).multiplyScalar(0.9);
  const lashM = new THREE.MeshStandardMaterial({ color: '#141010', roughness: 0.7 });
  const browM = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.hairColor === '#ff2bd6' ? '#2a1a20' : look.hairColor).multiplyScalar(0.9), roughness: 0.8 });
  for (const sx of [-1, 1]) {
    const ex = sx * 0.032, ey = 0.014;
    const ez = fz(ex, ey) - 0.0075;
    mesh(new THREE.SphereGeometry(0.0125, 16, 12), scleraM, ex, ey, ez, g).castShadow = false;
    mesh(new THREE.SphereGeometry(0.0068, 14, 10), irisM, ex, ey, ez + 0.0082, g).castShadow = false;
    mesh(new THREE.SphereGeometry(0.0034, 10, 8), pupilM, ex, ey, ez + 0.0118, g).castShadow = false;
    const lid = mesh(new THREE.SphereGeometry(0.0137, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), lidM, ex, ey, ez, g);
    lid.rotation.x = 0.5; lid.castShadow = false;
    const low = mesh(new THREE.SphereGeometry(0.0133, 18, 6, 0, Math.PI * 2, Math.PI * 0.7, Math.PI * 0.3), lidM, ex, ey, ez, g);
    low.rotation.x = 0.2; low.castShadow = false;
    // upper lash line: thin dark arc along the lid edge
    const lash = mesh(new THREE.TorusGeometry(0.0128, fem ? 0.0011 : 0.0008, 4, 18, Math.PI * 0.8), lashM, ex, ey + 0.0015, ez + 0.002, g);
    lash.rotation.z = Math.PI * 0.1; lash.rotation.x = -0.35; lash.castShadow = false;
    // arched brow: a thin tapered arc hugging the brow ridge
    const arc = new THREE.TorusGeometry(0.03, fem ? 0.0026 : 0.0042, 5, 16, 0.95);
    const ap = arc.attributes.position;
    for (let i = 0; i < ap.count; i++) { // taper toward the outer end, flatten against the skin
      const ang = Math.atan2(ap.getY(i), ap.getX(i));
      const k = 0.55 + 0.45 * Math.min(1, Math.max(0, (ang - 0.05) / 0.9));
      const cx = Math.cos(ang) * 0.03, cy = Math.sin(ang) * 0.03;
      ap.setXYZ(i, cx + (ap.getX(i) - cx) * k, cy + (ap.getY(i) - cy) * k, ap.getZ(i) * 0.5);
    }
    arc.computeVertexNormals();
    const by = 0.036;
    // arc centre rotated so its middle is the top of the arch; thick end toward the nose
    const bg = new THREE.Group();
    bg.position.set(sx * 0.034, by, fz(sx * 0.034, by) + 0.0015);
    bg.rotation.y = sx * 0.22;
    bg.scale.x = sx; // mirror for the left brow
    g.add(bg);
    const brow = new THREE.Mesh(arc, browM);
    brow.rotation.z = Math.PI / 2 - 0.475;
    brow.position.set(0, -0.03, 0);
    bg.add(brow);
    brow.castShadow = false;
    // ears
    const ear = mesh(new THREE.SphereGeometry(0.027, 14, 10), skinM, sx * HR.x * 0.97, 0.0, -0.012, g);
    ear.scale.set(0.32, 1, 0.62); ear.rotation.y = sx * 0.35;
    const inner = mesh(new THREE.SphereGeometry(0.016, 10, 8), new THREE.MeshStandardMaterial({ color: skin.clone().multiplyScalar(0.72), roughness: 0.6 }), sx * (HR.x * 0.97 + 0.004), 0.0, -0.008, g);
    inner.scale.set(0.2, 1, 0.55); inner.castShadow = false;
  }
  // ---- hair ----
  const dirs = base.dirs;
  const h = look.hair;
  const shellM = (m) => { const c = m.clone(); c.polygonOffset = true; c.polygonOffsetFactor = -0.3; c.polygonOffsetUnits = -1; return c; };
  const addShell = (keep, inflate, m = hairM) => { const s = mesh(shell(base, dirs, keep, inflate), shellM(m), 0, 0, 0, g); s.castShadow = true; return s; };
  if (h === 'flat') {
    addShell(hairline, taper((nx, ny) => 0.006 + Math.max(0, ny - 0.4) * 0.045));
  } else if (h === 'fade') {
    addShell(hairline, taper((nx, ny) => 0.002 + Math.max(0, ny) * 0.012));
  } else if (h === 'ponytail' || h === 'bun' || h === 'long') {
    addShell(hairline, taper((nx, ny) => 0.007 + Math.max(0, ny) * 0.006));
    if (h === 'ponytail') {
      const tie = mesh(new THREE.TorusGeometry(0.014, 0.005, 6, 14), trimM, 0, 0.055, -0.1, g); tie.rotation.x = 0.6;
      const pts = [];
      for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push(new THREE.Vector3(0, 0.055 - t * 0.2, -0.105 - Math.sin(t * 2.4) * 0.05)); }
      const tail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.02, 10);
      const tp = tail.attributes.position;
      // taper toward the end
      for (let i = 0; i < tp.count; i++) {
        const t = (0.055 - tp.getY(i)) / 0.2;
        const k = 1 - 0.6 * Math.max(0, Math.min(1, t));
        const cy = 0.055 - t * 0.2, cz = -0.105 - Math.sin(t * 2.4) * 0.05;
        tp.setX(i, tp.getX(i) * k); tp.setZ(i, cz + (tp.getZ(i) - cz) * k); void cy;
      }
      tail.computeVertexNormals();
      mesh(tail, hairM, 0, 0, 0, g);
    } else if (h === 'bun') {
      const bun = mesh(new THREE.SphereGeometry(0.04, 16, 12), hairM, 0, 0.1, -0.075, g); bun.scale.set(1, 0.85, 1);
      const tie = mesh(new THREE.TorusGeometry(0.03, 0.005, 6, 16), goldM, 0, 0.085, -0.065, g); tie.rotation.x = 1.0;
    } else {
      const back = new THREE.CylinderGeometry(0.084, 0.1, 0.32, 24, 6, true, Math.PI * 0.62, Math.PI * 0.76);
      const bp = back.attributes.position;
      for (let i = 0; i < bp.count; i++) bp.setZ(i, bp.getZ(i) * 0.95);
      back.computeVertexNormals();
      const b = mesh(back, hairM, 0, -0.1, -0.004, g); b.material = hairM.clone(); b.material.side = THREE.DoubleSide;
    }
  } else if (h === 'spiky') {
    addShell(hairline, taper((nx, ny) => 0.006 + Math.max(0, ny) * 0.008));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const r = 0.25 + (i % 3) * 0.2;
      const nx = Math.cos(a) * r, nz = Math.sin(a) * r - 0.1;
      const ny = Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz));
      const c = mesh(new THREE.ConeGeometry(0.02, 0.07 + (i % 4) * 0.012, 8), hairM, nx * HR.x * 1.02, ny * HR.y * 1.02, nz * HR.z * 1.02, g);
      c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, ny + 0.6, nz - 0.5).normalize());
    }
  } else if (h === 'hood') {
    addShell((nx, ny, nz) => !(nz > 0.25 && Math.abs(nx) < 0.62 && ny < 0.52 && ny > -0.78) && ny > -0.9, 0.024);
  } else if (h === 'locs') {
    addShell(hairline, taper(0.007));
    for (let i = 0; i < 18; i++) {
      const a = Math.PI * 0.55 + (i / 17) * Math.PI * 1.9;
      const x = Math.cos(a) * 0.07, z = Math.sin(a) * 0.08 - 0.01;
      if (z > 0.04) continue;
      const len = 0.16 + (i % 3) * 0.04;
      const l = mesh(new THREE.CapsuleGeometry(0.011, len, 3, 8), hairM, x * 1.05, 0.02 - len / 2, z * 1.05, g);
      l.rotation.z = -x * 1.5; l.rotation.x = z * 1.2;
    }
  }
  if (look.acc === 'headband') { const b = mesh(new THREE.TorusGeometry(0.081, 0.009, 8, 32), trimM, 0, 0.055, -0.004, g); b.rotation.x = Math.PI / 2 - 0.12; b.scale.set(0.98, 1.2, 1); }
  if (look.acc === 'visor') {
    const v = mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.03, 32, 1, true, -Math.PI * 0.35, Math.PI * 0.7), new THREE.MeshPhysicalMaterial({ color: colors.glow, emissive: colors.glow, emissiveIntensity: 0.6, roughness: 0.05, transmission: 0.3, transparent: true, opacity: 0.85, side: THREE.DoubleSide }), 0, 0.014, 0.0, g);
    v.scale.z = 1.12; v.castShadow = false;
  }
  if (look.acc === 'mask') addShell((nx, ny, nz) => nz > 0.05 && ny < -0.08 && ny > -0.95, 0.006, trimM);
  if (look.acc === 'crown') {
    const c = mesh(new THREE.CylinderGeometry(0.07, 0.076, 0.04, 24, 1, true), goldM, 0, 0.1, -0.008, g); c.material = goldM.clone(); c.material.side = THREE.DoubleSide;
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; mesh(new THREE.ConeGeometry(0.011, 0.04, 6), goldM, Math.cos(a) * 0.07, 0.137, Math.sin(a) * 0.07 - 0.008, g); }
    mesh(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshStandardMaterial({ color: '#c4161c', roughness: 0.1, metalness: 0.2 }), 0, 0.1, 0.07, g);
  }
  return headM;
}

// Small display sneaker for shelves.
export function displaySneaker(colors) {
  return buildSneaker(colors, 'low', 1, 1);
}
