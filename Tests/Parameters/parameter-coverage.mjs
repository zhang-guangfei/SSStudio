import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {parseProject} from '../../SSS/Core/Shared/document.mjs';
import {createEngine} from '../../SSS/Core/Engine/Character/character.mjs';
import {readCard,saveCard} from '../../SSS/Core/IO/Cards/cards.mjs';

const out=new URL('../../Tests/Reports/sss/0000/',import.meta.url);
const read=name=>readFile(new URL(name,out));
const json=async name=>JSON.parse(await read(name));
const doc=parseProject((await read('assembly.json')).toString());
const {rig}=await json('foundation.json');
const runtime=await json('verification.json');
assert.ok(runtime.verified);
const {face,body}=runtime.offline.scene;
const original=await json('../../../../SSS/abdata/source/manifests/face-0000.json');
const engine=createEngine({loadPreset:()=>({doc,rig})});
const character=await engine.createCharacter('0000');
const before=await character.update(),defs=character.getParameterDefinitions();
assert.deepEqual(defs,await json('automation/parameters.json'));
const values=Object.fromEntries(defs.map(d=>[d.key,d.value>.5?.07:.93]));
const table=[];
for(const {key,id,area,name,value,linked,sourceId,path} of defs){
 character.setParameter(id,values[key]);
 const changed=await character.update();
 assert.equal(character.getState().values[key],values[key]);
 assert.deepEqual(changed.drives.filter(d=>d.key!==key),before.drives.filter(d=>d.key!==key));
 character.resetParameter(key);
 assert.deepEqual(await character.update(),before);
 assert.equal(character.getState().values[key],value);
 const source=original.bindings.filter(r=>r.key===key);
 const rules=doc.bindings.filter(r=>r.key===key);
 if(source.length)assert.deepEqual(source,rules);
 const probe=(area==='face'?face:body).channels.find(row=>row.key===key);
 assert.equal(linked,!!probe?.linked);
 table.push({key,id,name,path,value,area,sourceId,linked,
  mechanism:source.length?'源曲线':area==='body'&&sourceId>=0?'曲线重定向':linked?'静态近似':'未绑定',
  maxMm:probe?.max==null?null:probe.max*1000,
  targets:rules.map(b=>[b.slot,b.target,b.kind,b.axis].join('/'))})
}
character.setParameters(values);await character.update();
const card=await saveCard(character.getState(),new Blob([await read('svs-full.png')]));
const reloaded=await readCard(card);
assert.deepEqual(reloaded.values,{...doc.values,...values});
character.dispose();
assert.equal(table.length,97);
assert.equal(table.filter(r=>r.mechanism==='源曲线').length,51);
assert.equal(table.filter(r=>r.maxMm>0).length,97);
const lines=['# 0000 形态参数核查','',
 '97 项分别改变并复位，检查了其他参数的驱动指令是否不变。另将 97 个字段同时修改后写入 charaAuto PNG 卡并读回。两项均通过。','',
 '最大位移是[网页实测](verification.json)各采样档相对 00 起点的最大顶点距离。空白项未测量。源曲线表示规则与面部来源清单一致，尚未逐项核对 SVS 运行期。另有手臂姿势，不计入 97 项。','',
 '[完整目标、路径和原始精度](parameter-coverage.json) · [接口说明](../../../../Docs/Engine/ENGINE.md)'];
for(const [area,title] of [['body','身体'],['face','脸部']])for(const extra of [false,true]){
 const group=table.filter(r=>r.area===area&&(r.sourceId<0)===extra).sort((a,b)=>Math.abs(a.sourceId)-Math.abs(b.sourceId));
 lines.push('', '## '+title+(extra?'附加':'常规')+'字段 · '+group.filter(r=>r.linked).length+' / '+group.length+' 已绑定','',
  '| 存档键 | 名称 | 接口名 | 初值 | 驱动 | 最大位移 mm |','| --- | --- | --- | ---: | --- | ---: |');
 for(const r of group)lines.push('| '+[r.key,r.name,r.id,r.value.toFixed(5),r.mechanism,r.maxMm?.toFixed(4)??''].join(' | ')+' |')
}
await writeFile(new URL('parameter-coverage.json',out),JSON.stringify(table,null,2)+'\n');
await writeFile(new URL('parameter-coverage.md',out),lines.join('\n')+'\n');
console.log('PASS 97 individual data resets, 97 changed PNG values, 51 source bindings, 97 vertex responses');
