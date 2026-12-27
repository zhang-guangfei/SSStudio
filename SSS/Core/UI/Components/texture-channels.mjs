import {channels,resourceChannels} from '../../Shared/document.mjs';
import {icon,esc} from './icons.mjs';

export const channelNames={...channels,layerMask:'分区遮罩',clothDetail:'衣料细节',clothExtra:'衣料附加',clothCap:'反射 1',
 clothCap2:'反射 2',clothCapMask:'反射遮罩',hairGloss:'发丝高光',hairCap:'发丝反射',hairRamp:'发丝渐变',hairExtra:'发丝附加',hairPigment:'挑染与内层'};
const components={layerMask:'R 主色 · G 辅色 · B 细节',clothDetail:'R 描线 · G 褶皱阴影',clothExtra:'SVS 取 R · MToon 取 B',
 clothCapMask:'R 反射 1 · G 反射 2',metalnessMap:'B 分量',roughnessMap:'G 分量',aoMap:'R 分量',alphaMap:'G 分量'};
const factors={map:'color',metalnessMap:'metalness',roughnessMap:'roughness',alphaMap:'opacity',emissiveMap:'emissive'};
const pending=new Map();
let next=0,expanded=false;
const toggleText=(n,open)=>open?'隐藏空通道':'显示空通道 ('+n+')';

// Build the row list once. Folding empty rows never re-reads a file or rebuilds a material.
export function channelTable({material={},source={},active={},lib,actions=()=>'',resolve}){
 const items=resourceChannels.map(key=>{
  const id=material[key],tex=id===null?null:source[key]??active[key];
  const record=id&&lib?.assets.get(id);
  const ref=id?resolve?.(id,key):null;
  const name=ref?.name||record?.name||(id?id.slice(0,12):tex?.name||'模型内嵌贴图');
  const file=ref?.file??(record?()=>lib.file(id,'texture'):null);
  return {key,id,tex,ref,name,file,stats:ref??record?.stats??tex?.image,bound:!!(id||tex)}
 });
 const n=items.filter(row=>!row.bound).length;
 const rows=items.map(({key,id,tex,ref,name,file,stats,bound})=>{
  const factor=factors[key],v=material[factor]??active[factor]??source[factor];
  let hint=v==null?'':(factor==='opacity'?'不透明度 ':typeof v==='number'?'标量 ':'颜色 ')+(v.isColor?'#'+v.getHexString():v);
  if(key==='alphaMap'&&items[0].bound)hint=[hint,items[0].stats?.hasAlpha?'基础色含 A':'可使用基础色 A'].filter(Boolean).join(' · ');
  let preview='';
  if(bound){
   const same=items.filter(row=>row.key!==key&&row.bound&&(id?id===row.id:!row.id&&tex.source===row.tex.source));
   const size=stats?.width?stats.width+' × '+stats.height:'';
   const uv=material.sampling?.[key]?.uv??tex?.channel;
   hint=[size,uv!=null?'UV'+uv:'',components[key],...same.map(s=>'与'+channelNames[s.key]+'共用')].filter(Boolean).join(' · ');
   const token=String(++next);
   pending.set(token,{name,file,url:ref?.url,image:id?null:tex?.image});
   // HTML is inserted by the inspector in the same turn. Drop unused rows too.
   queueMicrotask(()=>pending.delete(token));
   preview='<ca-map-preview data-token="'+token+'"><button type="button" title="'+esc(name)+'" aria-label="预览'+channelNames[key]+'">'+icon('Image',15)+'</button></ca-map-preview>'
  }
  const meta=bound?'<span class="tc-name" title="'+esc(name)+'">'+esc(name)+'</span>':'<span class="tc-none">无</span>';
  return '<div class="tc-row" data-channel="'+key+'" data-empty="'+!bound+'">'+preview+
   '<div class="tc-info"><div><b>'+channelNames[key]+'</b>'+meta+'</div>'+(hint?'<small>'+esc(hint)+'</small>':'')+'</div>'+
   '<div class="tc-actions">'+(actions(key,bound)||'')+'</div></div>'
 }).join('');
 return '<section class="tc-table" data-expanded="'+expanded+'"><h3>纹理绑定 <small>'+(items.length-n)+' / '+items.length+'</small>'+
  (n?'<button class="link" type="button" data-empty-count="'+n+'" aria-expanded="'+expanded+'">'+toggleText(n,expanded)+'</button>':'')+'</h3>'+
  (n===items.length?'<small class="tc-empty">没有绑定贴图，可展开通道选择。</small>':'')+rows+'</section>'
}

function enlarge(src,name,width,height){
 const viewer=document.createElement('dialog');
 viewer.className='tc-enlarge';
 viewer.innerHTML='<div class="dialog-top"><h2>'+esc(name)+' · '+width+' × '+height+'</h2><button type="button" class="plain" aria-label="关闭预览">'+icon('X')+'</button></div><img alt="">';
 viewer.querySelector('img').src=src;
 viewer.addEventListener('click',e=>{if(e.target===viewer||e.target.closest('button'))viewer.close()});
 viewer.addEventListener('keydown',e=>e.stopPropagation());
 viewer.addEventListener('close',()=>viewer.remove(),{once:true});
 document.body.append(viewer);viewer.showModal()
}

if(typeof customElements!=='undefined'&&!customElements.get('ca-map-preview')){
 document.addEventListener('click',event=>{
  const toggle=event.target.closest('.tc-table [data-empty-count]');
  if(!toggle)return;
  expanded=toggle.getAttribute('aria-expanded')!=='true';
  for(const b of document.querySelectorAll('.tc-table [data-empty-count]')){
   b.setAttribute('aria-expanded',String(expanded));b.textContent=toggleText(b.dataset.emptyCount,expanded);
   b.closest('.tc-table').dataset.expanded=String(expanded)
  }
 });
 const observer=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries)if(isIntersecting){observer.unobserve(target);target.load()}
 });
 customElements.define('ca-map-preview',class extends HTMLElement{
  connectedCallback(){
   this.item??=pending.get(this.dataset.token);
   if(this.item)observer.observe(this)
  }
  disconnectedCallback(){
   observer.unobserve(this);
   if(this.owned)URL.revokeObjectURL(this.owned);
   this.owned=null
  }
  async load(){
   const {name,file,url,image}=this.item,b=this.querySelector('button');
   try{
    let src=url;
    if(!src&&file){
     const blob=await file();
     if(!this.isConnected)return;
     src=this.owned=URL.createObjectURL(blob)
    }
    if(!src&&image){
     const canvas=document.createElement('canvas');
     canvas.width=image.width;canvas.height=image.height;
     canvas.getContext('2d').drawImage(image,0,0);src=canvas.toDataURL()
    }
    if(!src)throw Error('没有可预览的图像');
    const img=new Image();img.alt='';img.src=src;await img.decode();
    if(!this.isConnected)return;
    b.replaceChildren(img);
    b.onclick=()=>enlarge(src,name,img.naturalWidth,img.naturalHeight)
   }catch(error){b.title=name+' · '+error.message;b.disabled=true;b.innerHTML=icon('TriangleAlert',15)}
  }
 })
}
