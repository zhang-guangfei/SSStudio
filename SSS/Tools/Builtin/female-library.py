# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4"]
# ///
"""Extend the published 0000 selections without rebuilding its runtime package."""
import base64
from collections import defaultdict
from contextlib import ExitStack
import json
import numpy as np
from pathlib import Path
import sys
import wardrobe as w

SLOTS = {'bo_hair_b':'back', 'bo_hair_f':'front', 'bo_hair_s':'side', 'bo_hair_o':'otherHair'}
MANIFEST = w.LIB/'source/manifests'
OUT = w.LIB/'standard/female'


def tables(root):
    rows = defaultdict(dict)
    for file in sorted((root/'05_Text/TextAsset/abdata/list/characustom').glob('*/*.bytes')):
        name = file.name.split('[')[0]
        if name in SLOTS or name in ('mt_body_paint','bodypaint_layout','bo_body','bo_nail','bo_nail_leg','mt_face_detail'):
            _, _, data = w.parse(file.read_bytes())
            rows[name].update(data)
    return rows


def icon(root, row):
    d = root/'02_Images/Texture2D/abdata'/row[67]
    file, = d.glob(row[68]+'__*.png')
    with w.Image.open(file) as img:
        img.thumbnail((96,96), w.Image.Resampling.LANCZOS)
        buf = w.BytesIO()
        img.save(buf, 'PNG')
        return base64.b64encode(buf.getvalue()).decode()


def hair_maps(root, bundle, mats):
    shared = json.loads((MANIFEST/'hair-0000.json').read_bytes())['parts']['front']['textures']
    tex = {**mats.records[1]['textures'], **mats.records[0]['textures']}
    result = {}
    for k in ('_Hair_color_mask','_Highlight_texture','_Lamp','_Mat_cap','_md_01','_md_02'):
        t = tex.get(k)
        if t and 'name' in t:
            directory = root/'02_Images/Texture2D/abdata'/bundle
            file = directory/(t['name']+'__'+t['pathID']+'.png')
            w.require(file.resolve().is_relative_to(directory), 'Unexpected texture path')
            result[k] = w.store('textures','.png',file.read_bytes())
        elif t and k=='_Lamp':
            file, = (root/'02_Images/Texture2D/abdata/chara/mt_ramp_000_00.unity3d').glob('*__'+t['pathID']+'.png')
            result[k] = w.store('textures','.png',file.read_bytes())
        elif t or k in ('_Highlight_texture','_Lamp','_Mat_cap'):
            w.require(not t or t['pathID']==shared[k]['pathID'], 'Unresolved texture '+k)
            result[k] = shared[k]['id']
    return result


def hair(root, rows, library):
    options = json.loads((w.LIB.parent/'DefaultData/Character/0000/runtime.json').read_bytes())
    default = json.loads((w.LIB/'standard/presets'/(options['optionId']+'.json')).read_bytes())
    existing = {(p['slot'],p['selection']) for p in default['catalog']}
    grouped = defaultdict(list)
    for name,slot in SLOTS.items():
        for i,r in sorted(rows[name].items()):
            if r[32]=='p_dummy':
                continue
            w.require(r[32].startswith('p_cf_hair_'),'Unexpected hair source')
            grouped[r[31]].append((slot,i,r))
    failures = []
    for bundle, group in grouped.items():
        with ExitStack() as stack:
            paths = sorted((root/'01_Unity/abdata'/bundle).glob('CAB-*'))
            env = w.UnityPy.Environment()
            for path in paths:
                env.load_file(stack.enter_context(path.open('rb')), name=path.name)
            objects = {o.path_id:o for o in env.objects}
            def read(t):
                return {i:o.read() for i,o in objects.items() if o.type.name==t}
            gos,trs = read('GameObject'),read('Transform')
            roots = {t.m_GameObject.path_id:k for k,t in trs.items() if not t.m_Father.path_id}
            for slot,i,r in group:
                try:
                    fab = w.Prefab(None,r[32],None,(objects,gos,trs,roots))
                    def order(p):
                        name = fab.names[p[0]].lower()
                        return 2 if 'acs' in name else 1 if name.endswith('line') else 0
                    fab.parts.sort(key=lambda p:(order(p),fab.names[p[0]]))
                    line = next(p for p in fab.parts if order(p)==1)
                    fab.parts.remove(line)
                    fab.parts.insert(1,line)
                    w.require([order(p) for p in fab.parts][:2]==[0,1],str([fab.names[p[0]] for p in fab.parts]))
                    source = dict(bundle=bundle,root=r[32],rootGameObjectID=str(fab.trs[fab.root].m_GameObject.path_id))
                    glb = w.GLB(source)
                    mats = w.Materials(glb,None,False,False)
                    meshes = fab.bake(glb,mats,None,posed_hair=True)
                    maps = hair_maps(root,bundle,mats)
                    name = glb.doc['meshes'][1]['name']
                    if not name.endswith('_line'):
                        glb.doc['meshes'][1]['name']=name[:-4]+'_line'
                    p = dict(slot=slot,selection=i,name=r[42],**source,
                             textures=maps,
                             materials=[r['name'] for r in mats.records],
                             position=[-v for v in fab.local[fab.root]['translation']])
                    if (slot,i) not in existing:
                        p.update(glb=w.store('meshes','.glb',glb.encode()),icon=icon(root,r),meshes=meshes)
                    library.append(p)
                except Exception as e:
                    failures.append((slot,i,str(e)))
                    print(slot,i,repr(e),flush=True)
    w.require(not failures, f'{len(failures)} incomplete items')
    w.require(len(library)==115,'Unexpected female hair count')


def nails(root,rows):
    base = w.Base()
    out = {}
    for name,table in [('hand','bo_nail'),('foot','bo_nail_leg')]:
        out[name] = {}
        for index,r in rows[table].items():
            with ExitStack() as stack:
                # The foot menu thumbnail points at the default hand. Its actual
                # skinned renderer is attached to the female body prefab.
                source = r if name=='hand' else rows['bo_body'][1]
                fab,_ = w.read_prefab(root,source,stack)
                (_,ptr,mr,_), = [p for p in fab.parts if fab.names[p[0]].startswith('o_nail_')]
                m = ptr.read()
                channels = w.channels(m)
                joints = [fab.names[b.path_id] for b in mr.m_Bones]
                used = np.unique(channels[13][channels[12]>0])
                flip = np.diag([-1.,1.,1.,1.])
                matrices = []
                for n in used:
                    inv = np.array([[getattr(m.m_BindPose[n],f'e{i}{j}') for j in range(4)] for i in range(4)])
                    matrices.append(base.world[joints[n]] @ flip @ inv @ flip)
                w.require(np.allclose(matrices,matrices[0],atol=3e-5),'Nail rest space')
                # Positions and UVs from channels() are still in Unity space.
                # triangles() already reverses winding. Mirror the X axis once.
                pos = (channels[0]*[-1,1,1]) @ matrices[0][:3,:3].T + matrices[0][:3,3]
                channels[4][:,1] = 1-channels[4][:,1]
                for n in used:
                    attached = np.any((channels[13]==n)&(channels[12]>.5),axis=1)
                    delta = pos[attached]-base.world[joints[n]][:3,3]
                    w.require(not np.any(np.linalg.norm(delta,axis=1)>.18),'Nail outside joint bounds')
                mat = w.Materials(w.GLB({}),None,False,False)
                mat.add(mr.m_Materials[0])
                texture = mat.records[0]['textures']['_Main_texture']
                png = root/'02_Images/Texture2D/abdata'/source[31]/(texture['name']+'__'+texture['pathID']+'.png')
                asset = w.store('textures','.png',png.read_bytes())
                idx, = w.triangles(m)
                w.require(np.allclose(channels[12].sum(axis=1),1,atol=1e-4),'Nail weights')
                for key in [12,13]:
                    channels[key] = np.pad(channels[key],((0,0),(0,4-channels[key].shape[1])))
                map_ids = {n:j for j,n in enumerate(used)}
                remap = [map_ids.get(n,0) for n in channels[13].flatten()]
                out[name][index] = dict(mesh=m.m_Name,source=source[31],icon=icon(root,r),map=asset,
                    joints=[joints[n] for n in used],index=idx.flatten().tolist(),skinIndex=remap,
                    position=pos.round(7).flatten().tolist(),uv=channels[4].astype(float).round(7).flatten().tolist(),
                    skinWeight=channels[12].astype(float).round(7).flatten().tolist())
    return out


def surfaces(root,rows):
    def layer(row,key):
        info = dict(name=row[42],icon=icon(root,row))
        if row[key]!='0':
            file, = (root/'02_Images/Texture2D/abdata'/row[31]).glob(row[key]+'__*.png')
            w.require(file.resolve().is_relative_to(root/'02_Images'), 'Unexpected texture path')
            info.update(asset=w.store('textures','.png',file.read_bytes()),source=file.relative_to(root).as_posix())
        return info
    data = dict(version=1,nails=nails(root,rows),
                paint={k:layer(r,56) for k,r in rows['mt_body_paint'].items()},
                eyeShade=layer(rows['mt_face_detail'][1],28),
                layouts={i:dict(name=r[42],parameters=[float(r[n]) for n in range(69,79)])
                         for i,r in rows['bodypaint_layout'].items()})
    w.require(len(data['paint'])==71 and len(data['layouts'])==18,'Incomplete body makeup')
    file = MANIFEST/'female-surfaces-0000.json'
    file.with_suffix('.tmp').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    file.with_suffix('.tmp').replace(file)


def pigments(items):
    # Pack the two tint channels into opaque RGB so browser alpha handling
    # cannot destroy the highlights on transparent strand texels.
    result = {}
    for part in items:
        tex = part['textures']
        path = w.LIB/'standard/textures'
        with w.Image.open(path/tex['_Hair_color_mask']) as mask,w.Image.open(path/tex['_md_01']) as detail:
            color = mask.convert('RGBA')
            inner = color.getchannel('A') if 'A' in mask.getbands() else w.Image.new('L',color.size)
            shader = detail.getchannel('G').resize(color.size,w.Image.Resampling.BILINEAR)
            result[part['slot']+'/'+str(part['selection'])] = w.png(w.Image.merge('RGB',(color.getchannel('R'),inner,shader)))
    (MANIFEST/'female-pigments-0000.json').write_text(json.dumps(result),encoding='utf8')


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    rows = tables(root)
    surfaces(root,rows)
    if '--surfaces-only' in sys.argv:
        sys.exit(0)
    data = dict(version=1,hair=[])
    hair(root,rows,data['hair'])
    pigments(data['hair'])
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/'source.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
