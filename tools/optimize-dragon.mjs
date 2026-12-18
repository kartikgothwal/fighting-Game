// Web-ready version of the "Dragon Nemesis — The Infernal Wyrm" model supplied by the project owner.
//   node tools/optimize-dragon.mjs <path to DRAGON_NEMESIS.glb>
// Textures 2048 -> 1024 (macOS `sips`), mesh meshopt-compressed. Output: public/models/wyrm.glb
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const SRC = process.argv[2];
if (!SRC) { console.error('usage: node tools/optimize-dragon.mjs <DRAGON_NEMESIS.glb>'); process.exit(1); }
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models', 'wyrm.glb');
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(SRC);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wyrm-'));

for (const tex of doc.getRoot().listTextures()) {
  const name = tex.getName() || 'tex';
  const inFile = path.join(tmp, name + '.png');
  fs.writeFileSync(inFile, Buffer.from(tex.getImage()));
  const glow = /emit/i.test(name);
  const size = glow ? '512' : '1024';
  const outFile = path.join(tmp, name + (glow ? '-s.png' : '-s.jpg'));
  const args = ['-Z', size, inFile, '--out', outFile];
  if (!glow) args.splice(0, 0, '-s', 'format', 'jpeg', '-s', 'formatOptions', /normal/i.test(name) ? '92' : '82');
  execFileSync('sips', args, { stdio: 'ignore' });
  tex.setImage(new Uint8Array(fs.readFileSync(outFile))).setMimeType(glow ? 'image/png' : 'image/jpeg');
  console.log(name.padEnd(28), (fs.statSync(outFile).size / 1024).toFixed(0), 'KB');
}
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('wyrm.glb', (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
