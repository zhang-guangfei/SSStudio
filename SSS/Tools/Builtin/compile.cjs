// Developer inputs only. Never search installation directories or the user's library.
const fs=require('node:fs'),path=require('node:path');
const {preflight}=require('../../Core/IO/Models/models.mjs');
const {strictJSON,parseProfile,demand}=require('../../Core/Shared/document.mjs');
const {newFoundation}=require('../../Core/Engine/Assembly/foundation.mjs');
const {createHash}=require('node:crypto');
const MiB=1024*1024;

function model(bytes,mode){
 const file=preflight(bytes);
 // Only reachable nodes in the active scene count. A GLB may contain unused meshes.
 const todo=[...(file.scenes[file.scene??0].nodes??[])],visited=new Set();
 while(todo.length){
  const id=todo.pop();
  if(visited.has(id))continue;
  visited.add(id);
  const node=file.nodes[id];
  if(node.mesh!==undefined&&(mode==='world'||file.skins?.[node.skin]?.joints?.length))
   return bytes.toString('base64');
  todo.push(...(node.children??[]))
 }
 throw Error(mode==='skin'?'共享骨架模式需要有效的蒙皮网格。':'默认场景没有可用网格。')
}

module.exports=function compile(dir=path.join(__dirname,'female')){
 const root=path.resolve(dir),folder=fs.lstatSync(root,{throwIfNoEntry:false});
 if(!folder)return null;
 demand(folder.isDirectory()&&!folder.isSymbolicLink()&&path.relative(root,fs.realpathSync.native(root))==='',
  '内置人物目录应为普通目录，不能使用链接。');
 const names=['head.glb','body.glb','profile.json','config.json'];
 const files=new Set(fs.readdirSync(root));
 if(!names.some(name=>files.has(name))){
  demand(![...files].some(name=>/\.(glb|json)$/i.test(name)),'内置人物文件名不符，需要 head.glb 和 body.glb。');
  return null
 }
 for(const key of ['head.glb','body.glb'])demand(files.has(key),'内置人物缺少 '+key+'。');

 function read(name,parse){
  const file=path.join(root,name);
  try{
   const entry=fs.lstatSync(file),binary=name.endsWith('.glb');
   demand(entry.isFile()&&!entry.isSymbolicLink(),'请使用普通文件。');
   demand(entry.size>0&&entry.size<=(binary?128:1)*MiB,'文件为空或超过大小限制。');
   const bytes=fs.readFileSync(file);
   return parse(binary?bytes:new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  }catch(error){throw Error('内置人物 '+name+' · '+error.message,{cause:error})}
 }
 const mode=files.has('config.json')?read('config.json',text=>{
  const config=strictJSON(text);
  demand(config&&Object.keys(config).length===1&&['world','skin'].includes(config.mode),
   '仅支持 mode 为 world 或 skin 的配置。');
  return config.mode
 }):'world';
 const profile=files.has('profile.json')?read('profile.json',text=>{
  demand(JSON.parse(text)?.format==='charaAuto.Profile','需要 charaAuto.Profile 配置。');
  parseProfile(text);
  return text
 }):null;
 const models={},ids={};
 for(const slot of ['head','body'])models[slot]=read(slot+'.glb',bytes=>{
  ids[slot]=createHash('sha256').update(bytes).digest('hex')+'.glb';
  return model(bytes,mode)
 });
 const doc=newFoundation(ids.body,ids.head,profile?parseProfile(profile):null,mode);
 for(const target of [...doc.bindings,...(doc.expressions||[]).flatMap(p=>p.targets)]){
  demand(['head','base'].includes(target.slot),'profile.json 只能关联头部和身体。');
  demand(!(mode==='skin'&&target.slot==='head'&&target.kind&&target.kind!=='morph'),
   'profile.json 共享骨架的骨骼联动应指向 base。')
 }
 return {...models,profile,mode}
};
