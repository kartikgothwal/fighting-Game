// "Infernal Wyrm" — the dragon-armoured knight model supplied by the project owner.
// The source model is a single static mesh (no skeleton), so it is auto-rigged here:
//  - a skeleton with the game's own joint names (hips, spine, chest, neck, head, l/rSh, l/rEl,
//    l/rHand, l/rHip, l/rKnee, l/rAnk) is placed on landmarks measured from the mesh,
//  - every vertex is skinned to its nearest bones (smooth falloff), the greatsword is locked to the
//    right hand and the cape follows the torso,
//  - it is animated by the same keyframed pose system as the original fighters (anim.js targetPose).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { FIGHTERS } from '../../shared/fighters.js';

const BASE = (import.meta.env && import.meta.env.BASE_URL) || '/';
const HEIGHT = 1.92; // metres, feet at y = 0

// Joint landmarks (metres, model facing +z, character's right = -x), measured from the mesh.
const LM = {
  hips: [0, 0.98, 0.06], spine: [0, 1.08, 0.06], chest: [0, 1.28, 0.06], neck: [0, 1.55, 0.08], head: [0, 1.63, 0.1],
  lSh: [0.2, 1.45, 0.06], lEl: [0.28, 1.16, 0.08], lHand: [0.32, 0.9, 0.12],
  rSh: [-0.2, 1.45, 0.06], rEl: [-0.28, 1.16, 0.1], rHand: [-0.33, 1.33, 0.14],
  lHip: [0.1, 0.93, 0.06], lKnee: [0.12, 0.5, 0.08], lAnk: [0.13, 0.1, 0.04],
  rHip: [-0.1, 0.93, 0.06], rKnee: [-0.12, 0.5, 0.08], rAnk: [-0.13, 0.1, 0.04],
};
const PARENT = {
  hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  lSh: 'chest', lEl: 'lSh', lHand: 'lEl', rSh: 'chest', rEl: 'rSh', rHand: 'rEl',
  lHip: 'hips', lKnee: 'lHip', lAnk: 'lKnee', rHip: 'hips', rKnee: 'rHip', rAnk: 'rKnee',
};
const NAMES = Object.keys(LM);
const BASE_BONE = NAMES.length; // extra bone at the feet that moves with the fighter but never rotates (cape hem)
// segment each bone influences: from its joint to the next joint (or a short tip)
const SEG_END = {
  hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head', lSh: 'lEl', lEl: 'lHand', rSh: 'rEl', rEl: 'rHand',
  lHip: 'lKnee', lKnee: 'lAnk', rHip: 'rKnee', rKnee: 'rAnk',
};
const TIP = { head: [0, 0.22, 0.04], lHand: [0.02, -0.12, 0.03], rHand: [-0.02, -0.12, 0.03], lAnk: [0, -0.08, 0.16], rAnk: [0, -0.08, 0.16] };

const lib = { ready: false, promise: null, geo: null, material: null };
export const wyrmReady = () => lib.ready;

export function preloadWyrm() {
  if (lib.promise) return lib.promise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  lib.promise = (async () => {
    await MeshoptDecoder.ready;
    const gltf = await new Promise((res, rej) => loader.load(BASE + 'models/wyrm.glb', res, undefined, rej));
    let src = null;
    gltf.scene.traverse((o) => { if (o.isMesh && !src) src = o; });
    gltf.scene.updateMatrixWorld(true);
    // the compressed model stores quantized (int16/int8) attributes: expand them to floats before
    // transforming, otherwise baking the transform corrupts the positions
    const geo = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(src.geometry.attributes)) {
      const out = new Float32Array(attr.count * attr.itemSize);
      const get = [attr.getX, attr.getY, attr.getZ, attr.getW].slice(0, attr.itemSize);
      for (let i = 0; i < attr.count; i++) for (let c = 0; c < attr.itemSize; c++) out[i * attr.itemSize + c] = get[c].call(attr, i);
      geo.setAttribute(name, new THREE.BufferAttribute(out, attr.itemSize));
    }
    if (src.geometry.index) geo.setIndex(Array.from(src.geometry.index.array));
    // bake to metres, feet on the floor
    geo.applyMatrix4(src.matrixWorld);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const s = HEIGHT / (bb.max.y - bb.min.y);
    geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, 0);
    geo.scale(s, s, s);
    skin(geo);
    lib.geo = geo;
    lib.material = src.material;
    lib.ready = true;
  })().catch((e) => { console.warn('Wyrm model failed to load', e); lib.promise = null; });
  return lib.promise;
}

function segDist(p, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a);
  const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(p, a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
  return p.distanceTo(new THREE.Vector3().copy(a).addScaledVector(ab, t));
}

// Automatic skin weights: nearest bone segments with a smooth falloff (top 3), plus rules for
// the greatsword (rigid in the right hand) and the cape (follows the torso, never the legs).
function skin(geo) {
  const P = geo.attributes.position;
  const n = P.count;
  const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const idx = new Uint16Array(n * 4);
  const wts = new Float32Array(n * 4);
  const pos = Object.fromEntries(NAMES.map((k) => [k, new THREE.Vector3(...LM[k])]));
  const segs = NAMES.map((k, i) => {
    const a = pos[k];
    const b = SEG_END[k] ? pos[SEG_END[k]] : new THREE.Vector3(...LM[k]).add(new THREE.Vector3(...TIP[k]));
    return { i, k, a, b };
  });
  const torso = new Set(['hips', 'spine', 'chest']);
  const p = new THREE.Vector3();
  for (let v = 0; v < n; v++) {
    p.fromBufferAttribute(P, v);
    // greatsword: blade down the right side in front of the body, pommel above the right hand
    if ((p.x < -0.42 && p.z > -0.16) || (p.x < -0.27 && p.y > 1.5 && p.z > -0.05)) {
      idx[v * 4] = NAMES.indexOf('rHand'); wts[v * 4] = 1;
      continue;
    }
    // cape: behind the body, or the flare on the left side below the shoulders
    const cape = (p.z < -0.1 && p.y < 1.42) || (p.x > 0.36 && p.y < 1.2 && p.z < 0.05);
    const cand = [];
    for (const sgm of segs) {
      if (cape && !torso.has(sgm.k)) continue;
      const d = segDist(p, sgm.a, sgm.b);
      cand.push([sgm.i, 1 / (Math.pow(d, 4) + 1e-6)]);
    }
    cand.sort((x, y) => y[1] - x[1]);
    const top = cand.slice(0, 3);
    const sum = top.reduce((a, c) => a + c[1], 0);
    // cape: the hem hangs from the base (stays put), the top rides on the torso
    const up = cape ? smooth((p.y - 0.15) / 1.15) : 1;
    top.forEach((c, j) => { idx[v * 4 + j] = c[0]; wts[v * 4 + j] = (c[1] / sum) * up; });
    if (cape) { idx[v * 4 + 3] = BASE_BONE; wts[v * 4 + 3] = 1 - up; }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wts, 4));
}

// One instance: same shape as buildFighter() so the classic pose animation drives it.
export function createWyrmFighter({ colors, buildSneaker } = {}) {
  const def = FIGHTERS.wyrm;
  const root = new THREE.Group();
  const body = new THREE.Group(); // pose root offsets (y, rx, ry, rz) apply here, in metres
  root.add(body);
  const J = {};
  const bones = NAMES.map((k) => {
    const b = new THREE.Bone();
    b.name = k;
    J[k] = b;
    return b;
  });
  const baseBone = new THREE.Bone();
  baseBone.name = 'base';
  body.add(baseBone);
  bones.push(baseBone); // index BASE_BONE
  // Rest orientations: the pose system expects limbs hanging straight down at zero rotation, but this
  // model's right forearm is raised to hold the sword. Each limb bone gets a world rest rotation that
  // maps "straight down" onto its real direction; since poses overwrite the local rotation, a zero pose
  // then means "limb straight down", exactly like the original fighters.
  const W = {};
  const down = new THREE.Vector3(0, -1, 0);
  for (const k of NAMES) {
    const end = SEG_END[k] ? new THREE.Vector3(...LM[SEG_END[k]]) : null;
    const isLimb = /Sh$|El$|Hip$|Knee$/.test(k);
    if (isLimb && end) {
      const dir = end.sub(new THREE.Vector3(...LM[k])).normalize();
      W[k] = new THREE.Quaternion().setFromUnitVectors(down, dir);
    } else if (/Hand$/.test(k)) W[k] = W[PARENT[k]].clone(); // hands continue the forearm
    else if (/Ank$/.test(k)) W[k] = W[PARENT[k]].clone();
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
  // the rig's hands/feet ends for effects and name tags
  J.lToe = new THREE.Object3D(); J.lToe.position.set(0, -0.08, 0.16); J.lAnk.add(J.lToe);
  J.rToe = new THREE.Object3D(); J.rToe.position.set(0, -0.08, 0.16); J.rAnk.add(J.rToe);
  // signature sneakers over the armoured boots
  const sneakers = [];
  if (buildSneaker) {
    for (const [k, sx] of [['lAnk', 1], ['rAnk', -1]]) {
      const sn = buildSneaker(colors, def.sneaker.style, 0.92, sx);
      sn.position.set(0, -0.0, 0.03);
      J[k].add(sn);
      sneakers.push(sn);
    }
  }
  return { root, body, J, sneakers, mats: [mat], colors, def, H: 1, wyrm: true };
}
