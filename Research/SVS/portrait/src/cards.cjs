// 从三张显式指定的人物卡只读迁移形状参数。无需启动游戏，无第三方依赖。
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {Document,defs,fromBytes}=require('../../studio/js/model.js');
const {MAX}=require('../../studio/js/codec.js');
const dir=path.resolve(__dirname,'../data'),ids=['base','A','B'];
const faces=[...defs.values()].filter(f=>f.area==='face');
const keys=[...defs.keys()];
function check(condition,reason){if(!condition)throw Error(reason)}
function source(file,label){
 const stat=fs.statSync(file);
 check(stat.isFile()&&stat.size<=MAX,label+' 应为支持的人物卡');
 const doc=fromBytes(fs.readFileSync(file));
 check(doc.person&&doc.card.shapes.size===keys.length,label+' 缺少人物形状');
 // 只向后续代码返回数值，缩略图、卡片结构、姓名等都不进入输出对象。
 return Object.fromEntries(keys.map(k=>[k,doc.get(k)]))
}
function preset(values){
 const d=new Document();
 d.apply(Object.entries(values),'导入形状');
 return d.preset(false)+'\n'
}
function dictionary(samples){
 return Object.fromEntries(faces.map(({key,id,name,group})=>[
  key,{id,name,group,...Object.fromEntries(ids.map(label=>[label,samples[label][key]]))}
 ]))
}
function validate(label,text,original){
 const d=new Document();d.importPreset(text);
 const obj=JSON.parse(text);
 check(obj.format==='SSStudio.Shape'&&obj.version===1&&obj.mode==='all'&&
       Object.keys(obj.values).length===97,label+' 格式或字段数量错误');
 for(const k of keys){
  const v=obj.values[k];
  check(Number.isFinite(v)&&v>=0&&v<=1&&Object.is(v,Math.fround(v))&&Object.is(v,d.get(k)),label+' 回读精度不一致 '+k);
  if(original)check(Object.is(v,original[k]),label+' 与原卡不同 '+k)
 }
 // 规范格式不得夹带额外字段。
 check(d.preset(false)+'\n'===text,label+' 未按规范格式保存');
 return obj.values
}
function run(){
 const args=process.argv.slice(2),readOnly=args[0]==='--check';
 if(readOnly)args.shift();
 check(args.length===3||(readOnly&&!args.length),'用法  node portrait/src/cards.cjs [--check] 原厂000.png A.png B.png，或仅指定 --check');
 check(keys.length===97&&faces.length===53&&faces.every(f=>f.key==='face'+f.id),'形状字段定义已变化');
 const originals=args.length?Object.fromEntries(ids.map((label,i)=>[label,source(args[i],label)])):null;
 if(!readOnly){
  const outputs=new Map();
  // 所有输入先完成校验和精确回读，再写入本目录下固定的四个数据文件。
  for(const label of ids){
   const text=preset(originals[label]);
   validate(label,text,originals[label]);outputs.set(label+'.json',text)
  }
  outputs.set('face-fields.json',JSON.stringify(dictionary(originals),null,2)+'\n');
  fs.mkdirSync(dir,{recursive:true});
  check(fs.realpathSync(dir)===dir,'数据输出目录不能是链接');
  for(const name of outputs.keys()){
   const stat=fs.lstatSync(path.join(dir,name),{throwIfNoEntry:false});
   check(!stat||stat.isFile()&&stat.nlink===1,'输出目标不能是链接或目录')
  }
  for(const [name,text]of outputs)fs.writeFileSync(path.join(dir,name),text,'utf8')
 }
 const read=name=>fs.readFileSync(path.join(dir,name),'utf8').replace(/\r\n/g,'\n');
 const samples=Object.fromEntries(ids.map(label=>[label,validate(label,read(label+'.json'),originals?.[label])]));
 check(read('face-fields.json')===JSON.stringify(dictionary(samples),null,2)+'\n','面部字段字典不一致');
 const changed=(a,b)=>keys.filter(k=>!Object.is(samples[a][k],samples[b][k]));
 console.log(JSON.stringify({readOnly,originalsChecked:!!originals,presets:3,fieldsPerPreset:keys.length,
  importedValues:ids.length*keys.length,faceFields:faces.length,faceValues:faces.length*ids.length,
  changed:{baseToA:changed('base','A'),baseToB:changed('base','B'),AtoB:changed('A','B')}},null,2))
}
try{run()}catch(error){
 console.error(error.code?'文件读写失败 '+error.code:error.message);process.exitCode=1
}
