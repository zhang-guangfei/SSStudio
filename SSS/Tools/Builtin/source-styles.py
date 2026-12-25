"""Compile the uploaded SVS 000_00 facial catalogs and swatches. Source directory is read-only."""
from pathlib import Path
import argparse,base64,json,sqlite3,hashlib,io,sys,zlib,runpy
from PIL import Image
src=runpy.run_path(str(Path(__file__).with_name('source-look.py')))
LIB,parse=src['LIB'],src['parse']
parser=argparse.ArgumentParser()
parser.add_argument('directory',type=Path)
root=parser.parse_args().directory.resolve(strict=True)
db=sqlite3.connect((root/'00_Index/SVS.sqlite').as_uri()+'?mode=ro&immutable=1',uri=True)
db.execute('PRAGMA trusted_schema=OFF')
def lookup(bundle,name,kind='Texture2D'):
    rows=list(db.execute('select output from assets where source=? and type=? and name=?',('abdata/'+bundle,kind,name)))
    if len(rows)!=1: raise ValueError((name,bundle,len(rows)))
    file=(root/rows[0][0]).resolve(strict=True)
    if not file.is_relative_to(root/('02_Images' if kind=='Texture2D' else '05_Text')): raise ValueError(name)
    return file
def b64(b): return base64.b64encode(b).decode('ascii')
def pixels(path):
    if path is None: return [1,1,b64(zlib.compress(bytes(4)))]
    with Image.open(path) as im:
        im=im.convert('RGBA')
        if max(im.size)>768:
            # Masks are data, preserve RGB in transparent texels.
            im=Image.merge('RGBA',tuple(c.resize(tuple(round(i*768/max(im.size)) for i in im.size),Image.Resampling.LANCZOS) for c in im.split()))
        return [*im.size,b64(zlib.compress(im.tobytes(),7))]
def thumbnail(path):
    with Image.open(path) as im:
        im=im.convert('RGBA')
        im.thumbnail((92,92),Image.Resampling.LANCZOS)
        f=io.BytesIO();im.save(f,'PNG');return b64(f.getvalue())
def store(file,data):
    file.parent.mkdir(parents=True,exist_ok=True)
    if not file.exists():file.write_bytes(data)
    if file.read_bytes()!=data:raise ValueError(file)
def archive(path):
    if not path:return None
    data=path.read_bytes()
    digest=hashlib.sha256(data).hexdigest()+'.png'
    store(LIB/'standard/textures'/digest,data)
    return [path.relative_to(root).as_posix(),digest]
if __name__=='__main__':
    entries={}; refs={}
    targets={k:v for k,v in src['TARGETS'].items() if k not in ('base','mask','hiB','hiC')}
    targets.update(grade=('mt_eye_gradation',0,5,6))
    for key,(table,_,bp,tn) in targets.items():
        catalog=lookup('list/characustom/000_00.unity3d',table+'[000_00]','TextAsset')
        entries[key]={};refs[key]={}
        for n,r in parse(catalog.read_bytes())[2].items():
            path=lookup(r[bp],r[tn]) if r.get(tn) not in ('0','',None) else None
            thumb=lookup(r[67],r[68]) if r.get(68) not in ('0','',None) else None
            refs[key][n]={'table':table,'name':r[42],'mask':archive(path),'thumbnail':archive(thumb)}
            entries[key][n]=[pixels(path),thumbnail(thumb) if thumb else '',r[42]]
        print(key,len(entries[key]))
    for key in ('base','mask','flush'):
        record=json.loads((LIB/'source/manifests/look-0000.json').read_bytes())['masks'][key]
        entries[key]={'0':[pixels(LIB/'standard/textures'/record['id']),'','']}
    body=json.dumps(entries,separators=(',',':')).encode()
    digest=hashlib.sha256(body).hexdigest()
    store(LIB/'standard/presets'/(digest+'.json'),body)
    (LIB/'source/manifests/styles-0000.json').write_bytes((json.dumps(dict(format='charaAuto.FaceStyles',version=1,digest=digest,catalog=refs),indent=2)+'\n').encode())
    print(len(body),digest)
