import {slots,channels,resourceChannels} from '../document.mjs';
import {pngSource as img} from '../../IO/Packages/assets.mjs';
export const labels={...channels,clothDetail:'衣料细节',clothExtra:'衣料附加',clothCap:'反射 1',clothCap2:'反射 2',clothCapMask:'反射遮罩',hairGloss:'发丝高光',hairCap:'发丝反射',hairRamp:'发丝渐变',hairExtra:'发丝附加',hairPigment:'挑染与内层'};
export const slotNames={...Object.fromEntries(slots),item0:'饰物'};
export const kinds={
 part:['部件配方','Shirt'],set:['套装','Layers'],card:['角色底卡','FileImage'],
 model:['模型与网格','Box'],material:['材质实例','Palette'],texture:['贴图','Image'],shader:['着色器','Component'],
 bone:['骨架节点','Bone'],param:['参数联动','SlidersHorizontal'],morph:['形态键','Blend'],expression:['表情预设','ScanFace'],clip:['动作片段','Orbit'],physics:['服装物理','Workflow'],
 light:['灯光方案','SunMedium'],profile:['参数配置','FileJson']
};
export const sections=[['组合资产',['part','set','card']],['模型与表面',['model','material','texture','shader']],['骨架与驱动',['bone','param','morph','expression','clip','physics']],['场景与配置',['light','profile']]];
export const prefix={top:'上装',bottom:'下装',front:'前发',back:'后发'};
export const format=n=>n.toLocaleString('zh-CN');
export const materialKey=(id,i)=>'material:'+id+'/'+i;
const weights=a=>a.meshes.reduce((s,x)=>s+x.triangles,0);
const starts=['top/1','top/58','bottom/1','bottom/10','bottom/39'];
function priority(x){const i=starts.indexOf(x.id);return i<0?100:i}
const mode={skin:'共享骨架',socket:'挂点',world:'场景坐标'};
const sets={uniform:'制服',theme:'主题',inner:'内搭',casual:'日常',swim:'泳装'};

export const findEdit=(dict,key,prop,value)=>dict.get(key+'|'+prop)?.after??value;
// A stored outfit color belongs to its clothing slot, not to a material or GLB.
export function colorContext(item,g,s){
 const outfits=g.assets.get('part:'+item.id).in.map(x=>g.assets.get(x.key)).filter(o=>o.type==='set'&&o.raw.slots[item.slot]?.colors);
 const outfit=outfits.find(o=>o.key===s.paletteKey);
 const slot=outfit?.raw.slots[item.slot];
 return {outfits,outfit,slot,colors:slot?.colors.map((c,j)=>findEdit(s.edits,outfit.key,'palette.'+item.slot+'.'+j,c))}
}
export function modelRecipe(r,g,s){
 return g.assets.get(r.in.find(x=>x.key===s.modelRecipe)?.key)?.raw||r.raw
}
export function graph(all,dict){
 const assets=new Map(),lists=Object.fromEntries(Object.keys(kinds).map(k=>[k,[]]));
 const read=(k,f,v)=>findEdit(dict,k,f,v);
 const add=(type,id,name,sub='',facet='',image='',raw={},keywords='')=>{
  const key=type+':'+id;
  if(assets.has(key))throw Error('资产编号重复 · '+key);
  const row={type,id,name,sub,facet,image,raw,keywords,key,out:[],in:[]};
  assets.set(key,row);lists[type].push(row);return row
 };
 const link=(from,to,label,info='',pin='')=>{
  const a=assets.get(from),b=assets.get(to);
  if(!a||!b)return;
  a.out.push({key:to,label,info,pin});b.in.push({key:from,label:label==='父节点'?'子节点':label,info,pin})
 };
 const items=[...all.items].sort((a,b)=>priority(a)-priority(b));
 const texIndex=new Map(all.textures.map(t=>[t.id,t]));
 const order=new Map(),owners=new Map();
 for(const a of items){
  const thumb=img(a.icon),slot=slotNames[a.slot],tech=a.sourceName+' '+a.file+' '+a.model;
  add('part',a.id,a.name,a.id+' · '+mode[a.mode],slot,thumb,a,tech);
  if(!assets.has('model:'+a.model))add('model',a.model,a.file,format(weights(a))+' 面 · '+a.meshes.length+' 网格',slot,thumb,a,a.name+' '+a.id+' '+a.meshes.map(m=>m.name).join(' '));
  else assets.get('model:'+a.model).keywords+=' '+a.name+' '+a.id;
  link('part:'+a.id,'model:'+a.model,'模型文件',mode[a.mode]);
  a.materials.forEach((m,i)=>{
   const key=materialKey(a.id,i),row=add('material',a.id+'/'+i,m.name||'材质 '+i,a.name+' · '+Object.keys(m.maps).length+' 通道',slot,thumb,{item:a,i,m},tech+' '+a.name);
   link('part:'+a.id,key,'材质槽 '+i,a.meshes.filter(x=>x.material===i).map(x=>x.name).join('、'));
   for(const ch of resourceChannels){
    const tid=m.maps[ch];
    if(tid&&!order.has(tid))order.set(tid,{a,ch});
    const current=read(key,'map.'+ch,tid);
    if(!current)continue;
    if(!owners.has(current))owners.set(current,[]);
    owners.get(current).push({row,ch,a})
   }
  });
  if(a.physics.length){
   add('physics',a.id,a.name+' · 动态骨链',a.physics.length+' 链 · '+a.physics.reduce((n,x)=>n+x,0)+' 点',slot,thumb,a);
   link('part:'+a.id,'physics:'+a.id,'物理配置',a.physics.length+' 条链')
  }
 }
 for(const a of all.personal){
  add('model',a.model,a.file,format(a.stats.triangles)+' 面 · '+a.stats.meshes+' 网格','本地登记','',a)
 }
 for(const t of all.textures)if(!order.has(t.id))order.set(t.id,{});
 for(const [id,initial] of order){
  const t=texIndex.get(id),links=owners.get(id)||[],{a,ch}=links[0]||initial;
  const recipes=new Set(links.map(r=>r.a.id)),n=recipes.size;
  if(!t)continue;
  const row=add('texture',id,n?(n>1?'共享':a.name)+' · '+labels[ch]:t.name,t.width+' × '+t.height+' · '+(n?n+' 款引用':'无款式引用'),labels[ch]||'独立贴图','',t,t.name+' '+links.map(r=>r.a.name+' '+r.a.id+' '+r.row.name+' '+labels[r.ch]).join(' '));
  row.uses=n;row.channels=[...new Set(links.map(r=>r.ch))];row.channel=ch;row.photo=id;
  for(const l of links)link(l.row.key,row.key,labels[l.ch],l.a.name+' · '+l.a.id,l.ch);
 }
 for(const o of all.outfits){
  const key='set:'+o.id;
  const parts=o.parts.map((id,i)=>read(key,'part.'+i,id));
  const row=add('set',o.id,o.name,o.id+' · '+parts.length+' 件',sets[o.category],img(o.icon),o,parts.map(id=>assets.get('part:'+id).name).join(' '));
  row.parts=parts;
  parts.forEach((id,i)=>link(key,'part:'+id,slotNames[id.split('/')[0]],'部件配方',i))
 }
 for(const card of all.cards){
  const row=add('card',card.id,card.name,'SVChara · '+Object.keys(card.values).length+' 个参数 · '+card.sets.length+' 套搭配','SVChara','',card,card.file);
  row.photo=card.file;
  card.sets.forEach((ids,i)=>ids.forEach(id=>link(row.key,'part:'+id,['常服','职业装','泳装'][i],slotNames[id.split('/')[0]])));
 }
 for(const p of all.profiles){
  const stamp=p.parameters.slice(0,98).map((param,i)=>'<rect x="'+(i%14*3)+'" y="'+Math.floor(i/14)*6+'" width="2.4" height="5" fill="#205bd4" opacity="'+(.12+.88*param.value)+'"/>').join('');
  const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 46 46">'+stamp+'</svg>');
  add('profile',p.id,p.name,p.parameters.length+' 个输入 · '+p.rules+' 条规则',p.format==='SSStudio.Shape'?'形态参数':'联动配置',image,p,p.file);
 }
 for(const r of all.skeleton){
  const scope=r.slot==='base'?'身体':'头部';
  add('bone',r.slot+'/'+r.name,r.name,scope+' · '+(r.parent||'根节点'),scope,'',r)
 }
 for(const r of all.skeleton)if(r.parent)link('bone:'+r.slot+'/'+r.name,'bone:'+r.slot+'/'+r.parent,'父节点');
 for(const model of lists.model){
  const {slot,mode}=model.raw;
  if(mode==='skin'||slot==='base'||slot==='head')for(const b of model.raw.bones)link(model.key,'bone:'+(slot==='head'?'head':'base')+'/'+b.name,'权重影响',format(b.count)+' 个顶点')
 }
 for(const m of all.morphs)add('morph',m.index,m.name,'#'+m.index+' · '+m.mesh,m.mesh,'',m);
 const builtins=lists.profile.filter(row=>row.raw.builtin);
 for(const e of all.expressions){
  add('expression',e.id,e.name,e.id+' · '+e.targets.length+' 个目标','头部','',e);
  for(const profile of builtins)link(profile.key,'expression:'+e.id,'表情预设',e.targets.length+' 个目标');
  for(const t of e.targets)link('expression:'+e.id,'morph:'+t.index,'混合目标','权重 '+read('expression:'+e.id,'weight.'+t.index,t.value))
 }
 for(const p of [...all.parameters].sort((a,b)=>Number(b.id==='body0')-Number(a.id==='body0'))){
  const key='param:'+p.id;
  add('param',p.id,p.name,p.id+' · '+p.bindings.length+' 条规则',p.bindings[0]?.slot==='base'?'身体':'头部','',p,p.bindings.map(b=>b.target).join(' '));
  for(const profile of builtins)link(profile.key,key,'参数输入',p.bindings.length+' 条联动');
  for(const b of p.bindings)link(key,b.kind==='morph'?'morph:'+b.target:'bone:'+b.slot+'/'+b.target,b.kind+' '+(b.axis?.toUpperCase()??''),b.points.length+' 个采样点')
 }
 for(const a of all.actions){
  add('clip',a.id,a.name,a.id+' · '+a.tracks+' 轨','身体','',a);
  for(const j of a.joints)link('clip:'+a.id,'bone:base/'+j,j==='cf_j_hips'?'旋转与位移':'旋转轨道')
 }
 for(const [id,name] of [['svs','SVS'],['mtoon','MToon']])add('shader',id,name,'全局材质预览模式','渲染模式');
 add('light','00',all.revision?'00 号校准光':'工作室灯光','三点布光 · 环境光','预设','',all.lights);
 link('light:00','shader:'+read('light:00','style',all.lights.style),'渲染模式','整个预览场景');
 for(const r of assets.values()){
  r.search=[r.name,r.sub,r.id,r.facet,r.keywords].join(' ').normalize('NFKC').toLowerCase();
 }
 return {assets,lists,data:all};
}
// Walk consumers, never descend from an asset into other objects sharing a dependency.
export function upstream(index,key){
 const seen=new Set([key]),results=[],queue=[[key,0]];
 for(let n=0;n<queue.length;n++){
  const [id,d]=queue[n];
  for(const e of index.assets.get(id).in){
   if(seen.has(e.key))continue;
   seen.add(e.key);results.push({...e,info:'经 '+index.assets.get(id).name,label:'向上 '+(d+1)+' 层'});queue.push([e.key,d+1])
  }
 }
 return results;
}
