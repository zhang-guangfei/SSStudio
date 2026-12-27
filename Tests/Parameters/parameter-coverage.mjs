import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {runtimeRig} from './runtime-rig.mjs';
import {measureShape} from '../../SSS/Core/Automation/Validation/validation.mjs';
import {createEngine} from '../../SSS/Core/Engine/Character/character.mjs';
import {readCard,saveCard} from '../../SSS/Core/IO/Cards/cards.mjs';

const out=new URL('../../Tests/Reports/sss/0000/',import.meta.url);
const read=name=>readFile(new URL(name,out));
const json=async name=>JSON.parse(await read(name));
const {doc,assembly,lib,sha256}=await runtimeRig();
const {rig}=assembly;
const {face,body}=await measureShape(assembly,assembly.doc).finally(()=>assembly.dispose());
assert.equal(body.responding,43);
assert.equal(face.responding,53);
assert.equal(body.resetError,0);
assert.equal(face.resetError,0);
const original=await json('../../../../SSS/abdata/source/manifests/face-0000.json');
const engine=createEngine({loadPreset:()=>({doc,rig})});
const character=await engine.createCharacter('0000');
const before=await character.update(),defs=character.getParameterDefinitions();
assert.ok(before.materialSize&&before.bodySprings);
if(process.argv.includes('--automation'))assert.deepEqual(defs,await json('automation/parameters.json'));
const values=Object.fromEntries(defs.map(d=>[d.key,d.value>.5?.07:.93]));
const table=[];
for(const {key,id,area,name,value,linked,sourceId,path} of defs){
 character.setParameter(id,values[key]);
 const changed=await character.update();
 assert.equal(character.getState().values[key],values[key]);
 // The source sharpness track is scaled by body size. Check this one
 // intentional dependency, then require exact isolation for every other key.
 const unrelated=d=>d.key!==key&&!(key==='body3'&&d.key==='body8');
 assert.deepEqual(changed.drives.filter(unrelated),before.drives.filter(unrelated));
 if(key==='body3')assert.notDeepEqual(changed.drives.filter(d=>d.key==='body8'),before.drives.filter(d=>d.key==='body8'));
 character.resetParameter(key);
 assert.deepEqual(await character.update(),before);
 assert.equal(character.getState().values[key],value);
 const source=original.bindings.filter(r=>r.key===key);
 const rules=doc.bindings.filter(r=>r.key===key);
 if(source.length)assert.deepEqual(source,rules);
 const probe=(area==='face'?face:body).channels.find(row=>row.key===key);
 assert.equal(linked,!!probe?.linked);
 assert.ok(linked&&probe.probes.length>=5);
 const physical=area==='body'&&sourceId<0&&sourceId>=-3;
 const targets=before.drives.filter(d=>d.key===key).map(b=>[b.slot,b.target,b.kind,b.axis].join('/'));
 if(physical)for(const n of (sourceId===-3?[1,2]:[-sourceId]))
  for(const side of ['L','R'])targets.push('base/cf_j_bust0'+n+'_'+side+'/spring');
 if(probe.material)targets.push(probe.material);
 assert.ok(targets.length,key);
 table.push({key,id,name,path,value,area,sourceId,linked,targets,
  mechanism:probe.material?'SVS 材质':physical?'弹簧平衡':source.length?'源曲线':area==='body'?'曲线重定向':'静态近似',
  maxMm:probe.max*1000})
}
character.setParameters(values);await character.update();
// The in-memory PNG round trip only needs a valid image without card data.
const image=[...lib.assets.keys()].find(id=>id.endsWith('.png'));
const card=await saveCard(character.getState(),lib.file(image));
const reloaded=await readCard(card);
assert.deepEqual(reloaded.values,{...doc.values,...values});
character.dispose();
assert.equal(table.length,97);
assert.equal(table.filter(r=>r.mechanism==='源曲线').length,51);
assert.deepEqual(table.filter(r=>r.maxMm===0).map(r=>r.key),['body-4']);
assert.equal(table.filter(r=>r.maxMm>0).length,96);
assert.equal(table.find(r=>r.key==='body-4').targets[0],'bf._Nip_size');
const lines=['# 0000 形态参数核查','',
 '使用登记运行包 '+sha256+'。97 项逐项编辑和复位，检查胸部大小对尖度的联动及其他驱动的隔离。另将 97 项同时修改后写入工程 PNG 卡再读回。均通过。','',
 '使用与场景检查相同的采样方法，记录相对 00 号起点的最大顶点距离。96 项有几何位移，SVS 下 body-4 只改变材质，见[材质测试](../../../Shaders/body-size.cjs)。源曲线表示与面部来源清单一致。未对照原版实机，手臂姿势另计。','',
 '[完整目标、路径和原始精度](parameter-coverage.json) · [接口说明](../../../../Docs/Engine/ENGINE.md)'];
for(const [area,title] of [['body','身体'],['face','脸部']])for(const extra of [false,true]){
 const group=table.filter(r=>r.area===area&&(r.sourceId<0)===extra).sort((a,b)=>Math.abs(a.sourceId)-Math.abs(b.sourceId));
 lines.push('', '## '+title+(extra?'附加':'常规')+'字段 · '+group.filter(r=>r.linked).length+' / '+group.length+' 已绑定','',
  '| 存档键 | 名称 | 接口名 | 初值 | 驱动 | 最大位移 mm |','| --- | --- | --- | ---: | --- | ---: |');
 for(const r of group)lines.push('| '+[r.key,r.name,r.id,r.value.toFixed(5),r.mechanism,r.maxMm?.toFixed(4)??''].join(' | ')+' |')
}
await mkdir(out,{recursive:true});
await writeFile(new URL('parameter-coverage.json',out),JSON.stringify(table,null,2)+'\n');
await writeFile(new URL('parameter-coverage.md',out),lines.join('\n')+'\n');
console.log('PASS 97 individual resets, 97 changed PNG values, 51 source bindings, 96 vertex responses and 1 SVS material control');
