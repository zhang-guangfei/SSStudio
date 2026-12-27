# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4", "scipy==1.17.1"]
# ///
"""Build an independent, content-addressed extension from the supplied SVS clothing tables."""
from argparse import ArgumentParser
import base64
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from contextlib import ExitStack
from functools import lru_cache
from hashlib import sha256, file_digest
from importlib.util import module_from_spec, spec_from_file_location
from io import BytesIO
import json
from pathlib import Path
import struct
import zipfile

from PIL import Image, ImageOps
import numpy as np
from scipy.spatial import cKDTree
from wardrobe import LIB, Base, GLB, Prefab, Materials, UnityPy, parse, require

OUT = LIB / 'standard/wardrobe'
SLOTS = ['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes']
spec = spec_from_file_location('cloth', Path(__file__).with_name('cloth-materials.py'))
cloth = module_from_spec(spec)
spec.loader.exec_module(cloth)


def store(folder, ext, raw):
    key = sha256(raw).hexdigest()+ext
    path = OUT / folder / key
    if not path.exists():
        try:
            with path.open('xb') as f:
                f.write(raw)
        except FileExistsError:
            pass  # The same shared cloth map can arrive from multiple workers.
    return key


def tables(root):
    choices, superseded = {}, []
    for source in sorted((root/'05_Text/TextAsset/abdata/list/characustom').glob('*/co_*.bytes')):
        category, group, rows = parse(source.read_bytes())
        if category not in range(105,113):
            continue
        slot = SLOTS[category-105]
        for i, row in rows.items():
            if not i:
                continue
            key = (slot,i)
            if key in choices:
                prior = choices[key]
                require(prior['sourceName']==row[42] and prior['root']==row[32], 'Conflicting garment ID')
                superseded.append(dict(slot=slot, selection=i, root=row[32], sourceName=row[42],
                    previous=prior['bundle'], selected=row[31], reason='same ID, name and root, later catalog group'))
            choices[key] = dict(slot=slot, selection=i, category=category, sourceName=row[42],
                name=row[42], group=group, table=source.name.split('[')[0], bundle=row[31], root=row[32],
                tablePath=source.relative_to(root).as_posix(), row=row)
    return choices, superseded


class Retarget:
    """Keep all matching body influences. Redistribute only the unsupported cloth-chain share."""
    def __init__(self, base):
        self.palette = base.palette
        with zipfile.ZipFile(LIB/'source/models/0000/edited/samples.zip') as archive:
            blob = archive.read('body.glb')
        end = 20+struct.unpack_from('<I',blob,12)[0]
        doc = json.loads(blob[20:end])
        attributes = doc['meshes'][0]['primitives'][0]['attributes']
        def read(name, fmt, width):
            a = doc['accessors'][attributes[name]]
            view = doc['bufferViews'][a['bufferView']]
            offset = end+8+view['byteOffset']+a.get('byteOffset',0)
            return np.frombuffer(blob, fmt, count=a['count']*width, offset=offset).reshape(-1,width)
        self.tree = cKDTree(read('POSITION','<f4',3))
        self.joints = read('JOINTS_0','<u2',4)
        self.weights = read('WEIGHTS_0','<f4',4)

    def __call__(self, names, attrs):
        remap = np.array([self.palette.get(name,-1) for name in names])
        joints = remap[attrs[13]]
        weights = attrs.get(12,np.ones_like(joints,dtype=np.float32))
        transfer = (weights*(joints<0)).sum(axis=1)
        ids = np.where(transfer>0)[0]
        extra = [name for name in names if name not in self.palette]
        if not len(ids):
            attrs[13] = np.maximum(joints,0)
            return dict(auxiliaryBones=extra, transferredVertices=0)
        # geometry() has put positions into the same mirrored space as body.glb.
        # Eight neighbours soften transitions around the leg and arm seams.
        dist, neighbours = self.tree.query(attrs[0][ids], k=8)
        influence = 1/(dist*dist+1e-6)
        influence *= (transfer[ids]/influence.sum(axis=1))[:,None]
        mixed = np.zeros((len(ids),len(self.palette)))
        index = np.arange(len(ids))
        np.add.at(mixed,(index[:,None,None],self.joints[neighbours]),self.weights[neighbours]*influence[:,:,None])
        np.add.at(mixed,(index[:,None],np.maximum(joints[ids],0)),weights[ids]*(joints[ids]>=0))
        best = np.argsort(-mixed,axis=1,kind='stable')[:,:4]
        final = np.take_along_axis(mixed,best,axis=1)
        pad = ((0,0),(0,4-joints.shape[1]))
        attrs[13] = np.pad(np.maximum(joints,0),pad)
        attrs[12] = np.pad(weights,pad)
        attrs[13][ids] = best
        attrs[12][ids] = final/final.sum(axis=1,keepdims=True)
        return dict(auxiliaryBones=extra,transferredVertices=len(ids))


def locate(root, bundle, name, path_id=None):
    base = root/'02_Images/Texture2D/abdata'
    folder = (base/bundle).resolve(strict=True)
    require(folder.is_relative_to(base) and '/' not in name and '\\' not in name,'Invalid texture reference')
    # A trailing underscore is part of a Unity texture name. For example
    # frilllace00_t and frilllace00_t_ are separate catalog entries.
    matches = sorted(p for p in folder.glob(name+'__*.png') if p.stem.rsplit('__',1)[0]==name)
    if path_id:
        exact = folder/(name+'__'+str(path_id)+'.png')
        if exact in matches:
            return exact
    require(matches, 'Missing texture: '+name)
    if len(matches)>1:
        require(len({p.read_bytes() for p in matches})==1, 'Ambiguous texture: '+name)
    return matches[0]


def image_bytes(image):
    out = BytesIO()
    image.save(out, format='PNG')
    return out.getvalue()


@lru_cache(maxsize=512)
def texture(root, path, mode='raw'):
    raw = path.read_bytes()
    with Image.open(BytesIO(raw)) as image:
        require(image.format=='PNG' and max(image.size)<=4096,'Invalid garment image size')
        if mode=='normal':
            raw = cloth.normal(np.asarray(image.convert('RGBA')))
        elif mode=='srgb':
            raw = cloth.srgb(np.asarray(image.convert('RGBA')))
        elif mode=='body':
            mask = ImageOps.invert(image.getchannel('R')).resize((1024,1024),Image.Resampling.BILINEAR)
            raw = image_bytes(Image.merge('RGBA',(mask,mask,mask,mask)))
        elif mode=='icon':
            image = image.convert('RGBA')
            image.thumbnail((92,92),Image.Resampling.LANCZOS)
            return base64.b64encode(image_bytes(image)).decode('ascii')
    return dict(id=store('textures','.png',raw),source=path.relative_to(root).as_posix())


def material(root, row, mat, index):
    saved = mat.m_SavedProperties
    floats, colors = dict(saved.m_Floats), dict(saved.m_Colors)
    refs = {slot:value.m_Texture for slot,value in saved.m_TexEnvs
            if value.m_Texture.path_id and not value.m_Texture.file_id}
    textures = {}
    for k, slot, primary, alternate in [('map','_Create_main_texture',(37,34),(36,35)),
                                        ('layerMask','_Main_color_mask',(5,6),(3,4))]:
        ref = refs.get(slot)
        name = ref.read().m_Name if ref else None
        other = row.get(alternate[1],'0')
        alt = other!='0' and (name==other or not name and index and mat.m_Name.endswith(('01','_op1','_in','_2')))
        bundle,field = alternate if alt else primary
        path = locate(root,row[bundle],row[field],ref.path_id if ref else None)
        textures[k] = texture(root,path)
    caps = floats.get('_Matcaponoff')==1
    for slot, k in cloth.FIELDS.items():
        if slot not in refs or not caps and k.startswith('clothCap'):
            continue
        ref = refs[slot]
        image = ref.read()
        path = locate(root,row[31],image.m_Name,ref.path_id)
        mode = 'normal' if k=='normalMap' else 'srgb' if image.m_ColorSpace==0 else 'raw'
        textures[k] = texture(root,path,mode)
    def limited(v, high=5):
        return min(high,max(0,v))
    def tint(i):
        c = colors.get('_Main_color_0'+str(i),colors.get('_Main_color'))
        return [limited(v,1) for v in [c.r,c.g,c.b,c.a]] if c else [1,1,1,1]
    params = dict(lineWidth=limited(floats.get('_Line_width',0)),shadow=limited(floats.get('_Shadow_power',1)),
                  rim=limited(floats.get('_RimScale',1)),
                  cap=limited(floats.get('_Matcap_power_01',0)) if 'clothCap' in textures else 0,
                  cap2=limited(floats.get('_Matcap_power_02',0)) if 'clothCap2' in textures else 0)
    return dict(name=mat.m_Name,textures=textures,colors=[tint(i) for i in range(1,4)],
        normalScale=limited(floats.get('_BumpMapScale',1),4),alphaTest=limited(floats.get('_AlphaCutoff',.45),1),
        clothParams=params)


def worn(fab):
    def ancestry(key):
        result = []
        while key in fab.names:
            result.append(fab.names[key])
            key = fab.trs[key].m_Father.path_id
        return result
    paths = [(key, ancestry(key)) for key, _, _, enabled in fab.parts if enabled]
    # Keep the fully worn A state. For variable hems select the normal outer
    # version instead of drawing the tucked and skirt-only variants over it.
    excluded = {'n_top_b','n_bot_b','base_b','op_b','n_skout'}
    if any('n_out' in path for _,path in paths):
        excluded.add('n_in')
    selected = [fab.names[key] for key,path in paths if not excluded.intersection(path)]
    require(selected, 'No fully worn meshes')
    return selected


def convert(root, base, retarget, info, table, files):
    row = info['row']
    fab = Prefab(None, info['root'], None, table)
    root_id = str(fab.trs[fab.root].m_GameObject.path_id)
    glb = GLB(dict(bundle=row[31],root=row[32],rootGameObjectID=root_id))
    mats = Materials(glb,None,False,False)
    meshes = [m for name in worn(fab) for m in base.garment(glb,fab,name,mats,retarget=retarget)]
    materials = [material(root,row,table[0][int(rec['pathID'])].read(),i) for i,rec in enumerate(mats.records)]
    textures = dict(materials[0]['textures'])
    for b,k in [(49,48),(51,50)]:
        if row.get(k,'0')!='0':
            textures['bodyMask'] = texture(root,locate(root,row[b],row[k]),'body')
    thumb = locate(root,row[67],row[68])
    return dict(**{k:v for k,v in info.items() if k!='row'}, rootGameObjectID=root_id,
        mode='skin',default=False,position=[0,0,0],files=files,meshes=meshes,materials=materials,
        textures=textures,colors=materials[0]['colors'],coversBottom=row.get(7)=='2',
        icon=texture(root,thumb,'icon'),thumbnailSource=thumb.relative_to(root).as_posix(),
        glb=store('meshes','.glb',glb.encode()))


def batch(group):
    root, bundle, records = group
    base = Base()
    retarget = Retarget(base)
    out, issues = [], []
    env = UnityPy.Environment()
    files = []
    directory = (root/'01_Unity/abdata'/bundle).resolve(strict=True)
    require(directory.is_relative_to(root/'01_Unity/abdata'), 'Invalid bundle')
    with ExitStack() as stack:
        for path in sorted(directory.glob('CAB-*')):
            stream = stack.enter_context(path.open('rb'))
            files.append(dict(path=path.relative_to(root).as_posix(), bytes=path.stat().st_size,
                              sha256=file_digest(stream,'sha256').hexdigest()))
            stream.seek(0)
            env.load_file(stream,name=path.name)
        objects = {o.path_id:o for o in env.objects}
        def read(kind):
            return {k:o.read() for k,o in objects.items() if o.type.name==kind}
        trs = read('Transform')
        by_id = {t.m_GameObject.path_id:k for k,t in trs.items() if not t.m_Father.path_id}
        table = (objects,read('GameObject'),trs,by_id)
        for rec in records:
            try:
                out.append(convert(root,base,retarget,rec,table,files))
            except Exception as exc:
                issues.append(dict(slot=rec['slot'],selection=rec['selection'],reason=repr(exc)))
                print('FAIL',rec['slot'],rec['selection'],repr(exc),flush=True)
    print('Converted',bundle,len(out),'/',len(records),flush=True)
    return out,issues


def main():
    cli = ArgumentParser()
    cli.add_argument('sources', type=Path)
    cli.add_argument('--jobs', type=int, default=6)
    cli.add_argument('--sample', action='store_true')
    args = cli.parse_args()
    root = args.sources.resolve(strict=True)
    catalog, duplicates = tables(root)
    published = json.loads((LIB/'source/manifests/wardrobe-0000.json').read_bytes())
    prior = {(p['slot'],p['selection']) for p in published['parts'] if p['mode']=='skin'}
    require(prior<=set(catalog), 'Unregistered original garment')
    groups = defaultdict(list)
    for key,info in catalog.items():
        if key in prior or args.sample and key not in [('bottom',1),('top',4),('top',1)]:
            continue
        groups[info['bundle']].append(info)
    for folder in ('meshes','textures'):
        (OUT/folder).mkdir(parents=True,exist_ok=True)
    parts, failures = [], []
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        for rows,issues in pool.map(batch,[(root,b,r) for b,r in sorted(groups.items(),key=lambda x:-len(x[1]))]):
            parts.extend(rows)
            failures.extend(issues)
    for folder in ('meshes','textures'):
        for path in (OUT/folder).iterdir():
            require(path.is_file() and path.stem==sha256(path.read_bytes()).hexdigest(), 'Bad SHA '+path.name)
    parts.sort(key=lambda p:(p['category'],p['selection']))
    data = dict(format='charaAuto.Wardrobe',version=1,parts=parts,duplicates=duplicates,
                issues=failures,unique=len(catalog),existing=len(prior))
    print('Summary:',len(parts),'new,',len(prior),'existing,',len(duplicates),'duplicates,',len(failures),'errors')
    temp = LIB.parents[1]/'Tests/Temp/svs-wardrobe'
    temp.mkdir(parents=True,exist_ok=True)
    target = temp/'sample.json' if args.sample else temp/'incomplete.json' if failures else OUT/'manifest.json'
    target.with_suffix('.tmp').write_text(json.dumps(data,ensure_ascii=False,indent=1)+'\n',encoding='utf-8')
    target.with_suffix('.tmp').replace(target)
    if failures:
        raise SystemExit(1)


if __name__=='__main__':
    main()
