// Build the private, uploaded 0000 preset. No game installation dependency.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {zipSync,unzipSync}=require('three/addons/libs/fflate.module.js');
const {preflight}=require('../../Core/IO/Models/models.mjs');
const {newFoundation}=require('../../Core/Engine/Assembly/foundation.mjs');
const {piece,serializeProject,references,slotKeys}=require('../../Core/Shared/document.mjs');
const {runtimePath,readRuntime}=require('../../Core/IO/Packages/runtime-package.mjs');
const surfaces=require('./sample-surfaces.cjs');
const hair=require('./hair.cjs');
const codec=require('../../Core/IO/Cards/Codec/codec.js').default;
const root=path.resolve(__dirname,'../../..'),lib=path.join(root,'SSS/abdata');
const pointer=path.join(root,'SSS/DefaultData/Character/0000/runtime.json');
const checkOnly=process.argv.includes('--check');
assert.ok(process.argv.slice(2).every(arg=>arg==='--check'),'Usage: node Tools/Builtin/samples.cjs [--check]');
const hash=data=>createHash('sha256').update(data).digest('hex');
const json=data=>Buffer.from(JSON.stringify(data,null,2)+'\n');
const input='source/models/0000/edited/samples.zip';
const source=fs.readFileSync(path.join(lib,input));
assert.equal(hash(source),'9b7e3498d2f91bcf5d114a1508b69ab8c74f91ca6495d307fd74fc8514a4ae5e','This recipe targets the uploaded samples.zip only');
const entries=unzipSync(source);
// The verification record can be rebuilt from a local SVS structure index.
// No external data directory is needed at startup or in subsequent builds.
const rig=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/rig-0000.json'),'utf8'));
assert.equal(rig.format,'charaAuto.RigCheck');assert.equal(rig.version,1);
assert.equal(rig.sampleDigest,hash(source));
const incoming=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/hair-0000.json'),'utf8'));
assert.equal(incoming.format,'charaAuto.HairSource');assert.equal(incoming.version,1);
const presetBytes=fs.readFileSync(path.join(lib,'source/configurations/0000/ill_Default_Female__33947696230833374.bytes'));
assert.equal(hash(presetBytes),incoming.preset.sha256);
const preset=codec.parse(new Uint8Array(presetBytes));
const look=require('../../Core/IO/Cards/Codec/codec.js').presetLook(preset);
const {masks}=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/look-0000.json'),'utf8'));
const f=look.face,cosmetics=look.makeup;
for(const [key,n] of Object.entries({base:f.skinId,mask:f.skinId,brow:f.eyebrowId,lash:f.eyelineUpId,
 lower:f.eyelineDownId,lid:f.eyelidId,white:f.whiteId,nose:f.noseId,line:f.lipLineId,
 shadow:cosmetics.eyeshadowId,cheek:cosmetics.cheekId,lip:cosmetics.lipId}))assert.equal(masks[key].selection,n,key);
for(const p of f.pupil){
 assert.equal(masks.eye.selection,p.id);assert.equal(masks.pupil.selection,p.overId);
 assert.deepEqual(['hiA','hiB','hiC'].map(k=>masks[k].selection),p.highlightInfos.map(h=>h.id))
}
const outfit=preset.outfits[preset.status.coordinateType];
assert.deepEqual(outfit.hair,[11,3,0,0]);assert.equal(preset.shapes.size,97);
const shapeValues=Object.fromEntries([...preset.shapes].map(([key,item])=>[key,item.v]));
function standard(folder,id){
 assert.match(id,/^[a-f0-9]{64}\.(glb|png)$/);
 const bytes=fs.readFileSync(path.join(lib,'standard',folder,id));
 assert.equal(hash(bytes),id.slice(0,64));return bytes
}
const files=new Map(),parts=new Map();
function asset(name,kind,bytes,sources=[]){
 const id=hash(bytes)+path.extname(name);
 const record={id,kind,name,bytes:bytes.length,sources:sources.map(k=>'Assets/'+k)};
 files.set(id,{bytes,record});return id
}
function makePart(slot,filename,bytes,setup,origin,hairPart){
 const g=preflight(bytes);
 const verified=origin?rig.parts[path.parse(origin).name]:null;
 if(origin){
  assert.equal(verified.renderers.length,g.meshes.length);
  assert.equal(verified.materials,g.materials.length);
  assert.equal(verified.transforms,g.nodes.filter(n=>n.extras?.transformPathID).length);
  assert.ok(verified.maxRestError<1e-5);
 }
 const assetId=asset(filename,'model',bytes,origin?[origin]:hairPart?[hairPart.bundle+'/'+hairPart.root]:[]);
 const p={...piece(slot,assetId),...setup,prefab:'samples.'+slot.toLowerCase()};
 const prefab={id:p.prefab,slot,model:assetId,materialCount:g.materials.length,
  morphCount:g.meshes.reduce((n,m)=>n+(m.primitives[0].targets?.length??0),0),
  renderers:g.meshes.map((m,i)=>({id:verified?.renderers[i]??hairPart.meshes[i].rendererID,meshes:[i]}))};
 return {prefab,p,g,verified};
}

function part(slot,...args){parts.set(slot,makePart(slot,...args))}
// The immutable runtime stores the original 00 appearance schema. Newer
// card controls come from the full 00/02 card when the editor opens it.
// Project only at the package boundary, never on the card used for baking.
function bundleAppearance(source){
 const result=structuredClone(source);
 for(const key of Object.keys(result.body)){
  if(/^(handNail|footNail|paint[123])/.test(key))delete result.body[key]
 }
 for(const slot of ['front','back','side','otherHair']){
  const hair=result.slots[slot];
  for(const key of Object.keys(hair))if(/^accessoryColor[1-4](Alpha)?$/.test(key))delete hair[key]
 }
 for(const slot of require('../../Core/Engine/Clothes/wardrobe.mjs').clothesSlots){
  delete result.slots[slot].hideOpt1;
  delete result.slots[slot].hideOpt2
 }
 delete result.slots.top.shirtType;
 return result
}
function serializeBundle(doc){
 const snapshot=JSON.parse(serializeProject(doc));
 // The editor now canonicalizes the historical 'mist' token to 'haze'.
 // Keep the original wire value for both revision and package digests.
 snapshot.light.background='mist';
 return JSON.stringify(snapshot)
}
const sv=require('../../Core/IO/Cards/cards.mjs').defaultSV({svCard:require('./coordinates.cjs')()});
const wardrobe=require('./wardrobe.cjs')({lib,standard,asset,look,preset});
const outfitRecipes=wardrobe.map(w=>({...w,unit:makePart(w.slot,w.filename,w.bytes,w.setup,null,w.source)}));
// a_n_megane in the source uses the fully constrained facial rig. Correct
// the resting offset for the head-link pivot used by this portable assembly.
for(const w of outfitRecipes)if(w.source.socket==='a_n_megane'){
 w.unit.p.position=w.unit.p.position.map((x,i)=>+(x-(i===1?.021:0)).toFixed(6));
 w.unit.p.prefab='samples.glasses'
}
// Preserve every nonempty clothing slot, even where an outer layer masks it.
assert.deepEqual(Buffer.from(require('./coordinates.cjs')(),'base64'),presetBytes);
for(const w of outfitRecipes)if(w.setup.mode==='skin'){
 const selected=sv.slots[w.slot];
 w.default=!!selected.id&&w.selection===selected.id;
 if(w.default){
  w.unit.p.visible=selected.visible!==false;
  w.unit.p.materials[0].tints=[selected.color,selected.color2,selected.color3]
 }
}
for(const index of [0,1,2]){
 const state=require('../../Core/IO/Cards/Codec/sv.mjs').readSV(preset,index);
 for(const slot of require('../../Core/Engine/Clothes/wardrobe.mjs').clothesSlots){
  const id=state.slots[slot].id;
  if(id)assert.equal(outfitRecipes.filter(w=>w.slot===slot&&w.selection===id).length,1,'Missing outfit '+index+' '+slot+'/'+id)
 }
}
const cover=outfitRecipes.filter(w=>w.setup.mode==='skin').map(w=>({
 slot:w.slot,asset:w.unit.p.asset,bytes:Buffer.from(w.bytes),mask:files.get(w.bodyMask)?.bytes
}));
const socket={mode:'socket',anchor:'cf_s_headlink'};
const readMask=key=>standard('textures',masks[key].id);
const maps=require('./eye-maps.cjs')(readMask,f);
maps.face=require('./face-map.cjs')(Buffer.from(entries['head.glb']),readMask,preset.palette.skin,cosmetics);
const inputs={face:['base','mask','shadow','cheek','lip','line','nose','flush'],brow:['brow'],lashes:['lash','lower'],lid:['lid']};
const texture=key=>asset('00-'+key+'.png','texture',maps[key],
 (inputs[key]||['eye','pupil','white','hiA','hiB','hiC']).map(k=>masks[k].source));
const cut=(key,role='lashes')=>({map:texture(key),role,unlit:true,alphaMode:'mask',alphaTest:.45,side:2});
const iris=key=>({map:texture(key),role:'eyes',roughness:.65,side:2,unlit:true});
const gloss=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/gloss-0000.json'),'utf8'));
for(const g of gloss)if(g.id)asset('gloss-'+g.selection+'.png','texture',standard('textures',g.id),[g.source]);
const skin=require('./skin.cjs')(lib,standard,asset,sv.body);
let bodyGlb=surfaces.body(Buffer.from(entries['body.glb']));
bodyGlb=require('./coverage.cjs')({body:bodyGlb,clothes:cover});
part('base','body-preview.glb',bodyGlb,
 {position:[0,.003,0],materials:{0:skin.material}},'body.glb');
part('head','head.glb',entries['head.glb'],{...socket,materials:{
 0:{role:'skin',map:texture('face'),roughness:.96},
 1:cut('brow'),2:cut('lashes'),3:cut('lid'),4:iris('left'),5:iris('right'),
 6:{color:'#fff5ea',roughness:.7},7:{color:'#ae525a',roughness:.93}
}},'head.glb');
for(const [slot,h] of Object.entries(incoming.parts)){
 assert.ok(slot==='front'||slot==='back');
 assert.equal(h.selection,outfit.hair[slot==='back'?0:1]);
 const model=standard('meshes',h.glb),g=preflight(model);
 assert.equal(g.asset.extras.rootGameObjectID,h.rootGameObjectID);
 assert.deepEqual(g.meshes.map(m=>m.extras.sourceMeshID),h.meshes.map(m=>m.pathID));
 const used=[];
 const choice=look.hair.parts[slot==='back'?0:1];
 const pixels=hair.albedo(key=>{
  const t=h.textures[key];if(!t&&key==='_md_02')return null;
  used.push(t.source||h.bundle+'/'+t.name);
  return standard('textures',t.id)
 },choice.baseColor,{skin:preset.palette.skin,start:choice.startColor,end:choice.endColor,gloss:choice.glossColor});
 const map=asset('hair-'+slot+'.png','texture',pixels,used);
 const spec={};
 for(const [channel,slotName] of Object.entries({hairGloss:'_Highlight_texture',hairRamp:'_Lamp',hairCap:'_Mat_cap',hairExtra:'_md_02'})){
  const t=h.textures[slotName];if(!t)continue;
  spec[channel]=asset(t.name+'.png','texture',standard('textures',t.id),[t.source||h.bundle+'/'+t.name])
 }
 spec.glossColor='#'+choice.glossColor.slice(0,3).map(n=>Math.round(n*255).toString(16).padStart(2,'0')).join('');
 part(slot,h.root+'.glb',hair.outline(model,.00034),{...socket,position:h.position,materials:{
  0:{role:'hair',map,roughness:.94,side:2,...spec},
  1:{role:'standard',color:'#352027',unlit:true,side:0}
 }},null,h)
}
for(const w of outfitRecipes.filter(w=>w.default).sort((a,b)=>slotKeys.indexOf(a.slot)-slotKeys.indexOf(b.slot)))parts.set(w.slot,w.unit);

// The 51 common face controls have 25 measured samples per local axis.
// Eyebrow dimensions have separate fitted ranges. Body rig mapping is versioned.
const face=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/face-0000.json'),'utf8'));
assert.equal(face.format,'charaAuto.FaceBindings');
assert.equal(face.sources['head.glb'],hash(entries['head.glb']));
assert.equal(face.stats.parameters,51);assert.equal(face.bindings.length,116);
const bindings=[...face.bindings];
function bind(key,target,axis,delta,kind='position'){
 const slot=key.startsWith('face')?'head':'base',g=parts.get(slot).g,center=kind==='scale'?1:0;
 const i=g.nodes.findIndex(n=>n.name===target);
 assert.ok(i>=0&&g.nodes.findLastIndex(n=>n.name===target)===i,target);
 assert.ok(g.skins.some(s=>s.joints.includes(i))||parts.get(slot).verified.verifiedPivots.includes(i),target);
 bindings.push({key,slot,target,axis,kind,low:center-delta,center,high:center+delta})
}
for(const suffix of ['L','R']){
 const s=suffix==='L'?1:-1;
 const target='cf_j_arm00_'+suffix;
 assert.ok(parts.get('base').g.nodes.some(n=>n.name===target&&n.extras.charaAutoJoint));
 bindings.push({key:'body.pose',slot:'base',target,axis:'z',kind:'rotation',curve:[[0,0],[1,-65*s]]});
 bind('face-1','cf_J_Mayu_'+suffix,'x',.15,'scale');
 bind('face-2','cf_J_Mayu_'+suffix,'y',.14,'scale');
}
const body=require('./body-bindings.cjs')({lib,entries,parts,shapeValues});
bindings.push(...body.bindings);

const morphNames=parts.get('head').g.meshes.flatMap(m=>m.extras?.targetNames??[]);
function expression(id,name,match){
 const targets=morphNames.flatMap((k,target)=>match.test(k)?[{slot:'head',target,value:1}]:[]);
 assert.ok(targets.length);return {id,name,targets}
}
const config={format:'charaAuto.Profile',version:1,values:{...shapeValues,'body.pose':1},labels:{
  'body.pose':'手臂下垂',body0:'身高',face24:'上眼睑 · 内侧',face25:'上眼睑 · 中部',face26:'上眼睑 · 外侧',
  face27:'下眼睑 · 内侧',face28:'下眼睑 · 中部',face29:'下眼睑 · 外侧'
 },bindings,
 light:{style:'svs',tone:'none',embedded:false,fov:rig.editor.fov,key:1.85,environment:.82,fill:.48,rim:.35,
  keyColor:'#fffaf9',shade:'#d8aac0',azimuth:19,elevation:32,edge:.11,threshold:-.05,softness:.1,stylize:.84},
 expressions:[
  expression('blink','闭眼',/\.eye_f00_def_cl$/),
  expression('smile','微笑',/\.(kuti_f00_egao_s_cl|eye_f00_egao_s_op|f00_egao)$/),
  expression('joy','笑颜',/\.(kuti_f00_egao_cl|eye_f00_egao_cl|f00_egao)$/),
  expression('wink','眨眼',/\.\w*?f00_winkL$/),
  expression('wonder','惊讶',/\.(kuti_f00_vo_o|eye_f00_def_op|f00_gimon)$/)
 ],expression:{id:'smile',weight:.34}};
const doc=newFoundation(parts.get('base').p.asset,parts.get('head').p.asset,config);
doc.profile=asset('0000-profile.json','profile',json(config));
doc.parts=[...parts.values()].map(r=>r.p);
doc.name='女性基础预设 00';
doc.light.outline=0;
doc.sv=bundleAppearance(sv);
const catalog=[...['front','back'].map(slot=>({slot,selection:incoming.parts[slot].selection,
 name:slot==='front'?'轻盈刘海':'齐颈短发',default:true,p:parts.get(slot).p})),
 ...outfitRecipes.map(({slot,category,selection,name,unit,source,default:active})=>({slot,category,selection,name,default:active,p:unit.p,...(source.socket?{socket:source.socket}:{})}))];
const library='samples-0000',revision=hash(serializeBundle(doc)+JSON.stringify(catalog));
doc.library={id:library,revision};
const assembly=Buffer.from(serializeBundle(doc)),ids=references(doc);
const records=ids.map(id=>files.get(id).record),prefabs=[...parts.values()].map(r=>r.prefab);
const manifest={format:'SSS.RuntimeBundle',version:1,library,revision,assemblySHA256:hash(assembly),records,prefabs};
manifest.manifestSHA256=hash(JSON.stringify(manifest));
const bundle={'manifest.json':json(manifest),'assembly.json':assembly};
for(const {kind,id} of records)bundle[runtimePath(kind,id)]=files.get(id).bytes;
const zip=zipSync(bundle,{level:0,mtime:new Date(2024,0,1)});
const sha256=hash(zip);
function store(relative,bytes){
 if(checkOnly)return;
 const full=path.join(lib,relative);
 assert.ok(path.resolve(full).startsWith(lib+path.sep));
 fs.mkdirSync(path.dirname(full),{recursive:true});
 if(fs.existsSync(full))assert.equal(hash(fs.readFileSync(full)),hash(bytes),relative);
 else fs.writeFileSync(full,bytes,{flag:'wx'})
}
async function publish(){
 await readRuntime(zip);
 const checks=[];
 for(const {kind,id,name} of records)if(kind==='model'){
  const result=await require('gltf-validator').validateBytes(new Uint8Array(files.get(id).bytes),{maxIssues:32});
  assert.equal(result.issues.numErrors,0,JSON.stringify(result.issues.messages.slice(0,3)));
  checks.push({name,errors:0,warnings:result.issues.numWarnings})
 }
 for(const {kind,id} of records){
  const folder={texture:'textures',model:'meshes',profile:'presets'}[kind];
  store('standard/'+folder+'/'+id,files.get(id).bytes)
 }
 const target='bundles/'+sha256+'.sss.zip';
 store(target,zip);
 const options={catalog,gloss,skin:skin.options,head:parts.get('head').p.asset,base:parts.get('base').p.asset,values:config.values,headMaps:parts.get('head').p.materials,files:{}};
 const extras=new Set(catalog.flatMap(({p})=>references({...doc,parts:[p]})).filter(id=>!ids.includes(id)));
 for(const s of gloss)if(s.id&&!ids.includes(s.id))extras.add(s.id);
 for(const s of options.skin.styles)if(s.normal&&!ids.includes(s.normal))extras.add(s.normal);
 for(const id of extras){
  const {record,bytes}=files.get(id);
  if(record.kind==='model'){
   const {issues}=await require('gltf-validator').validateBytes(new Uint8Array(bytes));
   assert.equal(issues.numErrors,0,JSON.stringify(issues.messages.slice(0,3)))
  }
  store('standard/'+(record.kind==='model'?'meshes':'textures')+'/'+id,bytes);
  options.files[id]=record
 }
 const more=json(options),optionId=hash(more);
 store('standard/presets/'+optionId+'.json',more);
 const board={catalog:optionId,source:input,sha256:hash(source),target,packageDigest:sha256,revision,
  upload:Object.entries(entries).map(([name,b])=>({name,sha256:hash(b),bytes:b.length})),
  checks,bindings:bindings.length,parameters:[...new Set(bindings.map(r=>r.key))].filter(k=>!k.includes('.')),
  pose:{'body.pose':config.labels['body.pose']},expressions:config.expressions.length,
  rigCheck:{editor:rig.editor,parts:Object.fromEntries(Object.entries(rig.parts).map(([key,{transforms,renderers,maxRestError,paletteSlots}])=>
    [key,{transforms,renderers:renderers.length,maxRestError,paletteSlots}]))},
  masks,bodyCurves:body.report,faceCurves:{sources:face.sources,stats:face.stats},hair:incoming.parts,preset:{...incoming.preset,coordinate:preset.status.coordinateType,values:preset.shapes.size,
   hair:outfit.hair,baseColor:outfit.palette.hair},
  notes:['头部保留上传的 GLB，衣物按 00 搭配读取，身体使用原 UV0、肉感法线和细节遮罩，移除旧打底。','前发 3、后发 11 从上传的 CAB 与资源流转换。原预设侧发、其他发件为空。','97 个初始参数取自 00 预设。脸部和眉眼按 18 张源纹理及卡片颜色合成。光照、眼部布局、皮肤明暗和姿势仍含近似配置。']};
 store('source/manifests/samples-'+revision+'.json',json(board));
 const hairIds=Object.fromEntries(Object.entries(incoming.parts).map(([slot,h])=>[slot,h.selection]));
 if(checkOnly){
  const current=JSON.parse(fs.readFileSync(pointer,'utf8'));
  assert.match(current.sha256,/^[a-f0-9]{64}$/);
  const active=fs.readFileSync(path.join(lib,'bundles',current.sha256+'.sss.zip'));
  assert.equal(hash(active),current.sha256,'Invalid active character package');
  assert.equal(optionId,current.optionId,'Different style catalog');
  assert.deepEqual(hairIds,current.hair,'Different hair selection');
  const saved=JSON.parse(Buffer.from(unzipSync(active)['assembly.json']).toString('utf8'));
  const candidate=JSON.parse(assembly.toString('utf8'));
  assert.deepEqual(candidate,saved,'Active 0000 character differs from the recipe');
  assert.equal(sha256,current.sha256,'Active 0000 package differs from the recipe');
  console.log('Verified 0000 in memory',{parameters:board.parameters.length,models:checks.length,
   identicalPackage:sha256===current.sha256,background:candidate.light.background});
  return
 }
 const dir=path.join(root,'Tests/Reports/sss/0000');
 fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'assembly.json'),assembly);
 fs.writeFileSync(path.join(dir,'source.json'),json(board));
 fs.mkdirSync(path.dirname(pointer),{recursive:true});
 fs.writeFileSync(pointer,json({sha256,hair:hairIds,optionId}));
 console.log('READY',target,zip.length,board.parameters.length,'controls',checks)
}
publish().catch(e=>{console.error(e);process.exitCode=1});
