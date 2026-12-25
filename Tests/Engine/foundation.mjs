// All inputs are synthetic in-memory gauge solids. No profiles or user assets are opened.
import assert from 'node:assert/strict';
import {fixture,png} from '../Fixtures/fixtures.cjs';
import {newFoundation,resetFoundation,foundationStatus} from '../../SSS/Core/Engine/Assembly/foundation.mjs';
import {parseProfile,snapshotHistory} from '../../SSS/Core/Shared/document.mjs';
import {defaults,readCard,saveCard} from '../../SSS/Core/IO/Cards/cards.mjs';
import {Assembly} from '../../SSS/Core/Engine/Assembly/assembly.mjs';

const body='a'.repeat(64)+'.gltf',head='b'.repeat(64)+'.gltf';
const assembly=new Assembly({
 check(){},
 async file(id){
  const data=JSON.parse(fixture({binary:false,offset:id===body?0:1}));
  // Node has no image decoder. Preserve the rig and morph channel only.
  delete data.images;delete data.textures;delete data.materials[0].pbrMetallicRoughness.baseColorTexture;
  return new File([JSON.stringify(data)],id)
 }
});
const plain=newFoundation(body,head);
assert.equal(Object.keys(plain.values).length,97);
assert.deepEqual(plain.values,defaults());
assert.deepEqual(plain.bindings,[]);
assert.deepEqual(plain.parts.map(p=>[p.slot,p.mode,p.sculpt]),[['base','world',null],['head','world',null]]);
assert.deepEqual(foundationStatus(plain,assembly),{body:false,head:false,values:97,linked:0,ready:false});
await assembly.sync(plain);
assert.deepEqual(foundationStatus(plain,assembly),{body:true,head:true,values:97,linked:0,ready:true});
assert.throws(()=>newFoundation(body,body));
assert.throws(()=>newFoundation(body,'missing'));
assert.throws(()=>newFoundation(body,head,null,'socket'));
const config=parseProfile(JSON.stringify({
 format:'charaAuto.Profile',version:1,
 values:{body0:1,face0:0,'body.extra':.2},labels:{face0:'宽度'},light:{exposure:1.5},
 bindings:[
  {slot:'head',key:'face0',kind:'morph',target:0,curve:[[0,.1],[1,.8]]},
  {slot:'base',key:'face0',kind:'morph',target:0,low:0,center:0,high:.5},
  {slot:'base',key:'body0',kind:'position',target:'Pivot',axis:'x',low:-1,center:0,high:1}
 ],
 expressions:[{id:'sample',name:'测试',targets:[{slot:'head',target:0,value:.5}]}],
 expression:{id:'sample',weight:.5}
}));
const doc=newFoundation(body,head,config,'skin');
assert.equal(doc.light.exposure,1.5);
assert.notEqual(doc.expressions,config.expressions);
assert.equal(doc.values['body.extra'],.2);
assert.equal(doc.values.body0,1);
assert.equal(doc.values.face0,0);
assert.equal(doc.values.face1,.5);
assert.deepEqual(await readCard(await saveCard(doc,new Blob([png]))),doc);
await assembly.sync(doc);
const unit=assembly.units.get('head');
assert.equal(unit.linked.length,1);
assert.equal(assembly.units.get('base').names.get('Pivot').position.x,1);
assert.ok(Math.abs(unit.source.morphs[0].value-.3)<1e-7);
assert.deepEqual(foundationStatus(doc,assembly),{body:true,head:true,values:97,linked:2,ready:true});
const changed=structuredClone(doc);
changed.values['body.extra']=.75;changed.values.body0=.75;changed.values.face0=.8;
const history=snapshotHistory(changed);
history.update(d=>resetFoundation(d,config));
assert.deepEqual(history.value,{...doc,values:{...doc.values,'body.extra':.75}});
assert.ok(history.travel(true));
assert.deepEqual(history.value,changed);
assert.deepEqual(resetFoundation(structuredClone(changed)),{...doc,values:{...defaults(),'body.extra':.75}});
const invalid={...config,values:{face0:1.1}},before=structuredClone(changed);
assert.throws(()=>newFoundation(body,head,invalid));
assert.throws(()=>resetFoundation(changed,invalid));
assert.deepEqual(changed,before);

// Missing targets, duplicates and attempts to drive a shared bone are excluded.
const baseBone=config.bindings[2];
doc.bindings.push({...baseBone,slot:'head',key:'face1'},{...baseBone,key:'face2',target:'Unmapped'});
await assembly.sync(doc);
assert.equal(assembly.warnings.length,2);
assert.equal(foundationStatus(doc,assembly).linked,2);
delete doc.values.face1;
assert.equal(foundationStatus(doc,assembly).ready,false);
resetFoundation(doc);
doc.parts[1].hidden=[0];await assembly.sync(doc);
assert.equal(foundationStatus(doc,assembly).head,false);
doc.parts[0].visible=false;await assembly.sync(doc);
assert.equal(foundationStatus(doc,assembly).body,false);
assembly.dispose();
console.log('PASS 97 neutral controls, shared rig, morph bindings, visibility, profile reset, undo and PNG');
