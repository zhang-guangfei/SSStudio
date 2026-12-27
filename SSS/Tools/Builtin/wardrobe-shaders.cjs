// One-time offline registration. The editor loads only the digest and its
// local payload, independently of the source archive or the Python tooling.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {constants}=require('./svs-cloth.cjs');
const lib=path.resolve(__dirname,'../../abdata');
const wardrobe=path.join(lib,'standard/wardrobe'),materials=path.join(lib,'material/shaders');
const manifest=path.join(lib,'source/manifests/svs-wardrobe-shaders-0000.json');
const hash=b=>createHash('sha256').update(b).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(file));
const families={
 'LIF/lif_main_cloth':'cloth','LIF/lif_main_cloth_alpha':'transparent',
 'LIF/lif_main_cloth_socks':'socks','LIF/lif_main_cloth_socks_alpha':'socksAlpha'
};

function collect(root){
 const registry=read(path.join(lib,'source/manifests/svs-shaders-0000.json'));
 const known=new Set(Object.values(registry.garments).flatMap(g=>Object.values(g.aux)));
 const shared=registry.garments['top/24'].aux.ramp;
 const directory=path.join(root,'11_MaterialLibrary/Clothes'),catalog=new Map();
 for(const name of fs.readdirSync(directory)){
  const folder=path.join(directory,name),file=path.join(folder,'Material.json');
  if(!fs.existsSync(file))continue;
  const mt=read(file);
  catalog.set(mt.container+'/'+mt.pathID,{mt,folder})
 }
 const rows=[],images={},garments={};
 const data=read(path.join(wardrobe,'manifest.json'));
 const tables=['547/96','547/97','483/97','524/138'].map(code=>read(path.join(root,'18_ShaderValidation/Cloth',code+'.json')));
 const [plain,matcap,alpha,socks]=tables;
 function image(file){
  const bytes=fs.readFileSync(path.join(root,file)),id=hash(bytes);
  assert.equal(bytes.readUInt32BE(0),0x89504e47);
  if(!known.has(id))images[id]??=bytes.toString('base64');
  return id
 }
 for(const part of data.parts){
  const {slot,glb,selection}=part,key=slot+'/'+selection;
  assert.match(glb,/^[a-f0-9]{64}\.glb$/);
  const bytes=fs.readFileSync(path.join(wardrobe,'meshes',glb));
  assert.equal(hash(bytes)+'.glb',glb);
  const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
  const nodes=doc.nodes.filter(n=>n.mesh!=null);
  const names=nodes.map(n=>n.name);
  assert.equal(new Set(names).size,part.meshes.length,key);
  assert.deepEqual(names,part.meshes.map(m=>m.renderer),key);
  const assignments=nodes.map(n=>{
   const [q,...rest]=doc.meshes[n.mesh].primitives;
   assert.ok(!rest.length&&['NORMAL','TEXCOORD_0','TANGENT','WEIGHTS_0'].every(k=>k in q.attributes),key);
   return q.material
  });
  assert.deepEqual([...new Set(assignments)],doc.materials.map((_,i)=>i),key+' material index order');
  const passes=doc.materials.map(({name,extras},index)=>{
   const {mt,folder}=catalog.get(extras.cab+'/'+extras.pathID);
   const mat=part.materials[index],params=mt.parameters;
   assert.equal(name,mat.name);assert.equal(name,mt.name);
   const bindings=read(path.join(folder,'TextureBindings.json')).direct;
   const maps=Object.fromEntries(bindings.filter(r=>r.output).map(r=>[r.slot,r.output]));
   const flags=params.m_ValidKeywords,f=Object.fromEntries(params.m_SavedProperties.m_Floats);
   const family=families[mt.shader.name],cap=flags.includes('_MATCAPONOFF_ON');
   assert.ok(family&&flags.includes('_TYPESELECT_CLOTH'),name);
   assert.equal(cap,f._Matcaponoff===1,name);
   const metadata=mt.shader.metadata,meta=read(path.join(root,'11_MaterialLibrary',metadata));
   const shader=Number(/__(\d+)\.json$/.exec(metadata)[1]);
   const state=meta.subshaders[0].passes.find(p=>p.m_State.m_Name==='Forward').m_State;
   const blend=family==='transparent'||family==='socksAlpha';
   assert.equal(state.rtBlend0.srcBlend.val,blend?5:1);
   assert.equal(state.rtBlend0.destBlend.val,blend?10:0);
   const queue=params.m_CustomRenderQueue>=0?params.m_CustomRenderQueue:blend?3000:2000;
   const m=constants(cap?matcap:plain,mt),linear=['ramp','clothNormal'];
   const aux={ramp:maps._Lamp?image(maps._Lamp):shared};
   // The first two MatCaps and both details are already standardized and
   // fetched on demand by Assembly. Only unregistered third maps are extra.
   const third=cap&&m[71]&&maps._Mat_cap_03;
   if(third)aux.cap3=image(third);
   const entry={key,slot,index,material:name,shader,family,queue,m,linear,aux,
    names:names.filter((_,i)=>assignments[i]===index),reference:cap?97:96,
    doubleSided:state.culling.val===0,depthWrite:!!state.zWrite.val,
    normal:!!mat.textures.normalMap,detail:!!mat.textures.clothDetail,capMask:!!mat.textures.clothCapMask};
   if(family==='transparent'){
    entry.transparent=constants(alpha,mt,96);
    entry.threshold=f._ShadowThreshold;
    assert.ok(Number.isFinite(entry.threshold))
   }
   if(family==='socks'||family==='socksAlpha'){
    entry.socks=constants(socks,mt);
    if(family==='socksAlpha'){
     entry.clip=f._clip;entry.scale=f._Normal_scale;
     assert.ok(Number.isFinite(entry.clip)&&Number.isFinite(entry.scale))
    }
   }
   if(flags.includes('_EMISSIONTYPE_COLORBASE'))entry.emission=f._EmissionPower;
   const capID=third?/__(-?\d+)\.png$/.exec(third)[1]:undefined;
   rows.push({entry,request:{id:rows.length,metadata,flags,cap:capID}});
   return entry
  });
  const group=passes.length===1?passes[0]:{key,slot,names,passes};
  if(!garments[glb])garments[glb]=group;
  else{
   // innerBottom/10 and /11 share a skinned mesh but not the albedo.
   const alternatives=garments[glb].alternatives??={};
   const map=part.materials[0].textures.map.id;
   assert.ok(!alternatives[map]);alternatives[map]=group
  }
 }
 const scan=spawnSync('uv',['run',path.join(__dirname,'wardrobe-programs.py'),root],{
  encoding:'utf8',input:JSON.stringify(rows.map(r=>r.request)),windowsHide:true
 });
 if(scan.status!==0)throw scan.error??Error(scan.stderr);
 const programs=JSON.parse(scan.stdout),variants={};
 for(const {entry,request} of rows){
  const {program,programHash,linear}=programs[request.id];
  Object.assign(entry,{program,programHash});
  if(linear)entry.linear.push('cap3');
  const variant=[entry.family,entry.reference,entry.emission!=null?'colorBase':'standard'].join('/');
  variants[variant]??={sha256:programHash,count:0};
  assert.equal(variants[variant].sha256,programHash,'Unknown pixel variant '+variant);
  variants[variant].count++;
  if(entry.family==='cloth'&&entry.emission==null)
   assert.equal(programHash,(entry.reference===97?matcap:plain).sha256);
  if(entry.family==='transparent'&&entry.reference===97)assert.equal(programHash,alpha.sha256);
  if(entry.family==='socks'&&entry.reference===96)assert.equal(programHash,socks.sha256)
 }
 const bytes=Buffer.from(JSON.stringify({garments,images})),sha256=hash(bytes);
 const info={format:'charaAuto.SVS.WardrobeShaders',version:1,base:registry.sha256,
  bytes:bytes.length,sha256,garments:data.parts.length,materials:rows.length,variants};
 return {bytes,info}
}

function extendCloth(cloth,looks,ensureSafe){
 const entries=looks.catalog.filter(r=>r.extended&&r.p.mode==='skin');
 if(!entries.length)return;
 const index=read(ensureSafe(manifest));
 assert.equal(index.version,1);
 assert.equal(index.base,read(ensureSafe(path.join(lib,'source/manifests/svs-shaders-0000.json'))).sha256);
 assert.match(index.sha256,/^[a-f0-9]{64}$/);
 const bytes=fs.readFileSync(ensureSafe(path.join(materials,index.sha256+'.json')));
 assert.equal(bytes.length,index.bytes);assert.equal(hash(bytes),index.sha256);
 const extra=JSON.parse(bytes);
 assert.equal(index.garments,entries.length);
 for(const {slot,selection,p} of entries){
  const base=extra.garments[p.asset],g=base?.alternatives?.[p.materials[0].map]??base;
  assert.ok(g?.key===slot+'/'+selection&&!cloth.garments[p.asset],slot+'/'+selection+' missing shader route');
  assert.equal((g.passes??[g]).length,Object.keys(p.materials).length)
 }
 Object.assign(cloth.garments,extra.garments);Object.assign(cloth.images,extra.images)
}
module.exports={extendCloth,collect};
if(require.main===module){
 const {bytes,info}=collect(path.resolve(process.argv[2]));
 const dest=path.join(materials,info.sha256+'.json');
 if(!fs.existsSync(dest))fs.writeFileSync(dest,bytes,{flag:'wx'});
 assert.equal(hash(fs.readFileSync(dest)),info.sha256);
 fs.writeFileSync(manifest,JSON.stringify(info,null,2)+'\n');
 console.log(info)
}
