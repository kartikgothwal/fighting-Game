// Static character models supplied for the game (no skeleton of their own), auto-rigged at load:
//  - a skeleton with the game's joint names is placed on landmarks measured from each mesh,
//  - every vertex is skinned to its nearest bones (smooth falloff); per-model rules lock weapons to a
//    hand and let capes hang from a non-rotating base bone,
//  - animated by the same keyframed pose system as the original fighters (anim.js targetPose).
// Models: "Infernal Wyrm" (owner-supplied) and "Warrior Toy" by 3dhdscan (CC-BY-4.0, Sketchfab).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FIGHTERS } from '../../shared/fighters.js';

const BASE = (import.meta.env && import.meta.env.BASE_URL) || '/';
const PARENT = {
  hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  lSh: 'chest', lEl: 'lSh', lHand: 'lEl', rSh: 'chest', rEl: 'rSh', rHand: 'rEl',
  lHip: 'hips', lKnee: 'lHip', lAnk: 'lKnee', rHip: 'hips', rKnee: 'rHip', rAnk: 'rKnee',
};
const NAMES = Object.keys(PARENT);
const BASE_BONE = NAMES.length; // extra bone at the feet: moves with the fighter, never rotates
const SEG_END = {
  hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head', lSh: 'lEl', lEl: 'lHand', rSh: 'rEl', rEl: 'rHand',
  lHip: 'lKnee', lKnee: 'lAnk', rHip: 'rKnee', rKnee: 'rAnk',
};
const TIP = { head: [0, 0.22, 0.04], lHand: [0.02, -0.12, 0.03], rHand: [-0.02, -0.12, 0.03], lAnk: [0, -0.08, 0.16], rAnk: [0, -0.08, 0.16] };
const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

// Per-model setup. Landmarks are in metres in the final frame (feet at y=0, facing +z,
// character's right = -x). `rule(p)` may return { bone } to lock a vertex to one bone, or { cape: true }.
export const CHARACTERS = {
  wyrm: {
    file: 'wyrm.glb', height: 1.92, sneakerScale: 0.92, damp: { hips: 0.4, spine: 0.55, chest: 0.6 },
    LM: {
      hips: [0, 0.98, 0.06], spine: [0, 1.08, 0.06], chest: [0, 1.28, 0.06], neck: [0, 1.55, 0.08], head: [0, 1.63, 0.1],
      lSh: [0.2, 1.45, 0.06], lEl: [0.28, 1.16, 0.08], lHand: [0.32, 0.9, 0.12],
      rSh: [-0.2, 1.45, 0.06], rEl: [-0.28, 1.16, 0.1], rHand: [-0.33, 1.33, 0.14],
      lHip: [0.1, 0.93, 0.06], lKnee: [0.12, 0.5, 0.08], lAnk: [0.13, 0.1, 0.04],
      rHip: [-0.1, 0.93, 0.06], rKnee: [-0.12, 0.5, 0.08], rAnk: [-0.13, 0.1, 0.04],
    },
    rule(p) {
      if ((p.x < -0.42 && p.z > -0.16) || (p.x < -0.27 && p.y > 1.5 && p.z > -0.05)) return { bone: 'rHand' }; // greatsword
      if ((p.z < -0.1 && p.y < 1.42) || (p.x > 0.36 && p.y < 1.2 && p.z < 0.05)) return { cape: true };
      return null;
    },
  },
  warrior: {
    // figurine scan: cut the display base off (below `cutY` in the pre-normalised frame), then scale
    file: 'warrior.glb', height: 1.86, cutY: 0.335, topY: 1.56, center: [-0.05, -0.1], sneakerScale: 0.85, damp: { hips: 0.6, spine: 0.7, chest: 0.7 },
    // landmarks in the pre-normalised frame (converted below)
    src: {
      hips: [-0.05, 0.82, -0.1], spine: [-0.05, 0.9, -0.1], chest: [-0.04, 1.08, -0.1], neck: [-0.04, 1.33, -0.1], head: [-0.04, 1.38, -0.08],
      rSh: [-0.24, 1.27, -0.1], rEl: [-0.31, 1.1, -0.08], rHand: [-0.35, 0.98, -0.03],
      lSh: [0.16, 1.27, -0.1], lEl: [0.26, 1.1, -0.08], lHand: [0.3, 1.02, -0.03],
      rHip: [-0.12, 0.8, -0.1], rKnee: [-0.22, 0.6, -0.1], rAnk: [-0.25, 0.38, -0.12],
      lHip: [0.03, 0.8, -0.1], lKnee: [0.1, 0.6, -0.1], lAnk: [0.11, 0.38, -0.12],
    },
    srcRule(p) {
      if (p.x < -0.36 && p.y > 0.7 && p.y < 1.0) return { bone: 'rHand' }; // sword held low on the right
      if (p.x > 0.27 && p.y > 1.12) return { bone: 'lHand' }; // sword raised on the left
      // front/back tabard hanging between the legs: hangs from the hips like a cape
      if (Math.abs(p.x + 0.05) < 0.11 && p.y > 0.42 && p.y < 0.84) return { cape: true };
      return null;
    },
  },
};

const libs = {};
export const riggedReady = (id) => !!(libs[id] && libs[id].ready);
export const isRigged = (id) => !!CHARACTERS[id];

export function preloadRigged() {
  return Promise.all(Object.keys(CHARACTERS).map(loadOne));
}

function loadOne(id) {
  const cfg = CHARACTERS[id];
  const lib = libs[id] || (libs[id] = { ready: false, promise: null });
  if (lib.promise) return lib.promise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  lib.promise = (async () => {
    await MeshoptDecoder.ready;
    const gltf = await new Promise((res, rej) => loader.load(BASE + 'models/' + cfg.file, res, undefined, rej));
    gltf.scene.updateMatrixWorld(true);
    // collect every mesh, expanded to float attributes (the compressed files store quantized ints)
    const parts = [];
    let material = null;
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      material = material || o.material;
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv']) {
        const attr = o.geometry.attributes[name];
        if (!attr) continue;
        const out = new Float32Array(attr.count * attr.itemSize);
        const get = [attr.getX, attr.getY, attr.getZ, attr.getW].slice(0, attr.itemSize);
        for (let i = 0; i < attr.count; i++) for (let c = 0; c < attr.itemSize; c++) out[i * attr.itemSize + c] = get[c].call(attr, i);
        g.setAttribute(name, new THREE.BufferAttribute(out, attr.itemSize));
      }
      if (o.geometry.index) g.setIndex(Array.from(o.geometry.index.array));
      g.applyMatrix4(o.matrixWorld);
      parts.push(g);
    });
    let geo = parts.length > 1 ? mergeGeometries(parts.map((g) => (g.index ? g : g)), false) : parts[0];
    geo.computeBoundingBox();
    let bb = geo.boundingBox;
    let LM = cfg.LM;
    let rule = cfg.rule;
    if (cfg.cutY !== undefined) {
      // 1) same normalisation used when the landmarks were measured: largest side = 1.8, floor at 0, centred
      const s0 = 1.8 / Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
      geo.scale(s0, s0, s0);
      geo.computeBoundingBox(); bb = geo.boundingBox;
      geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      // 2) drop the display base, 3) put the feet on the floor and scale to fighting height
      geo = cutBelow(geo, cfg.cutY);
      const k = cfg.height / (cfg.topY - cfg.cutY);
      const [cx, cz] = cfg.center;
      const conv = (q) => [(q[0] - cx) * k, (q[1] - cfg.cutY) * k, (q[2] - cz) * k];
      // skin-weight rules are written in the measuring frame too
      const srcRule = cfg.srcRule;
      rule = (p) => srcRule(new THREE.Vector3(p.x / k + cx, p.y / k + cfg.cutY, p.z / k + cz));
      geo.translate(-cx, -cfg.cutY, -cz);
      geo.scale(k, k, k);
      LM = Object.fromEntries(Object.entries(cfg.src).map(([n, q]) => [n, conv(q)]));
    } else {
      const s = cfg.height / (bb.max.y - bb.min.y);
      geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, 0);
      geo.scale(s, s, s);
    }
    geo.computeVertexNormals();
    skin(geo, LM, rule);
    Object.assign(lib, { geo, material, LM, ready: true });
  })().catch((e) => { console.warn(`${id} model failed to load`, e); lib.promise = null; });
  return lib.promise;
}

// remove triangles lying entirely below y (the figurine's display base)
function cutBelow(geo, y) {
  const P = geo.attributes.position;
  const idx = geo.index ? geo.index.array : Array.from({ length: P.count }, (_, i) => i);
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if ((P.getY(a) + P.getY(b) + P.getY(c)) / 3 >= y) keep.push(a, b, c);
  }
  geo.setIndex(keep);
  return geo;
}

function segDist(p, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a);
  const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
  return p.distanceTo(new THREE.Vector3().copy(a).addScaledVector(ab, t));
}

function skin(geo, LM, rule) {
  const P = geo.attributes.position;
  const n = P.count;
  const idx = new Uint16Array(n * 4);
  const wts = new Float32Array(n * 4);
  const pos = Object.fromEntries(NAMES.map((k) => [k, new THREE.Vector3(...LM[k])]));
  const segs = NAMES.map((k, i) => ({ i, k, a: pos[k], b: SEG_END[k] ? pos[SEG_END[k]] : pos[k].clone().add(new THREE.Vector3(...TIP[k])) }));
  const torso = new Set(['hips', 'spine', 'chest']);
  const p = new THREE.Vector3();
  for (let v = 0; v < n; v++) {
    p.fromBufferAttribute(P, v);
    const r = rule ? rule(p) : null;
    if (r && r.bone) { idx[v * 4] = NAMES.indexOf(r.bone); wts[v * 4] = 1; continue; }
    const cape = !!(r && r.cape);
    const cand = [];
    const belowWaist = p.y < pos.hips.y - 0.04;
    for (const sgm of segs) {
      if (cape && !torso.has(sgm.k)) continue;
      // hands often hang at hip height: never let an arm own clothing below the waist
      if (belowWaist && /Sh$|El$|Hand$/.test(sgm.k)) continue;
      cand.push([sgm.i, 1 / (Math.pow(segDist(p, sgm.a, sgm.b), 4) + 1e-6)]);
    }
    cand.sort((x, y) => y[1] - x[1]);
    const top = cand.slice(0, 3);
    const sum = top.reduce((a, c) => a + c[1], 0);
    const up = cape ? smooth((p.y - 0.15) / 1.15) : 1; // cape hem hangs from the base bone
    top.forEach((c, j) => { idx[v * 4 + j] = c[0]; wts[v * 4 + j] = (c[1] / sum) * up; });
    if (cape) { idx[v * 4 + 3] = BASE_BONE; wts[v * 4 + 3] = 1 - up; }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wts, 4));
}

// One instance, shaped like buildFighter() so the classic pose animation drives it.
export function createRiggedFighter(id, { colors, buildSneaker } = {}) {
  const cfg = CHARACTERS[id];
  const lib = libs[id];
  const def = FIGHTERS[id];
  const LM = lib.LM;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const J = {};
  const bones = NAMES.map((k) => { const b = new THREE.Bone(); b.name = k; J[k] = b; return b; });
  const baseBone = new THREE.Bone();
  baseBone.name = 'base';
  body.add(baseBone);
  bones.push(baseBone);
  // rest orientations: zero pose = limbs straight down (what the keyframed poses expect)
  const W = {};
  const down = new THREE.Vector3(0, -1, 0);
  for (const k of NAMES) {
    if (/Sh$|El$|Hip$|Knee$/.test(k) && SEG_END[k]) W[k] = new THREE.Quaternion().setFromUnitVectors(down, new THREE.Vector3(...LM[SEG_END[k]]).sub(new THREE.Vector3(...LM[k])).normalize());
    else if (/Hand$|Ank$/.test(k)) W[k] = W[PARENT[k]].clone();
    else W[k] = new THREE.Quaternion();
  }
  for (const k of NAMES) {
    const b = J[k];
    const par = PARENT[k];
    const w = new THREE.Vector3(...LM[k]);
    if (par) {
      const invP = W[par].clone().invert();
      b.position.copy(w.sub(new THREE.Vector3(...LM[par])).applyQuaternion(invP));
      b.quaternion.copy(invP.multiply(W[k]));
      J[par].add(b);
    } else { b.position.copy(w); b.quaternion.copy(W[k]); body.add(b); }
  }
  const mat = lib.material.clone();
  mat.envMapIntensity = 0.6;
  const mesh = new THREE.SkinnedMesh(lib.geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  body.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  J.lToe = new THREE.Object3D(); J.lToe.position.set(0, -0.08, 0.16); J.lAnk.add(J.lToe);
  J.rToe = new THREE.Object3D(); J.rToe.position.set(0, -0.08, 0.16); J.rAnk.add(J.rToe);
  const sneakers = [];
  if (buildSneaker) {
    for (const [k, sx] of [['lAnk', 1], ['rAnk', -1]]) {
      const sn = buildSneaker(colors, def.sneaker.style, cfg.sneakerScale || 0.92, sx);
      sn.position.set(0, 0, 0.03);
      J[k].add(sn);
      sneakers.push(sn);
    }
  }
  return { root, body, J, sneakers, mats: [mat], colors, def, H: 1, rigged: id, damp: cfg.damp || null };
}
