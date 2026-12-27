import {curveSVG,lightSVG} from './diagrams.mjs';
import {makeViewer} from '../../Renderer/Scene/asset-preview.mjs';
import {compareAppearance} from '../../Renderer/Scene/asset-preview-compare.mjs';
import {projectedMaterials} from '../../App/asset-actions.mjs';
import {showSkeleton} from './skeleton-view.mjs';

import {e,btn,ico,opts,pick,allLights,bits} from './inspector.mjs';
import {kinds,materialKey,findEdit,colorContext,modelRecipe} from '../../Shared/Assets/index-model.mjs';
export function createPreview(env,library,update){
const host=env.root.querySelector('#av-viewport');
const filters=env.root.querySelector('#av-filters');
filters.innerHTML=Array.from('RGBA', (ch,i)=>{
 const values=[0,0,0,0,0];values[i]=1;
 return '<filter color-interpolation-filters="sRGB" id="channel'+ch+'"><feColorMatrix type="matrix" values="'+Array(3).fill(values.join(' ')).join(' ')+' 0 0 0 0 1"/></filter>'
}).join('');
let viewer,active='',releaseRig,version=0,compareTimer;
const lampModes=[['','布光图'],['compare','效果对照'],['lamp','模型试光']];
const send=(cmd,ref)=>host.dispatchEvent(new CustomEvent('inspect-asset',{detail:{cmd,ref}}));
const stage=document.createElement('div');stage.id='av-scene';
const modes=(arr,current)=>'<div class="modes">'+opts('mode',arr,current)+'</div>';
const svg=(inner)=>'<div class="schematic">'+inner+'</div>';
const center=()=>viewer?.reset();
function flow(r,assets){
 const box=(key,sub)=>{
  const n=assets.get(key);
  return btn('goto',ico(kinds[n.type][1])+bits(n.name,sub),key)
 };
 const arrow=ico('ArrowRight',15).replace('<svg ','<svg style="transform:rotate(90deg)" ');
 const first=r.in.find(x=>x.key!==r.key),last=r.out[0];
 return '<div class="flow">'+(first?box(first.key,'引用者 · '+first.label)+arrow:'')+
  '<div>'+ico(kinds[r.type][1])+bits(r.name,kinds[r.type][0])+'</div>'+
  (last?arrow+box(last.key,'引用目标 · '+last.label):'')+'</div>'
}
function preview(r,g,s,seekOnly=false){
 releaseRig?.();releaseRig=null;clearTimeout(compareTimer);const tag=++version;
 const t=r.type,a=r.raw,key=r.key;
 const link=g.assets;
 const img=r.photo?'<ca-asset-photo class="photo" data-id="'+e(r.photo)+'" title="'+e(r.name)+'"></ca-asset-photo>':'<img alt="'+e(r.name)+'" class="photo" src="'+e(r.image)+'">';
 const weighted=t==='bone'?r.in.filter(x=>x.key.startsWith('model:')):[];
 const weightKey=(weighted.find(x=>x.key===s.weightModel)||weighted[0])?.key;
 const item=weightKey&&s.mode==='heat'?link.get(weightKey).raw:t==='material'?a.item:t==='light'?link.get('part:'+s.lampPart)?.raw:['expression','morph'].includes(t)?link.get('part:head/0')?.raw:t==='model'?modelRecipe(r,g,s):['part','physics'].includes(t)?a:null;
 const context=item&&!item.personal?colorContext(item,g,s):{};
 let tools='',main='',foot='',scened=false;
 const mode=s.mode;
 if(t==='texture'){
  tools=modes([['','原图'],...Array.from('RGBA',x=>[x,x])],mode)+'<i class="space"></i>'+btn('zoom',s.zoom?'适应':'1∶1');
  main='<div class="imageScroll '+(s.zoom?'zoom':'')+'" style="filter:'+(mode?'url(#channel'+mode+')':'none')+'">'+img+'</div>';
  foot=a.width+' × '+a.height+' · '+a.id.split('.').at(-1).toUpperCase()+(mode==='A'?' · 透明通道':'');
 }else if(t==='shader'||t==='light'&&mode==='compare'){
  tools=t==='shader'?'<strong>同机位对照 · SVS / MToon</strong>':modes(item?lampModes:lampModes.slice(0,2),mode);
  main='<div class="surface-proof"><small>正在生成两次同机位渲染…</small></div>';foot='角色副本 · 拖动分界线对照';
  const valid=()=>tag===version;
  compareTimer=setTimeout(async()=>{
   const box=host.querySelector('.surface-proof');
   if(!box||!valid())return;
   try{
    const frames=await compareAppearance(env,allLights(s,g),t==='light',valid);
    if(!valid()||!frames)return;
    const [a,b]=frames;
    box.innerHTML='<div class="proof-frame"><div class="proof-labels"><span>'+a.mode+(t==='light'?' · 方案':'')+'</span><span>'+b.mode+(t==='light'?' · 侧光':'')+'</span></div><i class="proof-guide"></i><input class="proof-wipe" type="range" min="0" max="100" value="50" aria-label="拖动对比分界线"></div>';
    b.canvas.classList.add('proof-right');box.firstChild.prepend(a.canvas,b.canvas);
    box.querySelector('input').oninput=e=>box.firstChild.style.setProperty('--cut',e.target.value+'%')
   }catch(e){if(valid())box.textContent=e.message}
  },250);
 }else if(t==='light'&&mode!=='lamp'){
  tools=modes(item?lampModes:lampModes.slice(0,2),mode);
  main=svg(lightSVG(allLights(s,g)));foot='透视机位 · 俯视投影';
 }else if(t==='bone'){
  tools=modes([['','骨架定位'],...(weighted.length?[['heat','权重分布']]:[]),['flow','关系定位']],mode)+'<i class="space"></i>';
  if(item){
   scened=true;
   tools+=btn('center',ico('Focus',16),'','','aria-label="视角复位" title="视角复位"');
   const targets=weighted.map(x=>{const m=link.get(x.key).raw;return [x.key,m.name+' · '+m.id+' · '+x.info]});
   foot=pick('weightModel','检查使用此节点的模型',targets,weightKey,'long')+'<span>'+targets.length+' 个模型</span><i class="space"></i><span class="legend">0<i></i>1</span>'
  }else if(mode==='flow'){main=flow(r,link);foot='各取首条直接关系 · 下方列出全部引用'}
  else foot='<b style="color:#235ee0">● 当前节点</b><b style="color:#a45209">● 父级</b><b style="color:#008e83">● 直接子级</b><span>点击选点 · 拖动旋转 · 双击复位</span>';
 }else if(item){
  const choices=t==='light'?lampModes:[
   ['','单件'],['wire','线框'],
   ...(item.materials.some(m=>m.maps.layerMask)?[['mask','染色']]:[]),
   ...(item.bones.length?[['rig','骨骼'],['bone','权重']]:[]),
   ...(r.image?[['thumb','款式图']]:[])
  ];
  tools=modes(choices,mode)+'<i class="space"></i>';
  if(mode==='thumb'){main=t==='model'?'<img class="photo" src="'+e(link.get('part:'+item.id).image)+'" alt="'+e(item.name)+'">':img;foot='登记缩略图 · 原始配方'}
  else{
   scened=true;
   tools+=btn('center',ico('Focus',16),'','','aria-label="视角复位" title="视角复位"');
   if(mode==='bone'||mode==='rig'){
    const list=item.bones.map(x=>[x.name,x.name+' · '+x.count+' 顶点']);
    if(list.length&&!list.some(([b])=>b===s.bone))s.bone=list[0][0];
    foot=pick('bone','选择权重骨骼',list,s.bone,'long')+(mode==='bone'?'<span class="legend">0<i></i>1</span>'+btn('rigToggle',s.hideRig?'叠加骨骼':'隐藏骨骼','','outline'):'蓝 · 蒙皮关节　紫 · 选中'+'　点击关节查看权重')
   }else if(mode==='mask'){
    foot='分区染色 · RGB 遮罩';
   }else if(t==='light'){
    foot=pick('lampPart','试光部件',g.lists.part.map(x=>[x.id,x.name+' · '+x.id]),s.lampPart,'long')+'独立材质 · 三点光检查'
   }else foot=mode==='wire'?'静置网格 · 线框':(context.outfit?e(context.outfit.id)+' 配色':'静置网格')+' · '+(item.materials.some(m=>m.tints.length)?'分区染色':'独立材质')+'<i class="space"></i>拖动旋转 · 滚轮缩放';
  }
 }else if(t==='param'){
  const b=a.bindings[s.axis];
  tools='<strong>联动曲线</strong>';main=svg(curveSVG(b.points,findEdit(s.edits,key,'value',a.value)));
  foot=e(b.kind==='morph'?'形态键 #'+b.target:b.target+' · '+b.kind+' '+b.axis.toUpperCase());
 }else if(t==='clip'){
  tools='<strong>髋部位移 · Y</strong>';
  main=svg(curveSVG(a.hips.map((v,i)=>[i/(a.hips.length-1),v[1]]),s.seek));
  const seconds=(a.duration*s.seek).toFixed(3)+' / '+a.duration.toFixed(3)+' 秒';
  if(seekOnly){
   host.querySelector('.media').innerHTML=main;host.querySelector('output').textContent=seconds;return
  }
  foot='<input aria-label="时间位置" type="range" id="av-seek" step=".005" max="1" min="0" value="'+s.seek+'"><output>'+seconds+'</output>';
 }else if(t==='profile'){
  tools='<strong>输入值分布</strong><i class="space"></i><small>0 – 1</small>';
  main='<div class="paramview">'+a.parameters.map(p=>{
   const value=a.id==='00'?findEdit(s.edits,'param:'+p.id,'value',p.value):p.value;
   return btn('goto','<span class="short">'+e(p.name)+'</span><i><b style="width:'+Math.round(value*100)+'%"></b></i><code>'+value.toFixed(3)+'</code>','param:'+p.id,'','title="'+e(p.id)+'" '+(a.builtin&&link.has('param:'+p.id)?'':'disabled'))
  }).join('')+'</div>';foot='参数输入值 · 内置规则可跳转到目标曲线';
 }else if(r.image||r.photo){
  tools='<strong>'+(t==='card'?'底卡原图':'原套装缩略图')+'</strong>';main=img;foot=t==='set'?'槽位草稿不重拍原缩略图':'SVChara PNG · 首张卡面';
 }else{
  tools='<strong>关系定位</strong>';main=flow(r,link);foot='各取首条直接关系 · 下方列出全部引用';
 }
 if(!scened&&viewer){viewer.dispose();viewer=null}
 if(scened&&host.querySelector('#av-scene')){
  host.querySelector('.viewtools').innerHTML=tools;host.querySelector('.bottomline').innerHTML=foot;
 }else{
  host.innerHTML='<div class="viewtools">'+tools+'</div><div class="media">'+main+'</div><div class="bottomline">'+foot+'</div>';
  if(scened)host.querySelector('.media').append(stage)
 }
 active=key;
 if(t==='bone'&&!mode)releaseRig=showSkeleton(host.querySelector('.media'),r,g,id=>send('goto',id));
 if(scened){
  const materials=projectedMaterials(item,g,s,structuredClone(item.p),context).materials;
  const morphs={};
  if(t==='morph')morphs[r.id]=s.morph;
  if(t==='expression')for(const target of a.targets)morphs[target.index]=findEdit(s.edits,r.key,'weight.'+target.index,target.value);
  const fail=error=>{
   if(active!==key||tag!==version)return;
   viewer?.dispose();viewer=null;
   host.querySelector('.media').innerHTML='<div class="empty">'+e(error.message)+'</div>';
  };
  try{
   viewer??=makeViewer(stage,{stage:env.stage,library});
   viewer.show({...item,materials},{morphs,loaded:unit=>{if(item.personal&&!item.measured)update(item,unit)},wire:mode==='wire',bone:t==='bone'?a.name:mode==='bone'?s.bone:'',
    rig:mode==='rig'||mode==='bone'&&!s.hideRig||t==='bone',mask:mode==='mask',focusBone:mode==='rig'?s.bone:'',
    onBone:name=>send(t==='bone'?'goto':'bone',t==='bone'?'bone:'+a.slot+'/'+name:name),light:t==='light'?allLights(s,g):null}).catch(fail)
  }catch(error){fail(error)}
 }
}

function dispose(){
 version++;clearTimeout(compareTimer);releaseRig?.();releaseRig=null;viewer?.dispose();viewer=null;host.replaceChildren()
}
return {preview,center,dispose}
}
