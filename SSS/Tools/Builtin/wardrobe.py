# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4"]
# ///
"""Offline import of a small, indexed subset of the supplied wardrobe."""
from argparse import ArgumentParser
from contextlib import ExitStack
from hashlib import sha256, file_digest
from io import BytesIO
from pathlib import Path
import json
import struct
import sys
import zipfile

import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[3]
LIB = ROOT / 'SSS/abdata'
sys.path.insert(0, str(ROOT / "SSS/Tools/Calibration"))
import audit_cards as ac
from audit_catalog import parse
from export_glb import (UnityPy, GLB, Prefab, Materials, require, geometry, channels,
                        triangles, skin_attributes)

# The active coordinate of the supplied preset, plus independent menu choices.
# For garments with several states, bake only the fully worn renderer.
RECIPES = [
    ('top', 'co_top', 6, '无袖针织衫', 'o_cf_top_nosleeven_00'),
    ('bottom', 'co_bot', 17, '长裤', 'o_cf_bot_pants01'),
    ('socks', 'co_socks', 5, '短袜', 'o_cm_socks_01'),
    ('shoes', 'co_shoes', 7, '后袢凉鞋', 'o_shoes_03'),
    ('item0', 'ao_face', 1, '波士顿眼镜', None),
    ('innerTop', 'co_bra', 7, '蝴蝶结内搭上装', 'o_bra_a'),
    ('innerBottom', 'co_shorts', 4, '蝴蝶结内搭下装', 'o_shorts_a'),
    ('gloves', 'co_gloves', 1, '短手套', 'o_gloves_short_00'),
    ('legwear', 'co_panst', 1, '连裤袜', 'o_panst_a'),
    ('front', 'bo_hair_f', 1, '卷边刘海', None),
    ('back', 'bo_hair_b', 2, '挂耳短发', None),
    ('side', 'bo_hair_s', 1, '中长侧发', None),
    ('otherHair', 'bo_hair_o', 1, '双翘发束', None),
    # Append the other two coordinates without changing existing catalog positions.
    ('top', 'co_top', 3, '短袖 T 恤', 'o_cf_top_tshirt00_a_out'),
    ('bottom', 'co_bot', 12, '牛仔短裤', 'o_cf_bot_denim00'),
    ('socks', 'co_socks', 4, '中筒袜', 'o_cm_socks_00'),
    ('shoes', 'co_shoes', 5, '跑鞋', 'o_shoes_01'),
    ('innerTop', 'co_bra', 3, '泳装上衣', ('o_bra_a', 'o_bra_ribon_a')),
    ('innerBottom', 'co_shorts', 2, '泳装下装', ('o_shorts_a', 'o_shorts_ribon_a')),
    ('shoes', 'co_shoes', 26, '沙滩凉鞋', 'o_shoes_flipflops'),
    # Tailored uniform. Use the normal-state garment renderers that share
    # the 103-joint body hierarchy, not the alternate dynamic-skirt rigs.
    ('top', 'co_top', 24, '西装外套', 'o_cf_top_suit2_a'),
    ('bottom', 'co_bot', 9, '直筒裙', 'o_bot_tsk00_a'),
    ('socks', 'co_socks', 11, '长筒袜', 'o_cf_socks_tundere00'),
    ('shoes', 'co_shoes', 2, '乐福鞋', 'cf_o_loafer_00'),
    ('top', 'co_top', 34, '衬衫马甲', 'o_top_shirts01'),
    ('top', 'co_top', 46, '运动外套', 'o_cf_top_jersey00_a'),
    ('bottom', 'co_bot', 29, '运动长裤', 'o_cf_bot_jersey00'),
    ('bottom', 'co_bot', 18, '牛仔长裤', 'o_cf_bot_denim01'),
    ('top', 'co_top', 19, '长袖衬衫', ('o_top_blous00_t_a', 'o_top_blous00_t_sode1', 'o_top_blous00_in_b_a')),
    ('top', 'co_top', 52, '安保衬衫', ('o_top_ssg00_t_a', 'o_top_ssg00_in_b_a')),
    ('bottom', 'co_bot', 33, '安保制服裙', 'o_bot_sgtsk00_a'),
    ('front', 'bo_hair_f', 5, '碎齐刘海', None),
    ('front', 'bo_hair_f', 8, '空气刘海', None),
    ('front', 'bo_hair_f', 18, '中分波浪', None),
    ('front', 'bo_hair_f', 7, '齐切 M 型刘海', None),
    ('back', 'bo_hair_b', 3, '自然长发', None),
    ('back', 'bo_hair_b', 5, '马尾辫', None),
    ('back', 'bo_hair_b', 13, '卷曲波波头', None),
    ('back', 'bo_hair_b', 24, '丸子头', None),
    ('side', 'bo_hair_s', 4, '简约侧发', None),
    ('side', 'bo_hair_s', 7, '波浪侧发', None),
    ('side', 'bo_hair_s', 9, '细侧编发', None),
    ('otherHair', 'bo_hair_o', 3, '单翘发束', None),
    ('otherHair', 'bo_hair_o', 8, '双触角发束', None),
    ('otherHair', 'bo_hair_o', 10, '发髻', None),
    ('otherHair', 'bo_hair_o', 14, '心形发束', None),
    # Keep selection numbers unique within item0 for the existing icon index.
    ('item0', 'ao_face', 8, '运动太阳镜', None),
    ('item0', 'ao_face', 11, '飞行护目镜', None),
    ('item0', 'ao_face', 13, '圆环耳饰', None),
    ('item0', 'ao_face', 14, '星形耳饰', None),
    ('item0', 'ao_head', 3, '头戴耳机', None),
    ('item0', 'ao_head', 5, '细发箍', None),
    ('item0', 'ao_head', 6, '蝴蝶结发箍', None),
    ('item0', 'ao_head', 18, '猫耳', None),
    ('item0', 'ao_head', 54, '猫耳耳机', None),
    ('item0', 'ao_hair', 32, '侧边发夹', None),
    ('item0', 'ao_hair', 35, '星形发夹', None),
    ('item0', 'ao_hair', 39, '花朵发夹', None),
    # Catalog expansion. Existing array offsets remain stable for saved documents.
    ('top', 'co_top', 47, '修身运动外套', 'o_cf_top_jersey00_a'),
    ('bottom', 'co_bot', 30, '修身运动长裤', 'o_cf_bot_slimjersey00'),
    ('top', 'co_top', 18, '连帽卫衣', 'o_cf_top_parker01a'),
    ('bottom', 'co_bot', 4, '卷边短裤', 'o_cf_bot_pants_00'),
    ('shoes', 'co_shoes', 1, '休闲运动鞋', 'o_shose_cusual'),
    ('socks', 'co_socks', 6, '运动短袜', 'o_cm_socks_02'),
    ('shoes', 'co_shoes', 6, '平底鞋', 'o_shoes_00'),
    ('socks', 'co_socks', 2, '翻边短袜', 'o_cf_socks_heroine00'),
    ('front', 'bo_hair_f', 21, '左分不对称刘海', None),
    ('front', 'bo_hair_f', 9, '交叉 M 型刘海', None),
    ('back', 'bo_hair_b', 7, '挂耳波波头', None),
    ('back', 'bo_hair_b', 8, '外翘短发', None),
    ('side', 'bo_hair_s', 2, '利落侧发', None),
    ('side', 'bo_hair_s', 5, '短侧发', None),
    ('otherHair', 'bo_hair_o', 7, '迷你翘发', None),
    ('otherHair', 'bo_hair_o', 11, '双丸子', None),
    ('item0', 'ao_head', 48, '遮阳帽', None),
    ('item0', 'ao_head', 49, '荷叶边发箍', None),
    ('item0', 'ao_head', 52, '安保帽', None),
    ('item0', 'ao_head', 55, '西部帽', None),
    ('item0', 'ao_hair', 33, '发夹 3', None),
    ('item0', 'ao_hair', 34, '珍珠发夹', None),
    ('item0', 'ao_hair', 36, '交叉发夹', None),
    ('item0', 'ao_hair', 31, '和风花饰', None),
]


def store(folder, ext, raw):
    key = sha256(raw).hexdigest()+ext
    file = LIB/'standard'/folder/key
    file.parent.mkdir(parents=True, exist_ok=True)
    if not file.exists():
        with file.open('xb') as out:
            out.write(raw)
    require(file.read_bytes() == raw, 'Hash collision or damaged asset')
    return key


def png(image):
    out = BytesIO()
    image.save(out, format='PNG')
    return store('textures', '.png', out.getvalue())


def catalog(root, table, key):
    directory = root/'05_Text/TextAsset/abdata/list/characustom/000_00.unity3d'
    path, = directory.glob(table+'[[]000_00]__*.bytes')
    code, _, items = parse(path.read_bytes())
    row = items[key]
    expected = {'bo_head':'chara/head/head_00.unity3d',
                'co_panst':'chara/co_panst_005_00.unity3d'}.get(table, f'chara/{table}_000_00.unity3d')
    require(row[31] == expected, 'Unexpected source location')
    return code, row


def read_prefab(root, row, stack):
    env = UnityPy.Environment()
    files = []
    for p in sorted((root/'01_Unity/abdata'/row[31]).glob('CAB-*')):
        stream = stack.enter_context(p.open('rb'))
        files.append(dict(path=p.relative_to(root).as_posix(), bytes=p.stat().st_size,
                          sha256=file_digest(stream, 'sha256').hexdigest()))
        stream.seek(0)
        env.load_file(stream, name=p.name)
    objs = {o.path_id: o for o in env.objects}
    def group(name):
        return {k: o.read() for k, o in objs.items() if o.type.name == name}
    ts = group('Transform')
    roots = {t.m_GameObject.path_id: k for k, t in ts.items() if not t.m_Father.path_id}
    return Prefab(None, row[32], None, (objs, group('GameObject'), ts, roots)), files


class Base:
    """Map each wardrobe-local joint index into the exact base GLB's bind space."""
    def __init__(self):
        archive = LIB/'source/models/0000/edited/samples.zip'
        with zipfile.ZipFile(archive) as z:
            body = z.read('body.glb')
        self.id = sha256(body).hexdigest()
        end = 20 + struct.unpack_from('<I', body, 12)[0]
        gltf = json.loads(body[20:end])
        skin, = gltf['skins']
        self.nodes = [n for n in gltf['nodes'] if 'mesh' not in n]
        require('mesh' in gltf['nodes'][-1] and len(self.nodes)+1 == len(gltf['nodes']), 'Base rig layout')
        self.joints = skin['joints']
        self.root = skin['skeleton']
        self.palette = {self.nodes[k]['name']: j for j, k in enumerate(self.joints)}
        require(len(self.palette) == len(self.joints) == 103, 'Body joint count')
        a = gltf['accessors'][skin['inverseBindMatrices']]
        v = gltf['bufferViews'][a['bufferView']]
        require(a['componentType'] == 5126 and v['byteLength'] == len(self.joints)*64, 'Base pose data')
        self.inverse = np.frombuffer(body, dtype='<f4', offset=end+8+v['byteOffset'],
                                     count=16*len(self.joints)).reshape(-1, 16)
        self.world = {self.nodes[k]['name']: np.linalg.inv(self.inverse[j].reshape(4, 4).T)
                      for j, k in enumerate(self.joints)}

    def garment(self, glb, fab, renderer, materials, *, retarget=None):
        # Some source clothes use a subset of the base joints, reordered, with
        # slight differences in the exporter's rest transforms. Preserve their
        # local weights but use the target bind matrices and hierarchy verbatim.
        (key, ptr, mr, enabled), = [r for r in fab.parts if fab.names[r[0]] == renderer]
        require(enabled and not ptr.file_id and len(mr.m_Materials) == 1, 'Wardrobe renderer')
        mesh = ptr.read()
        require(not mesh.m_Shapes.channels and len(mesh.m_SubMeshes) == 1, 'Garment geometry')
        names = [fab.names[b.path_id] for b in mr.m_Bones]
        require(len(names) == len(set(names)) == len(mesh.m_BindPose), 'Non-unique joints')
        c = channels(mesh)
        if retarget is None:
            remap = np.array([self.palette[n] for n in names])
            c[13] = remap[c[13]]
        root_inv = np.linalg.inv(fab.world[fab.root])
        transform = root_inv @ fab.world[key]
        # A few renderers (notably the denim shorts) carry an extra rotation
        # that Unity ignores during skinning. Use the actual common bind-space
        # transform when the renderer and the skin matrices disagree.
        mirror = np.diag([-1., 1., 1., 1.])
        inverse = np.array([[[getattr(mat, f'e{i}{j}') for j in range(4)] for i in range(4)]
                            for mat in mesh.m_BindPose])
        matrices = np.array([root_inv @ fab.world[b.path_id] for b in mr.m_Bones]) @ mirror @ inverse @ mirror
        if not np.allclose(matrices, transform, atol=1e-5):
            base_mats = [self.world[n] @ mirror @ inv @ mirror for n, inv in zip(names, inverse) if n in self.world]
            if base_mats and np.allclose(base_mats, np.eye(4), atol=1e-4):
                transform = np.eye(4)
            elif retarget is not None and not np.allclose(matrices, matrices[0], atol=1e-5):
                # Dynamic cloth chains may have a nonzero rest pose. Work in
                # the common bind space of the standard skeleton.
                stable = [matrix for name, matrix in zip(names, matrices) if name in self.palette]
                transform = np.median(stable if stable else matrices, axis=0)
                if np.allclose(transform, np.eye(4), atol=1e-4):
                    transform = np.eye(4)
            else:
                require(np.allclose(matrices, matrices[0], atol=1e-5), 'Inconsistent bind space')
                transform = np.eye(4) if np.allclose(matrices, np.eye(4), atol=1e-5) else matrices[0]
        r = transform[:3, :3]
        require(np.allclose(r.T @ r, np.eye(3), atol=1e-5) and np.linalg.det(r)>0, 'Rest scale')
        for i in (0, 1, 2):
            if i in c:
                c[i][:, :3] = c[i][:, :3] @ r.T
        c[0] += transform[:3, 3]
        attrs = geometry(glb, c)
        transfer = retarget(names, c) if retarget else {}
        skin, stats, _ = skin_attributes(glb, c, len(self.joints))
        attrs.update(skin)
        if 'skins' not in glb.doc:
            glb.doc['nodes'] = self.nodes.copy()
            glb.doc['scenes'][0]['nodes'] = [self.root]
            glb.add('skins', dict(skeleton=self.root, joints=self.joints,
                                 inverseBindMatrices=glb.array(self.inverse, 'MAT4', target=None)))
        mat = materials.add(mr.m_Materials[0])
        idx, = triangles(mesh)
        prim = dict(attributes=attrs, material=mat, indices=glb.array(idx, 'SCALAR', 'H', 34963))
        mid = glb.add('meshes', dict(name=mesh.m_Name, primitives=[prim], extras=dict(sourceMeshID=str(ptr.path_id))))
        node = glb.add('nodes', dict(name=renderer, skin=0, mesh=mid))
        glb.doc['scenes'][0]['nodes'].append(node)
        return [dict(renderer=renderer, rendererID=str(mr.object_reader.path_id), pathID=str(ptr.path_id),
                     sourceJoints=len(names), baseSHA256=self.id, vertices=len(c[0]),
                     triangles=len(idx)//3, **stats, **transfer)]


def cloth_maps(root, row):
    result = {}
    for slot, bundle, col in [('map', 37, 34), ('layerMask', 5, 6), ('bodyMask', 49, 48), ('bodyMask', 51, 50)]:
        if row.get(col, '0') == '0':
            continue
        require(row[bundle] == row[31], 'Unexpected texture bundle')
        directory = root/'02_Images/Texture2D/abdata/chara'/Path(row[bundle]).name
        path, = directory.glob(row[col]+'__*.png')
        with Image.open(path) as image:
            require(image.width == image.height and image.width <= 4096, 'Image bounds')
            if slot == 'bodyMask':
                # Red means covered in the supplied mask. The application
                # expects alphaMap.g = 0 for occluded areas in glTF UV0.
                a = ImageOps.invert(image.getchannel('R')).resize((1024, 1024), Image.Resampling.BILINEAR)
                image = Image.merge('RGBA', (a, a, a, a))
            else:
                image = image.convert('RGBA').resize((1024, 1024), Image.Resampling.LANCZOS)
            result[slot] = dict(id=png(image), source=path.relative_to(root).as_posix())
    return result


def hair_maps(root, row, mats):
    reference = json.loads((LIB/'source/manifests/hair-0000.json').read_text(encoding='utf-8'))
    result = {}
    # Some side hair styles share the highlight through their line renderer.
    slots = {**mats.records[1]['textures'], **mats.records[0]['textures']}
    for key in ['_Hair_color_mask', '_Highlight_texture', '_Lamp', '_Mat_cap', '_md_01', '_md_02']:
        if key not in slots and key == '_Highlight_texture':
            # Some styles specify no override and inherit the 00 preset gloss.
            result[key] = dict(reference['parts']['front']['textures'][key], inherited=True)
            continue
        if key not in slots and key == '_md_02':
            continue
        info = slots[key].copy()
        if key in ['_Highlight_texture', '_Lamp']:
            shared = reference['parts']['front']['textures'][key]
            require((info['cab'], info['pathID']) == (shared['cab'], shared['pathID']), 'Shared hair map ID')
            result[key] = shared
            continue
        directory = root/'02_Images/Texture2D/abdata/chara'/Path(row[31]).name
        image = directory/(info['name']+'__'+info['pathID']+'.png')
        require(image.is_file() and image.resolve().is_relative_to(directory), 'Local hair texture')
        with Image.open(image) as img:
            require(img.size == (info['width'], info['height']), 'Image dimensions')
        info.update(id=store('textures', '.png', image.read_bytes()), source=image.relative_to(root).as_posix())
        result[key] = info
    return result


def convert(root, base, clothes, recipe, other_outfits):
    slot, table, number, label, renderer = recipe
    cat, row = catalog(root, table, number)
    with ExitStack() as stack:
        fab, files = read_prefab(root, row, stack)
        source = dict(bundle=row[31], root=row[32], rootGameObjectID=str(fab.trs[fab.root].m_GameObject.path_id))
        glb = GLB(source)
        info = dict(slot=slot, category=cat, selection=number, name=label, table=table, files=files, **source)
        if renderer:
            mats = Materials(glb, None, False, False)
            renderers = renderer if isinstance(renderer, tuple) else [renderer]
            meshes = [record for name in renderers for record in base.garment(glb, fab, name, mats)]
            choice = clothes[cat-105]
            # Inner layers are stored in the outfit but hidden by the active
            # outer garments. Keep them selectable without drawing twice.
            active = choice['id'] == number and slot not in ('innerTop', 'innerBottom')
            if choice['id'] != number:
                choice = next((o[cat-105] for o in other_outfits if o[cat-105]['id'] == number), choice)
            info.update(textures=cloth_maps(root, row), position=[0, 0, 0], mode='skin',
                        colors=[x['baseColor'] for x in choice['colorInfo'][:3]], default=active)
        else:
            if table.startswith('bo_hair_'):
                # Keep the outer shell second for the glTF outline pass, and
                # keep the separately skinned hair tie if this style has one.
                def order(part):
                    name = fab.names[part[0]]
                    return 2 if name.endswith('_acs') else 1 if name.endswith('line') else 0
                fab.parts.sort(key=order)
                require(list(map(order, fab.parts)) in ([0, 1], [0, 1, 2]), 'Missing hair outline')
            mats = Materials(glb, None, False, False)
            meshes = fab.bake(glb, mats, None)
            for data, (_, _, mr, active) in zip(meshes, fab.parts):
                require(active, 'Inactive accessory renderer')
                data['rendererID'] = str(mr.object_reader.path_id)
            if table.startswith('bo_hair_'):
                outline = glb.doc['meshes'][1]
                if outline['name'].endswith('00line'):
                    outline['name'] = outline['name'][:-4]+'_line'
                pos = [-v for v in fab.local[fab.root]['translation']]
                info.update(mode='socket', position=pos, anchor='cf_s_headlink',
                            default=False, textures=hair_maps(root, row, mats))
            else:
                head, _ = read_prefab(root, catalog(root, 'bo_head', 0)[1], stack)
                k, = [k for k, name in head.names.items() if name == row[57]]
                rot = head.world[k][:3, :3]
                require(np.allclose(rot[1], [0, 1, 0], atol=1e-5) and
                        np.allclose(rot.T @ rot, np.eye(3), atol=1e-5), 'Unsupported socket rotation')
                yaw = round(float(np.degrees(np.arctan2(rot[0, 2], rot[0, 0]))), 3)
                if yaw:
                    info['rotation'] = [0, yaw, 0]
                info.update(mode='socket', position=head.world[k][:3, 3].tolist(), anchor='cf_s_headlink',
                            socket=row[57], default=False, textures={})
        return dict(**info, meshes=meshes, glb=store('meshes', '.glb', glb.encode()))


if __name__ == '__main__':
    cli = ArgumentParser()
    cli.add_argument('sources', type=Path)
    cli.add_argument('--append', action='store_true',
                     help='Preserve and verify the published catalog prefix; import new suffix entries only.')
    args = cli.parse_args()
    root = args.sources.resolve(strict=True)
    base = Base()
    stream = BytesIO(next((LIB/'source/configurations/0000').glob('ill_Default_Female__*.bytes')).read_bytes())
    ac.png_header(stream)
    card = ac.parse(stream.read()).blocks
    outfit = card['Coordinate'][card['Status']['coordinateType']][0]['parts']
    output = LIB/'source/manifests/wardrobe-0000.json'
    require(len({(s,n) for s,_,n,_,_ in RECIPES}) == len(RECIPES), 'Ambiguous preview identity')
    parts = []
    if args.append:
        previous = json.loads(output.read_bytes())
        require(previous['format'] == 'charaAuto.Wardrobe' and previous['version'] == 1, 'Catalog version')
        parts = previous['parts']
        require(len(parts) <= len(RECIPES), 'Refusing to truncate the previous catalog')
        for p, recipe in zip(parts, RECIPES):
            require(tuple(p[k] for k in ('slot', 'table', 'selection', 'name')) == recipe[:4],
                    'Published catalog changed. Run a full import after verifying the change.')
            for folder, name in [('meshes', p['glb']), *(('textures', t['id']) for t in p['textures'].values())]:
                artifact = LIB/'standard'/folder/name
                require(artifact.resolve().is_relative_to((LIB/'standard'/folder).resolve()) and
                        sha256(artifact.read_bytes()).hexdigest() == artifact.stem, 'Damaged artifact')
    for recipe in RECIPES[len(parts):]:
        part = convert(root, base, outfit, recipe, [o[0]['parts'] for o in card['Coordinate']])
        parts.append(part)
        print(part['slot'], part['selection'], part['glb'], flush=True)
    report = dict(format='charaAuto.Wardrobe', version=1, parts=parts)
    output.with_suffix('.tmp').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    output.with_suffix('.tmp').replace(output)
