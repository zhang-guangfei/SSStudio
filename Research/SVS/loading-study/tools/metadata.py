"""Check AssetBundle metadata, containers and preloads. Never export asset contents."""
from collections import Counter
from pathlib import Path
import sys,struct
from io import BytesIO

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'architecture/tools'))
from audit_objects import cstring, unpack, align, span, directory, require, ClassIDType, decompress


def nodes(fp, size):
    # Retain serialized node names for external references, using the same block
    # reader as the installation inventory. No unpacked files are created.
    require(cstring(fp)=='UnityFS' and unpack(fp,'>I')==(8,), 'UnityFS 8 expected')
    cstring(fp)
    revision = cstring(fp)
    pos = fp.tell()
    starts, blocks, regions = directory(fp,size)
    fp.seek(pos)
    _, compressed, raw, _ = unpack(fp,'>QIII')
    align(fp,16)
    info = BytesIO(decompress(fp.read(compressed),uncompressed_size=raw))
    info.seek(16)
    info.seek(unpack(info,'>I')[0]*10,1)
    table = []
    parts = {}
    for i in range(unpack(info,'>I')[0]):
        address, length, flags = unpack(info,'>QQI')
        name = cstring(info).lower()
        if flags & 4:
            table.append((name,address,length))
        else:
            parts[name]=length
    require([(a,b) for n,a,b in table]==regions,'node directory')
    return revision, starts, blocks, table, parts


def texture(read,offset,length,parts):
    # Unity 2021.3.33f1 StandaloneWindows64. Only read numeric metadata and
    # lengths. Use the recorded image length to skip any embedded image.
    def u32(at):
        require(at+4<=length,'texture field')
        return struct.unpack('<I',read(offset+at,4))[0]
    def after(pos):
        return (pos+4+u32(pos)+3)&~3
    header=after(0)
    width,height,complete,_,fmt,mips=struct.unpack('<6I',read(offset+header+8,24))
    blob_end=after(header+80)
    inline=u32(blob_end)
    stream=after(blob_end)
    require(stream+16<=length,'texture stream')
    at,n,path_size=struct.unpack('<QII',read(offset+stream,16))
    require(after(stream+12)==length,'texture object length')
    name=''
    if n:
        name=read(offset+stream+16,path_size).decode('utf8').lower().split('/')[-1]
        require(name in parts and at+n<=parts[name] and not inline,'texture stream span')
    return (width,height,fmt,mips,complete,inline,name,at,n)


def container(buf):
    stream = BytesIO(buf)
    def string():
        n, = unpack(stream,'<I')
        require(n <= len(buf) - stream.tell(), 'invalid label')
        v = stream.read(n).decode('utf8')
        align(stream,4)
        return v
    name = string()
    count, = unpack(stream,'<I')
    require(12*count <= len(buf)-stream.tell(),'preload table')
    preloads = list(struct.iter_unpack('<iq',stream.read(12*count)))
    entries = []
    for _ in range(unpack(stream,'<I')[0]):
        key = string()
        offset, n, fid, oid = unpack(stream,'<iiiq')
        require(0<=n<=count and (n==0 or 0<=offset<=count-n),'preload window')
        entries.append((key,offset,n,fid,oid))
    stream.seek(24,1)
    recorded = string()
    deps = [string() for _ in range(unpack(stream,'<I')[0])]
    streamed, = unpack(stream,'<B')
    require(streamed in (0,1),'scene status')
    return dict(name=name, recorded=recorded, preloads=preloads, entries=entries, deps=deps, streamed=streamed)


def inspect(file, keep_ids):
    with file.open('rb') as fp:
        revision, block_starts, blocks, table, parts = nodes(fp,file.stat().st_size)
        counts=Counter()
        headers=[]
        objects={}
        refs={}
        sizes=Counter()
        textures={}
        for node,start,length in table:
            def read(at,size):
                return span(fp,block_starts,blocks,start+at,size)
            header = read(0,48)
            require(struct.unpack_from('>I',header,8)==(22,) and not header[16],'SerializedFile version')
            meta_size, extent, base = struct.unpack_from('>IQQ',header,20)
            require(0<meta_size<=base-48 and base<=extent<=length,'serialized lengths')
            meta = BytesIO(read(48,meta_size))
            require(cstring(meta)==revision,'revision')
            platform,tree,types=unpack(meta,'<iBI')
            require(platform==19 and tree==1 and types<10000,'type count')
            labels=[]
            for _ in range(types):
                cls,_,_=unpack(meta,'<iBh')
                meta.seek(32 if cls==114 else 16,1)
                n,b=unpack(meta,'<II')
                meta.seek(n*32+b,1)
                meta.seek(4*unpack(meta,'<I')[0],1)
                t=ClassIDType._value2member_map_.get(cls)
                labels.append(t.name if t else 'ClassID_'+str(cls))
            n,=unpack(meta,'<I')
            align(meta,4)
            require(meta.tell()+n*24<=meta_size,'object table')
            if keep_ids:
                objects[node]={}
            for oid,offset,size,index in struct.iter_unpack('<qQII',meta.read(n*24)):
                require(base+offset+size<=extent and index<types,'object extent')
                tag=labels[index]
                counts[tag]+=1
                sizes[tag]+=size
                if keep_ids:objects[node][oid]=(tag,size)
                if keep_ids and tag=='Texture2D':
                    textures[node,oid]=texture(read,base+offset,size,parts)
                if tag=='AssetBundle':
                    headers.append(dict(node=node,**container(read(base+offset,size))))
            if keep_ids:require(len(objects[node])==n,'duplicate id')
            for _ in range(unpack(meta,'<I')[0]):
                meta.seek(4,1)
                align(meta,4)
                meta.seek(8,1)
            external=[]
            for _ in range(unpack(meta,'<I')[0]):
                cstring(meta)
                meta.seek(20,1)
                external.append(cstring(meta).lower())
            require(meta.tell()<=meta_size,'external extent')
            refs[node]=external
        require(len(headers)==1,'expected one bundle')
        h=headers[0]
        return dict(counts=counts,sizes=sizes,objects=objects,refs=refs,header=h,
                    unpacked=sum(b[1] for b in blocks),blocks=len(blocks),
                    compressed=sum(1 for b in blocks if b[3]),textures=textures)
