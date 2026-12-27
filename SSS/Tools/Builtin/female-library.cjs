// Optional extension of the 0000 catalog. Keep the published starter IDs intact.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../../abdata'),dir=path.join(root,'standard');
const index=path.join(root,'source/manifests/female-0000.json');
const hash=b=>createHash('sha256').update(b).digest('hex');
const target=id=>{
 assert.match(id,/^[a-f0-9]{64}\.(glb|png)$/);
 return path.join(dir,id.endsWith('.glb')?'meshes':'textures',id)
};
function read(id){
 const b=fs.readFileSync(target(id));
 assert.equal(hash(b),id.slice(0,64));
 return b
}
function save(b,ext){
 const id=hash(b)+ext;
 if(!fs.existsSync(target(id)))fs.writeFileSync(target(id),b,{flag:'wx'});
 else read(id);
 return id
}
function build(){
 const src=JSON.parse(fs.readFileSync(path.join(dir,'female/source.json')));
 const {albedo,outline}=require('./hair.cjs');
 const {preflight}=require('../../Core/IO/Models/models.mjs');
 const {references}=require('../../Core/Shared/document.mjs');
 const files=new Set(),parts=[],maps={};
 for(const r of src.hair){
  const {slot,selection,position,name,textures:t,icon}=r;
  const key=slot+'/'+selection;
  maps[key]={mask:t._Hair_color_mask,detail:t._md_01};
  for(const id of Object.values(maps[key]))files.add(id);
  if(!r.glb)continue;
  const model=outline(read(r.glb),.00034),g=preflight(model);
  assert.equal(g.meshes.length,r.meshes.length);
  const map=save(albedo(k=>t[k]?read(t[k]):null,[.385342538,.283009171,.246782228],
   {skin:[1,.883376002,.845833897],start:[.259278268,.315686166,.320928305],end:[.488405854,.488405854,.488405854]}),'.png');
  const materials={};
  for(const [i,mat] of r.materials.entries()){
   materials[i]=i===1?{role:'standard',color:'#352027',unlit:true,side:0}:
    /gom|_acs/.test(mat)?{role:'standard',color:'#4a3044',roughness:.8,side:2}:
    {role:'hair',map,roughness:.94,side:2,hairGloss:t._Highlight_texture,hairRamp:t._Lamp,
     hairCap:t._Mat_cap,hairExtra:t._md_02,glossColor:'#a58a8a'}
  }
  const p={slot,asset:save(model,'.glb'),visible:true,mode:'socket',anchor:'cf_s_headlink',sculpt:null,
   position,rotation:[0,0,0],scale:1,morphs:{},materials,hidden:[],prefab:'samples.'+slot.toLowerCase()};
  parts.push({slot,selection,name,icon,p});
  for(const id of references({parts:[p]}))files.add(id)
 }
 for(const id of files)read(id);
 assert.equal(parts.length,86);
 const out={version:1,parts,files:[...files],maps};
 fs.writeFileSync(index+'.tmp',JSON.stringify(out));
 fs.renameSync(index+'.tmp',index);
 console.log(parts.length,'added hairstyles,',files.size,'validated files')
}
function extend(looks,catalog){
 if(!fs.existsSync(index))return;
 const labels=require('../../DefaultData/Character/0000/female-zh.json');
 const data=JSON.parse(fs.readFileSync(index));
 assert.equal(data.version,1);
 const keys=new Set(looks.catalog.map(r=>r.slot+'/'+r.selection));
 for(const {icon,...r} of data.parts){
  const key=r.slot+'/'+r.selection;
  assert(!keys.has(key),'Duplicate hair selection '+key);
  keys.add(key);
  r.sourceName=r.name;
  r.name=labels[r.slot][r.selection]??r.sourceName;
  looks.catalog.push(r);
  looks.previews[key]={icon}
 }
 const pigments=catalog('female-pigments');
 for(const r of looks.catalog){
  const pigment=pigments[r.slot+'/'+r.selection];
  if(pigment)for(const m of Object.values(r.p.materials))if(m.role==='hair')m.hairPigment=pigment
 }
 const surfaces=catalog('female-surfaces'),{PNG}=require('pngjs');
 const pixels=r=>{
  if(!r.asset)return;
  const {width,height,data}=PNG.sync.read(read(r.asset));
  Object.assign(r,{width,height,pixels:require('node:zlib').deflateSync(data).toString('base64')})
 };
 pixels(surfaces.eyeShade);
 surfaces.nailMaps={};
 for(const group of Object.values(surfaces.nails))for(const r of Object.values(group)){
  if(surfaces.nailMaps[r.map])continue;
  const layer=surfaces.nailMaps[r.map]={asset:r.map};
  pixels(layer)
 }
 for(const [id,row] of Object.entries(surfaces.paint)){
  row.sourceName=row.name;row.name=labels.paint[id]??row.sourceName;
  pixels(row)
 }
 looks.female=surfaces;
 const sourceMaps=new Set(Object.values(data.maps).flatMap(Object.values));
 for(const id of [...data.files.filter(id=>!sourceMaps.has(id)),...Object.values(pigments)]){
  if(looks.files[id])continue;
  const entry=looks.files[id]={name:id,kind:id.endsWith('.glb')?'model':'texture'};
  Object.defineProperties(entry,{readBytes:{value:()=>read(id)},content:{get:()=>read(id).toString('base64')}})
 }
}
module.exports={extend};
if(require.main===module)build();
