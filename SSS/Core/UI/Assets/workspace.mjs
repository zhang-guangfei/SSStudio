import {graph,kinds,sections,upstream,labels,slotNames} from '../../Shared/Assets/index-model.mjs';
import {e,ico,btn,bits,badge,thumb,inspector} from './inspector.mjs';
import {createPreview} from './preview.mjs';
import {trace,findAcross} from './relations.mjs';
import {renderRigTree,renderRigInspector} from './rig-tree.mjs';
import {assetSession} from '../../App/asset-session.mjs';
import {applySelection,planApply,selectedItem,wornSlot,applyLabel} from '../../App/asset-actions.mjs';
import {registerPhotos} from './photos.mjs';

const layout=`<div class="av-header"><button class="outline" data-cmd="import">登记文件</button><code id="av-version"></code><small id="av-status"></small><i class="space"></i><button id="av-findAll" data-cmd="findAll" class="outline">搜索整个资产库 <kbd>Ctrl K</kbd></button>
  <div class="history"><button data-cmd="undo" aria-label="撤销草稿修改" title="撤销草稿修改" id="av-undo"></button><button data-cmd="redo" aria-label="重做草稿修改" title="重做草稿修改" id="av-redo"></button></div>
  <button id="av-review" data-cmd="review" class="primary">查看变更</button>
 </div>
 <div id="av-assets">
  <nav id="av-categories" aria-label="资产类别"></nav>
  <aside id="av-library">
   <div id="av-rigBrowser" hidden></div>
   <div class="bar"><h2 id="av-type"></h2><div class="space"></div><button id="av-sort" data-cmd="sort" title="切换排序"></button></div>
   <div class="searchbox"><span id="av-lens"></span><input type="search" id="av-q" aria-label="筛选列表" autocomplete="off" placeholder="筛选名称、文件、编号或摘要"></div>
   <div class="filterbar"><select id="av-facet" aria-label="筛选条件"></select><div class="space"></div><button data-cmd="list" id="av-listmode" aria-label="列表"></button><button data-cmd="tiles" id="av-tilemode" aria-label="缩略图"></button></div>
   <div id="av-results" aria-label="资产列表"></div>
   <div id="av-pages"></div>
  </aside>
  <article>
   <div id="av-breadcrumb"></div>
   <div id="av-workspace">
    <section id="av-viewport" aria-label="资产预览"></section>
    <section id="av-inspector" aria-label="检查器"></section>
   </div>
   <section id="av-dependencies" aria-label="资产关系"></section>
  </article>
 </div><dialog id="av-modal"></dialog><svg class="defs" aria-hidden="true" width="0" height="0"><defs id="av-filters"></defs></svg>`;
export function createAssetWorkspace(env){
const {root,state,run,message,showAssembly,filePrompt}=env;
const store=assetSession(env);
root.innerHTML=layout;
registerPhotos(root,store.library);
const $=id=>root.querySelector('#av-'+id);
const {preview,center,dispose}=createPreview(env,store.library,measured);

const s={morph:1,key:'part:top/1',type:'part',filter:'',sort:0,page:0,tiles:false,q:'',tab:0,mat:0,axis:0,mode:'',bone:'',modelRecipe:'',paletteKey:'',lampPart:'top/1',zoom:false,seek:.4,rel:'out',edits:new Map()};
const history=[],future=[],back=[],next=[];
let data,g,session=null,opened=false,version=0;
const active=()=>g.assets.get(s.key);
const snapshot=()=>{const {edits,...view}=s;return view};
const validKey=x=>g.assets.has(x);
const modal=$('modal'),per=36;
const arrows=(reverse=false)=>ico(reverse?'ChevronLeft':'ChevronRight',15);
const toast=text=>message(text);
const close=()=>{modal.close();modal.innerHTML='';session=null};
function resetSelected(key,view={}){
 const r=g.assets.get(key);
 const recipe=r.type==='model'&&r.in.some(x=>x.key===s.key)?s.key:'';
 const weightModel=r.type==='bone'?'model:'+active()?.raw.model:'';
 Object.assign(s,{key,morph:1,tab:0,axis:0,mat:0,mode:r.type==='physics'&&r.raw.bones.length?'rig':'',bone:'',modelRecipe:recipe,paletteKey:'',weightModel,zoom:false,seek:.4,rel:['texture','bone'].includes(r.type)||!r.out.length?'in':'out'},view)
}
function push(){back.push(snapshot());next.length=0}
function select(key,fromList=false,view={}){
 if(!validKey(key))return;
 if(key===s.key&&s.type===active().type&&fromList)return;
 push();resetSelected(key,view);
 if(!fromList)Object.assign(s,{type:active().type,page:0,filter:'',q:'',sort:0});
 if(!fromList)s.page=Math.max(0,Math.floor(filtered().indexOf(active())/per));
 render(true,fromList)
}
function travel(a,b){
 if(!a.length)return;
 b.push(snapshot());Object.assign(s,a.pop());render(true)
}
function nav(){
 $('categories').innerHTML=sections.map(([heading,ids])=>'<h3>'+heading+'</h3>'+ids.map(t=>btn('type',ico(kinds[t][1])+kinds[t][0]+'<span>'+g.lists[t].length+'</span>',t,s.type===t?'active':'',(!g.lists[t].length?'disabled ':'')+'aria-pressed="'+(s.type===t)+'"')).join('')).join('');
 $('review').innerHTML=ico('ClipboardList',16)+'草稿变更 · '+s.edits.size;
 $('undo').disabled=!history.length;$('redo').disabled=!future.length;
 $('version').textContent=data.revision?'版本 '+data.revision.slice(0,8):'本地库';
 $('status').textContent=s.edits.size?s.edits.size+' 个字段已调整':'原件只读 · 草稿仅在本次会话保留'
}
function filtered(){
 const tokens=s.q.normalize('NFKC').trim().toLowerCase().split(/\s+/);
 const rows=g.lists[s.type].filter(r=>((!s.filter||r.facet===s.filter)||(s.filter==='@shared'&&r.uses>1)||(s.filter==='@multiple'&&r.in.length>1)||r.channels?.some(k=>labels[k]===s.filter))&&tokens.every(t=>r.search.includes(t)));
 if(s.sort===1)rows.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
 if(s.sort===2)rows.sort((a,b)=>b.in.length-a.in.length);
 return rows
}
function list(reveal=false,keep=true){
 const tree=s.type==='bone';
 $('assets').classList.toggle('treeActive',tree);
 $('rigBrowser').hidden=!tree;
 if(tree)return renderRigTree($('rigBrowser'),g,s,select);
 const rows=filtered(),types=g.lists[s.type],names=new Set(types.map(x=>x.facet).filter(Boolean)),results=$('results'),scroll=results.scrollTop;
 $('type').textContent=kinds[s.type][0];$('q').value=s.q;
 $('sort').innerHTML=ico('ArrowLeftRight',14)+['默认排序','名称排序','引用最多'][s.sort];
 if(s.type==='texture')for(const r of types)for(const x of r.channels)names.add(labels[x]);
 const choices=[['','全部 · '+types.length],...(s.type==='texture'?[['@shared','多款共用 · '+types.filter(x=>x.uses>1).length]]:types.some(x=>x.in.length>1)?[['@multiple','多处引用']]:[]),...[...names].map(x=>[x,x])];
 $('facet').innerHTML=choices.map(([v,t])=>'<option value="'+e(v)+'" '+(v===s.filter?'selected':'')+'>'+e(t)+'</option>').join('');
 $('listmode').classList.toggle('active',!s.tiles);$('tilemode').classList.toggle('active',s.tiles);
 const pages=Math.max(1,Math.ceil(rows.length/per));s.page=Math.min(pages-1,s.page);
 const changed=new Set([...s.edits.values()].map(x=>x.key));
 results.classList.toggle('tiles',s.tiles);
 results.innerHTML=rows.slice(per*s.page,per*(s.page+1)).map(r=>
  btn('select',thumb(r)+bits(r.name,r.sub)+(changed.has(r.key)?'<span class="changed">草稿</span>':''),r.key,'','data-on="'+(s.key===r.key)+'" aria-pressed="'+(s.key===r.key)+'"')
 ).join('')||'<div class="empty">此范围没有匹配项'+btn('clear','清空筛选','','link')+'</div>';
 results.scrollTop=keep?scroll:0;
 if(reveal){
  const el=results.querySelector('[data-on=true]');
  if(el&&el.offsetTop)results.scrollTop+=el.getBoundingClientRect().top-results.getBoundingClientRect().top-48
 }
 $('pages').innerHTML=rows.length+' 项<i class="space"></i>'+btn('prev',arrows(true),'','','aria-label="上一页" '+(!s.page?'disabled':''))+(s.page+1)+' / '+pages+btn('next',arrows(),'','','aria-label="下一页" '+(s.page===pages-1?'disabled':''))
}
function breadcrumb(){
 const r=active();
 const item=selectedItem(r,g,s);
 const worn=wornSlot(state.doc,item);
 $('breadcrumb').innerHTML=btn('back',ico('ArrowLeft'),'','','aria-label="返回前一项" '+(!back.length?'disabled':''))+btn('forward',ico('ArrowRight'),'','','aria-label="前进" '+(!next.length?'disabled':''))+
 '<span class="divider"></span><small style="flex:none">'+kinds[r.type][0]+'</small>'+arrows()+'<h1 class="short" title="'+e(r.name)+'">'+e(r.name)+'</h1>'+badge(r.id.length>22?r.id.slice(0,10):r.id)+
 ([...s.edits.values()].some(f=>f.key===r.key)?badge('草稿','warm'):'')+'<i class="space"></i>'+
 (worn?btn('onRole',ico('ScanEye',15)+'角色中查看',worn,'outline onRole','title="查看当前角色中的装配结果"'):'')+
 (applyLabel[r.type]?btn('apply',applyLabel[r.type],'','primary'):'')+btn('trace',ico('Workflow',16)+'引用树','','outline','style="flex:none"')+btn('copy',ico('Copy',15),'','','aria-label="复制资产标识" title="复制资产标识"')
}
function relations(keep){
 const board=$('dependencies'),r=active(),scroll=$('relations')?.scrollTop||0;
 const groups={out:r.out,in:r.in,impact:upstream(g,r.key)},rows=groups[s.rel];
 const titles={out:'依赖项',in:'被引用',impact:'影响范围'};
 const tabbar=Object.keys(groups).map(k=>btn('rel',titles[k]+'<span>'+groups[k].length+'</span>',k,k===s.rel?'active':'')).join('');
 board.innerHTML='<div class="tabs">'+tabbar+'<i class="space"></i>'+btn('fold',ico(root.querySelector('article').classList.contains('full')?'ChevronUp':'ChevronDown'),'','','aria-label="折叠或展开关系区"')+'</div>'+
 '<div id="av-relations">'+(rows.length?'<div class="tr heading"><span>资产类别</span><span>名称 / 定位</span><span>关系</span><span>'+(s.rel==='impact'?'最短引用路径 · 上一项':'位置 / 用途')+'</span><span></span></div>'+
 rows.map(x=>{
  const n=g.assets.get(x.key);
  return btn('goto','<span class="row">'+ico(kinds[n.type][1],15)+kinds[n.type][0]+'</span><span class="row">'+(n.image?thumb(n,true):'')+'<span class="short" title="'+e(n.name)+'">'+e(n.name)+'</span></span><span class="short">'+e(x.label)+'</span><small class="short" title="'+e(x.info)+'">'+e(x.info||'—')+'</small>'+arrows(),x.key,'tr')
 }).join(''):'<div class="empty">'+(s.rel==='out'?'没有独立登记的下级资产':'当前索引内未找到上级引用')+'</div>')+'</div>';
 if(keep)$('relations').scrollTop=scroll
}
function inspect(keep){
 const pane=$('inspector'),scroll=pane.scrollTop;
 pane.innerHTML=s.type==='bone'?renderRigInspector(active(),g,s):inspector(active(),g,s);pane.scrollTop=keep?scroll:0
}
function render(reveal=false,keep=false){
 nav();list(reveal&&!keep,keep);breadcrumb();inspect(!reveal);relations(!reveal);preview(active(),g,s);
 const a=active().raw;
 if(a.personal&&!a.info)store.describe(a).then(()=>{if(opened&&active().raw===a)inspect(true)}).catch(err=>message(err.message,true))
}
function applyEdits(edits){
 s.edits=edits;g=graph(data,edits);render(false,true)
}
function commit(fields){
 const edits=new Map(s.edits);
 for(const f of fields){
  const id=f.key+'|'+f.prop;
  if(f.before===f.after)edits.delete(id);else edits.set(id,f)
 }
 if(JSON.stringify([...edits])===JSON.stringify([...s.edits]))return;
 history.push(s.edits);future.length=0;
 applyEdits(edits)
}
function undo(a,b){
 if(!a.length)return;
 b.push(s.edits);applyEdits(a.pop())
}
function showModal(title,body,end){
 modal.innerHTML='<div class="modalbar"><h2>'+e(title)+'</h2><i class="space"></i>'+btn('close',ico('X'),'','','aria-label="关闭"')+'</div><div class="dialogcontent">'+body+'</div><div class="modalbar end"><i class="space"></i>'+end+'</div>';
 if(!modal.open)modal.showModal()
}
function pretty(v){
 return v?g.assets.get('texture:'+v)?.name+' · '+String(v).slice(0,8):'无'
}
const fieldName=k=>({'tint':'分区色',roughness:'粗糙度',normalScale:'法线强度',weight:'目标值',part:'套装部件',map:'贴图',style:'渲染模式',value:'预设输入',key:'主光',rim:'轮廓光',fill:'补光',elevation:'仰角',azimuth:'方位角',environment:'环境光',keyColor:'主光颜色',fillColor:'补光颜色',rimColor:'轮廓光颜色'})[k]||k;
function review(){
 const edits=[...s.edits.values()],impact=new Set(edits.flatMap(x=>upstream(g,x.key).map(r=>r.key)));
 const details=edits.map(f=>{
  const [k,n,j]=f.prop.split('.');
  const show=v=>k==='map'?pretty(v):k==='part'?g.assets.get('part:'+v).name:typeof v==='number'?Number(v.toFixed(5)):v;
  const addon=k==='part'?' · '+slotNames[f.before.split('/')[0]]:k==='tint'?' · '+(+n+1):n?' · '+(labels[n]||n):'';
  const title=k==='palette'?slotNames[n]+'配色 · 色区 '+(+j+1):fieldName(k)+addon;
  return '<div class="diff">'+btn('goto',bits(g.assets.get(f.key).name,title),f.key,'link bits')+'<span class="short" title="'+e(show(f.before))+'">'+e(show(f.before))+'</span>'+ico('ArrowRight',15)+'<b class="short" title="'+e(show(f.after))+'">'+e(show(f.after))+'</b>'+btn('revert','移除',f.key+'|'+f.prop,'link')+'</div>'
 }).join('');
 showModal('草稿变更 · '+edits.length,edits.length?'<div class="meta">关联 '+impact.size+' 个上级对象。按当前引用去重，套装可能有独立覆盖。应用所选对象时写入当前角色。导出的 JSON 仅供复核。</div>'+details:'<div class="empty">还没有变更。可以调整材质、改绑贴图或替换套装部件。</div>',btn('close','返回检查')+(edits.length?btn('clearEdits','全部移除','','outline')+btn('export',ico('Download',16)+'导出变更清单','','primary'):''))
}
function swap(selected){
 const src=active(),rows=src.in;
 if(!rows.length)return;
 const channel=selected||rows[0].pin;
 const candidates=g.lists.texture.filter(t=>t!==src&&(t.channels.includes(channel)||t.channel===channel)&&t.raw.width===src.raw.width&&t.raw.height===src.raw.height);
 const list=rows.map((x,i)=>{
  const m=g.assets.get(x.key),p=m.raw.item;
  if(x.pin!==channel)return '';
  return '<label class="choice"><input type="checkbox" data-use="'+i+'" '+(rows.filter(r=>r.pin===channel).length===1?'checked':'')+'>'+thumb(g.assets.get('part:'+p.id))+bits(p.name,m.name+' · '+x.label)+badge(p.id)+'</label>'
 }).join('');
 session={rows,src,candidates};
 showModal('改绑贴图 · '+labels[channel],'<div class="meta">只改勾选位置的材质绑定，原图留在库中。候选按通道与分辨率筛选，仍需检查 UV。确认后可在对应材质预览。</div><div class="head" style="margin-top:14px"><h3>选择引用位置</h3><i class="space"></i>'+btn('alluses','选择同通道全部','','link')+'</div>'+list+'<div class="head" style="margin-top:14px"><h3>替换为 · '+candidates.length+' 张同通道同尺寸贴图</h3></div>'+
 (candidates.length?'<div class="row"><span id="av-replacement"></span><select class="long" id="av-candidate" aria-label="候选贴图">'+candidates.map(t=>'<option value="'+e(t.id)+'">'+e(t.name+' · '+t.id.slice(0,8)+' · '+t.raw.name)+'</option>').join('')+'</select></div>':'<p>没有符合条件的候选图。</p>'),btn('close','取消')+btn('confirmSwap','加入草稿','','primary','id="av-confirmSwap"'));
 if(src.channels.length>1)modal.querySelector('.dialogcontent').insertAdjacentHTML('afterbegin','<div class="tabs" style="margin-bottom:10px">'+src.channels.map(k=>btn('swap-channel',labels[k],k,k===channel?'active':'')).join('')+'</div>');
 updateSwap()
}
function updateSwap(){
 const n=modal.querySelectorAll('[data-use]:checked').length;
 if($('replacement'))$('replacement').innerHTML=thumb(g.assets.get('texture:'+$('candidate').value));
 $('confirmSwap').disabled=!n||!$('candidate');$('confirmSwap').textContent='加入草稿 · '+n+' 处'
}
function pickPart(i){
 const r=active(),p=g.assets.get('part:'+r.parts[i]);
 const choices=g.lists.part.filter(a=>!a.raw.male&&a!==p&&a.raw.slot===p.raw.slot&&!r.parts.includes(a.id));
 session={r,i,choices};
 showModal('替换'+slotNames[p.raw.slot]+' · '+p.name,'<div class="meta">只修改 '+e(r.id)+' 的部件引用，保留套装当前配色。请另行核对遮挡和配色适配。</div>'+
  (choices.map(n=>btn('choosePart',thumb(n)+bits(n.name,n.sub)+arrows(),n.id,'choice')).join('')||'<div class="empty">没有其他可用款式</div>'),btn('close','取消'))
}
function traceModal(direction){
 const r=active();
 session=trace(r,g,direction||(s.rel==='impact'||s.rel==='in'?'in':'out'));
 showModal('引用树 · '+r.name,session.body,btn('close','返回资产','','outline'))
}
function searchModal(){
 showModal('搜索整个资产库','<input id="av-findInput" type="search" placeholder="款式、贴图、骨骼名或资产编号"><div id="av-globalList"></div>','<small id="av-hits"></small>'+btn('close','关闭'));
 $('findInput').value=s.q;$('findInput').focus();$('findInput').select();searchRows()
}
function searchRows(){
 const res=findAcross(g,$('findInput').value);
 $('hits').textContent=res.total+' 项匹配 · 每类显示前 4 项';
 $('globalList').innerHTML=res.rows;$('globalList').scrollTop=0
}
function command(cmd,v,node){
 const r=active();
 switch(cmd){
  case 'back':return travel(back,next);
  case 'forward':return travel(next,back);
  case 'goto':if(modal.open)close();return select(v);
  case 'onRole':return showAssembly(v);
  case 'import':return filePrompt('batch');
  case 'apply':{
   const plan=planApply(state.doc,r,g,s,state.sel);
   session={plan};
   return showModal(applyLabel[r.type]+' · '+r.name,'<p>'+e(plan.text)+'</p><p>应用到「'+e(state.doc.name)+'」。变更进入角色撤销记录，库中原件保留。</p>',btn('close','取消')+btn('confirmApply','应用到角色','','primary'))
  }
  case 'confirmApply':{
   const {plan}=session;close();
   return run('正在应用到当前角色',()=>applySelection(env,store,r,g,s,plan))
  }
  case 'bind':return bind(v);
  case 'chooseBinding':{
   const {key,channel,before}=session;
   close();commit([{key,prop:'map.'+channel,before,after:v}]);return
  }
  case 'jump':{
   const box=$('inspector'),blocks=[...box.querySelectorAll('.block')],target=blocks[blocks.indexOf(node.closest('.block'))+Number(v)];
   if(target)box.scrollTop+=target.getBoundingClientRect().top-box.getBoundingClientRect().top-(box.querySelector('.tabs')?.offsetHeight||0);
   return
  }
  case 'select':return select(v,true);
  case 'type':return select(v==='bone'&&g.assets.has('bone:base/cf_s_spine03')?'bone:base/cf_s_spine03':g.lists[v][0]?.key);
  case 'clear':s.filter=s.q='';s.page=0;return list(false,false);
  case 'sort':s.sort=(s.sort+1)%3;s.page=0;return list(false,false);
  case 'list':case 'tiles':s.tiles=cmd==='tiles';return list(true);
  case 'prev':case 'next':s.page+=cmd==='prev'?-1:1;return list(false,false);
  case 'tab':{
   s.tab=+v;
   const skin=(r.type==='part'&&s.tab===2||r.type==='model'&&s.tab===1)&&r.raw.bones.length;
   if(skin){s.mode='rig';s.bone||=r.raw.bones[0].name}
   else if(['rig','bone'].includes(s.mode))s.mode='';
   inspect(false);return preview(r,g,s)
  }
  case 'mode':s.mode=v;if(['bone','rig'].includes(v)&&['model','part'].includes(r.type)){s.tab=r.type==='model'?1:2;s.bone||=r.raw.bones[0].name;inspect(false)}return preview(r,g,s);
  case 'rigToggle':s.hideRig=!s.hideRig;return preview(r,g,s);
  case 'bone':s.mode='bone';s.bone=v;inspect(true);return preview(r,g,s);
  case 'axis':s.axis=+v;inspect(true);return preview(r,g,s);
  case 'center':return center();
  case 'zoom':s.zoom=!s.zoom;return preview(r,g,s);
  case 'rel':s.rel=v;root.querySelector('article').classList.remove('full');return relations(false);
  case 'fold':root.querySelector('article').classList.toggle('full');return relations(true);
  case 'undo':return undo(history,future);
  case 'redo':return undo(future,history);
  case 'close':return close();
  case 'review':return review();
  case 'revert':commit([{...s.edits.get(v),after:s.edits.get(v).before}]);return review();
  case 'clearEdits':commit([...s.edits.values()].map(x=>({...x,after:x.before})));close();return toast('已清除草稿，可撤销');
  case 'swap':return swap();
  case 'swap-channel':return swap(v);
  case 'trace':return traceModal();
  case 'direction':return traceModal(v);
  case 'expandTree':return session.expand(node);
  case 'findAll':return searchModal();
  case 'scope':{
   const query=$('findInput').value;close();push();
   Object.assign(s,{type:v,q:query,filter:'',page:0,sort:0});resetSelected(filtered()[0].key);return render(true)
  }
  case 'pickpart':return pickPart(+v);
  case 'editPalette':select(v,false,{tab:1,paletteKey:r.key});return $('inspector').querySelector('.swatches')?.closest('section')?.scrollIntoView({block:'nearest'});
  case 'choosePart':{
   const {r,i,choices}=session;if(!choices.some(a=>a.id===v))return;
   close();commit([{key:r.key,prop:'part.'+i,before:r.raw.parts[i],after:v}]);return toast('已替换草稿中的部件引用')
  }
  case 'alluses':for(const x of modal.querySelectorAll('[data-use]:enabled'))x.checked=true;return updateSwap();
  case 'confirmSwap':{
   const after=$('candidate').value,fields=Array.from(modal.querySelectorAll('[data-use]:checked'),x=>{
    const {key,pin}=session.rows[+x.dataset.use];
    return {key,prop:'map.'+pin,before:g.assets.get(key).raw.m.maps[pin],after}
   });
   close();commit(fields);return toast('已改绑 '+fields.length+' 处 · 查看草稿可逐项核对')
  }
  case 'copy':return navigator.clipboard.writeText(r.key).then(()=>toast('已复制 '+r.key)).catch(()=>toast(r.key));
  case 'export':{
   const revisions=[...s.edits.values()].map(f=>({...f,asset:g.assets.get(f.key).name,parents:upstream(g,f.key).map(x=>x.key)}));
   const file=JSON.stringify({purpose:'charaAuto 资产变更清单',runtime:data.revision,revisions},null,2);
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([file],{type:'application/json'}));a.download='asset-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);return
  }
 }
}
root.addEventListener('click',ev=>{
 const b=ev.target.closest('button[data-cmd]');if(b)try{command(b.dataset.cmd,b.dataset.ref,b)}catch(error){message(error.message,true)}
});
document.addEventListener('keydown',ev=>{
 if(!opened||root.hidden||root.closest('[inert]')||document.querySelector('dialog[open]'))return;
 if(!modal.open&&ev.ctrlKey&&ev.key.toLowerCase()==='k'){ev.preventDefault();return searchModal()}
 if(modal.open||ev.target.matches('input,select'))return;
 if(ev.key==='/'&&!ev.ctrlKey){ev.preventDefault();$(s.type==='bone'?'rigQuery':'q')?.focus();return}
 if(ev.ctrlKey&&!ev.altKey&&['z','y'].includes(ev.key.toLowerCase())){ev.preventDefault();command(ev.key==='y'||ev.shiftKey?'redo':'undo')}
});
function editFor(el){
 const numeric=el.type!=='color';
 const val=numeric?el.valueAsNumber:el.value;
 return {key:el.dataset.key,prop:el.dataset.change,before:numeric?+el.dataset.base:el.dataset.base,after:val}
}
root.addEventListener('input',ev=>{
 const x=ev.target;
 if(x.id==='av-morph'){s.morph=x.valueAsNumber;x.nextElementSibling.textContent=s.morph;return preview(active(),g,s)}
 if(x.id==='av-bindSearch')return bindRows();
 if(x.id==='av-findInput')return searchRows();
 if(x.id==='av-q'){s.q=x.value;s.page=0;list(false,false);return}
 if(x.id==='av-seek'){
  s.seek=x.valueAsNumber;
  return preview(active(),g,s,true)
 }
 if(!x.dataset.change||!x.validity.valid)return;
 const f=editFor(x);if(f.after==null||Number.isNaN(f.after))return;
 if(x.type==='range')x.nextElementSibling.value=f.after;
 if(x.type==='number')x.previousElementSibling.value=f.after;
 const edits=new Map(s.edits);edits.set(f.key+'|'+f.prop,f);preview(active(),g,{...s,edits})
});
root.addEventListener('change',ev=>{
 const x=ev.target;
 if(x.id==='av-facet'){s.filter=x.value;s.page=0;return list(false,false)}
 if(x.id==='av-candidate'||x.hasAttribute('data-use'))return updateSwap();
 if(x.dataset.select){
  const k=x.dataset.select;
  if(k==='shader')return commit([{key:'light:00',prop:'style',before:data.lights.style,after:x.value}]);
  if(k==='paletteKey')s.mode='';
  s[k]=k==='mat'?+x.value:x.value;inspect(true);return preview(active(),g,s)
 }
 if(!x.dataset.change)return;
 if(!x.validity.valid||x.value===''){inspect(true);preview(active(),g,s);return}
 const f=editFor(x);commit([f])
});
modal.addEventListener('cancel',ev=>{ev.preventDefault();close()});
for(const [id,name] of Object.entries({lens:'Search',listmode:'ListChecks',tilemode:'LayoutGrid',undo:'Undo2',redo:'Redo2'}))$(id).innerHTML=ico(name,16);
$('findAll').insertAdjacentHTML('afterbegin',ico('Search',16));

$('viewport').addEventListener('inspect-asset',event=>command(event.detail.cmd,event.detail.ref));
function measured(item,unit){
 const counts=new Map();
 for(const mesh of unit.meshes){
  const {skinWeight:w,skinIndex:idx}=mesh.geometry.attributes;
  if(!mesh.skeleton||!w||!idx)continue;
  for(let n=0;n<w.count;n++){
   const used=new Set();
   for(let k=0;k<4;k++){
    if(w.getComponent(n,k)<=0)continue;
    const b=mesh.skeleton.bones[idx.getComponent(n,k)];
    if(!b||used.has(b))continue;
    used.add(b);const key=b.userData.name||b.name;
    counts.set(key,(counts.get(key)||0)+1)
   }
  }
 }
 item.bones=[...counts].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count);
 item.measured=true;
 if(opened&&active().raw===item){inspect(true);preview(active(),g,s)}
}
function bind(v){
 const [key,channel]=v.split('|'),m=g.assets.get(key).raw.m;
 const before=m.maps[channel];
 session={key,channel,before};
 showModal('绑定贴图 · '+labels[channel],'<div class="meta">仅更改此材质槽。优先列出相同通道的贴图，请检查 UV 与遮罩尺寸。</div><input type="search" aria-label="搜索贴图" placeholder="名称、所属部件或文件摘要" id="av-bindSearch"><div id="av-bindRows"></div>',btn('close','取消'));
 bindRows()
}
function bindRows(){
 const {channel}=session,tokens=$('bindSearch').value.trim().toLowerCase().split(/\s+/);
 const rows=g.lists.texture.filter(t=>tokens.every(q=>t.search.includes(q))).sort((a,b)=>Number(b.channels.includes(channel))-Number(a.channels.includes(channel)));
 $('bindRows').innerHTML=rows.slice(0,40).map(t=>btn('chooseBinding',thumb(t)+bits(t.name,t.sub+' · '+t.id.slice(0,10)),t.id,'choice')).join('')+'<small>共 '+rows.length+' 项 · 显示前 40 项</small>'
}
async function open(slot=''){
 opened=true;
 const request=++version;
 await state.lib.refresh();
 const fresh=await store.index();
 if(!opened||request!==version)return;
 data=fresh;g=graph(data,s.edits);
 if(!active()){
  const first=g.lists.part[0]||g.lists.model[0]||g.lists.texture[0]||g.lists.card[0]||g.lists.profile[0]||g.lists.light[0];
  resetSelected(first.key,{type:first.type})
 }
 const part=state.doc.parts.find(p=>p.slot===slot);
 if(part){
  const row=g.lists.part.find(r=>wornSlot(state.doc,r.raw)===slot)??g.assets.get('model:'+part.asset);
  if(row){select(row.key);return}
 }
 render(false,true);
 if(data.issues.length)message('部分文件不可读取 · '+data.issues[0],true)
}
function leave(){
 opened=false;version++;
 close();dispose();$('results').replaceChildren();$('inspector').replaceChildren();$('dependencies').replaceChildren()
}
return {open,close:leave,refresh:()=>opened&&open(),
 get drafts(){return [...s.edits.values()]},
 async locate(key){await open();if(opened)select(key)}
}
}
