// Read-only, aggregate directory and format inventory.
import {inspectHeaders} from './headers.mjs';
const headers=inspectHeaders();
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const output=fileURLToPath(new URL('../../../Tests/Reports/sss/',import.meta.url));
const input=process.argv[2];
if(!input)throw Error('请指定要统计的安装目录。');
const source=fs.realpathSync(input);
const areas=['abdata','DefaultData','SamabakeScramble_Data'];
const report={version:3,source:path.basename(source),method:'directory entries, sizes, outer format headers and PNG post-IEND family labels',headers:headers.report,at:new Date().toISOString(),areas:[],skippedLinks:0};
const roll=()=>({files:0,bytes:0});
function add(v,size){v.bytes+=size;v.files++}
function scan(dir,area,section){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  if(entry.isSymbolicLink()){report.skippedLinks++;continue}
  const name=path.join(dir,entry.name);
  if(entry.isDirectory()){
   const group=section||entry.name;
   area.sections[group]??=roll();
   scan(name,area,group);
  }else if(entry.isFile()){
   const major=section||'(root)',ext=path.extname(entry.name).toLowerCase()||'(none)';
   const n=fs.statSync(name).size;
   headers.check(source,name,ext,n);add(area,n);add(area.sections[major]??=roll(),n);add(area.extensions[ext]??=roll(),n)
  }
 }
}
for(const name of areas){
 const folder=path.join(source,name);
 if(!fs.lstatSync(folder).isDirectory())throw Error('未找到普通目录 '+name);
 const area={name,...roll(),sections:Object.create(null),extensions:Object.create(null)};
 scan(folder,area,null);report.areas.push(area)
}
const rows=['# Samabake 安装目录只读统计','',
 '统计范围为 '+areas.map(n=>'`'+n+'`').join('、')+'。按目录、扩展名和字节数汇总，另核对两类文件的外层格式头。跳过符号链接、个人存档及安装根目录的其他目录。运行数据下的 Plugins 只统计数量和大小。','',
 '三个统计区以外的文件未计入。容器、资源、网格和角色之间没有一一对应关系。文件数不能用于推断已识别的资产数或 0 号角色的依赖。','',
 '| 区域 | 文件 | GiB |','| --- | ---: | ---: |'];
const gib=n=>(n/2**30).toFixed(3);
for(const area of report.areas)rows.push('| '+area.name+' | '+area.files+' | '+gib(area.bytes)+' |');
for(const area of report.areas){
 rows.push('','## '+area.name,'','| 一级目录 | 文件数 | MiB |','| --- | ---: | ---: |');
 for(const [k,v] of Object.entries(area.sections).sort((a,b)=>b[1].bytes-a[1].bytes))rows.push('| `'+k+'` | '+v.files+' | '+(v.bytes/2**20).toFixed(2)+' |');
 rows.push('','按文件数排列的常见后缀为 '+Object.entries(area.extensions).sort((a,b)=>b[1].files-a[1].files).slice(0,8).map(([k,v])=>'`'+k+'` × '+v.files).join('、')+'。')
}
rows.push(...headers.rows());
fs.mkdirSync(output,{recursive:true});
fs.writeFileSync(path.join(output,'inventory.json'),JSON.stringify(report,null,2)+'\n');
fs.writeFileSync(path.join(output,'inventory.md'),rows.join('\n')+'\n');
console.log(rows.join('\n'));
