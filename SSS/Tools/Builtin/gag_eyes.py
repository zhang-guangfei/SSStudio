# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4"]
# ///
"""uv run --offline builtin/gag_eyes.py "E:/ILLGAMES/svs package" """
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import struct
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
from wardrobe import GLB, LIB, Materials, Prefab, parse, require, store

RENDERER = 'cf_O_gag_eye_00'
MANIFESTS = LIB/'source/manifests'


def read(doc, data, index):
    a = doc['accessors'][index]
    view = doc['bufferViews'][a['bufferView']]
    require(not view.get('byteStride') and not a.get('byteOffset'), 'Expected packed streams')
    dtype = np.dtype({5126: '<f4', 5123: '<u2', 5121: 'u1'}[a['componentType']])
    size = view['byteLength']//dtype.itemsize
    return np.frombuffer(data, dtype, size, view['byteOffset']).reshape(a['count'], -1)


def binding(doc, data, name):
    node, = [n for n in doc['nodes'] if n['name'] == name and 'mesh' in n]
    skin = doc['skins'][node['skin']]
    names = [doc['nodes'][i]['name'] for i in skin['joints']]
    require(len(set(names)) == len(names), 'Ambiguous skin joints')
    return dict(zip(names, read(doc, data, skin['inverseBindMatrices']), strict=True))


def check_binding(head, glb):
    # The two heads share joint names but have different bind translations.
    # Reuse the current face skin at runtime only after checking each separately.
    raw = (LIB/'standard/meshes'/head['asset']).read_bytes()
    require(sha256(raw).hexdigest()+'.glb' == head['asset'], 'Head GLB digest mismatch')
    end = 20 + struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:end])
    face = binding(doc, raw[end+8:], 'cf_O_face')
    eyes = binding(glb.doc, glb.data, RENDERER)
    require(list(eyes) == ['cf_J_Eye_rz_R', 'cf_J_Eye_rz_L'], 'Unexpected eye skin')
    for name, matrix in eyes.items():
        require(np.array_equal(matrix, face[name]), 'Eye inverse bind mismatch '+name)
    rest = {n['name']: n for n in doc['nodes'] if 'mesh' not in n}
    for node in glb.doc['nodes']:
        if 'mesh' not in node:
            require(all(rest[node['name']][k] == node[k] for k in ('translation', 'rotation', 'scale')),
                    'Eye rest transform mismatch '+node['name'])
    return list(eyes)


def streams(glb, joints):
    primitive, = glb.doc['meshes'][0]['primitives']
    attrs = primitive['attributes']

    def values(key):
        return read(glb.doc, glb.data, attrs[key])

    def floats(a):
        # Shortest float32 round-trip strings keep the JSON small.
        return [float(str(v)) for v in a.flat]

    index = read(glb.doc, glb.data, primitive['indices']).ravel()
    ids, weights, color = values('JOINTS_0'), values('WEIGHTS_0'), values('_UNITY_COLOR')
    require(ids.shape == weights.shape == color.shape == (248, 4), 'Unexpected eye vertex layout')
    require(len(index) == 416*3 and index.max() < len(ids), 'Invalid eye triangle indices')
    require(np.all(weights == [1, 0, 0, 0]) and ids.max() == 1, 'Unexpected eye weights')
    for bone, rgba in enumerate(([0, 255, 0, 255], [255, 0, 0, 255])):
        mask = ids[:, 0] == bone
        require(mask.sum() == 124 and np.all(color[mask] == rgba), 'Eye side mask mismatch')
    return dict(position=floats(values('POSITION')), uv=floats(values('TEXCOORD_0')),
                index=index.tolist(), skinIndex=ids.ravel().tolist(), skinWeight=floats(weights),
                joints=joints, color=(color//255).ravel().tolist())


def eye_set(root):
    source = root/'05_Text/TextAsset/abdata/list/characustom/000_00.unity3d/cha_eyeset[000_00]__-7596927088868948215.bytes'
    table = source.read_bytes()
    category, distribution, rows = parse(table)
    row = rows[12]
    require(row[26] == row[22] == '12' and row[20] == '1', 'Unexpected eye set')
    require(row[37] == row[116] == 'chara/mt_eye_000_00.unity3d' and
            row[34] == row[117] == 'cf_t_gageye_00', 'Eye texture reference changed')
    path_id = '1369026536231029692'
    image = root/'02_Images/Texture2D/abdata'/row[37]/(row[34]+'__'+path_id+'.png')
    with Image.open(image) as png:
        require(png.format == 'PNG' and png.mode == 'RGBA' and png.size == (1024, 1024), 'Eye PNG')
        png.verify()
    asset = store('textures', '.png', image.read_bytes())
    return asset, dict(id=12, name=row[42], category=category, distribution=distribution,
                       table='cha_eyeset', source=source.relative_to(root).as_posix(),
                       sha256=sha256(table).hexdigest(), fields=row, texturePathID=path_id,
                       textureSource=image.relative_to(root).as_posix())


def build(package):
    ab = (package/'SamabakeScramble/abdata').resolve(strict=True)
    heads = json.loads((MANIFESTS/'heads-0000.json').read_bytes())['heads']
    require([h['id'] for h in heads] == [0, 1], 'Expected heads 00 and 01')
    payload, records = {}, []
    for head in heads:
        source = head['source']
        path = ab/source['bundle']
        require(sha256(path.read_bytes()).hexdigest() == source['sha256'], 'Head bundle changed')
        prefab = Prefab(path, source['root'], None)
        glb = GLB({k: source[k] for k in ('bundle', 'root', 'rootGameObjectID')})
        row, = prefab.bake(glb, Materials(glb, ab, False, True), [RENDERER])
        require(row['morphs'] == 0 and row['maxBindMatrixError'] < 1e-6, 'Eye rest pose')
        require(row['materials'] == ['cf_m_gageye_00'], 'Eye material')
        joints = check_binding(head, glb)
        payload[head['id']] = streams(glb, joints)
        asset = store('meshes', '.glb', glb.encode())
        records.append(dict(id=head['id'], head=head['asset'], glb=asset, joints=joints,
                            bundle=source['bundle'], sourceSHA256=source['sha256'], **row))
    texture, config = eye_set(package/'sources')
    raw = json.dumps(payload, separators=(',', ':'), allow_nan=False).encode()
    file = 'standard/presets/gag-eyes-0000.json'
    (LIB/file).write_bytes(raw)
    register = dict(version=1, file=file, sha256=sha256(raw).hexdigest(), bytes=len(raw),
                    binding='cf_O_face', uv='glTF', heads=records, texture=texture, eyeSet=config)
    (MANIFESTS/'gag-eyes-0000.json').write_bytes((json.dumps(register, indent=2)+'\n').encode())
    print(file, len(raw), register['sha256'])


if __name__ == '__main__':
    parser = ArgumentParser()
    parser.add_argument('package', type=Path)
    build(parser.parse_args().package)
