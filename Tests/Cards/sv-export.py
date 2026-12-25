# /// script
# requires-python = ">=3.11"
# dependencies = ["msgpack==1.2.4"]
# ///
"""Independently decode the actual saved 00 game card with Python MessagePack."""
from io import BytesIO
from pathlib import Path
import hashlib,json,sys
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'SSS/Tools/Calibration'))
from audit_cards import parse,png_header,rebuild
out=root/'Tests/Reports/sss/0000'
data=(out/'charaAuto-0000-SVChara.png').read_bytes()
f=BytesIO(data)
outer=png_header(f)[0]
payload=f.read()
card=parse(payload)
blocks=card.blocks
original=BytesIO(next((root/'SSS/abdata/source/configurations/0000').glob('ill_Default_Female__*.bytes')).read_bytes())
png_header(original)
template=parse(original.read())

inner=png_header(BytesIO(blocks['GameParameter_SV']['imageData']))[0]
assert (outer,inner)==('252x352','160x360')
assert card.code==template.code and len(blocks)==8
assert rebuild(card)==payload
assert blocks['Parameter']==template.blocks['Parameter']
def metadata(source):
    return {k:v for k,v in source.blocks['GameParameter_SV'].items() if k!='imageData'}
assert metadata(card)==metadata(template)
assert template.blocks['Status']['coordinateType']==1
assert blocks['Status']['coordinateType']==0
assert len(blocks['Coordinate'])==3
styles=[[part['id'] for part in group[0]['parts']] for group in blocks['Coordinate']]
assert styles==[[3,12,7,4,0,0,4,5],[6,17,7,4,0,0,5,7],[0,0,3,2,0,0,0,26]]
# The default export keeps all five sections of each coordinate, including
# the original unrounded color channels, accessories and empty clothing slots.
assert blocks['Coordinate']==template.blocks['Coordinate']
assert blocks['Status']['clothesState']==template.blocks['Status']['clothesState']
expected=json.loads((out/'0000.shape.json').read_bytes())['values']
actual={}
for key,block,n,extra in [
    ('face',blocks['Custom'][0],51,['eyebrowWidth','eyebrowHeight']),
    ('body',blocks['Custom'][1],40,['bustSoftness','bustSoftness2','bustWeight','areolaSize'])]:
    actual.update({key+str(i):v for i,v in enumerate(block['shapeValue'+key.title()][:n])})
    actual.update({key+str(-1-i):block[k] for i,k in enumerate(extra)})
assert len(actual)==97 and actual==expected
report=dict(file='charaAuto-0000-SVChara.png',sha256=hashlib.sha256(data).hexdigest(),code=card.code,
            version=card.version,blocks=list(blocks),shapes=len(actual),outer=outer,inner=inner,
            defaultProfile=True,defaultGameFieldsExceptImage=True,payloadByteExact=True,coordinates=styles,
            coordinatesMatchTemplate=True,sourceInitial=1,initial=0,
            scope='Python MessagePack independently decoded the actual exported 00 game PNG. No SVS client was run.')
(out/'sv-export.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print('PASS independent SVChara export, PNGs, template metadata, three outfits, 97 values and byte-exact payload')
