import {esc as e,icon} from '../Components/icons.mjs';
import {lerpRule,params} from '../../Engine/Parameters/parameters.mjs';
import {findEdit} from '../../Shared/Assets/index-model.mjs';

const groups=new Map(params.map(p=>[p.key,p.group]));
const modes=['层级','身体调节','表情','动作','物理'];
const kinds={position:'位移',rotation:'旋转',scale:'缩放',morph:'形态键'};
const sessions=new WeakMap();
const number=(n,d=3)=>Number(n.toFixed(d)).toString();
const headName={cf_O_face:'面部',cf_O_mayuge:'眉毛',cf_O_eyelash_up:'上睫毛',cf_O_eyelid:'眼睑',
 cf_O_canine:'犬齿',cf_O_tooth:'牙齿',o_tango:'舌头'};
const keyOf=(name,slot='base')=>'bone:'+slot+'/'+name;
const source=(r,type)=>[...new Set(r.in.filter(row=>row.key.startsWith(type+':')).map(row=>row.key))];
const groupBy=(items,key)=>{
 const m=new Map();
 for(const item of items){
  const k=key(item);
  if(!m.has(k))m.set(k,[]);
  m.get(k).push(item);
 }
 return [...m];
};
const node=(label,key='',tag='',children=[],icon='',open=false,sub='')=>({label,key,tag,children,icon,open,sub});
const rigsFor=(g,r)=>g.data.rigPhysics?.rigs[r.raw.model]??[];
const colliders=g=>g.data.rigPhysics?.colliders??[];
const colliderName=c=>({MagicaCapsuleCollider:'Magica 胶囊',MagicaSphereCollider:'Magica 球体',DynamicBoneCollider:'DynamicBone'})[c.type]??c.type;
const radius=c=>'半径 '+[...new Set(c.radii.map(v=>number(v*1000,1)))].join(' / ')+' mm';
const degree=n=>n==null?'':n>0&&n<.01?'<0.01°':number(n,2)+'°';

function hierarchy(g){
 const children=new Map(groupBy(g.lists.bone,r=>keyOf(r.raw.parent,r.raw.slot)));
 const anchors=new Set([...colliders(g).map(c=>c.anchor),...g.lists.physics.flatMap(p=>rigsFor(g,p).flatMap(t=>t.anchors))]);
 const make=r=>{
  const childrenHere=(children.get(r.key)??[]).map(make);
  const tags=[source(r,'param').length?'调':'',source(r,'clip').length?'动':'',
   r.raw.slot==='base'&&anchors.has(r.name)?'物':''].filter(Boolean).join(' ');
  const root=!r.raw.parent;
  return node(root?r.facet+'骨架':r.name,r.key,root?g.lists.bone.filter(b=>b.raw.slot===r.raw.slot).length:tags,
   childrenHere,root?'Workflow':r.raw.joint?'Bone':'CircleDashed',
   root||childrenHere.length===1||['cf_j_hips','cf_j_spine01','cf_j_waist01'].includes(r.name),root?r.name:'');
 };
 return g.lists.bone.filter(r=>!r.raw.parent).map(make);
}

function adjustments(g,s){
 const inputs=[...g.lists.param].sort((a,b)=>Number(b.raw.bindings[0].slot==='base')-Number(a.raw.bindings[0].slot==='base'));
 return groupBy(inputs,p=>p.facet+' · '+(groups.get(p.id)??'姿态')).map(([name,parameters],i)=>{
  const rows=parameters.map(p=>{
   const value=findEdit(s.edits,p.key,'value',p.raw.value);
   const targets=groupBy(p.raw.bindings,b=>b.kind==='morph'?'morph:'+b.target:keyOf(b.target,b.slot)).map(([key,rules])=>{
    if(rules[0].kind==='morph')return node('形态键 #'+rules[0].target,key,'',[],'Blend',false,g.assets.get(key)?.name);
    const axis=groupBy(rules,b=>b.kind).map(([k,rs])=>kinds[k]+' '+rs.map(r=>r.axis).join('').toUpperCase()).join(' · ');
    return node(rules[0].target,key,'',[],'Bone',false,axis);
   });
   return node(p.name,p.key,number(value),targets,'SlidersHorizontal',p.id==='body0',p.id+' · '+p.raw.bindings.length+' 条规则');
  });
  return node(name,'',rows.length,rows,'',!i);
 });
}

function expressions(g,s){
 const presets=g.lists.expression.map((r,i)=>{
  const goals=r.raw.targets.map(v=>{
   const key='morph:'+v.index,m=g.assets.get(key).raw;
   return node('#'+v.index+' · '+(headName[m.mesh]??m.mesh),key,number(findEdit(s.edits,r.key,'weight.'+v.index,v.value)),[],'Blend',false,m.name);
  });
  return node(r.name,r.key,goals.length+' 键',goals,'ScanFace',i===1);
 });
 const meshes=groupBy(g.lists.morph,m=>m.raw.mesh).map(([mesh,items])=>node(headName[mesh]??mesh,'',items.length,
  items.map(m=>node(m.name,m.key,'#'+m.id,[],'Blend')),'Box',false,mesh));
 return [node('表情预设','',presets.length,presets,'',true),node('按网格查看形态键','',g.lists.morph.length,meshes,'',true)];
}

function motion(g){
 return g.lists.clip.map((r,i)=>{
  const {joints,hips,duration,peakDegrees}=r.raw;
  const tracks=joints.map((name,j)=>({name,peak:peakDegrees?.[j]}))
   .sort((a,b)=>(b.peak??0)-(a.peak??0))
   .map(({name,peak})=>node(name,keyOf(name),degree(peak),[],'Rotate3d'));
  const visible=tracks.slice(0,6);
  if(tracks.length>6)visible.push(node('其余轨道','',tracks.length-6,tracks.slice(6)));
  const rows=[node('旋转轨道','',tracks.length,visible,'',true)];
  if(hips.length)rows.unshift(node('cf_j_hips',keyOf('cf_j_hips'),'位移',[],'Move3d',false,hips.length+' 个采样点'));
  return node(r.name,r.key,number(duration)+' s',rows,'Orbit',!i,r.id);
 });
}

function physics(g){
 const byBody=groupBy(colliders(g),c=>c.anchor).map(([name,all])=>
  node(name,keyOf(name),all.length,all.map(c=>node(c.hit,'','',[],'',false,colliderName(c)+' · '+radius(c))),'Bone'));
 const garments=g.lists.physics.map((r,i)=>{
  const groups=rigsFor(g,r);
  const rows=r.raw.chains.map((names,j)=>{
   const group=groups[j];
   const points=names.map((name,k)=>node(name,'',group?(group.fixed[k]?'固定':'自由'):''));
   const roots=[];
   for(const [k,n] of points.entries()){
    const parent=group?.parents[k];
    if(parent>=0)points[parent].children.push(n);else roots.push(n);
    n.open=!i&&j===0;
   }
   return node('骨链组 '+(j+1),'',names.length+' 点',roots,'Workflow',!i&&!j,
    group?group.type+' · '+(group.collision?'启用碰撞':'关闭碰撞'):'');
  });
  const anchors=[...new Set(groups.flatMap(t=>t.anchors))].map(n=>node(n,keyOf(n),'挂点',[],'Bone'));
  return node(g.assets.get('part:'+r.id).name,r.key,rows.length+' 组',[...anchors,...rows],'Shirt',!i,r.id);
 });
 return [node('服装动态链','',garments.length+' 件',garments,'',true),node('身体碰撞体','',colliders(g).length,byBody,'',true)];
}

const treeBuilders=[hierarchy,adjustments,expressions,motion,physics];
const hints=['调 · 参数联动　动 · 动作轨道　物 · 物理挂点','输入参数 → 骨架节点 → 作用轴','表情预设 → 头部形态键 · 目标权重','轨道按相对首帧的局部旋转峰值排序','服装局部骨链与身体碰撞体分别列出'];
const normalize=t=>String(t).normalize('NFKC').toLowerCase();
function prepare(rows,prefix='',depth=0){
 return rows.map((n,i)=>{
  n.id=prefix+i;n.depth=depth;
  n.search=normalize([n.label,n.key,n.sub,n.tag].join(' '));
  prepare(n.children,n.id+'.',depth+1);
  return n;
 });
}
function contains(nodes,key,ancestors=[]){
 for(const n of nodes){
  if(n.key===key)return ancestors;
  const path=contains(n.children,key,[...ancestors,n]);
  if(path)return path;
 }
}
function treeMarkup(nodes,state,selected){
 const terms=normalize(state.q).trim().split(/\s+/).filter(Boolean);
 let count=0;
 function render(n,showBranch=false){
  const hit=showBranch||terms.every(t=>n.search.includes(t));
  const open=state.toggles.get(n.id)??(terms.length>0||n.open);
  const contents=(open||!hit)?n.children.map(child=>render(child,hit)).join(''):'';
  if(!hit&&!contents)return '';
  count++;
  const branch=!!n.children.length;
  const pressed=n.key===selected;
  const toggle=branch?'<button class="rt-toggle" data-rt-fold="'+n.id+'" aria-expanded="'+open+'" aria-label="'+(open?'折叠':'展开')+e(n.label)+'">'+icon(open?'ChevronDown':'ChevronRight',14)+'</button>':'<span class="rt-leaf"></span>';
  const label=(n.icon?icon(n.icon,15):'')+'<span class="bits"><b>'+e(n.label)+'</b>'+(n.sub?'<small>'+e(n.sub)+'</small>':'')+'</span>'+
   (n.tag!==''?'<span class="rt-tag">'+e(n.tag)+'</span>':'');
  const inside='class="rt-name" title="'+e([n.label,n.sub,n.tag].filter(Boolean).join(' · '))+'"';
  const main=n.key?'<button '+inside+' data-rt-key="'+e(n.key)+'" aria-pressed="'+pressed+'">'+label+'</button>':
   branch?'<button '+inside+' data-rt-fold="'+n.id+'" aria-expanded="'+open+'">'+label+'</button>':'<div '+inside+'>'+label+'</div>';
  return '<div class="rt-line'+(!n.depth?' rt-top':'')+(pressed?' rt-active':'')+'" style="--depth:'+Math.min(9,n.depth)+'">'+toggle+main+'</div>'+(open?contents:'');
 }
 const body=nodes.map(n=>render(n)).join('');
 return {body,count};
}

export function renderRigTree(container,g,s,select){
 let session=sessions.get(container);
 if(!session){
  session={mode:0,last:'',views:modes.map(()=>({toggles:new Map(),q:'',scroll:0}))};
  sessions.set(container,session);
 }
 const host=container;
 const state=()=>session.views[session.mode];
 const tree=()=>host.querySelector('.rt-tree');
 if(tree())state().scroll=tree().scrollTop;
 if(session.last!==s.key&&s.key.startsWith('bone:')){
  if(!contains(treeBuilders[session.mode](g,s),s.key))session.mode=0;
  if(!session.jump)state().q=s.q||'';
 }
 const reveal=session.last!==s.key&&!session.jump;
 session.last=s.key;session.jump=false;
 let nodes;
 function redraw(focus=false){
  const view=state(),list=tree(),scroll=view.scroll;
  const {body,count}=treeMarkup(nodes,view,s.key);
  list.innerHTML=body||'<div class="rt-empty">未找到匹配项<button data-rt-clear>清除筛选</button></div>';
  host.querySelector('.rt-count').textContent=count+' 行';
  list.scrollTop=scroll;
  if(focus){
   const row=list.querySelector('.rt-active');
   if(row){
    const box=list.getBoundingClientRect(),b=row.getBoundingClientRect();
    if(b.top<box.top||b.bottom>box.bottom)list.scrollTop+=b.top-box.top-list.clientHeight/3;
   }
  }
  view.scroll=list.scrollTop;
 }
 function build(focus){
  const view=state();
  nodes=prepare(treeBuilders[session.mode](g,s));
  if(focus)for(const n of contains(nodes,s.key)??[])view.toggles.set(n.id,true);
  host.innerHTML='<div class="rt-header"><h2>骨架节点</h2><small>'+g.lists.bone.length+' 个节点</small><i class="space"></i>'+
   '<button data-rt-expand="yes" title="全部展开" aria-label="全部展开">'+icon('Plus',15)+'</button><button data-rt-expand="no" title="全部折叠" aria-label="全部折叠">'+icon('Minus',15)+'</button></div>'+
   '<div class="rt-modes">'+modes.map((label,i)=>'<button data-rt-mode="'+i+'" aria-pressed="'+(session.mode===i)+'">'+label+'</button>').join('')+'</div>'+
   '<div class="rt-search">'+icon('Search',15)+'<input id="av-rigQuery" type="search" aria-label="搜索当前节点树" placeholder="搜索名称、节点或编号" value="'+e(view.q)+'"></div>'+
   '<div class="rt-hint">'+hints[session.mode]+'</div><div class="rt-tree" aria-label="'+modes[session.mode]+'节点树"></div>'+
   '<div class="rt-footer"><small class="rt-count"></small><i class="space"></i><button data-rt-focus>'+icon('Focus',14)+'定位当前节点</button></div>';
  tree().onscroll=()=>{view.scroll=tree().scrollTop};
  redraw(focus);
 }
 host.oninput=ev=>{
  if(ev.target.id!=='av-rigQuery')return;
  const v=state();v.q=ev.target.value;v.scroll=0;v.toggles.clear();redraw();
 };
 host.onclick=ev=>{
  const button=ev.target.closest('button');
  if(!button)return;
  const d=button.dataset,v=state();
  v.scroll=tree().scrollTop;
  if(d.rtKey){
   session.jump=d.rtKey.startsWith('bone:');select(d.rtKey);session.jump=false;return;
  }
  if(d.rtMode!==undefined){session.mode=Number(d.rtMode);build(false);return}
  if(d.rtFold!==undefined){
   v.toggles.set(d.rtFold,button.getAttribute('aria-expanded')!=='true');
   redraw();
   host.querySelector('[data-rt-fold="'+d.rtFold+'"]')?.focus({preventScroll:true});
   return;
  }
  if(d.rtExpand){
   const visit=rows=>rows.forEach(n=>{if(n.children.length){v.toggles.set(n.id,d.rtExpand==='yes');visit(n.children)}});
   visit(nodes);v.scroll=0;redraw();return;
  }
  if(d.rtFocus!==undefined){
   if(!contains(nodes,s.key))session.mode=0;
   state().q='';build(true);return;
  }
  if(d.rtClear!==undefined){v.q='';v.toggles.clear();build(true)}
 };
 build(reveal);
}

const block=(label,html,extra='')=>'<section class="block"><div class="head"><h3>'+e(label)+'</h3><i class="space"></i>'+extra+'</div>'+html+'</section>';
const link=(key,label,sub,right='')=>'<button class="ref" data-cmd="goto" data-ref="'+e(key)+'"><span class="bits"><b>'+e(label)+'</b><small>'+e(sub)+'</small></span>'+right+icon('ChevronRight',14)+'</button>';
export function renderRigInspector(r,g,s){
 const a=r.raw,assets=g.assets;
 const param=source(r,'param').map(k=>assets.get(k));
 const clips=source(r,'clip').map(k=>assets.get(k));
 const models=source(r,'model').map(k=>assets.get(k));
 const path=[];
 for(let parent=a.parent;parent;){
  const b=assets.get(keyOf(parent,a.slot));
  if(!b)break;
  path.unshift('<button data-cmd="goto" data-ref="'+e(b.key)+'">'+e(b.name)+'</button>');
  parent=b.raw.parent;
 }
 const children=r.in.filter(x=>x.label==='子节点').map(x=>assets.get(x.key));
 const stats=[['参数输入',param.length],['动作片段',clips.length],['关联模型',models.length]];
 const position=a.position?'<div class="row"><span>静置坐标</span><code>'+a.position.map((v,i)=>'XYZ'[i]+' '+number(v,4)).join('　')+'</code></div>':'';
 let html=block(r.facet+'骨架 · '+(a.joint?'蒙皮关节':'控制节点'),
  '<code>'+e(a.name)+'</code>'+position+'<div class="triplet rt-stats">'+stats.map(([label,n])=>'<div><strong>'+n+'</strong><small>'+label+'</small></div>').join('')+'</div>');
 if(param.length)html+=block('调节来源',param.map(p=>{
  const value=findEdit(s.edits,p.key,'value',p.raw.value);
  const rules=p.raw.bindings.filter(b=>b.slot===a.slot&&b.target===a.name);
  const outputs=rules.map(b=>kinds[b.kind]+' '+b.axis.toUpperCase()+' '+number(lerpRule({curve:b.points},value),5)+(b.kind==='rotation'?'°':'')).join(' · ');
  return link(p.key,p.name+' · '+p.id,outputs,'<code>'+number(value,4)+'</code>');
 }).join(''));
 if(clips.length)html+=block('动作轨道',clips.map(c=>{
  const idx=c.raw.joints.indexOf(a.name),peak=c.raw.peakDegrees?.[idx];
  return link(c.key,c.name,'旋转轨道 #'+idx+(a.name==='cf_j_hips'?' · 含位移':''),'<code>'+e(degree(peak))+'</code>');
 }).join(''),'<small>相对首帧 · 采样峰值</small>');
 if(a.slot==='base'){
  const proxies=colliders(g).filter(c=>c.anchor===a.name);
  const attached=g.lists.physics.filter(p=>rigsFor(g,p).some(t=>t.anchors.includes(a.name)));
  if(proxies.length)html+=block('身体碰撞体',proxies.map(c=>'<div class="rt-volume"><code>'+e(c.hit)+'</code><small>'+e(colliderName(c)+' · '+radius(c))+'</small></div>').join(''));
  if(attached.length)html+=block('服装挂接',attached.map(p=>link(p.key,p.name,p.id+' · '+rigsFor(g,p).filter(t=>t.anchors.includes(a.name)).length+' 个骨链组')).join(''));
 }
 html+=block('层级路径','<div class="rt-path">'+[...path,'<b>'+e(a.name)+'</b>'].join(icon('ChevronRight',13))+'</div>'+
  children.map(c=>link(c.key,c.name,c.raw.joint?'蒙皮关节':'控制节点')).join(''),'<small>'+children.length+' 个直接子节点</small>');
 if(models.length)html+=block('模型权重',models.map(m=>link(m.key,m.raw.name,m.name,
  '<small>'+e(m.raw.bones.find(b=>b.name===a.name)?.count??'—')+' 顶点</small>')).join(''));
 return html;
}
