# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.4.6","pillow"]
# ///
"""Register the supplied SVS female skin masks. Rebuilds need only the local library."""
from pathlib import Path
from io import BytesIO
from hashlib import sha256
import sqlite3, sys, json, zlib
import numpy as np
from PIL import Image

lib = Path(__file__).resolve().parents[3]/'SSS/abdata'
src = Path(sys.argv[1])
db = sqlite3.connect((src/'00_Index/SVS.sqlite').as_uri()+'?mode=ro&immutable=1', uri=True)
manifest = {'format':'charaAuto.SkinSource','version':1,'catalog':'mt_body_detail[000_00]', 'category':420, 'textures':{},'styles':[]}

def store(data,ext):
    filename = sha256(data).hexdigest()+ext
    dest=lib/'standard/textures'/filename
    if dest.exists():
        assert dest.read_bytes()==data
    else:
        dest.write_bytes(data)
    return filename

def source(name):
    [(path, pid, bundle)] = db.execute("select output,path_id,source from assets where name=? and type='Texture2D' and source like 'abdata/chara/%'",(name,)).fetchall()
    data=(src/path).read_bytes()
    manifest['textures'][name]={'pathId':pid,'bundle':bundle,'file':store(data,'.png')}
    image = Image.open(BytesIO(data)).convert('RGBA')
    assert image.size==((1024,1024) if name=='cf_t_body03nm' else (2048,2048))
    return np.asarray(image)

main=source('cf_t_body00md')
line=source('t_jm_body_line_exp_01')
# Compact read-only strips. Dynamic tint never re-encodes a tangent normal.
def strip(*channels):
    return store(zlib.compress(np.stack(channels,axis=-1).tobytes(),6),'.deflate')
manifest['layers']=strip(main[:,:,0],main[:,:,2],line[:,:,2])
for i,name in enumerate(['无','普通','丰满','纤细','肌肉']):
    row={'id':i,'name':name}
    if i:
        key='cf_t_body%02d'%(i-1)
        nm=source(key+'nm')
        mask=source(key+'md2')
        # DXT5nm stores tangent x in A and y in G. Reconstruct positive z.
        xy=nm[:,:,[3,1]].astype(np.float32)/127.5-1
        zz=np.sqrt(np.maximum(0,1-(xy*xy).sum(axis=-1)))
        rgb=np.stack([nm[:,:,3],nm[:,:,1],np.rint(127.5*(1+zz)).astype(np.uint8)],axis=-1)
        buf=BytesIO()
        Image.fromarray(rgb).save(buf,format='PNG')
        row.update(normal=store(buf.getvalue(),'.png'),mask=strip(mask[:,:,0],mask[:,:,1]),source=key)
    manifest['styles'].append(row)
(lib/'source/manifests/skin-0000.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('Registered skin',len(manifest['textures']),'source maps,',len(manifest['styles']),'styles')
