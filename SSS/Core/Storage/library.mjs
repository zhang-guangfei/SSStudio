import {demand,validId,parseProject,serializeProject,references,resourceChannels} from '../Shared/document.mjs';
import {inspectFile,extension,mimeFor,shortName} from '../Automation/Validation/inspection.mjs';
import {readCard} from '../IO/Cards/cards.mjs';
import {PartCatalog} from '../Engine/Assembly/parts.mjs';

const encoder=new TextEncoder();
const utf=text=>encoder.encode(text);
export async function sha(blob){
 const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
 return Array.from(new Uint8Array(bytes),c=>c.toString(16).padStart(2,'0')).join('')
}
function envelope(text,blob){
 const data=utf(text),head=new DataView(new ArrayBuffer(4));
 head.setUint32(0,data.length);
 return new Blob([head,data,blob],{type:'application/octet-stream'})
}
async function api(path,body,extra={}){
 let res;
 try{
  res=await fetch('/api/'+path,body?{method:'POST',body,headers:{'X-CharaAuto':'1',...extra}}:{cache:'no-store'})
 }catch{throw Error('无法连接本机资料库，请检查 charaAuto 是否仍在运行。')}
 if(!res.ok)throw Error((await res.json().catch(()=>null))?.error||'读取资料失败 · '+res.status);
 return res
}
const server={
 async list(){return (await api('catalog')).json()},
 async startingPoint(){return (await api('default')).json()},
 async pin(id,expected){
  const headers=expected===undefined?{}:{'X-Default-Revision':expected||'none'};
  return (await api('default',id||'clear',headers)).json()
 },
 async put(record,file){return (await api('assets/'+record.id,envelope(JSON.stringify(record),file))).json()},
 async object(id){return (await api('assets/'+id)).blob()},
 async record(id){return (await api('records/'+id)).json()},
 async version(id){return (await api('projects/'+id)).text()},
 async portrait(id){return (await api('cards/'+id)).blob()},
 async commit(name,text,png,head){return (await api('save',envelope(text,png),{'X-Parent':head||'new'})).json()}
};
const request=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
const done=tx=>new Promise((resolve,reject)=>{
 tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||Error('写入被取消。'))
});
async function browserStore(){
 const open=indexedDB.open('charaAuto.Local.3',1);
 open.onupgradeneeded=()=>{for(const key of ['records','objects','versions','projects','cards','state'])open.result.createObjectStore(key)};
 const db=await request(open);
 const get=(key,id)=>request(db.transaction(key).objectStore(key).get(id));
 const summary=({info,...rest})=>rest;
 return {
  async startingPoint(){return {file:'',bytes:0,revision:(await get('state','defaultRevision'))??''}},
  async pin(id,expected){
   const tx=db.transaction(['state','versions'],'readwrite'),state=tx.objectStore('state');
   const current=(await request(state.get('defaultRevision')))??'';
   demand(expected===undefined||current===expected,'其他窗口已更改默认人物，请关闭面板后重试。');
   if(id)demand(await request(tx.objectStore('versions').get(id)),'未找到可用的角色版本。');
   state.put(id,'defaultRevision');await done(tx);
   return {revision:id}
  },
  async list(){
   const tx=db.transaction(['records','versions','state']);
   const [assets,items,current]=await Promise.all([request(tx.objectStore('records').getAll()),request(tx.objectStore('versions').getAll()),request(tx.objectStore('state').get('head'))]);
   const map=new Map(items.map(v=>[v.id,v])),versions=[],issues=[];
   for(let id=current;id;){
    const v=map.get(id);
    if(!v){issues.push('版本索引不完整。');break}
    versions.push(v);map.delete(id);id=v.parent
   }
   return {assets:assets.map(summary),versions,head:current||'',issues}
  },
  async put(record,file){
   const tx=db.transaction(['records','objects'],'readwrite'),records=tx.objectStore('records');
   const old=await request(records.get(record.id));
   if(!old){records.put(record,record.id);tx.objectStore('objects').put(file.slice(0),record.id)}
   await done(tx);return summary(old||record)
  },
  object:id=>get('objects',id),record:id=>get('records',id),version:id=>get('projects',id),portrait:id=>get('cards',id),
  async commit(name,text,png,head){
   const id=crypto.randomUUID().replaceAll('-',''),date=new Date().toISOString();
   const item={id,name,parent:head,date,digest:await sha(new Blob([text])),cardDigest:await sha(png)};
   const tx=db.transaction(['versions','projects','cards','state'],'readwrite'),state=tx.objectStore('state');
   if((await request(state.get('head'))||'')!==head){tx.abort();throw Error('另一个窗口已保存新版本，请导出当前装配单后刷新。')}
   tx.objectStore('versions').add(item,id);tx.objectStore('projects').add(text,id);
   tx.objectStore('cards').add(png,id);state.put(id,'head');await done(tx);
   return item
  }
 }
}
export class Library {
 constructor(){
  // The loopback development server has no native asset or save API.
  this.local=location.protocol==='file:'||(typeof __CA_DEV__!=='undefined'&&__CA_DEV__);
  this.parts=new PartCatalog();
  this.assets=new Map();this.versions=[];this.head='';this.issues=[];
 }
 async init(){
  this.storage=this.local?await browserStore():server;
  await this.refresh();this.head=this.latest
 }
 async runtime(){
  demand(!this.local,'单文件版请从本地选择 ZIP 运行包。');
  return (await api('runtime')).blob()
 }
 async startingPoint(){
  const info=await this.storage.startingPoint();
  const {revision,file,bytes}=info;
  demand(typeof revision==='string'&&(!revision||/^[a-f0-9]{32}$/.test(revision))&&
   ['', 'default.glb','default.sss.zip'].includes(file)&&!(revision&&file)&&
   Number.isSafeInteger(bytes)&&(file?bytes>0&&bytes<=(file.endsWith('.glb')?128:256)*1024*1024:bytes===0),
   '默认人物记录无效，请重新指定。');
  if(revision)demand(this.versions.some(v=>v.id===revision),'默认人物版本不存在，请重新指定。');
  return info
 }
 async startingFile({file,bytes}){
  demand(!this.local&&file,'请选择默认人物文件。');
  const blob=await (await api('default/file')).blob();
  const type=file==='default.glb'?'model/gltf-binary':'application/zip';
  demand(blob.size===bytes&&blob.type===type,'默认文件已经改变，请重新载入。');
  return new File([blob],file,{type})
 }
 async pin(id,expected){
  if(id){
   const doc=await this.version(id);
   await this.portrait(id);
   if(this.local)for(const key of references(doc))await this.file(key)
  }
  const result=await this.storage.pin(id,expected);
  demand(result.revision===id,'默认人物设置未保存。')
 }
 async refresh(){
  const {assets,versions,head,issues}=await this.storage.list();
  this.assets=new Map(assets.map(r=>[r.id,r]));this.latest=head;this.versions=versions;this.issues=issues
 }
 async prepare(file,kind,provenance=null){
  demand(file.size>0&&file.size<=128*1024*1024,'源文件为空或大于 128 MiB。');
  const ext=extension(file.name),id=(await sha(file))+'.'+ext;
  demand(validId(id),'不支持此格式。');
  const prior=this.assets.get(id);
  if(prior){
   demand(prior.kind===kind,'相同文件已经以其他类型登记。');
   await this.file(id);
   return {record:prior,reused:true}
  }
  const {stats,info,data}=await inspectFile(file,kind);
  if(provenance)info.provenance=provenance;
  const record={format:'charaAuto.Asset/1',id,name:shortName(file.name,240)||'resource.'+ext,
   kind,bytes:file.size,created:new Date().toISOString(),stats,info,origin:provenance?'sss-runtime':'user-file'};
  demand(utf(JSON.stringify(record)).length<=12*1024*1024,'该文件的结构登记超过 12 MiB，请拆分部件。');
  return {file,record,data,reused:false}
 }
 async add(file,kind){return this.register(await this.prepare(file,kind))}
 async register(item){
  if(item.reused)return item;
  const {file,record,data}=item,{id,kind}=record;
  const saved=await this.storage.put(record,file);
  demand(saved.id===id&&saved.kind===kind&&saved.bytes===file.size,'回读登记记录失败。');
  this.assets.set(saved.id,saved);return {record:saved,data,reused:false}
 }
 async file(id,kind){
  const item=this.assets.get(id);
  demand(validId(id)&&item&&(!kind||kind===item.kind),'找不到所需资产 · '+String(id).slice(0,12));
  const blob=await this.storage.object(id),ext=extension(id);
  demand(blob?.size===item.bytes&&await sha(blob)===id.slice(0,64),'原件校验失败 · '+item.name);
  const name=extension(item.name)===ext?item.name:item.name+'.'+ext;
  return new File([blob],name,{type:mimeFor(ext)})
 }
 async record(id){
  demand(validId(id)&&this.assets.has(id),'没有找到登记表。');
  const item=await this.storage.record(id);
  demand(item?.id===id,'资产登记编号不匹配。');return item
 }
 check(doc){
  const missing=references(doc).filter(id=>!this.assets.has(id));
  demand(!missing.length,'缺少 '+missing.length+' 份原件，请先向资产库登记对应文件 · '+missing.map(id=>id.slice(0,10)+'.'+extension(id)).join('、'));
  for(const p of doc.parts)demand(this.assets.get(p.asset)?.kind==='model','部件类型与文件不符。');
  for(const p of doc.parts)for(const m of Object.values(p.materials))for(const k of resourceChannels)
   if(m[k])demand(this.assets.get(m[k])?.kind==='texture','材质通道必须引用已登记的贴图。');
  if(doc.card)demand(this.assets.get(doc.card)?.kind==='card','底卡类型与文件不符。');
  if(doc.profile)demand(this.assets.get(doc.profile)?.kind==='profile','联动表类型与文件不符。')
 }
 async version(id){
  const entry=this.versions.find(v=>v.id===id);
  demand(entry&&/^[a-f0-9]{32}$/.test(id),'没有找到该版本。');
  const text=await this.storage.version(id);
  demand(await sha(new Blob([text]))===entry.digest,'版本校验失败。');
  const doc=parseProject(text);this.check(doc);return doc
 }
 async portrait(id){
  const entry=this.versions.find(v=>v.id===id);
  demand(entry&&/^[a-f0-9]{32}$/.test(id),'没有找到该版本。');
  const file=await this.storage.portrait(id);
  demand(file&&await sha(file)===entry.cardDigest,'角色卡校验失败。');
  return file
 }
 async save(doc,png){
  demand(doc.parts.length>0,'保存前请先装入模型。');this.check(doc);
  const text=serializeProject(doc);
  demand(serializeProject(await readCard(png))===text,'卡片与装配记录不一致。');
  if(this.local)for(const id of references(doc))await this.file(id);
  const result=await this.storage.commit(doc.name,text,png,this.head);
  this.versions.unshift(result);this.head=this.latest=result.id;
  return result
 }
}
