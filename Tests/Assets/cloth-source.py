# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6"]
# ///
"""Compare the three worn outfits and all other registered garments against their supplied Unity streams.

Run with uv run --offline ../Tests/Assets/cloth-source.py <sources> in SSS.
Reads raw channels and prefab hierarchy but does not call the wardrobe converter.
"""
from contextlib import ExitStack
import hashlib
import json
from pathlib import Path
import sys
import zipfile

import numpy as np
import UnityPy

ROOT = Path(__file__).resolve().parents[2]
LIB = ROOT / 'SSS/abdata'
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'SSS/Tools/Calibration'))
from export_glb import Prefab, channels

LOOKS = {
    'casual': dict(top=3, bottom=12, socks=4, shoes=5),
    'job': dict(top=6, bottom=17, socks=5, shoes=7),
    'swim': dict(innerTop=3, innerBottom=2, shoes=26),
}


class GLB:
    def __init__(self, raw):
        assert raw[:4] == b'glTF' and int.from_bytes(raw[8:12], 'little') == len(raw)
        end = 20 + int.from_bytes(raw[12:16], 'little')
        self.doc = json.loads(raw[20:end])
        self.blob = memoryview(raw)[end+8:]
        self.skin, = self.doc['skins']
        self.joints = np.array([self.doc['nodes'][i]['name'] for i in self.skin['joints']])
        self.bind = self.data(self.skin['inverseBindMatrices'])

    def data(self, index):
        a = self.doc['accessors'][index]
        v = self.doc['bufferViews'][a['bufferView']]
        dtype = np.dtype({5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']])
        size = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        assert 'sparse' not in a
        return np.ndarray((a['count'], size), dtype, self.blob,
                          offset=v.get('byteOffset', 0) + a.get('byteOffset', 0),
                          strides=(v.get('byteStride', size*dtype.itemsize), dtype.itemsize))


def prefab_tables(src, files, stack):
    env = UnityPy.Environment()
    for entry in files:
        stream = stack.enter_context((src / entry['path']).open('rb'))
        assert hashlib.file_digest(stream, 'sha256').hexdigest() == entry['sha256']
        stream.seek(0)
        env.load_file(stream, name=Path(entry['path']).name)
    objects = {o.path_id: o for o in env.objects}
    def typed(name):
        return {i: o.read() for i, o in objects.items() if o.type.name == name}
    transforms = typed('Transform')
    roots = {t.m_GameObject.path_id: i for i, t in transforms.items() if not t.m_Father.path_id}
    return objects, typed('GameObject'), transforms, roots


def verify_mesh(fab, glb, entry):
    name = entry['renderer']
    (_, ptr, renderer, enabled), = [p for p in fab.parts if fab.names[p[0]] == name]
    assert enabled and str(renderer.object_reader.path_id) == entry['rendererID']
    assert not ptr.file_id and str(ptr.path_id) == entry['pathID']
    mesh = ptr.read()
    node, = [n for n in glb.doc['nodes'] if n.get('name') == name and 'mesh' in n]
    assert node['skin'] == 0 and set(node) == {'mesh', 'name', 'skin'}
    target = glb.doc['meshes'][node['mesh']]
    assert target['extras']['sourceMeshID'] == entry['pathID']
    primitive, = target['primitives']
    assert primitive.get('mode', 4) == 4
    out = {k: glb.data(v) for k, v in primitive['attributes'].items()}
    source = channels(mesh)
    count = len(source[0])
    assert count == entry['vertices'] and all(len(a) == count for a in out.values())

    # Reverse glTF winding and recover the original index triplets verbatim.
    sub, = mesh.m_SubMeshes
    assert sub.topology == 0 and sub.indexCount == entry['triangles'] * 3
    indices = np.frombuffer(bytes(mesh.m_IndexBuffer), ('<u2', '<u4')[mesh.m_IndexFormat],
                            sub.indexCount, sub.firstByte).astype(np.int64) + sub.baseVertex
    recovered = glb.data(primitive['indices']).reshape(-1, 3)[:, (0, 2, 1)]
    np.testing.assert_array_equal(indices, recovered.flatten())

    uv_errors = []
    for i in range(8):
        key = f'TEXCOORD_{i}'
        assert (4+i in source) == (key in out)
        if key in out:
            uv = out[key].astype(float)
            uv[:, 1] = 1 - uv[:, 1]
            uv_errors.append(float(np.abs(uv - source[4+i]).max()))
    assert uv_errors and max(uv_errors) < 1e-6
    assert (3 in source) == ('_UNITY_COLOR' in out)
    if 3 in source:
        np.testing.assert_array_equal(out['_UNITY_COLOR'], source[3])

    # Compare joint names per nonzero influence, independent of palette order.
    names = np.array([fab.names[b.path_id] for b in renderer.m_Bones])
    assert len(set(names)) == len(names) == entry['sourceJoints'] == len(mesh.m_BindPose)
    j = source[13]
    w = source.get(12, np.ones((count, 1))).astype(float)
    assert w.shape == j.shape and 0 < j.shape[1] <= 4
    pad = ((0, 0), (0, 4-j.shape[1]))
    weights = np.pad(w, pad)
    joints = np.pad(j, pad)
    live = weights > 0
    np.testing.assert_array_equal(live, out['WEIGHTS_0'] > 0)
    np.testing.assert_array_equal(names[joints[live]], glb.joints[out['JOINTS_0'][live]])
    weight_error = float(np.abs(weights - out['WEIGHTS_0']).max())
    assert weight_error < 1e-6

    # Evaluate the Unity renderer at bind pose using all weighted bones.
    # This also handles prefabs whose renderer transform differs from the rig.
    mirror = np.diag([-1., 1., 1., 1.])
    bone_world = np.array([fab.world[b.path_id] for b in renderer.m_Bones])
    binds = np.array([[[getattr(m, f'e{r}{c}') for c in range(4)] for r in range(4)]
                      for m in mesh.m_BindPose])
    transforms = bone_world @ mirror @ binds
    skin = np.einsum('ni,nijk->njk', weights/weights.sum(axis=1, keepdims=True), transforms[joints])
    world = np.einsum('nij,nj->ni', skin[:, :3, :], np.column_stack((source[0], np.ones(count))))
    delta = np.linalg.norm(world - out['POSITION'], axis=1)*1000
    assert delta.max() < .02, (name, delta.max())
    return dict(renderer=name, vertices=count, triangles=sub.indexCount//3,
                uvSets=len(uv_errors), maxUvError=max(uv_errors), maxWeightError=weight_error,
                checkedInfluences=int(live.sum()), maxBindErrorMm=float(delta.max()),
                meanBindErrorMm=float(delta.mean()), indexTripletsMatch=True, jointNamesMatch=True)


def main(src):
    catalog = json.loads((LIB/'source/manifests/wardrobe-0000.json').read_bytes())
    with zipfile.ZipFile(LIB/'source/models/0000/edited/samples.zip') as package:
        body = GLB(package.read('body.glb'))
    assert len(set(body.joints)) == len(body.joints) == 103
    parts = []
    for look, selection in LOOKS.items():
        for slot, key in selection.items():
            p, = [p for p in catalog['parts'] if p['slot'] == slot and p['selection'] == key]
            parts.append((look, p))
    selected={p['glb'] for _,p in parts}
    for p in catalog['parts']:
        if p['mode']=='skin' and p['glb'] not in selected:
            parts.append(('catalog', p))
    rows = []
    for bundle in sorted({p['bundle'] for _, p in parts}):
        group = [(look, p) for look, p in parts if p['bundle'] == bundle]
        files = group[0][1]['files']
        with ExitStack() as stack:
            tables = prefab_tables(src, files, stack)
            for look, p in group:
                assert p['files'] == files and p['mode'] == 'skin'
                fab = Prefab(None, p['root'], int(p['rootGameObjectID']), tables)
                raw = (LIB/'standard/meshes'/p['glb']).read_bytes()
                assert hashlib.sha256(raw).hexdigest() + '.glb' == p['glb']
                glb = GLB(raw)
                np.testing.assert_array_equal(glb.bind, body.bind)
                np.testing.assert_array_equal(glb.joints, body.joints)
                assert len(glb.doc['meshes']) == len(p['meshes'])
                meshes = [verify_mesh(fab, glb, e) for e in p['meshes']]
                rows.append(dict(outfit=look, name=p['name'], slot=p['slot'], selection=p['selection'],
                                 glb=p['glb'], meshes=meshes))
    meshes = [m for row in rows for m in row['meshes']]
    totals = dict(garments=len(rows), meshes=len(meshes), targetJoints=len(body.joints))
    for key in ['vertices', 'triangles', 'checkedInfluences']:
        totals[key] = sum(m[key] for m in meshes)
    for key in ['maxBindErrorMm', 'maxUvError', 'maxWeightError']:
        totals[key] = max(m[key] for m in meshes)
    report = dict(scope='原版 Unity 穿着状态与标准库 GLB 的静置蒙皮对照。未包含运行时衣物贴合、动作、碰撞或渲染。',
                  method='逐顶点按 Unity 骨骼与绑定矩阵加权求静置位置，反向核对三角形顺序、UV、顶点色与非零权重对应的骨名。目标逆绑定矩阵与身体 GLB 完全一致。',
                  totals=totals, parts=rows)
    path = ROOT/'Tests/Reports/sss/0000/cloth-source.json'
    path.write_text(json.dumps(report, indent=2, ensure_ascii=False)+'\n', encoding='utf-8')
    print('PASS', totals)


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run without -O so the verification assertions execute')
    main(Path(sys.argv[1]))
