# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "msgpack==1.2.4", "numpy==2.4.6"]
# ///
import sqlite3, json, sys
from pathlib import Path
from hashlib import sha256
root=Path(__file__).resolve().parents[3]
lib=root/'SSS/abdata'
sys.path.insert(0,str(root/'SSS/Tools/Calibration'))
from audit_catalog import parse
src=Path(sys.argv[1])
db=sqlite3.connect((src/'00_Index/SVS.sqlite').as_uri()+'?immutable=1&mode=ro',uri=True)
def resolve(key,bundle,kind='Texture2D'):
    [(path,ident)]=db.execute('SELECT output,path_id FROM assets WHERE name=? AND source=? AND type=?',(key,'abdata/'+bundle,kind)).fetchall()
    return path,ident
table,_=resolve('mt_hairgloss[000_00]','list/characustom/000_00.unity3d','TextAsset')
data=parse((src/table).read_bytes())[2]
names='无 条带Ⅰ 条带Ⅱ 电弧条带 闪电Ⅰ 闪电Ⅱ 圆点 锯齿 细线 长线 叠线 断线 波纹 方块 小方块 拱形 水滴 渐变线 双向渐变 下渐变 厚涂 双层厚涂 边缘光 圆形 三角 闪耀 六角 星星'.split()
out=[]
assert len(data)==len(names)
for i,n in enumerate(names):
    row={'selection':i,'name':n}
    if i:
        r=data[i]
        path,ident=resolve(r[34],r[37])
        raw=(src/path).read_bytes()
        dst=lib/'standard/textures'/(sha256(raw).hexdigest()+'.png')
        if not dst.exists():dst.write_bytes(raw)
        assert dst.read_bytes()==raw
        row.update(id=dst.name,source=path,pathId=ident)
    out.append(row)
(lib/'source/manifests/gloss-0000.json').write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf-8')
print('Registered',len(out)-1,'SVS gloss textures')
