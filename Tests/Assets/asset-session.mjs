// Exercise the asset workspace with the signed inputs and an in-memory library.
import assert from 'node:assert/strict';
import inputs from '../../SSS/editor-inputs.cjs';
import {assetSession} from '../../SSS/Core/App/asset-session.mjs';
import {graph} from '../../SSS/Core/Shared/Assets/index-model.mjs';
import {Library,sha} from '../../SSS/Core/Storage/library.mjs';
import {parseProfile} from '../../SSS/Core/Shared/document.mjs';
import {readCard} from '../../SSS/Core/IO/Cards/cards.mjs';

const source=inputs.selectedFoundation(),{maker}=source;
const files=new Map();
const lib=Object.assign(Object.create(Library.prototype),{assets:new Map(),storage:{
 put(record,file){assert.ok(!files.has(record.id));files.set(record.id,file);return record},
 object(id){return files.get(id)}
}});
const open=source=>assetSession({state:{lib},source});
const session=open(source),data=await session.index();
const ids=rows=>rows.map(row=>row.id);
assert.deepEqual(ids(data.cards),['00','02']);
assert.deepEqual(ids(data.profiles),['00','02']);
assert.equal(data.cards[1].file,maker.card);
assert.deepEqual(data.profiles.map(p=>p.file),[maker.baseProfile,maker.profile]);
assert.notDeepEqual(data.cards[0].values,data.cards[1].values);
assert.equal(files.size,0);

const {assets,lists}=graph(data,new Map());
for(const card of data.cards){
 const profile=assets.get('profile:'+card.id).raw;
 assert.ok(card.name.startsWith(card.id+' 号'));
 assert.deepEqual(card.missing,[]);
 assert.equal(card.sets.length,3);
 const file=await session.library.file(card.file,'card');
 assert.equal(await sha(file)+'.png',card.file);
 assert.deepEqual((await readCard(file)).values,card.values);
 const configuration=await session.library.file(profile.file,'profile');
 assert.equal(await sha(configuration)+'.json',profile.file);
 const cfg=parseProfile(await configuration.text());
 assert.equal(cfg.bindings.length,profile.rules);
 assert.equal(cfg.expressions.length,profile.expressions);
 assert.deepEqual(Object.fromEntries(profile.parameters.map(p=>[p.id,p.value])),cfg.values);
 for(const [key,value] of Object.entries(card.values))assert.equal(cfg.values[key],value,key)
}
assert.ok(assets.get('card:00').out.some(link=>link.key==='part:innerTop/7'));
assert.ok(assets.get('card:02').out.some(link=>link.key==='part:innerTop/8'));
for(const profile of lists.profile)
 assert.deepEqual(profile.out.map(link=>link.key),[...lists.expression,...lists.param].map(row=>row.key));
for(const row of [...lists.expression,...lists.param])
 assert.deepEqual(row.in.map(link=>link.key),['profile:00','profile:02']);
assert.equal(files.size,0,'indexing and preview must remain read-only');

for(const row of [...lists.card,...lists.profile]){
 const record=await session.register(row.raw.file,row.type);
 assert.equal(record.id,row.raw.file);
 assert.equal(record.kind,row.type);
 assert.equal(await session.register(record.id,record.kind),record)
}
assert.equal(files.size,4);
const refreshed=await session.index();
assert.deepEqual(ids(refreshed.cards),['00','02']);
assert.deepEqual(ids(refreshed.profiles),['00','02']);
assert.deepEqual(refreshed.issues,[]);
const legacy=await open({...source,maker:undefined}).index();
assert.deepEqual(ids(legacy.cards),['00',maker.card]);
assert.deepEqual(ids(legacy.profiles),['00',maker.profile]);
assert.equal(legacy.profiles[1].builtin,undefined);
await assert.rejects(open({...source,maker:{...maker,card:data.cards[0].file}}).index(),/底卡摘要/);
await assert.rejects(open({...source,maker:{...maker,profile:'0'.repeat(64)+'.json'}}).index(),/联动配置摘要/);
assert.equal(files.size,4);
console.log('PASS read-only workspace preview, 00/02 card and profile links, registration and digest deduplication');
