// Run from SSS. Optionally pass the attached SamabakeScramble directory
// to exercise all four groups of DefaultData. Never opens a user save.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import codec,{readBlock} from '../../SSS/Core/IO/Cards/Codec/codec.js';
import {accessoryParentId,accessoryParents,accessoryPose,checkSV,copyCoordinateGroups,readSV,writeSV} from '../../SSS/Core/IO/Cards/Codec/sv.mjs';
import {accessoryTransform} from '../../SSS/Core/Engine/Accessories/accessory-transform.mjs';
import {copyCoordinates,defaultSV,params,readCard,saveCard,saveGameCard,svForCoordinate,switchCoordinate} from '../../SSS/Core/IO/Cards/cards.mjs';
import {empty,serializeProject,parseProject} from '../../SSS/Core/Shared/document.mjs';
import defaultCard from '../../SSS/Tools/Builtin/sv-card.cjs';
import coordinates from '../../SSS/Tools/Builtin/coordinates.cjs';
import compat from '../Fixtures/compat.cjs';

const start={svCard:defaultCard()},original=Buffer.from(start.svCard,'base64');
assert.equal(coordinates()===start.svCard,true,'the built-in SVChara must be the unchanged template');
const file=bytes=>new File([bytes],'source.png',{type:'image/png'});
const bytes=async blob=>Buffer.from(await blob.arrayBuffer());
const data=await readCard(file(original));
const doc={...empty(),name:'女性基础预设 00',values:{...data.values,'body.pose':1},sv:defaultSV(start)};
assert.deepEqual(doc.sv,data.sv);
assert.equal(doc.sv.coordinate,1);
assert.deepEqual([doc.sv.slots.front.id,doc.sv.slots.back.id,doc.sv.slots.top.id],[3,11,6]);
assert.equal(Object.keys(doc.sv.slots).length,32);
assert.equal(Object.keys(doc.values).length,98);
assert.ok(original.equals(await bytes(await saveGameCard(doc,null,start))));
assert.ok(original.equals(await bytes(await saveGameCard({...doc,sv:undefined},null,start))));
doc.sv.slots.front.color='#804040';
assert.equal(defaultSV(start).slots.front.color,data.sv.slots.front.color);
assert.throws(()=>checkSV({slots:{item20:{id:0}}}));
assert.throws(()=>checkSV({face:{leftEye01Color:'#zzzzzz'}}));
assert.throws(()=>checkSV({hair:{glossSize:NaN}}));
assert.throws(()=>checkSV({body:{nipId:1.4}}));
assert.throws(()=>checkSV({coordinate:3}));
assert.throws(()=>checkSV({slots:{top:{shirtType:2}}}));
assert.throws(()=>checkSV({slots:{front:{id:0,extra:1}}}));
await assert.rejects(saveGameCard(doc,null,null));
await assert.rejects(saveGameCard(doc,null,start,file(original)));
// Only the red channel is touched, all other original f32 values and
// the alpha channel must be byte-identical regardless of UI RGB rounding.
const before=data.source.card;
const readRGB=c=>readBlock(c,'Custom · 面部').v.get('eyebrowColor').v;
const color='#fe'+data.sv.face.eyebrowColor.slice(3);
const dyed=codec.parse(writeSV(before,{face:{eyebrowColor:color}}));
assert.equal(readSV(dyed).face.eyebrowColor,color);
assert.deepEqual(readRGB(dyed).slice(1),readRGB(before).slice(1));
assert.deepEqual(codec.compare(before,dyed).changed,['Custom','Custom · 面部']);
// Visibility is a global status byte per slot. An empty slot can be enabled.
const attire=['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'];
const originalClothes=[[3,12,7,4,0,0,4,5],[6,17,7,4,0,0,5,7],[0,0,3,2,0,0,0,26]];
assert.deepEqual(before.outfits.map(o=>o.clothes),originalClothes);
for(const [index,ids] of originalClothes.entries()){
 const {slots}=defaultSV(start,index);
 assert.deepEqual(attire.map(k=>slots[k].id),ids)
}
for(const [i,slot] of attire.entries()){
 assert.equal(data.sv.slots[slot].visible,true);
 assert.equal(data.sv.slots[slot].hideOpt1,false);
 assert.equal(data.sv.slots[slot].hideOpt2,false);
 const hidden=codec.parse(writeSV(before,{slots:{[slot]:{visible:false}}}));
 assert.equal(readSV(hidden).slots[slot].visible,false);
 assert.deepEqual(hidden.status.clothesState,before.status.clothesState.with(i,2));
 assert.deepEqual(codec.compare(before,hidden).changed,['Status']);
 assert.ok(original.equals(writeSV(hidden,{slots:{[slot]:{visible:true}}})))
}
const optEdited=codec.parse(writeSV(before,{slots:{top:{hideOpt1:true},bottom:{hideOpt2:true}}}));
assert.equal(readSV(optEdited).slots.top.hideOpt1,true);
assert.equal(readSV(optEdited).slots.top.hideOpt2,false);
assert.equal(readSV(optEdited).slots.bottom.hideOpt1,false);
assert.equal(readSV(optEdited).slots.bottom.hideOpt2,true);
assert.deepEqual(codec.compare(before,optEdited).changed,['Coordinate','搭配 2 · 衣物']);
assert.ok(original.equals(writeSV(optEdited,{slots:{top:{hideOpt1:false},bottom:{hideOpt2:false}}})));
assert.equal(data.sv.slots.top.shirtType,1);
assert.equal(defaultSV(start,0).slots.top.shirtType,0);
const shirtEdited=codec.parse(writeSV(before,{slots:{top:{shirtType:0}}}));
assert.equal(readSV(shirtEdited).slots.top.shirtType,0);
assert.deepEqual(codec.compare(before,shirtEdited).changed,['Coordinate','搭配 2 · 衣物']);
assert.ok(original.equals(writeSV(shirtEdited,{slots:{top:{shirtType:1}}})));
for(const state of [1,253]){
 const bytes=before.bytes.slice();
 bytes[readBlock(before,'Status').v.get('clothesState').v.byteOffset]=state;
 const parsed=codec.parse(bytes),sv=readSV(parsed);
 assert.equal(sv.slots.top.visible,true);
 assert.deepEqual(writeSV(parsed,sv),bytes)
}
console.log('PASS SVS 0000 read-only template, 32 slots, RGB precision, schema and PNG validation');

// A build-time outfit must never replace one of the user's own coordinates.
const uniform={top:{id:9,color:'#665544'},bottom:{id:7},socks:{id:6},shoes:{id:5}};
const dressed={svCard:defaultCard(uniform)};
assert.deepEqual(defaultSV(dressed),defaultSV(start));
assert.deepEqual(defaultSV(dressed,2),defaultSV(start,2));
assert.equal(defaultSV(dressed,0).slots.top.id,9);
assert.equal(defaultSV(dressed,0).slots.top.color,'#665544');
assert.equal(defaultSV(start,0).slots.top.id,3);
assert.throws(()=>defaultSV(start,3));
assert.throws(()=>defaultCard({top:{visible:false}}));
assert.throws(()=>defaultCard({front:{id:2}}));
const userCard={...doc,name:data.name,sv:data.sv,card:'user.png'};
const userLib={async file(){return file(original)}};
assert.ok(original.equals(await bytes(await saveGameCard(userCard,userLib,dressed))));
const userFirst=await switchCoordinate(userCard,userLib,dressed,0);
assert.equal(userFirst.sv.slots.top.id,3);
assert.equal((await switchCoordinate({...userCard,card:null},null,dressed,0)).sv.slots.top.id,9);
for(const index of [0,1,2]){
 const selected={svCard:defaultCard(uniform,index)};
 assert.equal(defaultSV(selected).coordinate,1);
 assert.equal(defaultSV(selected,index).slots.top.id,9);
 for(const other of [0,1,2])if(other!==index)assert.deepEqual(defaultSV(selected,other),defaultSV(start,other));
 assert.ok(original.equals(await bytes(await saveGameCard(userCard,userLib,selected))))
}
assert.throws(()=>defaultCard(uniform,3));
console.log('PASS SVS build-time edits for Plain, Job and Swimsuit, untouched other coordinates and imported-card precedence');

const api=JSON.parse(fs.readFileSync(new URL('../../SSS/Tools/Calibration/api.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const parentEnum=api.types.find(t=>t.name==='ChaAccessoryDefine.AccessoryParentKey');
assert.equal(accessoryParents.length,56);
for(const {name,value} of parentEnum.fields.filter(f=>Object.hasOwn(f,'value'))){
 assert.equal(accessoryParents[value],name);
 assert.equal(accessoryParentId(name+' '),value);
 const transform=accessoryTransform({parentKeyType:value});
 assert.ok(transform.anchor.startsWith('cf_'));
 assert.ok([...transform.position,...transform.rotation].every(Number.isFinite));
 assert.deepEqual(transform.scale,[1,1,1])
}
assert.equal(accessoryParentId('unknown'),null);
assert.equal(accessoryTransform({parentKeyType:40}).anchor,'cf_s_forearm03_L');
const pose=accessoryTransform({parentKeyType:13,positionX:2,rotationX:350,scaleY:1.25});
assert.equal(pose.anchor,'cf_s_headlink');
assert.deepEqual(pose.position,[-.02,.094114571,.015979911]);
assert.ok(Math.abs(pose.rotation[0]+10)<1e-8);
assert.deepEqual(pose.scale,[1,1.25,1]);
assert.throws(()=>accessoryPose({},2));
assert.throws(()=>writeSV(before,{slots:{item0:{parentKeyType:56}}}));
assert.throws(()=>checkSV({slots:{item0:{scale2X:0}}}));
assert.throws(()=>checkSV({slots:{item0:{positionY:-Infinity}}}));
const poseEdit={slots:{}};
for(let i=0;i<20;i++){
 const item=poseEdit.slots['item'+i]={parentKeyType:i+1};
 for(const layer of ['','2'])for(const [j,axis] of ['X','Y','Z'].entries()){
  item['position'+layer+axis]=(i-10)*.25+j+(layer?1:0);
  item['rotation'+layer+axis]=i*10+j+(layer?12:2);
  item['scale'+layer+axis]=1+i/32+j/16+(layer?.5:0)
 }
}
const transformed=codec.parse(writeSV(before,poseEdit)),changedSV=readSV(transformed);
assert.deepEqual(codec.compare(before,transformed).changed,['Coordinate','搭配 2 · 饰物']);
for(const [name,edit] of Object.entries(poseEdit.slots))for(const layer of [0,1]){
 assert.deepEqual(accessoryPose(changedSV.slots[name],layer),accessoryPose(edit,layer))
}
assert.ok(original.equals(writeSV(transformed,data.sv)));
console.log('PASS SVS 56 parent keys, 20 x 2 x 3 x 3 pose values and exact restoration');

const rawMove=readBlock(before,'搭配 2 · 饰物').v.get('parts').v[0].v.get('addMove').v;
const wrongIndex=readBlock(before,'Status').v.get('coordinateType');
for(const [node,byte] of [[rawMove[0],1],[rawMove[1],4],[rawMove[2].v[0].v[0],0xd2],[wrongIndex,3]]){
 const invalid=Buffer.from(original);invalid[node.raw.byteOffset]=byte;
 await assert.rejects(readCard(file(invalid)))
}
await assert.rejects(readCard(file(original.subarray(0,-1))));
const damaged=Buffer.from(original);damaged[24]^=1;
await assert.rejects(readCard(file(damaged)));
console.log('PASS SVS malformed dimensions and vector type, invalid coordinate, truncation and PNG corruption rejected');

async function verifySwitch(){
 const state={...empty(),name:'女性基础预设 00',sv:defaultSV(start),values:{...data.values,face1:.375,body0:.625}};
 const saved=[],lib={async file(id,kind){
  assert.equal(kind,'card');
  return saved.find(s=>s.id===id).file
 }};
 await assert.rejects(switchCoordinate(state,lib,start,3));
 for(const index of [1,2,0,1,0,2]){
  const snapshot=structuredClone(state);
  const {file,sv}=await switchCoordinate(state,lib,start,index);
  const loaded=await readCard(file);
  assert.deepEqual(loaded.sv,sv);
  assert.deepEqual(loaded.values,state.values);
  assert.equal(loaded.name,state.name==='女性基础预设 00'?data.name:state.name);
  assert.equal(sv.coordinate,index);
  assert.deepEqual(state,snapshot);
  const id=String(saved.length+1).padStart(64,'0')+'.png';
  saved.push({id,file});
  Object.assign(state,{card:id,sv});
  if(saved.length<=3){
   assert.deepEqual(attire.map(k=>sv.slots[k].id),originalClothes[index]);
   state.name='三套 测试';
   state.sv.slots.top.id=index+1;
   state.sv.slots.front.id=3-index;
   state.sv.slots.item1.type=123;
   state.sv.slots.item1.id=index+5;
   state.sv.slots.item1.positionY=index+.25;
   state.sv.slots.item1.rotation2Z=index+325;
   state.sv.slots.item1.visible=false;
   state.sv.face.eyebrowId=12;
   state.sv.face.cheekId=index+2;
   state.sv.face.lipColor=['#802039','#86114a','#f3686b'][index];
  }else{
   assert.equal(sv.slots.top.id,index+1);
   assert.equal(sv.slots.front.id,3-index);
   assert.equal(sv.slots.item1.id,index+5);
   assert.equal(sv.slots.item1.positionY,index+.25);
   assert.equal(sv.slots.item1.rotation2Z,index+325);
   assert.equal(sv.slots.item1.visible,false);
   assert.equal(sv.face.eyebrowId,12);
   assert.equal(sv.face.cheekId,index+2);
   assert.equal(sv.face.lipColor,['#802039','#86114a','#f3686b'][index]);
  }
  assert.deepEqual(parseProject(serializeProject(state)),state)
 }
 const native=await saveCard(state,file(data.source.card.groups.get('外层 PNG')));
 const restored=await readCard(native);
 assert.deepEqual(restored,state);
 const result=await readCard(await saveGameCard(restored,lib,start));
 assert.deepEqual(result.sv,restored.sv);
 assert.deepEqual(result.values,restored.values);
 for(let index=0;index<3;index++){
  const sv=svForCoordinate(result.source,index);
  assert.equal(sv.slots.top.id,index+1);
  assert.equal(sv.slots.front.id,3-index);
  assert.equal(sv.face.cheekId,index+2)
 }
}
await verifySwitch();
console.log('PASS SVS edit-switch-revisit, shared shape and name, three persistent outfits, native PNG and SVS export');

const working=structuredClone(userCard);
Object.assign(working.sv.slots.front,{id:1,color:'#554433'});
Object.assign(working.sv.slots.item3,{type:123,id:2,parentKeyType:5,rotationY:335});
working.sv.slots.top.id=23;
working.sv.face.lipColor='#123456';
for(const [keys,targets,sections] of [
 [undefined,undefined,['发型']],
 [['makeup','clothes','accessories'],0,['面妆','衣物','饰物']],
 ['all',[0,1,2],['发型','衣物','饰物','面妆','指甲与身体彩绘']]
]){
 const {sv,file}=await copyCoordinates(working,userLib,dressed,keys,targets);
 const {source}=await readCard(file);
 assert.deepEqual(sv,working.sv);
 assert.equal(source.card.status.coordinateType,1);
 for(const i of [0,2]){
  for(const group of ['发型','衣物','饰物','面妆','指甲与身体彩绘']){
   const key='搭配 '+(i+1)+' · '+group;
   const copied=sections.includes(group)&&!(targets===0&&i===2);
   assert.deepEqual(source.card.groups.get(key),copied?source.card.groups.get('搭配 2 · '+group):before.groups.get(key))
  }
 }
 assert.ok(original.equals(before.bytes))
}
for(const [keys,ids] of [['unknown',[0]],['hair',[1]],['hair',3],[[],[2]],['__proto__',[2]]])
 assert.throws(()=>copyCoordinateGroups(before,keys,ids));
console.log('PASS copy active hair, selected groups or complete outfit into one or both other coordinates');

const count={cards:0,coordinates:0,codes:{},faceLengths:{}};
async function verifyCard(input,synthetic=false){
 const image=file(input),source=await readCard(image),base=source.source.card;
 const lib={async file(id,kind){assert.equal(id,'source.png');assert.equal(kind,'card');return image}};
 const initial={card:'source.png',name:source.name,values:source.values,sv:source.sv};
 assert.ok(input.equals(await bytes(await saveGameCard(initial,lib,start))));
 const copied=copyCoordinateGroups(base,'all');
 for(let i=0;i<3;i++)assert.deepEqual(readSV(copied,i),{...source.sv,coordinate:i});
 for(let i=0;i<3;i++){
  const sv=svForCoordinate(source.source,i);
  checkSV(sv);
  const edits=structuredClone(sv);
  // Force both width boundaries of integer encoding without writing an
  // unusable style to disk. Other coordinates must survive unchanged.
  Object.assign(edits.slots.item0,{type:130,id:128,visible:false});
  edits.slots.gloves.visible=false;
  edits.slots.front.id=256;
  edits.slots.bottom.id=65536;
  edits.face.leftEye01Color='#123456';
  edits.body.skinMainColor='#ffcf81';
  if(!synthetic){
   Object.assign(edits.slots.item0,{color:'#445588',color3:'#884455',parentKeyType:5,
    positionX:-5.25,rotationZ:335,scaleY:1.375,position2Y:1.75,rotation2Y:30,scale2X:.75});
   Object.assign(edits.slots.front,{color:'#674e44',glossColor:'#d1bca5'});
   Object.assign(edits.slots.bottom,{color:'#5e3467',color2:'#ccb7aa'});
   Object.assign(edits.face,{rightId:14,rightHighlight3Id:21,rightHighlight3Color:'#fefefe',
    leftPupil02ColorAlpha:.25,eyebrowId:16,eyelidX:.125,lipColor:'#624161',cheekId:7});
   Object.assign(edits.body,{underhairId:1,underhairColor:'#624161'});
   edits.hair.glossSize=.625
  }
  const values=Object.fromEntries(params.map(({key},k)=>[key,Math.fround((k+1)/101)]));
  const portrait=file(base.groups.get('外层 PNG'));
  const output=await saveGameCard({...initial,name:'新名 测试',values,sv:edits},lib,start,portrait);
  const result=await readCard(output),c=result.source.card;
  assert.deepEqual(result.sv,edits);
  assert.deepEqual(result.values,values);
  assert.equal(result.name,'新名 测试');
  assert.equal(result.source.card.code,base.code);
  assert.deepEqual(c.groups.get('内层 PNG'),base.groups.get('外层 PNG'));
  assert.equal(c.faceCount,base.faceCount);
  assert.deepEqual(c.trailing,base.trailing);
  const diff=codec.compare(base,c);
  assert.deepEqual(diff.covers,[]);assert.deepEqual(diff.switches,[]);
  assert.deepEqual(c.status.clothesState,base.status.clothesState.with(4,2));
  assert.deepEqual(diff.statusChanges.sort(),['clothesState',...(i===base.status.coordinateType?[]:['coordinateType']),'showAccessory']);
  for(const [key,raw] of base.groups){
   if(/^搭配 /.test(key)&&!key.startsWith('搭配 '+(i+1)+' · '))assert.deepEqual(c.groups.get(key),raw)
  }
  for(const key of ['Graphic','About','GameInfo_SV','卡片前缀'])assert.deepEqual(c.groups.get(key),base.groups.get(key));
  assert.deepEqual(base.bytes,new Uint8Array(input));
  count.coordinates++
 }
 count.cards++;
 for(const [stats,value] of [[count.codes,base.code],[count.faceLengths,base.faceCount]])stats[value]=(stats[value]??0)+1
}
for(const n of [51,52])await verifyCard(compat.compatibleFixture(n),true);
await verifyCard(original);
console.log('PASS SVS synthetic 51/52 and 00 source, 97 shapes, name, IDs, colors, two PNGs and 3 outfits');
if(process.argv[2]){
 const game=path.resolve(process.argv[2]);
 const before=count.cards;
 for(let n=0;n<4;n++){
  const folder=path.join(game,'DefaultData',String(n),'chara','female');
  for(const filename of fs.readdirSync(folder).filter(f=>f.endsWith('.png')))await verifyCard(fs.readFileSync(path.join(folder,filename)))
 }
 console.log('PASS '+(count.cards-before)+' DefaultData female game cards, '+(count.cards-before)*3+' outfit edits')
}
