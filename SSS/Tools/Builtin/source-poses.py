# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6"]
# ///
"""Compile normal standing gestures from the supplied custom animation CAB."""
from argparse import ArgumentParser
from base64 import b64encode
from contextlib import ExitStack
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import re
import struct
import zipfile
import zlib

import numpy as np
import UnityPy

ROOT = Path(__file__).resolve().parents[3]
LIB = ROOT / 'SSS/abdata'
AB = 'custom/animation/f/000_00.unity3d'
STANDING = {0:'默认待机', 1:'A 字站姿', 3:'自然待机', 4:'轻快待机', 5:'冷静待机',
            13:'站姿 02', 15:'站姿 03', 16:'站姿 04', 17:'站姿 05'}
JOINTS = re.compile(r'cf_(?:j_(?:hips|waist|spine|neck|head|shoulder|arm|forearm|hand|thumb|index|middle|ring|little|thigh|leg|foot|toes)|d_(?:arm|forearm|elbo|leg|thigh|knee))')


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def catalog(raw):
    stream = BytesIO(raw)
    def unpack(fmt):
        return struct.unpack(fmt, stream.read(struct.calcsize(fmt)))
    def text():
        n, units = unpack('<ii')
        require(-2048 < n < 0, 'Pose string')
        v = stream.read(~n).decode()
        require(len(v.encode('utf-16-le')) == 2*units, 'Pose label')
        return v
    require(unpack('<BI') == (1, 18), 'Pose table')
    rows = {}
    for i in range(18):
        require(unpack('<IBI') == (i, 5, i), 'Pose order')
        bundle, label, table, clip = [text() for _ in range(4)]
        require(bundle == AB and table == 'custom_pose_f', 'Pose source')
        rows[i] = (clip, label)
    require(not stream.read(), 'Trailing pose data')
    return rows


def channels(clip, times):
    data = clip.m_MuscleClip.m_Clip.data
    streamed, dense = data.m_StreamedClip, data.m_DenseClip
    raw = np.array(streamed.data, dtype='<u4').tobytes()
    # Each streamed key stores four coefficients for the outgoing cubic.
    frames = []
    offset = 0
    while offset < len(raw):
        t, count = struct.unpack_from('<fI', raw, offset)
        offset += 8
        if t == float('inf') and not count and offset == len(raw):
            break
        require(count <= streamed.curveCount and np.isfinite(t), 'Streamed curves')
        for _ in range(count):
            index, a, b, c, d = struct.unpack_from('<I4f', raw, offset)
            offset += 20
            require(index < streamed.curveCount, 'Curve index')
            frames.append((t, index, a, b, c, d))
    dense_data = np.asarray(dense.m_SampleArray).reshape(dense.m_FrameCount, dense.m_CurveCount)
    for time in times:
        values = np.full(streamed.curveCount, np.nan)
        for t, index, a, b, c, d in frames:
            if t > time+1e-6:
                break
            dt = max(0., time-t) if t >= 0 else 0
            values[index] = d+dt*(c+dt*(b+dt*a))
        frame = round((time-dense.m_BeginTime)*dense.m_SampleRate)
        packed = np.concatenate([values, dense_data[frame], data.m_ConstantClip.data])
        require(np.isfinite(packed).all(), 'Non-finite sample')
        result = {}
        cursor = 0
        for b in clip.m_ClipBindingConstant.genericBindings:
            width = 1 if b.typeID == 95 else {1:3, 2:4, 3:3}[b.attribute]
            if b.typeID == 4:
                result[b.path, b.attribute] = packed[cursor:cursor+width]
            cursor += width
        require(cursor == len(packed), 'Binding array')
        yield result


def transform(p, q):
    x, y, z, w = q
    return np.array([[1-2*y*y-2*z*z, 2*x*y-2*w*z, 2*x*z+2*y*w, p[0]],
                     [2*x*y+2*w*z, 1-2*x*x-2*z*z, 2*y*z-2*x*w, p[1]],
                     [2*x*z-2*y*w, 2*y*z+2*x*w, 1-2*x*x-2*y*y, p[2]],
                     [0, 0, 0, 1]])


class Rig:
    def __init__(self, body):
        size = struct.unpack_from('<I', body, 12)[0]
        g = json.loads(body[20:20+size])
        self.nodes = g['nodes']
        self.tracks = {}
        self.mapping = {}
        def walk(i, path):
            node = self.nodes[i]
            name = node['name']
            if name == 'cf_j_root':
                path = ''
            if path is not None:
                path = (path+'/' if path else '')+name
                if JOINTS.match(name):
                    self.tracks[name] = zlib.crc32(path.encode())
                    self.mapping[name] = i
            for j in node.get('children', []):
                walk(j, path)
        walk(0, None)
        require(len(self.tracks) == len(set(self.tracks.values())), 'Transform mapping')
        self.hips = np.asarray(self.nodes[self.mapping['cf_j_hips']]['translation'])
        # Evaluate the original sole vertices in skin space. Correct the
        # source hip height for the actual bind skeleton used by charaAuto.
        def read(aid):
            a = g['accessors'][aid]
            v = g['bufferViews'][a['bufferView']]
            dtype = {5123:'<u2', 5126:'<f4'}[a['componentType']]
            raw = np.frombuffer(body, dtype, offset=28+size+v['byteOffset'],
                                count=v['byteLength']//np.dtype(dtype).itemsize)
            return raw.reshape(a['count'], -1)
        self.joints = g['skins'][0]['joints']
        self.bind = read(g['skins'][0]['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
        attrs = g['meshes'][0]['primitives'][0]['attributes']
        p = read(attrs['POSITION'])
        sole = p[:,1] < .08
        self.floor = float(p[:,1].min())
        self.p = np.column_stack([p[sole], np.ones(sole.sum())])
        self.w = read(attrs['WEIGHTS_0'])[sole]
        self.ids = read(attrs['JOINTS_0'])[sole]

    def evaluate(self, sample):
        quats = {}
        for name, path in self.tracks.items():
            if (path, 2) not in sample:
                continue
            q = sample[path, 2]*[1,-1,-1,1]
            length = np.linalg.norm(q)
            require(abs(length-1) < .002, name+' quaternion')
            quats[name] = q/length
        hips = sample[self.tracks['cf_j_hips'], 1]*[-1,1,1]
        matrices = np.zeros((len(self.nodes),4,4))
        def walk(i, parent):
            n = self.nodes[i]
            name = n['name']
            p = hips if name == 'cf_j_hips' else n['translation']
            matrices[i] = parent @ transform(p, quats.get(name, n['rotation']))
            for j in n.get('children', []):
                walk(j, matrices[i])
        walk(0, np.eye(4))
        skin = matrices[self.joints] @ self.bind
        y = np.einsum('vji,vi,vj->v', skin[self.ids,1,:], self.p, self.w)
        hips[1] += self.floor-y.min()
        return hips-self.hips, quats


def compile_poses(root):
    with zipfile.ZipFile(LIB/'source/models/0000/edited/samples.zip') as archive:
        body = archive.read('body.glb')
    rig = Rig(body)
    sources = {'body.glb':sha256(body).hexdigest()}
    def source(path):
        sources[path.relative_to(root).as_posix()] = sha256(path.read_bytes()).hexdigest()
        return path
    folder = root/'05_Text/TextAsset/abdata/custom'
    rows = catalog(source(next((folder/'list/pose/female/000_00.unity3d').glob('cus_pose_f__*.bytes'))).read_bytes())
    source(next((folder/'animation/f/000_00.unity3d').glob('custom_pose_f__*.bytes')))
    entries, records = [], []
    with ExitStack() as stack:
        env = UnityPy.Environment()
        for path in sorted((root/'01_Unity/abdata'/AB).glob('CAB-*')):
            env.load_file(stack.enter_context(source(path).open('rb')), name=path.name)
        clips = {o.m_Name:o for obj in env.objects if obj.type.name == 'AnimationClip' for o in [obj.read()]}
        for index, name in STANDING.items():
            key, label = rows[index]
            clip = clips[key]
            duration = round(clip.m_MuscleClip.m_StopTime*30)/30
            require(clip.m_SampleRate == 30 and abs(duration-4/3)<1e-5, 'Unexpected sample rate or duration')
            times = np.arange(0,40,4)/30
            poses = [rig.evaluate(sample) for sample in channels(clip, times)]
            tracks = list(poses[0][1])
            require(len(tracks)>75, 'Incomplete standing rig')
            packed = np.array([[v for k in tracks for v in quats[k]] for _, quats in poses])
            raw = np.rint(packed*32767).astype('<i2').tobytes()
            entries.append(dict(id=key, name=name, sourceId=index, duration=duration,
                                hips=[np.round(p,6).tolist() for p,_ in poses], joints=tracks,
                                rotations=b64encode(raw).decode()))
            records.append(dict(id=key, sourceId=index, sourceName=label, name=name,
                                pathID=str(clip.object_reader.path_id), frames=len(times), joints=len(tracks)))
    body = json.dumps(entries, ensure_ascii=False, separators=(',',':')).encode()
    digest = sha256(body).hexdigest()
    standard = LIB/'standard/presets'/(digest+'.json')
    if not standard.exists():
        standard.write_bytes(body)
    require(standard.read_bytes()==body, 'Pose library mismatch')
    report = dict(format='charaAuto.StandingClips',version=1,digest=digest,sources=sources,
                  menuSize=len(rows),clips=records,notes='Local joint rotations and grounded hips only. No IK or physics.')
    (LIB/'source/manifests/poses-0000.json').write_bytes((json.dumps(report,indent=2,ensure_ascii=False)+'\n').encode())
    (ROOT/'SSS/Core/Engine/Motion/svs-pose-data.mjs').write_bytes(b'// Generated by builtin/source-poses.py\nexport default '+body+b';\n')
    print(digest,len(body),'bytes',len(records),'poses')


if __name__=='__main__':
    parser=ArgumentParser()
    parser.add_argument('sources',type=Path)
    compile_poses(parser.parse_args().sources.resolve(strict=True))
