import {FIELDS,clamp,own,keys,outfits,History,initial,parse,solve,interp,effective,angleDiff,journal} from './model.mjs';
import {stage} from './render.mjs';
const $=id=>document.getElementById(id),list=q=>[...document.querySelectorAll(q)];
const project=new History(),view=stage($('viewport'),new URLSearchParams(location.search).get('cpu')==='1');
let key='width',show=false,stored;
try{stored=journal(localStorage)}catch{}
$('mode').textContent=view.mode;
const message=(s,err=false)=>{$('alert').textContent=s;$('alert').style.color=err?'#b33814':'#00685b'};
const pct=x=>Math.round(x*100);
const slider=(layer,k,n)=>`<input type="range" id="${layer}-${k}" data-layer="${layer}" data-key="${k}" aria-label="${n}${layer==='base'?'基础值':'装备覆盖'}" min="0" max="100" step="1">`;
$('controls').innerHTML=FIELDS.map(([k,n])=>`<div class="field" id="row-${k}"><button class="key" data-select="${k}" title="查看响应曲线">${n}</button><div class="range">${slider('base',k,n)}<span class="value" id="value-${k}"></span></div><div class="cover" id="coverbox-${k}"></div><output class="final" id="out-${k}"></output></div>`).join('');
function sync(){
 const s=project.now,p=effective(s),cover=s.covers[s.active];
 for(const [k,n] of FIELDS){
  const on=own(cover,k),box=$('coverbox-'+k),mode=s.active==='plain'?'none':on?'on':'off';
  if(box.dataset.mode!==mode){
   box.dataset.mode=mode;
   box.innerHTML=mode==='none'?'<span aria-label="无覆盖层">—</span>':on?`${slider('cover',k,n)}<button class="remove" data-clear="${k}" aria-label="移除${n}覆盖">×</button>`:`<button data-add="${k}" aria-label="添加${n}覆盖">＋ 覆盖</button>`;
  }
  $('row-'+k).classList.toggle('current',k===key);
  $('base-'+k).value=pct(s.base[k]);$('value-'+k).textContent=pct(s.base[k]);
  if(on)$('cover-'+k).value=pct(cover[k]);
  $('out-'+k).textContent=pct(p[k]);$('out-'+k).classList.toggle('isOn',on);
 }
 list('[data-equip]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.equip===s.active));
 const n=Object.keys(cover).length;
 $('hint').textContent=s.active==='plain'?'当前直接预览基础值。选择其他装备可叠加覆盖。':n?`橙色的 ${n} 项使用装备值。切回基础机体可查看原值。`:'当前装备没有覆盖。点击「＋ 覆盖」添加一项。';
 $('revision').textContent=`修订 ${project.revision}　·　可撤销 ${project.undoList.length} 步`;
 $('undo').disabled=!project.undoList.length&&!project.pending;$('redo').disabled=!project.redoList.length;
 const count=Number($('count').value),short=$('angle').value==='short';
 const v=solve(s,count,short);
 view.pose(v,s.active);
 chart(p[key],count,short);
}
function chart(value,count,short){
 const [,name,scope]=FIELDS.find(([k])=>k===key);
 $('focus').textContent=name+' · '+scope;
 $('caption').textContent=key==='tilt'?'旋转跨过 0°。切换 2 点与直接插值，观察头盔在中点附近的方向。':'点击上面的参数名称切换曲线。改变采样点数只影响预览，不会改写基础值和装备。';
 const angle=key==='tilt',val=(x,n,f)=>{const y=interp(key,x,n,f);return angle?angleDiff(0,y):y};
 const ref=val(value,25,true),cur=val(value,count,short),delta=angle?Math.abs(angleDiff(ref,cur)):Math.abs(ref-cur);
 const sfx=angle?'°':'',fmt=x=>x.toFixed(angle?1:3)+sfx;
 $('numeric').textContent=`输入 ${pct(value)}%　输出 ${fmt(cur)}　与基准相差 ${fmt(delta)}`;
 const range=angle?(short?30:180):1,top=angle?-range:0;
 const xp=x=>40+480*x,yp=y=>124-110*(y-top)/(range-top);
 const line=(x1,y1,x2,y2,color,stroke=1)=>`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${stroke}"/>`;
 const label=(x,y,t)=>`<text x="${x}" y="${y}" fill="#58717d" font-family="Consolas,monospace" text-anchor="middle" font-size="12">${t}</text>`;
 const path=(n,f,c,w,dash)=>{
  let d='',prev=null;
  for(let i=0;i<=400;i++){const x=i/400,y=val(x,n,f);d+=(i===0||angle&&Math.abs(prev-y)>180?'M':'L')+xp(x).toFixed(3)+','+yp(y).toFixed(3);prev=y}
  return `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-dasharray="${dash}"/>`
 };
 let html='';
 for(let i=0;i<=4;i++){
  const x=xp(i/4),y=yp(top+(range-top)*i/4);
  html+=line(x,14,x,124,'#e2e8e8')+line(40,y,520,y,'#e2e8e8')+label(x,145,i*25+'%');
 }
 html+=label(17,18,range+sfx)+label(17,127,top+sfx)+path(25,true,'#93a7b1',4,'4 4')+path(count,short,'#00796e',2.1,'none');
 for(let i=0;i<count;i++){const x=i/(count-1);html+=`<circle cx="${xp(x)}" cy="${yp(val(x,count,short))}" r="2.2" fill="#00796e"/>`}
 html+=line(xp(value),14,xp(value),124,'#cd6120',1.6)+`<circle cx="${xp(value)}" cy="${yp(cur)}" r="4.8" stroke="#fff" stroke-width="1.4" fill="#cd6120"/>`;
 $('plot').innerHTML=html;
}
function apply(op){project.step(op);sync()}
$('controls').addEventListener('click',e=>{
 const d=e.target.dataset;
 if(d.select){key=d.select;sync()}
 if(d.add){key=d.add;apply({type:'cover',key})}
 if(d.clear){key=d.clear;apply({type:'clear',key})}
});
$('controls').addEventListener('input',e=>{
 const d=e.target.dataset;if(!d.layer)return;key=d.key;
 project.step({type:d.layer,key,value:Number(e.target.value)/100},true);sync()
});
$('controls').addEventListener('change',()=>{project.finish();sync()});
list('[data-equip]').forEach(el=>el.onclick=()=>apply({type:'switch',value:el.dataset.equip}));
list('[data-view]').forEach(el=>el.onclick=()=>{
 list('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b===el));view.view(Number(el.dataset.view));
});
$('skeleton').onclick=()=>{show=!show;view.skeleton(show);$('skeleton').setAttribute('aria-pressed',show);$('skeleton').textContent=show?'隐藏骨架':'显示骨架'};
$('undo').onclick=()=>{project.undo();sync()};$('redo').onclick=()=>{project.redo();sync()};
$('reset').onclick=()=>{apply({type:'reset'});message('已复位机体和装备，可撤销')};
$('count').onchange=sync;$('angle').onchange=()=>{key='tilt';sync()};
document.addEventListener('keydown',e=>{
 if(!(e.metaKey||e.ctrlKey)||e.altKey)return;
 const k=e.key.toLowerCase();if(!['z','y'].includes(k))return;e.preventDefault();
 if(k==='y'||e.shiftKey)project.redo();else project.undo();sync()
});
$('save').onclick=()=>{
 try{
  if(!stored)throw Error('浏览器未开放本地存储');
  project.finish();const n=stored.commit(project.now);message('已写入并复读快照 '+n);
 }catch{message('无法暂存，请改用导出 JSON。',true)}
};
$('load').onclick=()=>{
 const m=stored?.latest();
 if(!m)return message('没有找到有效快照，当前场景已保留。',true);
 project.replace(m.state);sync();message('已恢复快照 '+m.rev+'，可撤销')
};
$('download').onclick=()=>{
 const file=new Blob([JSON.stringify(project.now)],{type:'application/json'}),link=document.createElement('a');
 link.href=URL.createObjectURL(file);link.download='SSStudio-R01.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000);message('已请求导出实验文件')
};
$('upload').onclick=()=>$('file').click();
$('file').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 const before=project.now;
 try{
  if(f.size>262144)throw Error('文件过大');
  const next=parse(await f.text());
  if(project.now!==before)throw Error('读文件期间场景已修改，请重新选择');
  project.replace(next);sync();message('实验文件已打开，可撤销');
 }catch(err){message(err.message,true)}
};
sync();document.documentElement.dataset.ready='true';
