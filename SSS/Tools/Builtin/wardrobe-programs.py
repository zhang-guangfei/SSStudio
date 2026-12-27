# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4"]
# ///
"""Identify Forward fragment variants in the supplied offline Unity data.

Input is a JSON list of shader metadata, keywords and optional MatCap paths.
No executable shader code or Unity object is copied into the web app.
"""
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import struct
import sys

import lz4.block
import UnityPy


def inspect(root, metadata, requests):
    meta = json.loads((root / '11_MaterialLibrary' / metadata).read_bytes())
    path = root / '01_Unity' / meta['source'] / meta['container']
    env = UnityPy.load(str(path))
    objects = {str(o.path_id): o for o in env.objects}
    shader = objects[meta['id']]
    if shader.get_raw_data() != (root / meta['binary']).read_bytes():
        raise ValueError('Shader source changed: ' + metadata)
    tree = shader.read_typetree()
    if tree['platforms'] != [4] or tree['offsets'] != [[0]]:
        raise ValueError('Expected a single D3D11 program stream')
    blob = lz4.block.decompress(bytes(tree['compressedBlob']),
                                uncompressed_size=tree['decompressedLengths'][0][0])
    parsed = tree['m_ParsedForm']
    passes = parsed['m_SubShaders'][0]['m_Passes']
    forward = next(p for p in passes if p['m_State']['m_Name'] == 'Forward')
    variants = {}
    for group in forward['progFragment']['m_PlayerSubPrograms']:
        for v in group:
            flags = frozenset(parsed['m_KeywordNames'][i] for i in v['m_KeywordIndices'])
            variants.setdefault(flags, v['m_BlobIndex'])
    common = {'_MAIN_LIGHT_SHADOWS_CASCADE', '_ADDITIONAL_LIGHTS', '_ADDITIONAL_LIGHT_SHADOWS'}
    for request in requests:
        flags = frozenset(request['flags']) | common
        index = variants[flags]
        start, size, segment = struct.unpack_from('<III', blob, 4+index*12)
        if segment:
            raise ValueError('Unsupported shader segment')
        block = blob[start:start+size]
        offset = block.index(b'DXBC')
        length = struct.unpack_from('<I', block, offset+24)[0]
        digest = sha256(block[offset:offset+length]).hexdigest()
        cap = request.get('cap')
        linear = bool(cap and objects[cap].read().m_ColorSpace == 0)
        yield request['id'], dict(program=index, programHash=digest, linear=linear)


if __name__ == '__main__':
    groups = defaultdict(list)
    for req in json.load(sys.stdin):
        groups[req['metadata']].append(req)
    results = {}
    for key, rows in groups.items():
        results.update(inspect(Path(sys.argv[1]), key, rows))
    json.dump(results, sys.stdout)
