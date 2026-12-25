// Aggregate identification only. Read fixed header fields, never object data or pixels.
import fs from 'node:fs';
import path from 'node:path';
const count=(obj,key)=>obj[key]=(obj[key]??0)+1;
const mib=n=>(n/2**20).toFixed(2);
function prefix(file,n){
 const fd=fs.openSync(file,'r');
 try{
  const b=Buffer.alloc(n);return b.subarray(0,fs.readSync(fd,b,0,n,0))
 }finally{fs.closeSync(fd)}
}
// Read only PNG chunk framing. Skip complete payloads and CRC words by length.
// After IEND, identify only a short format tag. No data blocks are decoded.
function pictureKind(file,size){
 const fd=fs.openSync(file,'r');
 try{
  const chunk=Buffer.alloc(8);
  let pos=8;
  for(let i=0;i<2048&&pos+12<=size;i++){
   if(fs.readSync(fd,chunk,0,8,pos)!==8)return 'unknown';
   const len=chunk.readUInt32BE(0);
   pos+=12+len;
   if(pos>size)return 'unknown';
   if(chunk.readUInt32BE(4)!==0x49454e44)continue;
   if(len!==0)return 'unknown';
   if(pos===size)return 'plain';
   const header=Buffer.alloc(5);
   if(fs.readSync(fd,header,0,5,pos)!==5)return 'unknown';
   const length=header[4];
   if(length===0||length>30||pos+5+length>size)return 'unknown';
   const label=Buffer.alloc(length);
   if(fs.readSync(fd,label,0,length,pos+5)!==length)return 'unknown';
   if(label.toString('utf8')==='【SVChara】')return 'person';
   if(label.toString('utf8')==='【SVClothes】')return 'outfit';
   return 'unknown'
  }
  return 'unknown'
 }finally{fs.closeSync(fd)}
}
export function inspectHeaders(){
 const bundles={types:{},versions:{},revisions:{},sizesMatch:0,unreadable:0};
 const models={},defaults={},pictures={dimensions:{},invalid:0,tags:{},dirs:{},female:{},male:{}};
 function store(target,key,size){
  const row=target[key]??={files:0,bytes:0};row.files++;row.bytes+=size;
  return row
 }
 function check(root,file,ext,bytes){
  const [area,scope,section,subdir]=path.relative(root,file).split(path.sep);
  if(area==='abdata'&&scope==='chara'){
   const group=section.match(/^(ao|bo|co|etc|mt)(?=[_0-9.-])/i)?.[1];
   const k=['body','clothes','hand','head','thumb'].includes(section)?section:group?'根层前缀 '+group:'其他';
   store(models,k,bytes)
  }
  if(area==='abdata'&&ext==='.unity3d'){
   let b;try{b=prefix(file,80)}catch{bundles.unreadable++;return}
   if(b.length<24||b.toString('latin1',0,8)!=='UnityFS\0'){count(bundles.types,'other');return}
   count(bundles.types,'UnityFS');
   count(bundles.versions,b.readUInt32BE(8));
   const engineEnd=b.indexOf(0,12);
   if(engineEnd<12)return;
   const end=b.indexOf(0,engineEnd+1);
   if(end<engineEnd+1||end+9>b.length)return;
   const rev=b.toString('latin1',engineEnd+1,end);
   count(bundles.revisions,/^\d+[\w.]{1,30}$/.test(rev)?rev:'other');
   if(b.readBigUInt64BE(end+1)===BigInt(bytes))bundles.sizesMatch++
  }
  if(area==='DefaultData'&&ext==='.png'){
   const kind=['chara','coordinate'].includes(section)?section:'其他';
   const key=/^[0-3]$/.test(scope)?scope:'公共与其他';
   const row=store(defaults,key,bytes);
   count(row,kind);
   let b;try{b=prefix(file,24)}catch{pictures.invalid++;return}
   if(b.length<24||b.readBigUInt64BE(0)!==0x89504e470d0a1a0an||b.toString('latin1',12,16)!=='IHDR'){pictures.invalid++;return}
   const d=b.readUInt32BE(16)+' × '+b.readUInt32BE(20);
   count(pictures.dimensions,d);count(row.dimensions??={},d);
   let tag;
   try{tag=pictureKind(file,bytes)}catch{tag='unknown'}
   if(['female','male'].includes(subdir)){count(row[subdir]??={},tag);count(pictures[subdir],tag)}
   count(row.tags??={},tag);count(pictures.tags,tag);count(pictures.dirs[kind]??={},tag)
  }
 }
 function rows(){
  const list=obj=>Object.entries(obj).sort((a,b)=>b[1]-a[1]).map(([k,v])=>'「'+k+'」'+v+' 个').join('、')||'无';
  return ['','## 文件头核对','',
   '仅对 abdata 的 .unity3d 文件读取最多 80 字节，对 DefaultData 的 PNG 读取尺寸、各块长度和类型，跳过图像载荷，再检查结束块后是否带有短格式标签。未解压容器或图片、未读取卡片参数、姓名或程序代码。','',
   '- 容器标识统计为 '+list(bundles.types)+'。可读的文件头版本为 '+list(bundles.versions)+'。引擎修订字段为 '+list(bundles.revisions)+'。',
   '- 其中 '+bundles.sizesMatch+' 个容器的声明长度与实际字节数相同。读取失败 '+bundles.unreadable+' 个。长度一致只验证外层长度。',
   '- 图片头的像素宽高统计为 '+list(pictures.dimensions)+'。'+pictures.invalid+' 个未能识别为标准 PNG 头。','',
   '### 人物资源目录','','根层文件按文件名前缀统计，子目录按目录名统计。前缀含义未做推断。','',
   '| 分区 | 文件 | MiB | 占该目录字节数 |','| --- | ---: | ---: | ---: |',
   ...Object.entries(models).sort((a,b)=>b[1].bytes-a[1].bytes).map(([k,v])=>'| '+k+' | '+v.files+' | '+mib(v.bytes)+' | '+(100*v.bytes/Object.values(models).reduce((n,x)=>n+x.bytes,0)).toFixed(1)+'% |'),
   '','### 默认数据的 PNG 分布','',
   '| 目录 | chara | coordinate | 其他 | 合计 | MiB |','| --- | ---: | ---: | ---: | ---: | ---: |',
   ...Object.entries(defaults).map(([k,v])=>'| '+k+' | '+(v.chara||0)+' | '+(v.coordinate||0)+' | '+(v['其他']||0)+' | '+v.files+' | '+mib(v.bytes)+' |'),
   '','### PNG 结束块后的格式标识','',
   '| 目录 | SVChara | SVClothes | 无附加数据 | 其他或未识别 |','| --- | ---: | ---: | ---: | ---: |',
   ...Object.entries(defaults).map(([name,v])=>[name,v.tags||{}]).concat([['全部',pictures.tags]]).map(([k,t])=>'| '+k+' | '+(t.person||0)+' | '+(t.outfit||0)+' | '+(t.plain||0)+' | '+(t.unknown||0)+' |'),
   '','### 按目录与标识交叉核对','',
   '下表以目录标签分类，统计带有相应格式标识的 PNG。未读取卡内的个人信息或性别字段。','',
   '| 分组 | female 人物 | female 搭配 | male 人物 | male 搭配 |','| --- | ---: | ---: | ---: | ---: |',
   ...Object.entries(defaults).filter(([,v])=>v.female||v.male).concat([['全部',pictures]]).map(([k,v])=>'| '+k+' | '+(v.female?.person||0)+' | '+(v.female?.outfit||0)+' | '+(v.male?.person||0)+' | '+(v.male?.outfit||0)+' |'),
   '','SVChara 和 SVClothes 仅指外层人物卡与搭配卡标签。这里未解析数据块、检查图片解码、验证卡片完整性或启动原游戏。已确认的文件格式不能证明创建页面首先读取哪一张卡。文件夹 0 与 SSS 中规划的 0000 并无已证实的对应关系。','',
   'SSS 的登记粒度为源文件、部件记录和装配引用。即使外层容器的标识与长度均符合预期，也不能把容器数当作网格、材质或可装配部件数。']
 }
 return {check,rows,report:{bundles,models,defaults,pictures}}
}
