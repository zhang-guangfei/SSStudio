// Phase 29's demo GLB is the older dirndl. Use the live wardrobe instead.
// Recover per-garment constant buffers using the phase 18 register tables,
// and only embed the maps the ordinary editor bundle does not already carry.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const manifest=key=>read(path.join(__dirname,'../../abdata/source/manifests',key+'-0000.json'));
function constants(table,material,length=88){
 const p=material.parameters.m_SavedProperties;
 const values=new Map(p.m_Floats);
 for(const [key,{r,g,b,a}] of p.m_Colors)values.set(key,[r,g,b,a]);
 for(const [key,{m_Scale:s,m_Offset:o}] of p.m_TexEnvs)values.set(key+'_ST',[s.x,s.y,o.x,o.y]);
 const out=new Float32Array(length);
 for(const [reg,key] of Object.entries(table.common)){
  const match=/^cb4\[(\d+)\]\.([xyzw]+)$/.exec(reg);
  if(!match)continue;
  const [,row,sw]=match,v=values.get(key)??(key.endsWith('_ST')?[1,1,0,0]:0);
  out.set(Array.isArray(v)?v:[v],4*Number(row)+'xyzw'.indexOf(sw[0]))
 }
 for(const [key,v] of Object.entries(table.extra)){
  if(!Array.isArray(v)||v[0]!=='UnityPerMaterial')continue;
  const data=values.get(key);
  assert.notEqual(data,undefined,key);
  out.set(Array.isArray(data)?data:[data],v[1]/4)
 }
 assert.ok(out.every(Number.isFinite));
 return Array.from(out)
}
module.exports=function svsCloth(sourceRoot){
 const load=file=>read(path.join(sourceRoot,file));
 const layout='18_ShaderValidation/Cloth/';
 const ref=load(layout+'sources.json');
 const routes=load(layout+'routes.json');
 const tables=Object.fromEntries([96,97].map(i=>[i,load(layout+'547/'+i+'.json')]));
 const socks=load(layout+'524/138.json'),transparent=load(layout+'483/97.json');
 const template=load('30_ShaderDelivery/runtime/top.json');
 const images={},garments={};
 function addImage(file,expected){
  const bytes=fs.readFileSync(path.join(sourceRoot,file));
  const digest=createHash('sha256').update(bytes).digest('hex');
  if(expected)assert.equal(digest,expected,file);
  assert.equal(bytes.readUInt32BE(0),0x89504e47);
  images[digest]??=bytes.toString('base64');
  return digest
 }
 const clothing=manifest('cloth-materials').parts;
 const ramp=ref.selected['top/24'].inputs._Lamp;
 const commonRamp=addImage(ramp.file,ramp.sha);
 for(const part of manifest('wardrobe').parts){
  const key=part.slot+'/'+part.selection,spec=clothing[key],meta=ref.materials[key];
  if(!spec)continue;
  const route=routes[key];
  assert.ok(meta&&route,key+' missing reference');
  const {shader,program,reference}=route,code=shader+'/'+program;
  const family=route.compatible&&route.sameBindings?'cloth':code==='524/138'?'socks':code==='483/97'?'transparent':null;
  assert.ok(family&&meta.shader.endsWith('__'+String(shader).padStart(4,'0')+'.json'),key+' unsupported program');
  assert.equal(spec.glb,part.glb);assert.equal(meta.material,spec.source);
  const mt=load(spec.source),caps=reference===97;
  assert.equal(mt.container,spec.cab);assert.equal(mt.pathID,spec.pathID);
  const bindings=load(path.join(path.dirname(spec.source),'TextureBindings.json')).direct;
  const slots=new Map(bindings.filter(row=>row.output).map(row=>[row.slot,row.output]));
  // Map by Unity property name even when the native register indices differ.
  const m=constants(tables[reference],mt);
  // Without the region mask the film amount is zero for every field value.
  assert.ok(!slots.has('_liquidmask')||m.slice(77,82).every(v=>v===0),key+' film mask');
  const extra=spec.textures.clothExtra;
  const aux={ramp:slots.has('_Lamp')?addImage(slots.get('_Lamp')):commonRamp};
  const linear=['ramp','clothNormal'];
  if(extra&&!extra.id)aux.detail2=addImage(extra.source,extra.sha256);
  if(extra?.sourceColorSpace==='linear')linear.push('detail2');
  if(caps){
   assert.ok(spec.textures.clothCapMask?.id,key+' capMask');
   for(let j=1;j<=3;j++){
    const file=slots.get('_Mat_cap_0'+j);
    if(!file||m[[76,75,71][j-1]]===0)continue;
    const registered=Object.values(spec.textures).find(t=>t.source===file);
    if(registered?.sourceColorSpace==='linear')linear.push('cap'+j);
    aux['cap'+j]=addImage(file,registered?.sha256)
   }
  }
  const entry={key,slot:part.slot,m,aux,linear,names:part.meshes.map(row=>row.renderer),material:spec.material,
   rampFallback:!slots.has('_Lamp'),family,shader,program,reference,programHash:route.sha256,
   normal:!!spec.textures.normalMap,detail:!!spec.textures.clothDetail};
  if(family==='socks')entry.socks=constants(socks,mt);
  if(family==='transparent'){
   entry.transparent=constants(transparent,mt,96);
   entry.threshold=spec.floats._ShadowThreshold;
   assert.ok(Number.isFinite(entry.threshold)&&entry.transparent.slice(87,92).every(n=>n===0))
  }
  assert.ok(!garments[spec.glb],key+' duplicate GLB');
  garments[spec.glb]=entry
 }
 assert.deepEqual(Object.values(garments).map(t=>t.key).sort(),Object.keys(clothing).sort());
 const {probe,sh,sun,camera,center,energy,shadow}=template;
 return {garments,images,control:{probe,sh,sun,camera,center,energy,shadow},create:template.presets.material.c}
};
// Additional garments use the same named constant-buffer layout. The base
// shader package stays independently reproducible and binary-identical.
module.exports.constants=constants;
