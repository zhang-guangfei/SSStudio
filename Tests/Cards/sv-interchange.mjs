// Exercise the actual reader, writers, content-addressed library and archive
// with isolated, disposable stores. Only read DefaultData, never UserData.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCard,saveCard,saveGameCard,defaultSV,switchCoordinate,copyCoordinates,params} from '../../SSS/Core/IO/Cards/cards.mjs';
import {changePart,empty,serializeProject} from '../../SSS/Core/Shared/document.mjs';
import {Library} from '../../SSS/Core/Storage/library.mjs';
import {pack,unpack} from '../../SSS/Core/IO/Packages/portable.mjs';
import codec,{readBlock} from '../../SSS/Core/IO/Cards/Codec/codec.js';
import plainTemplate from '../../SSS/Tools/Builtin/sv-card.cjs';
import jobTemplate from '../../SSS/Tools/Builtin/coordinates.cjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
assert.ok(process.argv[2],'请提供附带 SamabakeScramble 目录，仅读取 DefaultData/0..3/chara/female');
const game=path.resolve(process.argv[2]);
const start={svCard:jobTemplate()};
const initial=Buffer.from(plainTemplate(),'base64'),built=Buffer.from(start.svCard,'base64');
const template=codec.parse(initial),job=codec.parse(built);
const png=bytes=>new File([bytes],'interchange.png',{type:'image/png'});
const buf=async blob=>Buffer.from(await blob.arrayBuffer());
const same=(a,b,context)=>assert.ok(Buffer.from(a).equals(Buffer.from(b)),context);
const fixture=png(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
const model=new File(['v 0 0 0\nv 0 1 0\nv 1 0 0\nf 1 2 3\n'],'fixture.obj');
globalThis.location={protocol:'file:'};
function library(){
 const lib=new Library(),assets=new Map();
 lib.storage={put:async(record,file)=>{assets.set(record.id,file);return record},object:async id=>assets.get(id)};
 return lib
}
const fields=(card,block)=>readBlock(card,block).v;
function preserve(a,b,block,exceptions=[]){
 const left=fields(a,block),right=fields(b,block);
 assert.deepEqual([...right.keys()],[...left.keys()],block+' field set');
 for(const [key,node] of left)if(!exceptions.includes(key))
  same(node.raw,right.get(key).raw,block+'.'+key)
}
function unchangedMetadata(source,target,renamed=false,preview=false){
 preserve(source,target,'Parameter',renamed?['firstname','lastname']:[]);
 preserve(source,target,'GameParameter_SV',preview?['imageData']:[]);
 for(const key of ['Graphic','About','GameInfo_SV','卡片前缀'])same(source.groups.get(key),target.groups.get(key),key);
 assert.equal(source.code,target.code);
 assert.equal(source.faceCount,target.faceCount);
 if(source.trailing)same(source.trailing.raw,target.trailing.raw,'unknown face slot')
}
function nativeState(card,asset,modelId){
 const doc=changePart(empty(),'base',modelId);
 Object.assign(doc,{name:card.name,card:asset,values:structuredClone(card.values),sv:structuredClone(card.sv)});
 return doc
}
// Read the verified built-in template only. Never log names, files, About
// identifiers, status flags, images, or any values from the imported records.
function defaults(){
 const p=fields(job,'Parameter'),g=fields(job,'GameParameter_SV');
 const numbers=(entries,keys)=>Object.fromEntries(keys.map(key=>{
  const value=entries.get(key).v;
  assert.ok(Number.isFinite(value));return [key,value]
 }));
 const array=node=>node.v.map(x=>{assert.equal(x.tag,'int');return x.v});
 return {
  '角色':{block:'Parameter',...numbers(p,['sex','personality','bloodType','birthMonth','birthDay','voiceRate'])},
  '职务':{block:'GameParameter_SV',...numbers(g,['job'])},
  '特性':{block:'GameParameter_SV',...numbers(g,['sexualTarget','lvChastity','lvSociability','lvTalk',
   'lvStudy','lvLiving','lvPhysical','lvDefeat']),belongings:array(g.get('belongings')),
   'individuality.answer':array(g.get('individuality').v.get('answer'))},
  'H 特性':{block:'GameParameter_SV','preferenceH.answer':array(g.get('preferenceH').v.get('answer'))}
 }
}
const parameters=defaults();
assert.equal(parameters['职务'].job,0);
assert.deepEqual(parameters['特性']['individuality.answer'],[-1,-1]);
assert.deepEqual(parameters['H 特性']['preferenceH.answer'],[-1,-1]);
const changed=codec.compare(template,job).changed;
assert.deepEqual(changed,[]);
same(initial,built,'The complete 00 preset must remain unchanged');
unchangedMetadata(template,job);
assert.equal(job.status.coordinateType,1);
const outfits=[0,1,2].map(i=>{
 const {slots}=defaultSV(start,i);
 return Object.fromEntries(['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'].map(k=>[k,slots[k].id]))
});
assert.deepEqual(outfits.map(o=>Object.values(o)),[[3,12,7,4,0,0,4,5],[6,17,7,4,0,0,5,7],[0,0,3,2,0,0,0,26]]);
const fresh={...empty(),name:'女性基础预设 00',sv:defaultSV(start)};
same(await buf(await saveGameCard(fresh,null,start)),built,'default template');
const firstGame=await saveGameCard({...fresh,values:{face7:.25,body14:.75}},null,start,fixture);
const first=await readCard(firstGame);
unchangedMetadata(template,first.source.card,false,true);
assert.equal(first.values.face7,.25);assert.equal(first.values.body14,.75);
assert.equal(first.sv.slots.top.id,6);
const counts={cards:0,exactNoChange:0,nativeReload:0,missingSourceRejected:0,editedSVChara:0,verifiedNames:0,
 preservedProfile:0,preservedGameFields:0,preservedOtherBlocks:0,isolatedSVCharaReload:0,
 transferToEmptyLibrary:0,switchedAndCopied:0,shapeValuesReadBack:0,codes:{},faceLengths:{}};
const groupCounts=[0,0,0,0];
const track=(obj,key)=>obj[key]=(obj[key]??0)+1;
async function verify(raw){
 const original=png(raw),sourceLibrary=library(),targetLibrary=library();
 const {record,data}=await sourceLibrary.add(original,'card');
 const {record:mesh}=await sourceLibrary.add(model,'model');
 const source=data.source.card;
 track(counts.codes,source.code);track(counts.faceLengths,source.faceCount);
 const doc=nativeState(data,record.id,mesh.id);
 same(raw,await buf(await saveGameCard(doc,sourceLibrary,start)),'untouched SVChara');
 counts.exactNoChange++;
 doc.name='交换 验证';
 for(const [i,p] of params.entries())doc.values[p.key]=Math.fround((i+1)/102);
 Object.assign(doc.sv.slots.item0,{type:123,id:1,parentKeyType:13,positionX:-1.75,rotationY:340,scaleZ:.875});
 Object.assign(doc.sv.face,{eyebrowColor:'#2f4173',rightEye01Color:'#9777ae'});
 const localPNG=await saveCard(doc,fixture);
 const native=await readCard(localPNG);
 assert.equal(serializeProject(native)===serializeProject(doc),true,'native assembly fields');
 sourceLibrary.check(native);
 counts.nativeReload++;
 // Give the destination all required model data but deliberately no source
 // card. A missing imported card must never fall back to the job template.
 await targetLibrary.add(model,'model');
 assert.throws(()=>targetLibrary.check(native),/缺少 1 份原件/);
 await assert.rejects(saveGameCard(native,targetLibrary,start),/找不到所需资产/);
 counts.missingSourceRejected++;
 const gamePNG=await saveGameCard(native,sourceLibrary,start,fixture);
 const isolated=library();
 const {record:gameRecord,data:gameData}=await isolated.add(png(await buf(gamePNG)),'card');
 const reloaded=gameData.source.card;
 unchangedMetadata(source,reloaded,true,true);
 preserve(source,reloaded,'Status');
 for(const key of ['外层 PNG','内层 PNG'])same(reloaded.groups.get(key),await buf(fixture),key);
 for(const [key,rawGroup] of source.groups){
  if(key.startsWith('搭配 ')&&!key.startsWith('搭配 '+(doc.sv.coordinate+1)+' · '))same(reloaded.groups.get(key),rawGroup,key)
 }
 assert.equal(gameData.name===doc.name,true,'name round-trip');
 assert.equal(JSON.stringify(gameData.sv)===JSON.stringify(doc.sv),true,'active SV appearance');
 counts.verifiedNames++;
 for(const {key} of params){
  assert.equal(gameData.values[key],doc.values[key],key);
  counts.shapeValuesReadBack++
 }
 counts.editedSVChara++;counts.preservedProfile++;counts.preservedGameFields++;counts.preservedOtherBlocks++;
 const again=nativeState(gameData,gameRecord.id,mesh.id);
 // SV export uses no 3D assets. The isolated store contains just one PNG.
 same(await buf(await saveGameCard(again,isolated,null)),await buf(gamePNG),'isolated game reload');
 counts.isolatedSVCharaReload++;
 const transfer=await pack(sourceLibrary,native,localPNG);
 const emptyTarget=library(),transferred=await unpack(transfer,emptyTarget);
 emptyTarget.check(transferred);
 assert.equal(serializeProject(transferred)===serializeProject(doc),true,'portable project fields');
 same(await buf(await emptyTarget.file(record.id,'card')),raw,'preserved source reference');
 same(await buf(await saveGameCard(transferred,emptyTarget,null,fixture)),await buf(gamePNG),'fresh-library game re-export');
 counts.transferToEmptyLibrary++;
 const switched=await switchCoordinate(transferred,emptyTarget,start,(transferred.sv.coordinate+1)%3);
 const selected=await emptyTarget.add(switched.file,'card');
 const copied=await copyCoordinates({...transferred,card:selected.record.id,sv:switched.sv},emptyTarget,start,'hair');
 const after=(await readCard(copied.file)).source.card;
 unchangedMetadata(source,after,true,false);
 preserve(source,after,'Status',['coordinateType']);
 counts.switchedAndCopied++;
 same(raw,source.bytes,'source mutation');
 counts.cards++
}
for(let index=0;index<4;index++){
 const folder=path.join(game,'DefaultData',String(index),'chara','female');
 for(const item of fs.readdirSync(folder,{withFileTypes:true})){
  if(!item.isFile()||!item.name.endsWith('.png'))continue;
  await verify(fs.readFileSync(path.join(folder,item.name)));
  groupCounts[index]++
 }
}
assert.deepEqual(groupCounts,[10,10,10,10]);
assert.equal(counts.shapeValuesReadBack,counts.cards*97);
const report={
 format:'charaAuto.SVInterchange',version:1,
 scope:'仅核对内置 00 模板与附件 DefaultData/0..3/chara/female。未读取 UserData。只记录内置模板公开字段默认值和测试汇总。',
 defaults:{source:'00 号预设原卡',policy:'新建角色继承原始 00 模板。导入角色使用自身底卡，缺失时报错，禁止用模板覆盖。姓名、来源标识、个人状态及图像不写入本报告。',
  fields:parameters,activeCoordinate:job.status.coordinateType,coordinateNames:['常服','职业装','泳装'],clothing:outfits,modifiedSections:changed,
  builtInExportExact:true,originalParametersPreserved:true},
 coverage:{sampleGroups:groupCounts,...counts,
  protectedFields:{Parameter:{total:fields(job,'Parameter').size,allowedChanges:['lastname','firstname']},
   GameParameter_SV:{total:fields(job,'GameParameter_SV').size,allowedChanges:['imageData']},
   byteExactBlocks:['Graphic','About','GameInfo_SV','卡片前缀']}},
 portability:{
  nativePNG:'caPR 内含装配单和依赖标识。同一资产库可恢复，缺少原模型、生成贴图或底卡时无法单独迁移。',
  gamePNG:'SVChara 数据在 PNG IEND 后。已在只持有卡片的空库中回读并按原格式再导出。模型、外部贴图、SSS 专有联动和本地历史仍由编辑器管理。',
  transferZIP:'移交包含当前装配及其引用的原件。已用新内存库重建，再次导出的游戏卡与转移前逐字节相同。'
 },
 limits:'本测试用三角形 OBJ 作为独立资源校验样本，并用内存预览图验证双图改写。没有运行游戏，未验证实际载入、画面、插件扩展、未知版本或男性卡。'
};
const output=path.join(root,'Tests/Reports/sss/0000/sv-interchange.json');
fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log('PASS SVS metadata, native card, independent game card and fresh archive round-trips',counts);
