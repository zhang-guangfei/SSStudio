'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {unzipSync} = require('../../../SSS/node_modules/three/examples/jsm/libs/fflate.module.js');
const {resourceChannels} = require('../../../SSS/Core/Shared/document.mjs');
const {ensureSafe} = require('../../../SSS/editor-inputs.cjs');
const root = path.resolve(__dirname, '../../..');

// Use only the registered standard files, including the original 00 parts
// which are supplied by the runtime bundle rather than looks.files.
function location(id) {
  assert.match(id, /^[a-f0-9]{64}\.(png|glb)$/);
  const folder = id.endsWith('.glb') ? 'meshes' : 'textures';
  for (const prefix of ['', 'wardrobe/']) {
    const relative = 'SSS/abdata/standard/' + prefix + folder + '/' + id;
    const file = ensureSafe(path.join(root, relative));
    if (fs.existsSync(file)) return {file, relative};
  }
  throw new Error('Missing registered asset ' + id);
}

function texture(id, name) {
  const {file, relative} = location(id);
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(26);
    assert.equal(fs.readSync(fd, header, 0, header.length, 0), header.length);
    assert.equal(header.toString('hex', 0, 8), '89504e470d0a1a0a');
    return {id, name, width: header.readUInt32BE(16), height: header.readUInt32BE(20),
      path: relative, bytes: fs.fstatSync(fd).size, hasAlpha: [4, 6].includes(header[25])};
  } finally {
    fs.closeSync(fd);
  }
}

function model(id) {
  const bytes = fs.readFileSync(location(id).file);
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  const end = 20 + bytes.readUInt32LE(12);
  const gl = JSON.parse(bytes.toString('utf8', 20, end));
  const bin = bytes.subarray(end + 8);
  return {gl, bin};
}

// This reader targets the selected foundation's GLB layout, not arbitrary
// user imports. Refuse unsupported accessors instead of reporting bad counts.
function weights(gl, bin, index, type, ArrayType) {
  const accessor = gl.accessors[index], view = gl.bufferViews[accessor.bufferView];
  assert.equal(accessor.type, 'VEC4');
  assert.equal(accessor.componentType, type);
  assert.ok(!accessor.sparse && !view.byteStride && view.buffer === 0);
  const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return new ArrayType(bin.buffer, bin.byteOffset + offset, accessor.count * 4);
}

function geometry(gl, bin) {
  const meshes = [], counts = new Map();
  let morphs = 0;
  for (const node of gl.nodes) {
    if (node.mesh == null) continue;
    const mesh = gl.meshes[node.mesh], joints = gl.skins?.[node.skin]?.joints;
    if (joints) for (const joint of joints) if (!counts.has(joint)) counts.set(joint, 0);
    for (const prim of mesh.primitives) {
      assert.equal(prim.mode ?? 4, 4);
      const attr = prim.attributes;
      const vertices = gl.accessors[attr.POSITION].count;
      const triangles = (gl.accessors[prim.indices]?.count ?? vertices) / 3;
      meshes.push({name: mesh.name || node.name, vertices, triangles, material: prim.material});
      morphs += prim.targets?.length ?? 0;
      if (!joints) continue;
      const indices = weights(gl, bin, attr.JOINTS_0, 5123, Uint16Array);
      const values = weights(gl, bin, attr.WEIGHTS_0, 5126, Float32Array);
      assert.ok(indices.length === vertices * 4 && values.length === indices.length && attr.JOINTS_1 == null);
      for (let i = 0; i < values.length; i += 4) {
        for (let k = i; k < i + 4; k++) {
          if (values[k] <= 0) continue;
          // A repeated influence on a vertex still counts as one vertex.
          let prev = i;
          while (prev < k && (indices[prev] !== indices[k] || values[prev] <= 0)) prev++;
          if (prev < k) continue;
          const joint = joints[indices[k]];
          assert.ok(counts.has(joint));
          counts.set(joint, counts.get(joint) + 1);
        }
      }
    }
  }
  const bones = [...counts].filter(([,count]) => count > 0)
    .map(([joint,count]) => ({name: gl.nodes[joint].name, count})).sort((a,b) => b.count - a.count);
  return {meshes, joints: counts.size, bones, morphs};
}

module.exports = function catalog(source) {
  const {looks, runtime} = source;
  const archive = unzipSync(Buffer.from(runtime, 'base64'), {filter: f => f.name === 'manifest.json'});
  const names = new Map(JSON.parse(Buffer.from(archive['manifest.json']).toString('utf8')).records
    .map(r => [r.id, r.name]));
  const wardrobe = require('../../../SSS/abdata/standard/wardrobe/manifest.json');
  for (const part of wardrobe.parts) for (const mat of part.materials) {
    for (const t of Object.values(mat.textures)) {
      if (!names.has(t.id) && t.source) names.set(t.id, path.posix.basename(t.source));
    }
  }
  const coverage = model(looks.base).gl.asset.extras.charaAutoCoverage;
  const cuts = new Map([...coverage.rules, ...looks.coverage.rules].map(r => [r.asset, r.removed]));
  const textures = new Map(), ids = new Set(), accessories = new Map();
  const items = looks.catalog.map(r => {
    const {p, slot} = r, id = slot + '/' + r.selection;
    assert.ok(!ids.has(id), 'Duplicate style ' + id);
    ids.add(id);
    if (slot === 'item0') accessories.set(r.category + '/' + r.selection, id);
    const {gl, bin} = model(p.asset);
    const materials = gl.materials.map((m, i) => {
      const settings = p.materials[i] ?? {}, maps = {};
      for (const key of resourceChannels) {
        const ref = settings[key];
        if (!ref) continue;
        maps[key] = ref;
        if (!textures.has(ref)) textures.set(ref, texture(ref, names.get(ref) || looks.files[ref]?.name || ref));
      }
      return {name: m.name, maps, tints: settings.tints?.slice() ?? [], color: settings.color,
        role: settings.role, unlit: !!settings.unlit, side: settings.side,
        metalness: settings.metalness ?? m.pbrMetallicRoughness?.metallicFactor ?? null,
        roughness: settings.roughness ?? m.pbrMetallicRoughness?.roughnessFactor ?? null,
        opacity: settings.opacity ?? m.pbrMetallicRoughness?.baseColorFactor?.[3] ?? null,
        alphaTest: settings.alphaTest ?? m.alphaCutoff ?? null,
        clothParams: settings.clothParams, glossColor: settings.glossColor,
        glossSize: settings.glossSize, emissive: settings.emissive,
        emissiveIntensity: settings.emissiveIntensity,
        normalScale: settings.normalScale ?? m.normalTexture?.scale ?? null,
        alphaMode: settings.alphaMode ?? m.alphaMode?.toLowerCase() ?? null};
    });
    return {id, slot, name: r.name, sourceName: r.sourceName ?? '', model: p.asset,category:r.category,
      file: looks.files[p.asset]?.name || names.get(p.asset) || p.asset, icon: looks.previews[id].icon,
      mode: p.mode, male: !!r.male, materials, ...geometry(gl, bin),
      physics: looks.physics.rigs[p.asset]?.groups.map(g => g.nodes.length) ?? [],
      coverage: cuts.get(p.asset) ?? null};
  });
  const outfits = looks.outfits.map(o => {
    const parts = Object.entries(o.slots).filter(([,s]) => s.id).map(([slot,s]) => slot + '/' + s.id);
    for (const a of o.accessories ?? []) parts.push(accessories.get(a.type + '/' + a.id));
    assert.ok(parts.every(id => ids.has(id)), 'Unknown part in ' + o.code);
    return {id: o.code, name: o.name, icon: o.icon, parts, category: o.category,accessories:o.accessories??[]};
  });
  return {items, textures: [...textures.values()], outfits};
};
