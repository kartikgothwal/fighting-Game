// Stylized animated fighters built from the KayKit character packs (CC0, Kay Lousberg).
// Models + two shared animation libraries are preloaded once; every fighter instance is a
// SkeletonUtils clone with its own AnimationMixer. Attack clips are driven frame-by-frame by the
// simulation and re-timed so each clip's moment of impact lands exactly on the move's hit frame.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FIGHTERS, movesFor } from '../../shared/fighters.js';

const BASE = (import.meta.env && import.meta.env.BASE_URL) || '/';
export const MODEL_OF = {
  streetking: 'adventurer', velocity: 'adventurer', goldensole: 'adventurer', neonstriker: 'adventurer', shadowstep: 'adventurer',
  goldenlegend: 'skeleton', monsoon: 'skeleton', emperor: 'skeleton',
};

// move animation name (shared/fighters.js `anim`) -> clip
const ATTACK_CLIP = {
  jab: 'Unarmed_Melee_Attack_Punch_A', cjab: 'Unarmed_Melee_Attack_Punch_A', airpunch: 'Unarmed_Melee_Attack_Punch_A',
  cross: 'Unarmed_Melee_Attack_Punch_B', hook: 'Unarmed_Melee_Attack_Punch_B', palm: 'Unarmed_Melee_Attack_Punch_B', uppercut: 'Unarmed_Melee_Attack_Punch_B', crusher: 'Unarmed_Melee_Attack_Punch_B',
  lunge: '1H_Melee_Attack_Stab', dashstrike: '1H_Melee_Attack_Stab', rush: 'Dualwield_Melee_Attack_Stab',
  lowkick: 'Unarmed_Melee_Attack_Kick', frontkick: 'Unarmed_Melee_Attack_Kick', airkick: 'Unarmed_Melee_Attack_Kick', powerkick: 'Unarmed_Melee_Attack_Kick',
  energykick: 'Unarmed_Melee_Attack_Kick', royalkick: 'Unarmed_Melee_Attack_Kick', flipkick: 'Unarmed_Melee_Attack_Kick',
  spinkick: '2H_Melee_Attack_Spin', roundhouse: '2H_Melee_Attack_Spin', sweep: '2H_Melee_Attack_Spin', bigsweep: '2H_Melee_Attack_Spin',
  ultspin: '2H_Melee_Attack_Spinning', storm: '2H_Melee_Attack_Spinning', riptide: '2H_Melee_Attack_Spin',
  axe: '2H_Melee_Attack_Chop', stomp: '2H_Melee_Attack_Chop', hammer: '2H_Melee_Attack_Chop', ultslam: '2H_Melee_Attack_Chop', airborne: '1H_Melee_Attack_Chop',
  whip: '1H_Melee_Attack_Slice_Horizontal', wave: '1H_Melee_Attack_Slice_Diagonal', rampage: 'Dualwield_Melee_Attack_Slice',
  champion: 'Dualwield_Melee_Attack_Slice', silent: 'Dualwield_Melee_Attack_Stab', ultdash: 'Dualwield_Melee_Attack_Slice',
  blast: 'Spellcast_Shoot', ultblast: 'Spellcast_Shoot', grab: 'Throw', counter: 'Block',
};
const ULT_CYCLE = ['Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Kick', 'Unarmed_Melee_Attack_Punch_B', 'Dualwield_Melee_Attack_Slice'];
const LIMBS = ['hand.l', 'hand.r', 'toes.l', 'toes.r'];
const SNEAKER_SIZE = 1.3; // big enough to cover the chunky KayKit boots
// three.js strips '.' (and a few other characters) from node names when loading glTF ('hand.l' -> 'handl')
const bone = (bones, n) => bones[n] || bones[n.replace(/[.:/[\]]/g, '')];

const lib = {
  ready: false, promise: null, chars: {}, clips: { adventurer: {}, skeleton: {} },
  impact: { adventurer: {}, skeleton: {} }, reach: { adventurer: {}, skeleton: {} }, lowest: {}, size: {},
};
export const kaykitReady = () => lib.ready;

export function preloadKayKit() {
  if (lib.promise) return lib.promise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const load = (file) => new Promise((res, rej) => loader.load(BASE + 'models/' + file, res, undefined, rej));
  lib.promise = (async () => {
    await MeshoptDecoder.ready;
    const [adv, skel, ...chars] = await Promise.all([load('anims-adventurer.glb'), load('anims-skeleton.glb'), ...Object.keys(MODEL_OF).map((fid) => load(fid + '.glb'))]);
    for (const a of adv.animations) lib.clips.adventurer[a.name] = a;
    for (const a of skel.animations) lib.clips.skeleton[a.name] = a;
    Object.keys(MODEL_OF).forEach((fid, i) => { lib.chars[fid] = chars[i].scene; });
    for (const fam of ['adventurer', 'skeleton']) analyse(fam, lib.chars[fam === 'adventurer' ? 'goldensole' : 'goldenlegend']);
    lib.ready = true;
  })().catch((e) => { console.warn('KayKit models failed to load, using built-in fighters', e); lib.promise = null; });
  return lib.promise;
}

// For every attack clip find when the striking hand/foot is furthest forward (its impact moment)
// and how far forward it reaches; for PickUp the lowest point (used as the crouch pose).
function analyse(fam, scene) {
  const model = cloneSkinned(scene);
  const mixer = new THREE.AnimationMixer(model);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const hips = bone(bones, 'hips');
  const p = new THREE.Vector3(), hp = new THREE.Vector3();
  const box = new THREE.Box3().setFromObject(model);
  lib.size[fam] = box.max.y - box.min.y;
  const sample = (clip, fn) => {
    const act = mixer.clipAction(clip);
    act.play();
    const n = 48;
    for (let k = 0; k <= n; k++) { const t = (clip.duration * k) / n; act.time = t; mixer.update(0); model.updateMatrixWorld(true); fn(t); }
    act.stop();
  };
  const names = new Set([...Object.values(ATTACK_CLIP), ...ULT_CYCLE]);
  for (const name of names) {
    const clip = lib.clips[fam][name];
    if (!clip) continue;
    let best = -1e9, bestT = clip.duration * 0.4;
    sample(clip, (t) => {
      if (t > clip.duration * 0.8) return;
      hips.getWorldPosition(hp);
      for (const l of LIMBS) {
        const b = bone(bones, l);
        if (!b) continue;
        b.getWorldPosition(p);
        const reach = p.z - hp.z + (p.y - hp.y) * 0.15; // forward (+z) reach, a little credit for height
        if (reach > best) { best = reach; bestT = t; }
      }
    });
    lib.impact[fam][name] = Math.max(0.12, bestT);
    lib.reach[fam][name] = Math.max(0, best) / (lib.size[fam] || 1); // as a fraction of body height
  }
  const pick = lib.clips[fam].PickUp;
  if (pick) {
    let low = 1e9, lowT = pick.duration * 0.45;
    sample(pick, (t) => { hips.getWorldPosition(hp); if (hp.y < low) { low = hp.y; lowT = t; } });
    lib.lowest[fam] = lowT;
  }
}

// One animated fighter.
export function createKayKitFighter(fid, { boss = false, custom = null, colors, buildSneaker } = {}) {
  const def = FIGHTERS[fid];
  const fam = MODEL_OF[fid] || 'adventurer';
  const model = cloneSkinned(lib.chars[fid] || lib.chars.goldensole);
  const root = new THREE.Group();
  root.add(model);
  // scale to the fighter's height (chibi proportions keep the KayKit look)
  const hTarget = 1.82 * (def.look.build.h || 1) * (boss ? 1.08 : 1);
  const sc = hTarget / (lib.size[fam] || 2.6);
  model.scale.setScalar(sc);
  const mats = [];
  const bones = {};
  model.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      o.material = o.material.clone(); // own copy: hit flash + tint per fighter
      o.material.envMapIntensity = 0.5;
      if (custom && custom.top && /Cape|Cloak|Hat|Hood|Helmet/.test(o.name)) o.material.color = new THREE.Color(custom.top).lerp(new THREE.Color('#ffffff'), 0.35);
      if (boss) o.material.emissive = new THREE.Color('#3a0a00');
      mats.push(o.material);
    }
  });
  // signature sneakers on the feet: fitted in the rest pose so they point forward, sit on the
  // floor and cover the boot; parented to the foot bone so they follow every animation
  const sneakers = [];
  if (buildSneaker) {
    root.updateMatrixWorld(true);
    const qRoot = model.getWorldQuaternion(new THREE.Quaternion());
    for (const side of ['l', 'r']) {
      const foot = bone(bones, 'foot.' + side);
      if (!foot) continue;
      const sn = buildSneaker(colors, def.sneaker.style, 1, side === 'l' ? -1 : 1);
      const fs = foot.getWorldScale(new THREE.Vector3()).x;
      const qFoot = foot.getWorldQuaternion(new THREE.Quaternion());
      sn.quaternion.copy(qFoot.invert().multiply(qRoot));
      const fp = foot.getWorldPosition(new THREE.Vector3());
      sn.position.copy(foot.worldToLocal(new THREE.Vector3(fp.x, 0.005, fp.z + 0.035 * hTarget)));
      sn.scale.setScalar((SNEAKER_SIZE * hTarget) / 1.82 / fs);
      foot.add(sn);
      sneakers.push(sn);
    }
  }
  const mixer = new THREE.AnimationMixer(model);
  const J = { head: bone(bones, 'head'), lHand: bone(bones, 'hand.l'), rHand: bone(bones, 'hand.r'), lToe: bone(bones, 'toes.l') || bone(bones, 'foot.l'), rToe: bone(bones, 'toes.r') || bone(bones, 'foot.r'), hips: bone(bones, 'hips') };
  return { root, model, J, mats, colors, def, mixer, fam, sneakers, bones, H: hTarget, kaykit: true };
}

export function clipNamed(fam, name) { return lib.clips[fam][name] || lib.clips[fam].Idle || lib.clips[fam].Unarmed_Idle; }
export function impactOf(fam, name, clip) { return lib.impact[fam][name] ?? clip.duration * 0.4; }
// forward reach (metres) of a clip's strike for a fighter of height H
export function reachOf(fam, name, H) { return (lib.reach[fam][name] ?? 0.25) * H; }
export function crouchTime(fam) { return lib.lowest[fam] ?? 0.5; }
export function attackClipName(fid, mv) {
  const m = mv && movesFor(fid)[mv];
  return (m && ATTACK_CLIP[m.anim]) || 'Unarmed_Melee_Attack_Punch_A';
}
export const ULT_CLIPS = ULT_CYCLE;
