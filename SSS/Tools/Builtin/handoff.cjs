// Prepare the submitted files for hand-off. The reference index supplies
// labels and dimensions only. It never supplies image or geometry data.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {unzipSync}=require('three/addons/libs/fflate.module.js');
const {preflight}=require('../../Core/IO/Models/models.mjs');
const {PNG}=require('pngjs');
const root=path.resolve(__dirname,'../../..');
const source=path.join(root,'SSS/abdata/source');
const out=path.join(source,'handoff/0000');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const zip=fs.readFileSync(path.join(source,'models/0000/edited/samples.zip'));
assert.equal(sha(zip),'9b7e3498d2f91bcf5d114a1508b69ab8c74f91ca6495d307fd74fc8514a4ae5e');
const entries=unzipSync(zip);
const refs=require('../Calibration/references.json');
const labels={head:'头部',body:'身体',hair:'侧发',top:'上衣'};
const packages=[],textures=new Map(),files=new Map();
const key=t=>t.cab.toLowerCase()+':'+t.pathID;
const unique=values=>[...new Set(values)];
const first=new Set(['cf_face_00_t','cf_face_00_mc','cf_body_00_t','cf_eye_01','cf_eye_white_00_00',
 'cf_eyepipil_00','cf_eyebrow_00','cf_eyelash_up_03','cf_eyelash_dw_00','cf_eyelid_01_00',
 'cf_hair_s_01_00_mc','t_cf_top_dirndltops00_mc']);
function note(id,part,usage,material=null){
 const info=refs.objects[id];
 assert.equal(info.kind,'Texture2D');
 assert.match(info.name,/^[A-Za-z0-9_]+$/);
 const row=textures.get(id)??{id,part,name:info.name,width:info.width,height:info.height,
  file:'02_textures/'+part+'/'+info.name+'.png',status:first.has(info.name)?'优先补充':'按需补充',uses:[]};
 row.uses.push({part,material,usage});
 textures.set(id,row);
 return row
}
for(const part of Object.keys(labels)){
 const bytes=Buffer.from(entries[part+'.glb']),side=Buffer.from(entries[part+'.json']);
 const g=preflight(bytes),data=JSON.parse(side);
 assert.equal(data.bytes,bytes.length);
 assert.deepEqual(g.materials.map(m=>m.extras),data.materials);
 assert.deepEqual(g.meshes.map(m=>m.name),data.renderers.map(m=>m.mesh));
 files.set('01_models/'+part+'.glb',bytes);
 files.set('01_models/'+part+'.json',side);
 // Root names and even local object IDs can be duplicated across bundles.
 const roots=refs.roots.filter(r=>r.name===data.root&&r.id===data.rootGameObjectID&&refs.files[r.cab].bundle===data.bundle);
 assert.equal(roots.length,1);
 const prefab=roots[0],rid=prefab.cab+':'+prefab.id;
 for(const [i,r] of data.renderers.entries()){
  const renderers=prefab.renderers.filter(v=>v.node===r.renderer&&v.mesh===prefab.cab+':'+r.pathID);
  assert.equal(renderers.length,1,r.mesh);
  for(const primitive of g.meshes[i].primitives)assert.ok(renderers[0].materials.includes(key(g.materials[primitive.material].extras)))
 }
 for(const mat of g.materials){
  const info=refs.objects[key(mat.extras)];
  assert.equal(info.name,mat.name);
  for(const [slot,t] of Object.entries(mat.extras.textures)){
   assert.ok(info.slots.some(s=>s.slot===slot&&s.texture===key(t)),slot);
   const row=note(key(t),part,slot,mat.name);
   if(slot!=='_Create_main_texture'||!mat.pbrMetallicRoughness?.baseColorTexture)continue;
   const image=g.images[g.textures[mat.pbrMetallicRoughness.baseColorTexture.index].source];
   assert.equal(image.name,row.name);
   assert.equal(image.mimeType,'image/png');
   const view=g.bufferViews[image.bufferView],offset=28+bytes.readUInt32LE(12)+(view.byteOffset||0);
   const png=bytes.subarray(offset,offset+view.byteLength);
   const decoded=PNG.sync.read(png);
   assert.deepEqual([decoded.width,decoded.height],[row.width,row.height]);
   files.set(row.file,png);
   row.status='已内嵌';row.sha256=sha(png)
  }
 }
 const rows=refs.catalog.filter(r=>r.normal.includes(rid)&&r.bundle===data.bundle);
 assert.equal(rows.length,1);
 const {category,id,inputs}=rows[0];
 for(const input of inputs){
  assert.equal(input.candidates.length,1);
  assert.equal(note(input.candidates[0],part,'目录 · '+input.role).name,input.name)
 }
 packages.push({part,prefab:data.root,category,id,totals:data.totals})
}
const records=[...textures.values()];
assert.equal(new Set(records.map(t=>t.file)).size,records.length);
const references=require('../../abdata/source/manifests/blender-0000.json');
for(const file of references.files.filter(f=>f.kind==='user-upload'&&f.path.startsWith('reference/0000/'))){
 const bytes=fs.readFileSync(path.join(source,file.path));
 assert.equal(sha(bytes),file.sha256);
 files.set('04_reference/'+path.basename(file.path),bytes)
}
const counts={direct:records.filter(t=>t.uses.some(u=>u.material)).length,
 catalogOnly:records.filter(t=>t.uses.every(u=>!u.material)).length,
 embedded:records.filter(t=>t.sha256).length,first:records.filter(t=>t.status==='优先补充').length};
assert.deepEqual(counts,{direct:37,catalogOnly:4,embedded:1,first:12});
const manifest={source:'samples.zip',sha256:sha(zip),counts,packages,textures:records,
 files:[...files].map(([file,bytes])=>({file,bytes:bytes.length,sha256:sha(bytes)}))};
files.set('manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
const csv=[['状态','部件','建议相对路径','宽','高','材质或目录字段']];
for(const t of records.slice().sort((a,b)=>Number(b.status==='优先补充')-Number(a.status==='优先补充'))){
 csv.push([t.status,labels[t.part],t.file,t.width,t.height,unique(t.uses.map(u=>u.usage)).join(' / ')])
}
files.set('贴图清单.csv',Buffer.from('\ufeff'+csv.map(row=>row.map(cell=>'"'+String(cell).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n'));
files.set('03_preset/说明.txt',Buffer.from('如有对应的默认预设，可在这里放原始 PNG 角色卡、材质配色、参数配置、灯光与姿势文件。截图和预览卡不能代替原始参数。\r\n'));
files.set('README.txt',Buffer.from([
 'charaAuto 0000 素材交接',
 '',
 '01_models  内含上传的四份 GLB 和同名 JSON。若有匹配预设的前发、后发、下装或鞋子，可在这里增加独立分件。',
 '02_textures  上衣底图已从上传的 top.glb 原样分离。其余贴图请参照贴图清单.csv，优先补充前 12 项。保留透明通道和原分辨率。',
 '03_preset  可放原始角色卡、参数、材质和灯光配置。',
 '04_reference  两张上传的研究图板，仅用于对照。',
 '',
 '清单是当前四个分件的静态引用快照。37 个直接引用对象和 4 个目录额外对象中，只有 1 个带实际图像。不同部件的同名图像需按子目录分开保存。静态引用不能证明每项均参与最终渲染。',
 'manifest.json 保留来源摘要和原始引用关系。已上传的内容不必重复提交。补充后可以只压缩新增素材，保留相对路径。此目录不会自动修改当前人物。'
].join('\r\n')+'\r\n'));
// Preflight every destination before writing. Never replace the user's edits.
for(const [file,bytes] of files){
 const dst=path.resolve(out,file);
 assert.ok(dst.startsWith(out+path.sep));
 for(let p=dst;p!==source;p=path.dirname(p))assert.ok(!fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink(),p);
 if(fs.existsSync(dst))assert.equal(sha(fs.readFileSync(dst)),sha(bytes),'保留已有改动，停止写入 '+file)
}
for(const part of Object.keys(labels))fs.mkdirSync(path.join(out,'02_textures',part),{recursive:true});
for(const [file,bytes] of files){
 const dst=path.join(out,file);
 fs.mkdirSync(path.dirname(dst),{recursive:true});
 if(!fs.existsSync(dst))fs.writeFileSync(dst,bytes,{flag:'wx'});
 assert.equal(sha(fs.readFileSync(dst)),sha(bytes))
}
console.log(out,counts,files.size+' files checked')
