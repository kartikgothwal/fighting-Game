// Shrink a static (unrigged) character model for the web.
//   node tools/optimize-static-model.mjs <input.glb> <output name> [targetTriangles]
// Joins meshes, welds + simplifies the geometry (meshoptimizer), shrinks textures to 1024 with the
// macOS `sips` tool and meshopt-compresses the result into public/models/<output name>.glb
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, meshopt, weld, simplify, join, flatten, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const [SRC, NAME, TARGET = '14000'] = process.argv.slice(2);
if (!SRC || !NAME) { console.error('usage: node tools/optimize-static-model.mjs <input.glb> <name> [targetTriangles]'); process.exit(1); }
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models', NAME + '.glb');
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(SRC);
const tris = () => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0), 0);
console.log('triangles before', tris());
await doc.transform(dedup(), flatten(), join(), weld());
const ratio = Math.min(1, Number(TARGET) / tris());
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.004, lockBorder: false }));
console.log('triangles after ', tris());

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'model-'));
let n = 0;
for (const tex of doc.getRoot().listTextures()) {
  const mime = tex.getMimeType();
  const inFile = path.join(tmp, `t${n}${mime === 'image/png' ? '.png' : '.jpg'}`);
  fs.writeFileSync(inFile, Buffer.from(tex.getImage()));
  const outFile = path.join(tmp, `t${n}-s.jpg`);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '86', '-Z', '1024', inFile, '--out', outFile], { stdio: 'ignore' });
  tex.setImage(new Uint8Array(fs.readFileSync(outFile))).setMimeType('image/jpeg');
  console.log(`texture ${n}`.padEnd(14), (fs.statSync(outFile).size / 1024).toFixed(0), 'KB');
  n++;
}
await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(OUT, doc);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(NAME + '.glb', (fs.statSync(OUT).size / 1024).toFixed(0), 'KB');
