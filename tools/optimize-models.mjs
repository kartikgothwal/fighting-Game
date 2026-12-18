// Build the web-ready fighter models from the KayKit packs (CC0, by Kay Lousberg).
//   node tools/optimize-models.mjs <folder with the downloaded .glb files>
// Output (public/models/):
//   <fighter>.glb          one per fighter: meshes + texture, weapons removed, no animations
//   anims-adventurer.glb   the animation clips the game uses (adventurer rig)
//   anims-skeleton.glb     the same clips for the skeleton rig
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup, resample, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const SRC = process.argv[2];
if (!SRC) { console.error('usage: node tools/optimize-models.mjs <download folder>'); process.exit(1); }
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models');
fs.mkdirSync(OUT, { recursive: true });

// game fighter id -> KayKit character file
export const CHARACTERS = {
  streetking: 'Barbarian',
  velocity: 'Rogue',
  goldensole: 'Knight',
  neonstriker: 'Mage',
  shadowstep: 'Rogue_Hooded',
  goldenlegend: 'Skeleton_Warrior',
  monsoon: 'Skeleton_Rogue',
  emperor: 'Skeleton_Mage',
};

// only the clips the game actually plays
const CLIPS = [
  'Unarmed_Idle', 'Idle', 'Idle_Combat', 'Walking_A', 'Walking_Backwards', 'Running_A', 'Running_Strafe_Left', 'Running_Strafe_Right',
  'Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Punch_B', 'Unarmed_Melee_Attack_Kick',
  '1H_Melee_Attack_Chop', '1H_Melee_Attack_Stab', '1H_Melee_Attack_Slice_Horizontal', '1H_Melee_Attack_Slice_Diagonal',
  '2H_Melee_Attack_Spin', '2H_Melee_Attack_Spinning', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Stab',
  'Spellcast_Shoot', 'Spellcast_Raise', 'Spellcast_Long', 'Spellcasting',
  'Block', 'Blocking', 'Block_Hit', 'Hit_A', 'Hit_B', 'Death_A', 'Death_B', 'Lie_Idle', 'Lie_StandUp',
  'Dodge_Backward', 'Dodge_Forward', 'Dodge_Left', 'Dodge_Right', 'Jump_Start', 'Jump_Idle', 'Jump_Land',
  'Cheer', 'Throw', 'PickUp', 'Taunt',
];

const keepMesh = (name) => /^(Barbarian|Knight|Mage|Rogue|Skeleton)_/.test(name) && !/Shield/.test(name);

await MeshoptEncoder.ready;
// dispose an animation together with its samplers/channels so prune can free its data
function dropAnim(a) { for (const s of a.listSamplers()) s.dispose(); for (const c of a.listChannels()) c.dispose(); a.dispose(); }
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

async function finish(doc, file) {
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(path.join(OUT, file), doc);
  console.log(file.padEnd(24), (fs.statSync(path.join(OUT, file)).size / 1024).toFixed(0), 'KB');
}

// characters: meshes only
for (const [fid, src] of Object.entries(CHARACTERS)) {
  const doc = await io.read(path.join(SRC, src + '.glb'));
  const root = doc.getRoot();
  for (const a of root.listAnimations()) dropAnim(a);
  for (const n of root.listNodes()) if (n.getMesh() && !keepMesh(n.getName())) { n.getMesh().dispose(); n.dispose(); }
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await finish(doc, `${fid}.glb`);
}

// animation libraries: skeleton nodes + selected clips, no meshes
for (const [lib, src] of [['adventurer', 'Knight'], ['skeleton', 'Skeleton_Warrior']]) {
  const doc = await io.read(path.join(SRC, src + '.glb'));
  const root = doc.getRoot();
  for (const a of root.listAnimations()) if (!CLIPS.includes(a.getName())) dropAnim(a);
  for (const n of root.listNodes()) if (n.getMesh()) { n.getMesh().dispose(); n.setMesh(null); }
  for (const s of root.listSkins()) s.dispose();
  for (const t of root.listTextures()) t.dispose();
  for (const m of root.listMaterials()) m.dispose();
  await doc.transform(resample({ tolerance: 0.0005 }), prune({ keepLeaves: true, keepAttributes: false }), dedup());
  await finish(doc, `anims-${lib}.glb`);
}
