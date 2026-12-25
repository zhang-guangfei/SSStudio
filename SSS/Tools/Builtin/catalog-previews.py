# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "numpy==2.4.6", "msgpack==1.2.4"]
# ///
"""Archive item thumbnails from the upload. The editor runs from the compiled index."""
from pathlib import Path
import sys,json,runpy
source=Path(__file__).with_name('source-styles.py')
d={}
tools=runpy.run_path(str(source),run_name='catalog')
globals().update({k:v for k,v in tools.items() if not k.startswith('_')})
manifest=LIB/'source/manifests'
records=json.loads((manifest/'wardrobe-0000.json').read_bytes())['parts']
records.extend([dict(slot='front',selection=3,table='bo_hair_f'),dict(slot='back',selection=11,table='bo_hair_b')])
tables={}
for item in records:
    table=item['table'];n=item['selection']
    if table not in tables:
        f=lookup('list/characustom/000_00.unity3d',table+'[000_00]','TextAsset')
        tables[table]=parse(f.read_bytes())[2]
    row=tables[table][n]
    path=lookup(row[67],row[68])
    key=item['slot']+'/'+str(n)
    if key in d: raise ValueError('Ambiguous catalog preview: '+key)
    d[key]=dict(source=archive(path),icon=thumbnail(path))
db.close()
output=manifest/'previews-0000.json'
output.with_suffix('.tmp').write_bytes(json.dumps(d,indent=1).encode())
output.with_suffix('.tmp').replace(output)
print(len(d),'entries')
