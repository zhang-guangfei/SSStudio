import assert from 'node:assert/strict';
import {fixture} from '../Fixtures/fixtures.cjs';
import {Assembly} from '../../SSS/Core/Engine/Assembly/assembly.mjs';
import {empty,piece} from '../../SSS/Core/Shared/document.mjs';
import {GarmentCache} from '../../SSS/Core/Engine/Clothes/garment-cache.mjs';

const [base,a,b,external]=[...'abcd'].map(c=>c.repeat(64)+'.gltf');
const loads=new Map();
const scene=new Assembly({check(){},async file(id){
 loads.set(id,(loads.get(id)??0)+1);
 const data=JSON.parse(fixture({binary:false,offset:id===base?0:1}));
 delete data.images;delete data.textures;delete data.materials[0].pbrMetallicRoughness.baseColorTexture;
 return new File([JSON.stringify(data)],id)
}});
const cache=scene.garments=new GarmentCache({[a]:{slot:'top'},[b]:{slot:'top'}},5*1024**2);
scene.cachePalettes=true;
const wear=id=>({...empty(),parts:[piece('base',base),{...piece('top',id),mode:'skin'}]});
await scene.sync(wear(a));
const shirt=scene.units.get('top'),skin=shirt.meshes[0].skeleton;
skin.computeBoneTexture();skin.update();const v=skin.boneTexture.version;
skin.update();assert.equal(skin.boneTexture.version,v);
const doc=wear(a);doc.light.exposure=1.5;
scene.relight(doc);skin.update();assert.equal(skin.boneTexture.version,v);
scene.apply(doc);skin.update();assert.ok(skin.boneTexture.version>v);
await scene.sync(doc);assert.equal(shirt.meshes[0].skeleton,skin);
await scene.sync(wear(b));assert.ok(cache.has(shirt));assert.equal(shirt.node.parent,null);
assert.equal(shirt.linked.length,0);
const bad=wear(a);bad.parts[1].hidden=[9999];
await assert.rejects(scene.sync(bad));
assert.equal(scene.units.get('top').id,b);assert.ok(cache.has(shirt));
await scene.sync(wear(a));
assert.equal(scene.units.get('top'),shirt);
assert.notEqual(shirt.meshes[0].skeleton,skin);
assert.equal(loads.get(a),1);assert.equal(loads.get(base),1);
await scene.sync(wear(external));
assert.ok(cache.has(shirt));assert.equal(cache.entries.size,1);
await scene.sync(wear(b));assert.equal(loads.get(b),2);
assert.ok(!cache.has(scene.units.get('top'))&&!cache.entries.has(external));
scene.dispose();assert.equal(cache.entries.size,0);assert.equal(cache.bytes,0);

// Detaching a covered high-resolution layer must not force the previous
// visible outfit out of the cache. Keep only decoded inputs for the layer.
const MiB=1024**2,limited=new GarmentCache(cache.catalog,48*MiB);
let released=0,disposed=0;
const binding=(id,visible,size)=>{
 const unit={id,slot:'top',meshes:[{visible}],releaseMaterials(){released++},dispose(){disposed++}};
 const texture={image:{width:size,height:size},source:{},dispose(){released++}};
 assert.ok(limited.retain(unit,new Map([['top|0|map',{unit,texture,id}]])));
 return {unit,texture}
};
const light=binding(a,true,1024),heavy=binding(b,false,2048);
limited.trim();
assert.ok(limited.bytes<=limited.limit&&limited.has(light.unit));
const entry=limited.lookup({slot:'top',asset:b});
assert.equal(entry.unit,heavy.unit);
assert.equal(entry.images.get(b),heavy.texture.source);
assert.equal(entry.textures.size,0);
assert.equal(limited.has(heavy.unit),false,'SVS must release the detached passes');
assert.equal(released,2);
assert.equal(disposed,0);
assert.equal(limited.take(heavy.unit),entry);
limited.trim(true);
assert.equal(disposed,1);assert.equal(released,3);
assert.equal(limited.bytes,0);
console.log('PASS palette reuse, revision changes, relighting, rebind, rollback, LRU, external assets and disposal');
