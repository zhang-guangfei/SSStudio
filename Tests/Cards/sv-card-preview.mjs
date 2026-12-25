import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
const {chromium}=await loadDependency('playwright');
const {buildSync}=await loadDependency('esbuild');
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const {PNG}=await loadDependency('pngjs');
import builtin from '../../SSS/Tools/Builtin/coordinates.cjs';
import codec from '../../SSS/Core/IO/Cards/Codec/codec.js';
// Browser-side thumbnail export with an independent Python parser. Run in
// SSS, with Chrome and the offline msgpack==1.2.4 uv environment.
const bundle=buildSync({entryPoints:['Core/IO/Cards/cards.mjs'],write:false,minify:true,bundle:true,globalName:'Cards',format:'iife'}).outputFiles[0].text;
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage();
 await page.addScriptTag({content:bundle});
 const base64=await page.evaluate(async start=>{
  const {defaultSV,readCard,saveGameCard}=globalThis.Cards;
  const sv=defaultSV(start);
  sv.face.rightId=12; sv.slots.item0.type=128; sv.slots.item0.id=2;
  sv.slots.item0.visible=false;
  Object.assign(sv.slots.item0,{parentKeyType:40,positionX:-1.5,rotationY:355,scaleZ:.75,position2Y:1,rotation2Z:25,scale2X:1.25});
  sv.slots.gloves.visible=false;
  sv.slots.front.color='#113355';
  const doc={name:'互操作 测试',sv,values:{face0:.25,body0:.75}};
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=800;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#cc6600';ctx.fillRect(0,0,640,800);
  const png=await new Promise(ok=>canvas.toBlob(ok,'image/png'));
  const blob=await saveGameCard(doc,null,start,png);
  const result=await readCard(blob);
  if(result.sv.slots.item0.type!==128 || result.sv.slots.front.color!=='#113355') throw Error('wrong browser roundtrip');
  const reader=new FileReader();
  return new Promise(ok=>{reader.onload=()=>ok(reader.result.split(',')[1]);reader.readAsDataURL(blob)});
 },{svCard:builtin()});
 const bytes=Buffer.from(base64,'base64'),c=codec.parse(bytes);
 for(const [key,w,h] of [['外层 PNG',252,352],['内层 PNG',160,360]]){
  const {width,height,data}=PNG.sync.read(Buffer.from(c.groups.get(key)));
  assert.deepEqual([width,height],[w,h]);
  assert.deepEqual(Array.from(data.subarray((width*height/2)*4,(width*height/2)*4+4)),[204,102,0,255])
 }
 console.log('PASS headless Chrome exports two separate thumbnails and reimports SVS edited data');
 const check=String.raw`
from io import BytesIO
import sys
sys.path.insert(0,'../SSS/Tools/Calibration')
from audit_cards import parse,png_header,rebuild
stream=BytesIO(sys.stdin.buffer.read())
assert png_header(stream)[0]=='252x352'
tail=stream.read()
s=parse(tail)
assert s.code==100
b=s.blocks
assert len(b)==8
assert b['Custom'][0]['pupil'][1]['id']==12
assert b['Custom'][0]['shapeValueFace'][0]==.25
assert b['Custom'][1]['shapeValueBody'][0]==.75
assert b['Parameter']['lastname']=='互操作'
assert b['Parameter']['firstname']=='测试'
assert b['Status']['coordinateType']==1
assert [[p['id'] for p in co[0]['parts']] for co in b['Coordinate']]==[
 [3,12,7,4,0,0,4,5],[6,17,7,4,0,0,5,7],[0,0,3,2,0,0,0,26]]
assert b['Coordinate'][1][1]['parts'][0]['type']==128
part=b['Coordinate'][1][1]['parts'][0]
assert part['parentKeyType']==40
assert part['addMove']==[2,3,[[-1.5,0,0],[0,355,0],[1,1,.75],[0,1,0],[0,0,25],[1.25,1,1]]]
assert b['Status']['showAccessory'][0] is False
assert b['Status']['clothesState']==bytes([0,0,0,0,2,0,0,0])
assert png_header(BytesIO(b['GameParameter_SV']['imageData']))[0]=='160x360'
assert rebuild(s)==tail
print('PASS Python msgpack, all eight blocks, two PNG CRCs, directory offsets and exact full-tail re-encode')
`;
 console.log(execFileSync('uv',['run','--offline','--with','msgpack==1.2.4','python','-X','utf8','-B','-c',check],{input:bytes,encoding:'utf8',windowsHide:true}));
}finally{await browser.close()}
