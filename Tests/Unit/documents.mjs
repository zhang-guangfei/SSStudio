import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import assert from 'node:assert/strict';
import {checked,strictJSON,changePart,piece,parseProject,serializeProject,parseProfile,empty,snapshotHistory,lerpRule,references} from '../../SSS/Core/Shared/document.mjs';
import codec from '../../SSS/Core/IO/Cards/Codec/codec.js';
import {saveCard,readCard,params,defaults} from '../../SSS/Core/IO/Cards/cards.mjs';
import {sha} from '../../SSS/Core/Storage/library.mjs';
import {pack,unpack} from '../../SSS/Core/IO/Packages/portable.mjs';
const {zipSync,unzipSync}=await loadDependency('three/addons/libs/fflate.module.js');
import {readFileSync} from 'node:fs';

const base=new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')],{type:'image/png'});
const file=new File(['v 0 0 0\nv 0 1 0\nv 1 1 0\nf 1 2 3\n'],'triangle.obj');
const obj=await sha(file)+'.obj',tex=await sha(base)+'.png';
const legacyStudios={sakura:'almond',celadon:'sage',apricot:'caramel',bluegray:'haze',mist:'haze',
 paper:'apple',slate:'night',mint:'sage',rose:'almond',lemon:'caramel'};
for(const [old,expected] of Object.entries(legacyStudios)){
 const project=empty();project.light.background=old;
 const legacy=JSON.stringify({...project,resources:[]});
 assert.equal(parseProject(legacy).light.background,expected);
 assert.equal(parseProfile(JSON.stringify({format:'charaAuto.Profile',version:1,light:project.light})).light.background,expected);
 assert.equal(JSON.parse(serializeProject(project)).light.background,expected);
 assert.equal(project.light.background,old);
 const h=snapshotHistory(empty());h.patch('light',{background:old});
 assert.equal(h.value.light.background,expected)
}
console.log('PASS legacy studio and solid colour migration in projects, profiles and history');
const doc=empty();doc.name='装配 "A" { } 中文';
assert.deepEqual(doc.parts,[]);assert.equal(params.length,97);
doc.values=defaults();changePart(doc,'base',obj);changePart(doc,'top',obj);
doc.parts[0].materials[0]={map:tex,roughness:.32,alphaMap:null};
assert.deepEqual(references(doc),[obj,tex].sort());
const binding={slot:'base',key:'face0',target:0,kind:'morph',low:-1,center:.2,high:2};
doc.bindings=[binding];
assert.deepEqual([-.1,0,.25,.5,1,3].map(x=>lerpRule(binding,x)),[-1,-1,-.4,.2,2,2]);
const text=serializeProject(doc);
assert.deepEqual(parseProject(text),doc);
assert.throws(()=>parseProject(text.replace(obj,'b'.repeat(64)+'.glb')));
assert.throws(()=>parseProject(text.replace('"format":','"format":0,"format":')));
for(const s of ['{"k":0,"k":2}','{"\\u006b":0,"k":1}','{"constructor":0}','{"__proto__":42}','1e?','{']){
 assert.throws(()=>strictJSON(s))
}
for(const change of [d=>d.name='',d=>d.name='\0',d=>d.parts.push(piece('base',obj)),
 d=>d.parts[0].asset='../x.glb',d=>d.parts[0].mode='socket',d=>d.parts[1].position[1]=NaN,
 d=>d.parts[0].materials[0].map='bad',d=>d.parts[1].morphs[0]=Infinity,d=>d.light.key=-1,
 d=>d.light.tone='unknown',d=>d.bindings[0].key='abc',d=>d.extra=true,d=>d.card='x.png']){
 const d=structuredClone(doc);change(d);assert.throws(()=>checked(d))
}
assert.throws(()=>parseProfile('{"format":"charaAuto.Profile","version":1,"code":"ignore"}'));
assert.equal(parseProfile(JSON.stringify({format:'charaAuto.Profile',version:1,bindings:[binding]})).bindings.length,1);
const history=snapshotHistory(empty());history.update(d=>changePart(d,'base',obj));history.mark();
for(let i=1;i<=60;i++)history.update(d=>d.parts[0].scale=1+i/100,true);
history.finish();assert.ok(history.dirty);assert.ok(history.travel(true));assert.equal(history.value.parts[0].scale,1);
assert.ok(!history.dirty);history.travel(false);assert.equal(history.value.parts[0].scale,1.6);
history.travel(true);history.update(d=>d.name='版本');assert.ok(!history.redo);
// Real-time edits must never copy the curve table or contaminate older poses.
const sliders=snapshotHistory(doc),saved=sliders.value;
for(let i=0;i<=50;i++)sliders.patch('values',{body0:i/100},true);
sliders.finish();
assert.ok(!sliders.undo&&!sliders.dirty);
assert.equal(sliders.value.bindings,saved.bindings);
assert.equal(sliders.value.parts,saved.parts);
sliders.patch('values',{body0:.3},true);sliders.patch('values',{body0:.7},true);
sliders.finish();assert.equal(saved.values.body0,.5);
assert.ok(sliders.dirty&&sliders.travel(true)&&!sliders.dirty&&!sliders.undo);
assert.ok(sliders.travel(false));assert.equal(sliders.value.values.body0,.7);
sliders.mark();sliders.patch('light',{background:'custom',backgroundColor:'#123456'});
assert.equal(sliders.value.light.background,'custom');
assert.ok(sliders.travel(true)&&!sliders.dirty);
for(const [k,v] of [['light',{fake:true}],['light',{exposure:Infinity}],['values',{body0:NaN}],
 ['values',{bad:0}],['bindings',{}]])assert.throws(()=>sliders.patch(k,v));
assert.ok(!sliders.dirty&&sliders.redo);
sliders.update(d=>d.bindings[0].low=-2);assert.equal(saved.bindings[0].low,-1);
assert.ok(sliders.travel(true)&&!sliders.dirty);
assert.equal(serializeProject(sliders.value),serializeProject({...doc,values:{...doc.values,body0:.7}}));
// Removing a head also removes the active expression. A partial merge would
// retain a dangling selection after the scene had already accepted the draft.
const smiling=changePart(structuredClone(doc),'head',obj);
smiling.expressions=[{id:'smile',name:'微笑',targets:[{slot:'head',target:0,value:1}]}];
smiling.expression={id:'smile',weight:.34};
const edits=snapshotHistory(checked(smiling));
const removed=changePart(structuredClone(edits.value),'head',null);
assert.ok(edits.replace(removed));assert.ok(edits.dirty);
assert.equal(Object.hasOwn(edits.value,'expression'),false);
assert.deepEqual(edits.value.expressions,[]);assert.equal(edits.replace(removed),false);
removed.parts.length=0;
assert.equal(edits.value.parts.length,2);
assert.ok(edits.travel(true));assert.deepEqual(edits.value,smiling);assert.ok(!edits.dirty);
assert.throws(()=>edits.replace({...smiling,expressions:[]}));
assert.deepEqual(edits.value,smiling);assert.ok(edits.travel(false));
assert.deepEqual(edits.value,changePart(structuredClone(smiling),'head',null));
const card=await saveCard(doc,base);assert.deepEqual(await readCard(card),doc);
await assert.rejects(readCard(base));await assert.rejects(saveCard(doc,card));
const bytes=Buffer.from(await card.arrayBuffer());
const at=bytes.indexOf('caPR');assert.ok(at>0);bytes[at+11]^=0x10;await assert.rejects(readCard(new Blob([bytes])));
const files=new Map([[obj,file],[tex,new File([base],'t.png')]]),out=[];
const lib={assets:new Map([...files].map(([id,f])=>[id,{id,name:f.name,kind:id===obj?'model':'texture',bytes:f.size}])),
 check(){},file:id=>files.get(id),add:async(f,k)=>out.push([f.name,k])};
const packed=await pack(lib,doc,card);assert.deepEqual(await unpack(packed,lib),doc);
assert.equal(out.length,2);
// Construct an old PNG and transfer pack independently of today's serializer.
assert.equal(doc.light.style,'svs');
for(const style of ['cel','pbr','studio','mtoon']){
 const next=style==='mtoon'?'mtoon':'svs';
 const data=JSON.parse(text);data.light.style=style;
 assert.equal(parseProject(JSON.stringify(data)).light.style,next);
 assert.equal(parseProfile(JSON.stringify({format:'charaAuto.Profile',version:1,light:{style}})).light.style,next);
 assert.equal((await readCard(await saveCard({...doc,light:data.light},base))).light.style,next);
 assert.equal(data.light.style,style)
}
const legacyText=text.replace('"style":"svs"','"style":"studio"');
const old=JSON.parse(legacyText),expected=structuredClone(doc);
expected.light.style='svs';
assert.deepEqual(parseProject(legacyText),expected);
assert.deepEqual(JSON.parse(serializeProject({...doc,light:old.light})).light,expected.light);
assert.equal(old.light.style,'studio');
const legacyProfile=parseProfile(JSON.stringify({format:'charaAuto.Profile',version:1,light:{style:'studio',key:.75}}));
assert.deepEqual(legacyProfile.light,{style:'svs',key:.75});
assert.throws(()=>parseProject(text.replace('"style":"svs"','"style":"unsupported"')));
const meta=Buffer.from(legacyText),chunk=Buffer.alloc(meta.length+12);
chunk.writeUInt32BE(meta.length);chunk.write('caPR',4);meta.copy(chunk,8);
chunk.writeUInt32BE(codec.checksum(chunk,4,meta.length+8),meta.length+8);
const png=Buffer.from(await base.arrayBuffer());
const legacyCard=Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)]);
const migrated=await readCard(new Blob([legacyCard]));
assert.deepEqual(migrated,expected);
assert.deepEqual(await readCard(await saveCard(migrated,base)),expected);
const raw=unzipSync(new Uint8Array(await packed.arrayBuffer()));
const transfer=zipSync({...raw,'assembly.json':meta,'card.png':legacyCard},{level:0});
assert.deepEqual(await unpack(new Blob([transfer]),{...lib,add:async()=>{}}),expected);
console.log('PASS legacy material in project, profile, PNG and transfer pack');
raw['sources/'+obj][2]^=1;await assert.rejects(unpack(new Blob([zipSync(raw,{level:0})]),lib));
assert.equal(out.length,2);
const requirements=JSON.parse(readFileSync(new URL('../../SSS/Tools/Library/requirements-0000.json',import.meta.url)));
assert.equal(requirements.target,doc.target);assert.ok(!requirements.sourceFiles.length);assert.ok(requirements.groups.every(g=>!g.assets.length));
console.log('PASS document, 97 fields, rule interpolation, undo, PNG, dependency integrity, transfer, empty requirements');
const {compatibleFixture}=await import('../Fixtures/compat.cjs');
const {saveOriginal}=await import('../../SSS/Core/IO/Cards/cards.mjs');
for(const count of [51,52]){
 const src=compatibleFixture(count),c=await readCard(new File([src],'fields.png'));
 assert.equal(c.format,'SVChara');assert.equal(c.name,'QA Case');
 assert.equal(Object.keys(c.values).length,97);
 assert.ok(Buffer.from(await (await saveOriginal(c.source,c.values,c.name)).arrayBuffer()).equals(src));
 const edited=await saveOriginal(c.source,{...c.values,face0:.125,body0:.625},'测试 数据',{eye:'#99ff22'},2);
 const back=await readCard(edited);assert.equal(back.values.face0,.125);assert.equal(back.values.body0,.625);
 assert.equal(back.source.card.status.coordinateType,2);assert.equal(back.name,'测试 数据');
 assert.equal(back.look.eye,'#99ff22');assert.equal(back.source.card.faceCount,count);
 assert.equal(back.source.card.trailing?.v,c.source.card.trailing?.v);
 assert.deepEqual(back.source.card.groups.get('内层 PNG'),c.source.card.groups.get('内层 PNG'));
 assert.equal(c.source.card.status.coordinateType,0);assert.equal(c.values.face0,.5);
}
console.log('PASS in-memory synthetic compatibility field checks, 51 and 52 face array lengths');
