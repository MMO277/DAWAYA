import assert from 'node:assert'; import fs from 'node:fs';
const models=fs.readdirSync(new URL('../public/models/hospital',import.meta.url)).filter(f=>f.endsWith('.glb'));
assert.equal(models.length,24);
const scene=fs.readFileSync(new URL('../openWorldSceneBuilder.ts',import.meta.url),'utf8');
for(const m of models) assert.ok(scene.includes(m.replace('.glb','')),m);
assert.ok(fs.readFileSync(new URL('../openWorldBlenderModels.ts',import.meta.url),'utf8').includes('MeshoptDecoder'));
console.log('hospital blender models ok',models.length);
