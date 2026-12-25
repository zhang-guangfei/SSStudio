'use strict';
const $=id=>document.getElementById(id),model={a:null,b:null},token={a:0,b:0},reader=SSCardCompare;
let summary;
const escapeHTML=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function status(t,bad=false){$('msg').textContent=t;$('msg').classList.toggle('bad',bad)}
function table(title,header,rows){
 return !rows.length?'':`<h3>${title}</h3><table><thead><tr>${header.map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')}</tbody></table>`
}
function show(){
 $('output').replaceChildren();$('export').disabled=true;summary=null;
 for(const id of ['a','b']){
  const s=model[id];$(id+'-info').textContent=s?s.family+'　·　'+(s.faceCount?'脸部 '+s.faceCount+' 项　·　':'')+'已检查':id==='a'?'编辑前的原始副本':'编辑后或重新保存的副本'
 }
 if(!model.a||!model.b){status('请选择'+(!model.a&&!model.b?'两份文件':!model.a?'基线文件 A':'对照文件 B'));return}
 try{summary=reader.compare(model.a,model.b)}catch(err){status(err.message,true);return}
 $('export').disabled=false;
 const d=summary;
 status(d.identical?'两份文件逐字节相同':d.family+'有差异，共检查 '+d.checkedAreas+' 个区域');
 const boxes=[[d.changed.length,'变化区域'],[d.shapes.length,'已知形状字段'],[d.covers.length,'覆盖值'],[d.switches.length,'覆盖开关']];
 let result='<div class="numbers">'+boxes.map(([n,k])=>`<div><b>${n}</b>${k}</div>`).join('')+'</div>';
 if(d.faceLengths.length){
  result+=`<p>面部数组长度　${d.faceLengths.join(' → ')}　·　额外元素 ${d.unknownFaceSlot?'<b class="bad">有差异</b>':'没有变化'}</p>`
 }
 if(d.changed.length)result+='<h3>发生变化的区域</h3><div class="bands">'+d.changed.map(x=>'<span>'+escapeHTML(x)+'</span>').join('')+'</div>';
 const link=k=>`<a href="../index.html#param/${k}">${escapeHTML(SSLabels[k])} ↗</a>`;
 result+=table('形状参数',['区域','编号','参数名','结果'],d.shapes.map(({key,kind})=>[key.startsWith('body')?'身体':'面部',Number(key.slice(4)),link(key),kind]));
 result+=table('覆盖值',['搭配','槽位','原始键','对应身体项候选','结果'],d.covers.map(({key,kind})=>{
  const [set,slot,id]=key.split('/').map(Number);const k='body'+id;
  return [set+1,slot,id,Object.hasOwn(SSLabels,k)?link(k):'未匹配',kind]
 }));
 result+=table('覆盖开关',['搭配','槽位','结果'],d.switches.map(({key,kind})=>{const [s,i]=key.split('/').map(Number);return [s+1,i,kind]}));
 if(d.switches.length||d.covers.length)result+='<p class="mini">搭配序号从 1 开始，槽位与原始键使用卡内编号。</p>';
 $('output').innerHTML=result
}
for(const id of ['a','b']){
 $(id).onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  const ticket=++token[id];e.target.value='';model[id]=null;show();
  status('正在检查 '+id.toUpperCase());
  try{
   if(file.size>reader.MAX)throw Error('文件超过 8 MiB');
   const data=await file.arrayBuffer();if(ticket!==token[id])return;
   model[id]=reader.parse(data);show();
  }catch(err){
   if(ticket!==token[id])return;
   $(id+'-info').textContent='未通过检查，请重新选择';status(id.toUpperCase()+'　'+err.message,true)
  }
 }
}
$('swap').onclick=()=>{token.a++;token.b++;[model.a,model.b]=[model.b,model.a];show()};
$('clear').onclick=()=>{token.a++;token.b++;model.a=null;model.b=null;show()};
$('export').onclick=()=>{
 if(!summary)return;
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify(summary,null,1)],{type:'application/json'}));
 a.download='SSStudio-differences.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
};
document.documentElement.dataset.ready='true';
