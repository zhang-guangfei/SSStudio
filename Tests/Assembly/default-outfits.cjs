const deps=require('../Shared/deps.cjs');
const preview=require('../Shared/preview.cjs');
const sameFrame=require('../Shared/same-frame.cjs');
// Drive the current development editor in a fresh profile, independent of user saves.
// The maker starts from _02. The underlying runtime and older cards still use _00.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {chromium}=deps('playwright'),{PNG}=deps('pngjs');
const {default:codec,readBlock}=require('../../SSS/Core/IO/Cards/Codec/codec.js');
const {readSV,writeSV}=require('../../SSS/Core/IO/Cards/Codec/sv.mjs');
const root=path.resolve(__dirname,'../..');
const out=path.join(root,'Tests/Reports/sss/0000/outfits');
const wardrobe=JSON.parse(fs.readFileSync(path.join(root,'SSS/abdata/source/manifests/wardrobe-0000.json')));
const extra=JSON.parse(fs.readFileSync(path.join(root,'SSS/abdata/standard/wardrobe/manifest.json')));
const prefabColors=JSON.parse(fs.readFileSync(path.join(root,'SSS/DefaultData/Character/0000/wardrobe-presets.json'))).entries;
const wardrobeHems=JSON.parse(fs.readFileSync(path.join(root,'SSS/DefaultData/Character/0000/wardrobe-hems.json'))).entries;
const {resolveHemMode}=require('../../SSS/Core/Engine/Clothes/shirt-hems.mjs');
const sha=data=>createHash('sha256').update(data).digest('hex');
const sourceBytes=fs.readFileSync(path.join(root,'SSS/abdata/source/configurations/0000/ill_Default_Female__-8049414255271642089.bytes'));
assert.equal(sha(sourceBytes),'4d3e84c7cedc0814f7a34b63186b861371e41068b2171f5e9f9c6001c2545837');
const source=codec.parse(sourceBytes);
const originalBytes=Buffer.from(require('../../SSS/Tools/Builtin/sv-card.cjs')(),'base64'),original=codec.parse(originalBytes);
const initial=0,sourceInitial=source.status.coordinateType;
assert.equal(sourceInitial,1,'The original _02 card must still select office wear');
assert.equal(original.status.coordinateType,1,'The original _00 card must still select office wear');
const names=['casual','office','swim'];
const slots=['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'];
const expected=names.map((_,i)=>readSV(source,i));
// New drafts use the ChaClothesComponent prefab palette for the starting
// casual outfit. Imported SVS cards continue to preserve their own colours.
for(const slot of slots){
 const value=expected[initial].slots[slot],meta=prefabColors[slot+'/'+value.id];
 if(!meta||!value.id)continue;
 for(let i=0;i<4;i++){
  const key=i?'color'+(i+1):'color';
  value[key]=meta.palette.colors[i];value[key+'Alpha']=meta.palette.alpha[i]
 }
}
const draft=codec.parse(writeSV(source,expected[initial]));
const maker={source,expected,draft},legacy={source:original,expected:names.map((_,i)=>readSV(original,i)),draft:original};
const clothing=new Map([...wardrobe.parts,...extra.parts].filter(p=>slots.includes(p.slot)).map(p=>[p.slot+'/'+p.selection,p]));
const meshNames=new Set([...clothing.values()].flatMap(p=>p.meshes.map(m=>m.renderer)));

function verifyAssembly(doc,index,{source,expected}=maker){
 assert.equal(doc.sv.coordinate,index);
 assert.deepEqual(doc.sv.face,expected[index].face,'coordinate makeup');
 const pieces=[],parts=doc.parts.filter(p=>slots.includes(p.slot));
 assert.equal(new Set(parts.map(p=>p.slot)).size,parts.length,'duplicate wardrobe slot');
 for(const [key,node] of source.shapes)assert.equal(doc.values[key],node.v,key);
 assert.equal(source.shapes.size,97);
 for(const slot of slots){
  const field=expected[index].slots[slot],label=names[index]+'/'+slot;
  assert.deepEqual(doc.sv.slots[slot],field,label+' SVChara fields');
  const p=parts.find(x=>x.slot===slot);
  if(!field.id){assert.ok(!p,label+' must be empty');continue}
  const asset=clothing.get(slot+'/'+field.id);
  assert.ok(asset&&p,label+' missing piece');
  assert.equal(p.asset,asset.glb,label+' asset');
  assert.equal(p.mode,'skin',label+' shared rig');
  assert.equal(p.visible,field.visible,label+' visibility');
  const material=p.materials[0];
  assert.equal(material.map,asset.textures.map.id,label+' base map');
  assert.equal(material.layerMask,asset.textures.layerMask.id,label+' mask');
  const tints=[field.color,field.color2,field.color3,field.color4];
  assert.ok([3,4].includes(material.tints.length),label+' tint channels');
  assert.deepEqual(material.tints,tints.slice(0,material.tints.length),label+' tint');
  const outer={innerTop:'top',innerBottom:'bottom'}[slot];
  const covered=!!outer&&parts.some(q=>q.slot===outer&&q.visible);
  let meshes=covered||!p.visible?[]:asset.meshes.map(m=>[m.renderer,m.vertices,m.triangles]);
  if(slot==='top'&&meshes.length&&wardrobeHems[asset.glb]){
   const hem=wardrobeHems[asset.glb];
   const botField=expected[index].slots.bottom;
   const hasBottom=!!botField?.id&&botField.visible&&!parts.some(q=>q.slot==='bottom'&&!q.visible);
   const skirtType=hasBottom?(prefabColors['bottom/'+botField.id]?.flags?.['136']??0):0;
   const mode=resolveHemMode(hem,{shirtType:expected[index].slots.top.shirtType,hasBottom,skirtType});
   if(mode!==hem.defaultMode){
    const v=hem.variants[mode];
    meshes=meshes.map(row=>row[0]===hem.replaces?[hem.replaces,v.vertices,v.triangles]:row)
   }
  }
  pieces.push({slot,id:field.id,name:asset.name,visible:p.visible,covered,tints,meshes})
 }
 return pieces
}

function verifyModel(bytes,pieces){
 assert.equal(bytes.toString('ascii',0,4),'glTF');
 const model=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
 const got=[];
 for(const node of model.nodes.filter(n=>n.mesh!=null&&meshNames.has(n.name))){
  assert.ok(model.skins[node.skin]?.joints.length,node.name+' skin');
  for(const primitive of model.meshes[node.mesh].primitives){
   const a=primitive.attributes;
   for(const key of ['POSITION','TEXCOORD_0','JOINTS_0','WEIGHTS_0'])assert.ok(model.accessors[a[key]],node.name+' '+key);
   assert.ok(model.materials[primitive.material].pbrMetallicRoughness.baseColorTexture,node.name+' texture');
   got.push([node.name,model.accessors[a.POSITION].count,model.accessors[primitive.indices].count/3])
  }
 }
 assert.deepEqual(got.sort(),pieces.flatMap(p=>p.meshes).sort(),'exported wardrobe meshes');
 return got.length
}

function verifySV(bytes,index,{expected,draft}=maker){
 const parsed=codec.parse(bytes);
 assert.equal(parsed.status.coordinateType,index);
 for(const [i,want] of expected.entries())assert.deepEqual(readSV(parsed,i),want,'coordinate '+i);
 // Everything except the two generated portraits and their size/offset
 // records must survive, including the original float channels and profile.
 const reference=codec.selectCoordinate(draft,index).loaded;
 const delta=codec.compare(reference,parsed).changed;
 const imageGroups=['外层 PNG','块目录','GameParameter_SV','内层 PNG'];
 assert.deepEqual(delta.filter(k=>!imageGroups.includes(k)),[]);
 const metadata=card=>Array.from(readBlock(card,'GameParameter_SV').v.entries())
  .filter(([key])=>key!=='imageData').map(([key,node])=>[key,sha(node.raw)]);
 assert.deepEqual(metadata(parsed),metadata(reference));
 for(const [key,w,h] of [['外层 PNG',252,352],['内层 PNG',160,360]]){
  const image=PNG.sync.read(Buffer.from(parsed.groups.get(key)));
  assert.deepEqual([image.width,image.height],[w,h])
 }
 return {sha256:sha(bytes),coordinateBlock:sha(parsed.groups.get('Coordinate')),changed:delta}
}

async function run(){
 const webpage=preview.fingerprint(),shots={},errors=[];
 const browser=await chromium.launch({channel:'chrome',headless:true,args:process.env.SSS_GPU==='1'?[]:
  ['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:1480,height:960},acceptDownloads:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(90000);
  p.on('dialog',d=>d.accept());
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',e=>{if(e.type()==='error'||/GL_INVALID|WebGL:/.test(e.text()))errors.push(e.text().slice(0,300))});
  async function ready(){
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   assert.deepEqual(errors,[]);
   const bad=p.locator('#notice.bad:visible');
   if(await bad.count())throw Error(await bad.textContent())
  }
  async function click(s){await p.locator(s).first().click();await ready()}
  async function getFile(action){
   const [file]=await Promise.all([p.waitForEvent('download'),action()]);
   const buffer=fs.readFileSync(await file.path());await file.delete();
   return buffer
  }
  async function exportFile(action){
   await click('#header [data-act=export]');
   return getFile(()=>click('#popover [data-act='+action+']'+(action==='save-model'?'[data-ref=glb]':'')))
  }
  const project=async()=>JSON.parse(await exportFile('save-project'));
  const select=async i=>click('#maker-content [data-coordinate="'+i+'"]');
  const capture=()=>exportFile('capture');
  async function importCard(buffer){
   await click('#header [data-act=import]');
   const [picker]=await Promise.all([p.waitForEvent('filechooser'),p.click('#popover [data-act=card]')]);
   await picker.setFiles({name:'00-SVChara.png',mimeType:'image/png',buffer});await ready()
  }
  await p.goto((await preview.url(browser)));await ready();
  const first=await project(),startup=verifyAssembly(first,initial);
  assert.equal(first.light.style,'svs');
  assert.ok(Math.abs(first.light.azimuth-11.85978)<.00001&&Math.abs(first.light.elevation-25.16196)<.00001);
  const card=await exportFile('save-original'),sv=verifySV(card,initial);
  console.log('PASS casual startup',initial,'original coordinate',sourceInitial,startup.map(o=>o.slot+'/'+o.id));
  assert.equal(await p.inputValue('#maker-shading'),'svs');
  await click('#maker-nav [data-maker-tab=clothes]');
  await preview.showCamera(p);
  await click('#maker-controls [data-camera=front]');
  const outfits=[];
  for(const i of [initial,...[0,1,2].filter(index=>index!==initial)]){
   if(i!==initial)await select(i);
   const doc=await project(),pieces=verifyAssembly(doc,i);
   assert.deepEqual(doc.light,first.light,'outfit changed the calibrated lighting');
   await click('#pv-open');await click('[data-pv-tab=display]');
   const status=await p.textContent('[data-svs-info]');
   assert.match(status,/实际 [1248]×/);
   assert.ok(status.includes(i===2?'SVS 内搭上装、内搭下装、鞋':'SVS 上衣、下装、袜子、鞋'),status);
   await p.keyboard.press('Escape');await ready();
   const image=shots[names[i]]=await capture();
   const meshes=verifyModel(await exportFile('save-model'),pieces);
   const cardInfo=verifySV(await exportFile('save-original'),i);
   outfits[i]={coordinate:i,name:names[i],status,checkedSlots:slots.length,meshes,pieces,card:cardInfo,png:sha(image)};
   console.log('PASS',i,names[i],pieces.length,'assets',meshes,'meshes',status)
  }
  assert.equal(new Set(outfits.map(o=>o.png)).size,3);
  await select(initial);
  const restored=await project();
  assert.deepEqual(verifyAssembly(restored,initial),startup);
  assert.deepEqual(restored.parts,first.parts,'reloading changed a model or material binding');
  assert.ok(sameFrame(await capture(),shots.casual),'starting outfit did not render identically');
  await select(sourceInitial);
  await importCard(card);
  assert.deepEqual(verifyAssembly(await project(),initial),startup);
  verifySV(await exportFile('save-original'),initial);
  // Import the unmodified earlier template. Its 97 parameters, inner layers,
  // socks and original palettes must survive all three coordinate changes.
  await importCard(originalBytes);
  await click('#maker-nav [data-maker-tab=clothes]');
  const legacyOutfits=[];
  for(const i of [1,2,0,1]){
   if(legacyOutfits.length)await select(i);
   const pieces=verifyAssembly(await project(),i,legacy);
   const cardInfo=verifySV(await exportFile('save-original'),i,legacy);
   legacyOutfits.push({coordinate:i,pieces,card:cardInfo})
  }
  assert.deepEqual(errors,[]);
  assert.equal(preview.fingerprint(),webpage,'release changed during test');
  fs.mkdirSync(out,{recursive:true});
  const report={webpage,browser:browser.version(),sourceSHA256:sha(sourceBytes),initial,sourceInitial,sourceCoordinateBlock:sha(source.groups.get('Coordinate')),
   startupSV:sv,slots,checkedSlots:24,shapes:97,restored:true,reimported:true,outfits,errors,
   legacy:{sourceSHA256:sha(originalBytes),outfits:legacyOutfits}};
  for(const [key,png] of Object.entries(shots))fs.writeFileSync(path.join(out,key+'.png'),png);
  fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(report,null,2)+'\n');
  console.log('PASS _02 maker and _00 import, all 24 slot records per card, visible GLB meshes, pixel restoration and SVChara reimport')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
