// Transfer one assembly with only the source objects that it references.
import {zipSync} from 'three/addons/libs/fflate.module.js';
import {archive,openRuntime} from './runtime-package.mjs';
import {demand,references,serializeProject,parseProject,strictJSON} from '../../Shared/document.mjs';
import {sha} from '../../Storage/library.mjs';
import {extension,mimeFor,shortName} from '../../Automation/Validation/inspection.mjs';
import {readCard} from '../Cards/cards.mjs';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const MiB=1024*1024,limit=256*MiB;
const kindFor=(id,doc)=>id===doc.card?'card':id===doc.profile?'profile':/\.(glb|gltf|obj)$/.test(id)?'model':'texture';
export async function pack(lib,doc,card){
 lib.check(doc);
 demand(doc.parts.length,'请先载入模型。');
 const files={'assembly.json':encoder.encode(serializeProject(doc)),'card.png':new Uint8Array(await card.arrayBuffer())};
 const records=references(doc).map(id=>{
  const {name,kind,bytes}=lib.assets.get(id);
  return {id,name,kind,bytes}
 });
 const total=records.reduce((n,r)=>n+r.bytes,0);
 demand(total+files['assembly.json'].length+card.size+MiB<=limit,'移交包最多 256 MiB，请分开备份原件和装配单。');
 files['manifest.json']=encoder.encode(JSON.stringify({format:'charaAuto.Transfer',version:1,records},null,2));
 for(const {id} of records)files['sources/'+id]=new Uint8Array(await (await lib.file(id)).arrayBuffer());
 return new Blob([zipSync(files,{level:0})],{type:'application/zip'})
}
export async function unpack(file,lib){
 demand(file.size>=22&&file.size<=limit,'请选择 256 MiB 以内的 charaAuto 移交包。');
 const data=new Uint8Array(await file.arrayBuffer());
 const content=archive(data,null),seen=new Set(Object.keys(content));
 if(content['manifest.json']&&strictJSON(decoder.decode(content['manifest.json'])).format==='SSS.RuntimeBundle')return openRuntime(file,lib,content);
 for(const key of ['manifest.json','assembly.json','card.png'])demand(content[key],'移交包缺少 '+key);
 const doc=parseProject(decoder.decode(content['assembly.json']));
 const list=strictJSON(decoder.decode(content['manifest.json']));
 demand(list?.format==='charaAuto.Transfer'&&list.version===1&&Array.isArray(list.records),'移交包索引有误。');
 const ids=references(doc);
 demand(doc.parts.length>0&&seen.size===ids.length+3&&ids.length===list.records.length,'移交包的资源数量不符。');
 const png=new File([content['card.png']],'card.png',{type:'image/png'});
 demand(serializeProject(await readCard(png))===serializeProject(doc),'角色卡与装配单不匹配。');
 const pending=[];
 for(const [i,id] of ids.entries()){
  const record=list.records[i],bytes=content['sources/'+id],ext=extension(id);
  demand(record?.id===id&&record.kind===kindFor(id,doc)&&bytes?.length===record.bytes,'文件登记与资源不符。');
  const name=shortName(record.name).replace(/[\\/:*?"<>|]/g,'_');
  const dataFile=new File([bytes],extension(name)===ext?name:id,{type:mimeFor(ext)});
  demand(await sha(dataFile)===id.slice(0,64),'移交包原件校验失败 · '+dataFile.name);
  pending.push([dataFile,record.kind])
 }
 for(const [source,kind] of pending)await lib.add(source,kind);
 return doc
}
