// A saved type 03 was type 01 plus a preset applied at evaluation time.
// Recreate the old on-disk format without going through the current writer.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadDependency} from '../../SSS/Tools/Dependencies.mjs';
import runtime from '../../SSS/DefaultData/Character/0000/runtime.json' with {type:'json'};
import {checked,parseProject,serializeProject,snapshotHistory} from '../../SSS/Core/Shared/document.mjs';
import {readCard,saveCard} from '../../SSS/Core/IO/Cards/cards.mjs';
import codec from '../../SSS/Core/IO/Cards/Codec/codec.js';

const {unzipSync}=await loadDependency('three/addons/libs/fflate.module.js');
const bundle=readFileSync(new URL('../../SSS/abdata/bundles/'+runtime.sha256+'.sss.zip',import.meta.url));
const raw=unzipSync(bundle,{filter:entry=>entry.name==='assembly.json'})['assembly.json'];
const {resources,...base}=JSON.parse(new TextDecoder().decode(raw));
assert.equal(base.library.id,'samples-0000');
assert.equal(base.sv.face.headId,0);
assert.equal(base.parts.find(p=>p.slot==='head').prefab,'samples.head');

// Fixed input/output pairs from the retired evaluator. Other values, including
// body parameters, and all part references must survive the migration intact.
const input={face2:.125,face30:.25,face37:.375,face8:.5,face11:.625,face13:.75,face16:.875,face39:.4};
const output={face2:.06728847435043304,face30:.22077922077922077,face37:.36402950903078096,
 face8:.20634920634920637,face11:.375,face13:.7907949790794979,face16:.9103139013452914,face39:.5945945945945946};
const legacy={...base,headVariant:'short',values:{...base.values,...input}};
const original=structuredClone(legacy);
const project=doc=>JSON.stringify({...doc,resources});
const text=project(legacy);
const expected=parseProject(project(base));
Object.assign(expected.values,output);
assert.deepEqual(checked(legacy),expected);
assert.deepEqual(snapshotHistory(legacy).value,expected);
assert.deepEqual(parseProject(text),expected);
assert.deepEqual(await readCard(new Blob([text])),expected);

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const meta=Buffer.from(text),chunk=Buffer.alloc(meta.length+12);
chunk.writeUInt32BE(meta.length);chunk.write('caPR',4);meta.copy(chunk,8);
chunk.writeUInt32BE(codec.checksum(chunk,4,meta.length+8),meta.length+8);
const oldPNG=new Blob([png.subarray(0,-12),chunk,png.subarray(-12)],{type:'image/png'});
const migrated=await readCard(oldPNG);
assert.deepEqual(migrated,expected);
assert.equal(Object.hasOwn(migrated,'headVariant'),false);
assert.deepEqual(checked(migrated),expected);
for(const doc of [legacy,migrated]){
 const saved=serializeProject(doc);
 assert.equal(Object.hasOwn(JSON.parse(saved),'headVariant'),false);
 assert.deepEqual(parseProject(saved),expected);
 assert.deepEqual(await readCard(await saveCard(doc,new Blob([png]))),expected)
}
assert.deepEqual(legacy,original);

// The legacy evaluator used 0.5 for missing fields and left both endpoints
// and out-of-range source floats untouched.
const sparse=checked({...legacy,values:{body0:.375}});
assert.deepEqual(sparse.values,{body0:.375,face2:.3355481727574751,face30:.45945945945945943,
 face37:.48822927328556803,face8:.20634920634920637,face11:.2647058823529412,
 face13:.5575221238938054,face16:.5918367346938775,face39:.6875});
for(const edge of [0,1,-.125,1.25]){
 const values=Object.fromEntries(Object.keys(input).map(key=>[key,edge]));
 const doc=checked({...legacy,values:{...values}});
 assert.deepEqual(doc.values,values);
 assert.equal(Object.hasOwn(doc,'headVariant'),false)
}
for(const patch of [{headVariant:'other'},{headVariant:null},{library:undefined},
 {library:{...legacy.library,id:'other'}},{sv:undefined},
 {sv:{...legacy.sv,face:{...legacy.sv.face,headId:1}}}]){
 const invalid={...legacy,...patch};
 assert.throws(()=>checked(invalid));
 assert.throws(()=>parseProject(project(invalid)))
}
assert.deepEqual(legacy,original);
console.log('PASS legacy short-head project and charaAuto PNG migration, eight values, bounds and invalid presets');
