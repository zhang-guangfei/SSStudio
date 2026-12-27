// Exercise clothing corrections in memory, with no gallery, user files or game installation.
const assert=require('node:assert/strict');
const {compatibleFixture}=require('../Fixtures/compat.cjs');
const {readBlock,default:codec}=require('../../SSS/Core/IO/Cards/Codec/codec.js');
const {little,replace,rebuildCard}=require('../../SSS/Core/IO/Cards/Codec/profile.js');
const {readSV,writeSV,checkSV,copyCoordinateGroups}=require('../../SSS/Core/IO/Cards/Codec/sv.mjs');
const {readCard,saveGameCard,switchCoordinate}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {empty,piece,serializeProject,parseProject,snapshotHistory}=require('../../SSS/Core/Shared/document.mjs');
const {bindBodyCovers}=require('../../SSS/Core/Engine/Clothes/wardrobe.mjs');
const {effectiveBodyValues,bodyCoverState}=require('../../SSS/Core/Engine/Parameters/wear-values.mjs');
const {solveParameters}=require('../../SSS/Core/Engine/Parameters/parameters.mjs');
const {base:bodyAsset}=require('../../SSS/DefaultData/Character/0000/body-curves.json');
const {shapes}=require('../../SSS/Core/UI/Controls/maker-controls.mjs');
const {makerActions}=require('../../SSS/Core/UI/Controls/maker-actions.mjs');

// Replace only the empty cover maps of coordinate 0. The fixture uses
// MessagePack bin16 for each coordinate and little-endian section sizes.
function withCovers(){
 const source=codec.parse(compatibleFixture()),raw=source.groups.get('Coordinate');
 const node=readBlock(source,'Coordinate').v[0],clothes=readBlock(source,'搭配 1 · 衣物');
 const tables=clothes.v.get('coverInfos').v,edits=[];
 function fill(i,enabled,entries){
  const data=Buffer.alloc(1+6*entries.length);data[0]=0x80+entries.length;
  entries.forEach(([id,value],n)=>{
   data[1+n*6]=id&255;data[2+n*6]=0xca;data.writeFloatBE(value,3+n*6)
  });
  const row=tables[i].v;
  edits.push({raw:row.get('infoTable').raw,data});
  if(enabled)edits.push({raw:row.get('use').raw,data:Uint8Array.of(0xc3)})
 }
 fill(2,true,[[3,.75],[-1,.625],[7,.125],[56,.5],[26,1.25]]);
 fill(3,true,[[3,.75],[7,.875]]);
 fill(4,false,[[8,.25]]);
 const payload=replace(clothes.raw,edits);
 const next=Buffer.concat([little(4,payload.length),payload,node.v.subarray(4+clothes.raw.length)]);
 const data=Buffer.concat([Buffer.from([0xc5,next.length>>>8,next.length&255]),next]);
 return rebuildCard(source,new Map([['Coordinate',replace(raw,[{raw:node.raw,data}])]]))
}

async function test(){
 const card=withCovers(),sv=readSV(card);
 assert.deepEqual(sv.bodyCovers.innerTop,{id:2,values:{body3:.75,'body-1':.625,body7:.125}});
 assert.equal(sv.bodyCovers.gloves,undefined);
 assert.equal(readSV(card,1).bodyCovers,undefined);
 assert.deepEqual(writeSV(card,sv),card.bytes);
 for(const key of ['body40','body-5','body.pose','face0','body01']){
  const invalid=structuredClone(sv);invalid.bodyCovers.innerTop.values[key]=.5;
  assert.throws(()=>checkSV(invalid))
 }
 const original=new File([card.bytes],'source.png'),source=await readCard(original);
 const lib={file:async()=>original};
 const base={...piece('base',bodyAsset),prefab:'samples.base'};
 const parts=['innerTop','innerBottom'].map((slot,i)=>({...piece(slot,(i?'b':'c').repeat(64)+'.glb'),mode:'skin'}));
 const start={looks:{catalog:parts.map((p,i)=>({p,slot:p.slot,selection:i+2}))}};
 const doc={...empty(),name:source.name,values:source.values,parts:[base,...parts],sv,
  bindings:[{key:'body3',slot:'base',kind:'morph',target:0,low:0,center:.5,high:1}],
  library:{id:'samples-0000',revision:'0'.repeat(64)},card:'d'.repeat(64)+'.png'};
 const solve=doc=>solveParameters(doc,{base:{asset:base.asset,morphCount:1}}).drives[0].value;
 const values=doc.values;
 assert.equal(effectiveBodyValues(doc),values,'unmatched assets');
 bindBodyCovers(sv,start);
 const dressed={...values,body3:.75,'body-1':.625};
 assert.deepEqual(effectiveBodyValues(doc),dressed);
 assert.deepEqual([...bodyCoverState(doc).conflicts],['body7']);
 assert.equal(effectiveBodyValues({...doc,library:undefined}),values);
 const other={...doc,parts:[{...base,asset:'a'.repeat(64)+'.glb'},...parts]};
 assert.equal(effectiveBodyValues(parseProject(serializeProject(other))).body3,.5,'a shared prefab label does not identify the rig');
 assert.equal(effectiveBodyValues({...doc,sv:readSV(card,1)}),values);
 assert.equal(effectiveBodyValues({...doc,parts:[base]}),values);
 assert.equal(effectiveBodyValues({...doc,bodyCoverPreview:false}),values);
 assert.equal(effectiveBodyValues({...doc,parts:[base,{...parts[0],asset:parts[1].asset}]}),values);
 const single={...doc,parts:[base,parts[0],{...parts[1],visible:false}]};
 assert.equal(effectiveBodyValues(single).body7,.125);
 assert.equal(solve(doc),.75);
 assert.equal(values.body3,.5);
 assert.equal(values['body-1'],.5);
 const history=snapshotHistory(doc);
 history.patch('values',{body3:.25});
 assert.equal(effectiveBodyValues(history.value).body3,.75);
 history.update(d=>{d.bodyCoverPreview=false});
 const reloaded=parseProject(serializeProject(history.value));
 assert.equal(effectiveBodyValues(reloaded).body3,.25);
 assert.equal(solve(reloaded),.25);
 history.travel(true);assert.equal(effectiveBodyValues(history.value).body3,.75);
 history.travel(false);assert.equal(effectiveBodyValues(history.value).body3,.25);
 history.travel(true);
 const edited=history.value,exported=await readCard(await saveGameCard(edited,lib,null));
 assert.equal(exported.values.body3,.25);
 const diff=codec.compare(card,exported.source.card);
 assert.deepEqual(diff.covers,[]);assert.deepEqual(diff.switches,[]);
 const outgoing=await switchCoordinate(edited,lib,null,1);
 history.update(d=>{d.sv=outgoing.sv});
 assert.equal(effectiveBodyValues(history.value).body3,.25);
 history.travel(true);assert.equal(effectiveBodyValues(history.value).body3,.75);
 const back=await switchCoordinate({...edited,sv:outgoing.sv},{file:async()=>outgoing.file},null,0);
 bindBodyCovers(back.sv,start);
 assert.deepEqual(effectiveBodyValues({...edited,sv:back.sv}),dressed);
 assert.deepEqual(readSV(copyCoordinateGroups(card,'clothes',1),1).bodyCovers,readSV(card).bodyCovers);
 // Copying hair commits the selected style, but must not change the active
 // body's opt-in state or lose unknown fields from the original binary.
 for(const legacy of [true,false]){
  const draft=structuredClone(edited);
  if(legacy)delete draft.sv.bodyCovers;
  draft.sv.slots.front.id=43;
  const snapshot=snapshotHistory(parseProject(serializeProject(draft)));
  const nextId='e'.repeat(64)+'.png';
  let saved;
  const store={file:async id=>id===nextId?saved:original,add:async file=>{saved=file;return {record:{id:nextId}}}};
  const state={get doc(){return snapshot.value},lib:store};
  const config={svCard:Buffer.from(card.bytes).toString('base64'),looks:{...start.looks,values}};
  const controls=makerActions(state,config,{change:fn=>snapshot.update(fn),message(){}});
  const before=effectiveBodyValues(state.doc);
  await controls.action('copy-outfits','hair');
  assert.deepEqual(effectiveBodyValues(state.doc),before);
  assert.equal(state.doc.card,nextId);
  assert.deepEqual(state.doc.sv.bodyCovers,draft.sv.bodyCovers);
  const result=(await readCard(saved)).source.card;
  for(let i=0;i<3;i++)assert.equal(readSV(result,i).slots.front.id,43);
  assert.deepEqual(card.groups.get('搭配 1 · 衣物'),result.groups.get('搭配 1 · 衣物'));
  const written=await saveGameCard(state.doc,store,config);
  assert.deepEqual(new Uint8Array(await written.arrayBuffer()),result.bytes);
  snapshot.travel(true);assert.deepEqual(state.doc,draft)
 }
 const changed=structuredClone(sv);changed.slots.innerTop.id=24;
 assert.equal(effectiveBodyValues({...doc,sv:changed})['body-1'],values['body-1']);
 const replacement=codec.parse(writeSV(card,changed));
 assert.equal(replacement.flags.get('0/2').v,false);
 assert.equal(replacement.flags.get('0/3').v,true);
 assert.equal(readSV(replacement).bodyCovers.innerTop,undefined);
 assert.deepEqual(codec.compare(card,replacement).covers,[]);
 assert.equal(card.flags.get('0/2').v,true);

 const state={doc:edited,look:edited.sv,assembly:{rig:{},units:new Map()},isolateBody:false};
 const quick=shapes(state,'body',{groups:{body:'快速操作'}});
 const keys=[...quick.matchAll(/data-edit="value:(body\d+)"/g)].map(m=>m[1]);
 assert.deepEqual(keys,[0,1,14,16,22,26,28,35].map(i=>'body'+i));
 assert.match(quick,/衣物修正互相冲突/);
 assert.match(quick,/切到基础体型/);
 const actions=makerActions(state,null,{change:async fn=>{
  const draft=structuredClone(history.value);await fn(draft);history.replace(draft)
 },message(){}});
 history.patch('values',{body0:.125,body26:.625,body3:.375});
 state.doc=history.value;
 await actions.resetPage({area:'body',shapes:keys,fields:new Set(),name:'快速操作'});
 assert.equal(history.value.values.body0,.5);assert.equal(history.value.values.body26,.5);
 assert.equal(history.value.values.body3,.375);
 history.travel(true);assert.deepEqual(history.value.values,state.doc.values);
 console.log('PASS clothing corrections, conflicts, hidden/replaced garments, project and card round trips, coordinate history and quick reset')
}
test().catch(e=>{console.error(e);process.exitCode=1});
