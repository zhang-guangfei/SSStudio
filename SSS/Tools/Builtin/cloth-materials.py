# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "pillow==13.0.0"]
# ///
"""Register the material slots of every skinned garment in the wardrobe catalog.

Run once with the supplied sources directory. Normal builds and runtime loading
need only the resulting manifest and content-addressed PNGs.
"""
from argparse import ArgumentParser
import csv
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image
import UnityPy


LIB = Path(__file__).resolve().parents[3] / 'SSS/abdata'
MANIFEST = LIB / 'source/manifests'
OUTFITS = [
    {'top': 3, 'bottom': 12, 'socks': 4, 'shoes': 5},
    {'top': 6, 'bottom': 17, 'socks': 5, 'shoes': 7},
    {'innerTop': 3, 'innerBottom': 2, 'shoes': 26},
]
FIELDS = {
    '_Normal_map': 'normalMap', '_Detail_mask_01': 'clothDetail',
    '_Detail_mask_02': 'clothExtra', '_Mat_cap_01': 'clothCap',
    '_Mat_cap_02': 'clothCap2', '_Matcap_mask': 'clothCapMask',
}
WRAP = ['repeat', 'clamp', 'mirror']
FILTER = ['nearest', 'bilinear', 'trilinear']


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load(path):
    return json.loads(path.read_bytes())


def store(data, check):
    name = sha256(data).hexdigest()+'.png'
    path = LIB / 'standard/textures' / name
    if not check and not path.exists():
        with path.open('xb') as f:
            f.write(data)
    require(path.read_bytes() == data, f'Damaged texture {name}')
    return name


def encode(pixels):
    buffer = BytesIO()
    Image.fromarray(pixels).save(buffer, format='PNG')
    return buffer.getvalue()


def normal(pixels):
    # Unity UnpackNormalmapRGorAG uses R*A for X and G for Y. R is
    # exactly white for DXT5nm and near white for the BC7 sources. The wardrobe
    # exporter mirrors X and flips V, retaining tangent.w. Consequently
    # glTF's bitangent is the negative of the mirrored Unity bitangent.
    x = ((pixels[:, :, 0].astype(np.uint16)*pixels[:, :, 3]+127)//255).astype(np.uint8)
    y = 255-pixels[:, :, 1]
    z2 = 1-(x.astype(np.float32)/127.5-1)**2-(y.astype(np.float32)/127.5-1)**2
    z = np.rint(127.5*(1+np.sqrt(np.maximum(0, z2)))).astype(np.uint8)
    return encode(np.stack([x, y, z], axis=-1))


def srgb(pixels):
    # The loafer's second matcap is imported as linear. Convert its RGB
    # once so all non-normal cloth samplers can consistently use sRGB.
    values = np.arange(256, dtype=np.float64)/255
    transfer = np.where(values <= .0031308, 12.92*values, 1.055*values**(1/2.4)-.055)
    out = pixels.copy()
    out[:, :, :3] = np.rint(transfer*255).astype(np.uint8)[pixels[:, :, :3]]
    return encode(out)


def texture(root, slot, binding, unity, check):
    path = (root / binding['output']).resolve(strict=True)
    require(path.is_relative_to(root / '02_Images/Texture2D'), 'Texture path outside supplied images')
    raw = path.read_bytes()
    with Image.open(BytesIO(raw)) as image:
        require(image.format == 'PNG' and image.size == (unity.m_Width, unity.m_Height), 'Image metadata mismatch')
        pixels = np.asarray(image.convert('RGBA'))
    require(unity.m_Name == binding['name'] and unity.m_ColorSpace in (0, 1), 'Wrong Unity image')
    require(binding['scale'] == {'x': 1, 'y': 1} and binding['offset'] == {'x': 0, 'y': 0}, 'Unexpected UV transform')
    tex = unity.m_TextureSettings
    sampler = dict(uv=0, scale=[1, 1], offset=[0, 0], wrap=[WRAP[tex.m_WrapU], WRAP[tex.m_WrapV]],
                   mipmaps=unity.m_MipCount > 1, filter=FILTER[tex.m_FilterMode], anisotropy=tex.m_Aniso)
    ranges = [[int(c.min()), int(c.max())] for c in np.moveaxis(pixels, 2, 0)]
    info = dict(source=binding['output'], sha256=sha256(raw).hexdigest(), pathID=binding['pathID'],
                name=binding['name'], shaderSlot=slot, description=binding['description'],
                sourceFormat=unity.m_TextureFormat, sourceColorSpace=['linear', 'sRGB'][unity.m_ColorSpace],
                width=unity.m_Width, height=unity.m_Height, ranges=ranges, sampler=sampler)
    if slot == '_Normal_map':
        require(unity.m_ColorSpace == 0 and
                ((unity.m_TextureFormat == 12 and ranges[0] == [255, 255]) or
                 (unity.m_TextureFormat == 25 and ranges[0][0] >= 230)),
                'Unexpected packed normal encoding')
        conversion = 'DXT5nm A, 1-G, positive Z' if unity.m_TextureFormat == 12 else 'BC7 R*A, 1-G, positive Z'
        data = normal(pixels)
    elif slot == '_Detail_mask_02' and ranges[2][0] == ranges[2][1]:
        # The shader only specifies B for DM2. Leave flat placeholders and
        # empty channels in the audit trail, outside the runtime package.
        return dict(info, constantBlue=ranges[2][0])
    elif unity.m_ColorSpace == 0:
        data, conversion = srgb(pixels), 'linear RGB to sRGB, unchanged alpha'
    else:
        data, conversion = raw, 'unchanged'
    return dict(info, id=store(data, check), conversion=conversion,
                colorSpace='linear' if slot == '_Normal_map' else 'sRGB')


def material(root, folders, part, check):
    glb = (LIB / 'standard/meshes' / part['glb']).read_bytes()
    require(sha256(glb).hexdigest()+'.glb' == part['glb'], 'Mismatched garment digest')
    model = json.loads(glb[20:20+struct.unpack_from('<I', glb, 12)[0]])
    require(all({'TEXCOORD_0', 'TANGENT', 'NORMAL'} <= set(prim['attributes']) and prim['material'] == 0
                for mesh in model['meshes'] for prim in mesh['primitives']), 'Missing tangent basis')
    mat, = model['materials']
    ref = mat['extras']
    source = 'abdata/'+part['bundle']
    folder = folders[source, ref['pathID']]
    doc, bindings = load(folder/'Material.json'), load(folder/'TextureBindings.json')
    for item in (doc, bindings):
        require((item['source'], item['pathID'], item['container'], item['name']) ==
                (source, ref['pathID'], ref['cab'], ref['name']), 'Wrong material')
    require([part['bundle'], part['rootGameObjectID'], part['root']] in bindings['prefabs'], 'Wrong prefab')
    params = doc['parameters']
    saved = params['m_SavedProperties']
    floats, colors = dict(saved['m_Floats']), dict(saved['m_Colors'])
    direct = {b['slot']: b for b in bindings['direct'] if b['status'] == 'resolved'}
    require(set(direct) == set(ref['textures']), 'Unresolved texture in material')
    textures, notes = {}, []
    caps = floats['_Matcaponoff'] == 1
    require(caps == ('_MATCAPONOFF_ON' in params['m_ValidKeywords']) and
            (not caps or '_Matcap_mask' in direct), 'Matcap switch mismatch')
    if '_Normal_map' not in direct:
        notes.append('源材质没有法线贴图，沿用网格法线。')
    if '_BumpMapScale' not in floats:
        notes.append('源材质未设置法线强度，预览采用 1。')
    if floats['_Line_power'] != 1:
        notes.append('原始描线强度已登记，当前预览只使用线宽。')
    if caps and '_Mat_cap_03' in direct and floats.get('_Matcap_power_03', 0):
        notes.append('第三层 MatCap 在原材质中启用，当前预览只合成第一、二层。')
    # Read the actual importer settings from the exact serialized container.
    # Pixel data already exists as lossless PNG in the supplied export.
    path = root / '01_Unity' / source / ref['cab']
    with path.open('rb') as stream:
        env = UnityPy.Environment()
        env.load_file(stream, name=path.name)
        objects = {o.path_id: o for o in env.objects}
        raw_material = objects[int(ref['pathID'])].read()
        require(raw_material.m_Name == ref['name'] and dict(raw_material.m_SavedProperties.m_Floats) == floats,
                'Material parameter mismatch')
        for slot, key in FIELDS.items():
            if slot not in direct:
                continue
            if not caps and key.startswith('clothCap'):
                continue
            entry, old = direct[slot], ref['textures'][slot]
            require(entry['container'] == old['cab'] == ref['cab'] and entry['pathID'] == old['pathID'],
                    'Texture reference mismatch')
            unity = objects[int(entry['pathID'])].read()
            textures[key] = texture(root, slot, entry, unity, check)
    require('normalMap' in textures or 'clothCapMask' in textures, 'Unsupported material')
    cloth = dict(lineWidth=floats['_Line_width'], shadow=floats['_Shadow_power'], rim=floats['_RimScale'],
                 cap=floats['_Matcap_power_01'] if caps and 'clothCap' in textures else 0,
                 cap2=floats['_Matcap_power_02'] if caps and 'clothCap2' in textures else 0)
    return dict(glb=part['glb'], root=part['root'], rootGameObjectID=part['rootGameObjectID'],
                material=ref['name'], cab=ref['cab'], pathID=ref['pathID'],
                source=folder.relative_to(root).as_posix()+'/Material.json', shader=doc['shader']['name'],
                keywords=params['m_ValidKeywords'], floats=floats, colors=colors, clothParams=cloth, textures=textures,
                previewNotes=notes)


def main():
    parser = ArgumentParser()
    parser.add_argument('sources', type=Path)
    parser.add_argument('--check', action='store_true', help='Verify without writing any file')
    args = parser.parse_args()
    root = args.sources.resolve(strict=True)
    directory = root/'11_MaterialLibrary'
    with (directory/'Materials.csv').open(encoding='utf-8-sig', newline='') as stream:
        folders = {(r['Source'], r['PathID']): directory/r['Folder'] for r in csv.DictReader(stream)
                   if r['Category'] == 'Clothes'}
    catalog = {(r['slot'], r['selection']): r for r in load(MANIFEST/'wardrobe-0000.json')['parts']}
    parts = {}
    for (slot, selection), entry in catalog.items():
        if entry['mode'] != 'skin':
            continue
        key = f'{slot}/{selection}'
        parts[key] = material(root, folders, entry, args.check)
        print(key, *(name for name, t in parts[key]['textures'].items() if 'id' in t), flush=True)
    result = dict(format='charaAuto.ClothMaterials', version=1, coordinates=OUTFITS, parts=parts)
    path = MANIFEST/'cloth-materials-0000.json'
    if args.check:
        require(load(path) == result, 'Material manifest mismatch')
    else:
        pending = path.with_suffix('.tmp')
        pending.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
        pending.replace(path)


if __name__ == '__main__':
    main()
