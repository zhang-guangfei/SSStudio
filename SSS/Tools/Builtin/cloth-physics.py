# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4"]
# ///
"""Read high-detail clothing rigs from the supplied Unity source. No GLB is rewritten."""
from argparse import ArgumentParser
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
import base64
import json
import zlib

from wardrobe import LIB, Base, Prefab, channels, np, require


def rounded(values):
    return [round(float(v), 8) for v in values]


def xyz(v):
    return [-v['x'], v['y'], v['z']]


def axis(v):
    return np.eye(3)[v] * (-1 if v == 0 else 1)


def relative(fab, k, ancestor):
    return np.linalg.solve(fab.world[ancestor], fab.world[k])


def anchor(fab, k, names):
    while k and fab.names[k] not in names:
        k = fab.trs[k].m_Father.path_id
    require(k, 'No body anchor')
    return k


def components(fab, tables):
    objs, gos = tables[:2]
    for k in fab.names:
        for ref in gos[fab.trs[k].m_GameObject.path_id].m_Component:
            o = objs[ref.component.path_id]
            if o.type.name == 'MonoBehaviour':
                d = o.read_typetree()
                if d['m_Enabled']:
                    yield k, o.read().m_Script.read().m_ClassName, d, str(o.path_id)


def neutral_hit_overrides():
    """Evaluate ShapeBodyInfoFemale.UpdateCorrect() rest overrides at neutral (sample 12)."""
    body = json.loads((LIB/'source/manifests/body-0000.json').read_text(encoding='utf-8'))
    tracks = body['tracks']

    def src_val(name, ax):
        arr = tracks.get(name, {}).get(ax)
        return float(arr[12]) if arr is not None else (1.0 if ax[0] == 'S' else 0.0)

    def prod(names, ax):
        v = 1.0
        for n in names:
            v *= src_val(n, ax)
        return v

    def total(names, ax):
        return sum(src_val(n, ax) for n in names)

    siri_px_l = (-src_val('cf_a_hit_siri_kosi1sz', 'Px') + src_val('cf_a_hit_siri_kosi2sx', 'Px')
                 + src_val('cf_a_hit_siri_kosi2sz', 'Px') + src_val('cf_a_hit_siri_siri', 'Px')
                 + src_val('cf_a_hit_siri_legup1', 'Px'))
    siri_py = total(('cf_a_hit_siri_kosi1sz', 'cf_a_hit_siri_siri'), 'Py')
    siri_pz = total(('cf_a_hit_siri_kosi1sz', 'cf_a_hit_siri_kosi2sz', 'cf_a_hit_siri_siri'), 'Pz')
    siri_s_names = ('cf_a_hit_siri_kosi1sz', 'cf_a_hit_siri_kosi2sz', 'cf_a_hit_siri_siri')
    siri_scale = tuple(prod(siri_s_names, ax) for ax in ('Sx', 'Sy', 'Sz'))

    sh_px_l = total(('cf_a_hit_shoulder_spine3sx', 'cf_a_hit_shoulder_shoulderw'), 'Px')
    sh_py = total(('cf_a_hit_shoulder_spine3sx', 'cf_a_hit_shoulder_shoulders'), 'Py')
    sh_pz = total(('cf_a_hit_shoulder_spine3sx', 'cf_a_hit_shoulder_shoulders'), 'Pz')
    sh_scale = (
        prod(('cf_a_hit_shoulder_spine3sx', 'cf_a_hit_shoulder_shoulders'), 'Sx'),
        prod(('cf_a_hit_shoulder_spine3sx', 'cf_a_hit_shoulder_shoulders'), 'Sy'),
        prod(('cf_a_hit_shoulder_spine3sx', 'cf_a_hit_shoulder_spine3sz', 'cf_a_hit_shoulder_shoulders'), 'Sz'),
    )

    sp1_s_names = ('cf_a_hit_spine01_spine2_s', 'cf_a_hit_spine01_spine1_s', 'cf_a_hit_spine01_berry')
    sp2_s_names = ('cf_a_hit_spine02_spine2_s', 'cf_a_hit_spine02_berry')
    berry_s_names = ('cf_a_hit_berry_spine1_s', 'cf_a_hit_berry_kosi1_s', 'cf_a_hit_berry_shape')
    bust_s_names = ('cf_a_hit_bust_size1', 'cf_a_hit_bust_size2', 'cf_a_hit_bust_shape1', 'cf_a_hit_bust_shape_tz')
    bust_py = total(('cf_a_hit_bust_size1', 'cf_a_hit_bust_shape2'), 'Py')
    bust_pz = total(('cf_a_hit_bust_size1', 'cf_a_hit_bust_shape1', 'cf_a_hit_bust_shape_tz'), 'Pz')
    bust_scale = tuple(total(bust_s_names, ax) for ax in ('Sx', 'Sy', 'Sz'))

    return {
        'cf_hit_siri_L': ((siri_px_l, siri_py, siri_pz), siri_scale),
        'cf_hit_siri_R': ((-siri_px_l, siri_py, siri_pz), siri_scale),
        'cf_hit_shoulder_L': ((sh_px_l, sh_py, sh_pz), sh_scale),
        'cf_hit_shoulder_R': ((-sh_px_l, sh_py, sh_pz), sh_scale),
        'cf_hit_spine01': ((None, None, total(('cf_a_hit_spine01_spine1_s', 'cf_a_hit_spine01_berry'), 'Pz')),
                           tuple(prod(sp1_s_names, ax) for ax in ('Sx', 'Sy', 'Sz'))),
        'cf_hit_spine02': ((None,
                            total(('cf_a_hit_spine02_spine2_s', 'cf_a_hit_spine02_berry'), 'Py'),
                            total(('cf_a_hit_spine02_spine2_s', 'cf_a_hit_spine02_berry'), 'Pz')),
                           tuple(prod(sp2_s_names, ax) for ax in ('Sx', 'Sy', 'Sz'))),
        'cf_hit_berry': ((src_val('cf_a_hit_berry_shape', 'Px'),
                          total(('cf_a_hit_berry_spine1_s', 'cf_a_hit_berry_kosi1_s', 'cf_a_hit_berry_shape'), 'Py'),
                          total(('cf_a_hit_berry_spine1_s', 'cf_a_hit_berry_kosi1_s', 'cf_a_hit_berry_shape'), 'Pz')),
                         tuple(prod(berry_s_names, ax) for ax in ('Sx', 'Sy', 'Sz'))),
        'cf_hit_bust02_L': ((None, bust_py, bust_pz), bust_scale),
        'cf_hit_bust02_R': ((None, bust_py, bust_pz), bust_scale),
    }


def apply_hit_override(local_mat, pos_override, scale_override):
    out = local_mat.copy()
    for i in range(3):
        col = out[:3, i]
        norm = float(np.linalg.norm(col))
        if norm > 1e-12:
            out[:3, i] = (col / norm) * scale_override[i]
    px, py, pz = pos_override
    if px is not None:
        out[0, 3] = -px
    if py is not None:
        out[1, 3] = py
    if pz is not None:
        out[2, 3] = pz
    return out


def colliders(root, names):
    tables = Prefab.tables(root/'chara/body/bone/000.unity3d')
    f = Prefab(None, 'p_cf_sv_body_bone_00', None, tables)
    overrides = neutral_hit_overrides()
    for k, typ, d, path in components(f, tables):
        if typ not in ('MagicaSphereCollider', 'MagicaCapsuleCollider', 'DynamicBoneCollider'):
            continue
        host = anchor(f, k, names)
        hit_name = f.names[k]
        if hit_name in overrides:
            parent_k = f.trs[k].m_Father.path_id
            local_mat = apply_hit_override(relative(f, k, parent_k), *overrides[hit_name])
            mat = relative(f, parent_k, host) @ local_mat
        else:
            mat = relative(f, k, host)
        sx, sy, sz = (float(np.linalg.norm(mat[:3, i])) for i in range(3))
        if typ == 'DynamicBoneCollider':
            require(d['m_Bound'] == 0, 'Unexpected collider direction')
            a = b = d['m_Radius']
            v = axis(d['m_Direction']) * max(0., d['m_Height'] * .5 - a)
            p = np.array(xyz(d['m_Center']))
            r_scale = sx
        else:
            p = np.array(xyz(d['center']))
            if typ == 'MagicaSphereCollider':
                a = b = d['radius']
                v = np.zeros(3)
                r_scale = sx
            else:
                a, b = d['startRadius'], d['endRadius']
                v = axis(d['axis']) * d['length'] * .5
                r_scale = sx if d['axis'] == 0 else (max(sx, sy) if d['axis'] == 1 else sz)
        def point(pos):
            return rounded((mat @ [*pos, 1])[:3])
        yield dict(type=typ, path=path, anchor=f.names[host], hit=hit_name,
                   a=point(p-v), b=point(p+v), radii=rounded([a * r_scale, b * r_scale]))


def magica(d, objects, add):
    ids = [r['m_PathID'] for r in d['useTransformList']]
    data = objects[d['clothData']['m_PathID']].read_typetree()
    keys = [add(ids[i]) for i in data['useVertexList']]
    p = d['clothParams']
    pairs = []
    for link in data['structDistanceDataList']:
        i, j = link['vertexIndex'], link['targetVertexIndex']
        if i < j:
            pairs.append([keys[i], keys[j], round(link['length'], 8)])
    def curve(key):
        c = p[key]
        return rounded([c['startValue'], c['endValue'] if c['useEndValue'] else c['startValue'],
                        c['curveValue'] if c['useCurveValue'] else 0])
    suffix = '2' if p['algorithm'] == 1 else ''
    return dict(nodes=keys, selection=data['selectionData'], depth=rounded(data['vertexDepthList']),
                parents=data['parentList'], links=pairs, radius=curve('radius'), mass=curve('mass'),
                gravity=curve('gravity') if p['useGravity'] else [0]*3, direction=xyz(p['gravityDirection']),
                drag=curve('drag') if p['useDrag'] else [0]*3,
                restore=curve('restoreRotation'+suffix) if p['useRestoreRotation'] else [0]*3,
                angle=curve('clampRotationAngle'+suffix) if p['useClampRotation'] else [180]*3,
                move=curve('worldMoveInfluence'), rotation=curve('worldRotationInfluence'),
                stiffness=curve('structDistanceStiffness'), friction=p['friction'],
                staticFriction=p['staticFriction'], maxVelocity=curve('maxVelocity') if p['useMaxVelocity'] else None,
                collision=bool(p['useCollision'] and d['teamData']['mergeAvatarCollider']))


def dynamic(d, f, add):
    exclude = {x['m_PathID'] for x in d['m_Exclusions']}
    nodes, parents, depth = [], [], []
    def visit(k, parent, length):
        index = len(nodes)
        nodes.append(add(k))
        parents.append(parent)
        depth.append(length)
        for child in f.trs[k].m_Children:
            i = child.path_id
            if i not in exclude:
                visit(i, index, length + np.linalg.norm(f.world[k][:3, 3]-f.world[i][:3, 3]))
    visit(d['m_Root']['m_PathID'], -1, 0.)
    require(d['m_UpdateRate'] == 60 and not d['m_EndLength'], 'Check dynamic bone sampling')
    curves = {}
    for key in ['Damping', 'Elasticity', 'Stiffness', 'Inert', 'Radius']:
        curves[key.lower()] = [d['m_'+key], [rounded([v[k] for k in ('time','value','inSlope','outSlope')])
            for v in d['m_'+key+'Distrib']['m_Curve']]]
    return dict(nodes=nodes, parents=parents, depth=rounded(np.array(depth)/(max(depth) or 1.)),
                rate=d['m_UpdateRate'], gravity=xyz(d['m_Gravity']), force=xyz(d['m_Force']),
                explicitColliders=len(d['m_Colliders']), **curves)


def rig(part, tables, base, names):
    f = Prefab(None, part['root'], int(part['rootGameObjectID']), tables)
    nodes, groups, patches = [], [], []
    ids = {}
    def add(k):
        if k in ids:
            return ids[k]
        p = f.trs[k].m_Father.path_id
        require(p and f.names[k] not in names, f'Bad auxiliary joint {f.names[k]}')
        parent = f.names[p] if f.names[p] in names else add(p)
        ids[k] = len(nodes)
        nodes.append([f.names[k], parent, rounded(relative(f, k, p).T.flatten())])
        return ids[k]
    for k, kind, d, path in components(f, tables):
        if kind == 'MagicaBoneCloth':
            group = magica(d, tables[0], add)
        elif kind == 'DynamicBone':
            group = dynamic(d, f, add)
        else:
            continue
        groups.append(dict(type=kind, path=path, **group))
    for i, m in enumerate(part['meshes']):
        count = m.get('transferredVertices', 0)
        if not count:
            continue
        renderer = tables[0][int(m['rendererID'])].read()
        require(str(renderer.m_Mesh.path_id) == m['pathID'], 'Renderer changed')
        c = channels(renderer.m_Mesh.read())
        weight = c.get(12, np.ones_like(c[13], dtype=np.float32))
        joints = [b.path_id for b in renderer.m_Bones]
        used = set(c[13][weight > 0])
        palette = np.array([base.palette[f.names[k]] if f.names[k] in base.palette else
                            (len(base.joints)+add(k) if j in used else 0) for j,k in enumerate(joints)])
        mapped = palette[c[13]]
        mapped[weight == 0] = 0
        idx = np.where(np.any(mapped >= len(base.joints), axis=1))[0]
        require(len(idx) == count and len(weight) == m['vertices'] < 65536 and mapped.max() < 256, 'Patch size')
        pad = ((0, 0), (0, 4-weight.shape[1]))
        w = np.pad(weight[idx], pad)
        require(np.max(abs(w.sum(axis=1)-1)) < 1e-4 and np.all(w>=0), 'Bad weights')
        # Sort streams separately to improve compression. Keep the original float32 weights.
        data = idx.astype('<u2').tobytes()+np.pad(mapped[idx], pad).astype('u1').tobytes()+w.astype('<f4').tobytes()
        patches.append(dict(mesh=i, count=count, vertices=m['vertices'],
                            data=base64.b64encode(zlib.compress(data, 9)).decode()))
    return dict(root=part['root'], nodes=nodes, groups=groups, patches=patches)


def main():
    cli = ArgumentParser()
    cli.add_argument('sources', type=Path)
    root = cli.parse_args().sources.resolve(strict=True)/'01_Unity/abdata'
    base = Base()
    names = {n['name'] for n in base.nodes}
    manifest = (LIB/'standard/wardrobe/manifest.json').read_bytes()
    index = json.loads(manifest)
    by_bundle = defaultdict(list)
    for part in index['parts']:
        by_bundle[part['bundle']].append(part)
    result = dict(version=1, manifest=sha256(manifest).hexdigest(), colliders=list(colliders(root, names)), rigs={})
    for bundle, parts in sorted(by_bundle.items()):
        path = (root/bundle).resolve(strict=True)
        require(path.is_relative_to(root), 'Bad bundle')
        tables = Prefab.tables(path)
        # Check actual components even if no extra bone contributes to the worn mesh.
        roots = set()
        for obj in tables[0].values():
            if obj.type.name != 'MonoBehaviour':
                continue
            mb = obj.read()
            if mb.m_Script.read().m_ClassName in ('MagicaBoneCloth','DynamicBone'):
                node = mb.m_GameObject.read().m_Component[0].component.read()
                while node.m_Father.path_id:
                    node = node.m_Father.read()
                roots.add(str(node.m_GameObject.path_id))
        for p in parts:
            if p['rootGameObjectID'] in roots or any(m['transferredVertices'] for m in p['meshes']):
                result['rigs'][p['glb']] = rig(p, tables, base, names)
    output = LIB.parent/'DefaultData/Character/0000/cloth-physics.json'
    packed = json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()
    print(len(result['colliders']), 'colliders', len(result['rigs']), 'rigs', len(packed), 'bytes')
    output.write_bytes(packed+b'\n')


if __name__ == '__main__':
    main()
