import {characterScene,nameOf} from './character-scene.mjs';
import {esc as e,icon} from '../../../SSS/Core/UI/Components/icons.mjs';
import {labels,format as fmt,data} from './index-model.mjs';
import {slots,slotName,resourceChannels} from '../../../SSS/Core/Shared/document.mjs';
const layers=[
 ['rig','骨骼','#1965dc'],['weights','蒙皮权重','#ed5b40'],['bones','骨链','#ee9500'],
 ['bodies','碰撞体','#00adbf'],['mask','身体遮罩','#b93fe4'],['wire','线框','#52729d']
];
const $=id=>document.getElementById(id);
const action=(act,key,html,cls='',attr='')=>'<button data-role-action="'+act+'" data-id="'+e(key)+'" class="'+cls+'" '+attr+'>'+html+'</button>';
const range=(k,label,v,max=1,min=0,step=.01)=>'<label class="c-range"><span>'+e(label)+'</span><input type="range" data-tune="'+k+'" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'"><output>'+Number(v.toFixed(3))+'</output></label>';
const line=(label,v)=>'<div class="row"><span>'+e(label)+'</span><span>'+e(v)+'</span></div>';
const options=(rows,key)=>rows.map(([v,t])=>'<option value="'+e(v)+'" '+(key===v?'selected':'')+'>'+e(t)+'</option>').join('');
const marker=(color)=>'<i class="layerDot" style="background:'+color+'"></i>';
const hint=t=>'<p class="meta">'+e(t)+'</p>';
const roleName=p=>({skin:'共享身体骨架',socket:'挂点 · '+p.anchor,world:'世界坐标'})[p.mode];
const assetLink=(key,title)=>action('asset',key,e(title)+icon('ArrowUpRight',13),'link');
const none=()=>Object.fromEntries(layers.map(([k])=>[k,false]));
export function characterWorkspace(host,getGraph,openAsset){
 const s={slot:'top',example:'P01',section:'skin',wholeRig:true,empty:false,time:0,bone:'',layers:{...none(),rig:true}};
 let api,loading,playing=false,tick,last=0,angle=0;
 function layout(){
  host.innerHTML='<aside id="worn"></aside><div id="stageArea"><div id="stageBar"></div><div class="c-face"><div id="stageHost"><div class="empty">正在装配内置 00 号示例…</div></div><div id="roleTools"></div><div id="roleLegend"></div></div><div id="timeline"></div></div><aside id="binding"></aside>'
 }
 const inf=()=>api.info[s.slot],g=()=>getGraph().assets;
 function recipe(p){
  const key='part:'+p.slot+'/'+api.doc.sv.slots[p.slot]?.id;
  return g().get(key)?.raw.model===p.asset?g().get(key):null
 }
 function left(){
  const el=$('worn'),scroll=el.scrollTop,doc=api.doc;
  const tree=['主体','头发','穿戴','饰品'].map(group=>{
   const parts=slots.filter(([slot,,,cat])=>group===(slot.startsWith('item')?'饰品':cat));
   const count=parts.filter(([id])=>api.info[id]).length;
   if(!count&&!s.empty)return '';
   return '<div class="slotGroup"><h3>'+group+'<small>'+count+' / '+parts.length+'</small></h3>'+parts.map(([id,label,symbol])=>{
    const x=api.info[id];
    if(!x)return s.empty?'<div class="c-empty">'+icon(symbol,15)+e(label)+'<i class="space"></i>空槽</div>':'';
    const r=recipe(x.part),visible=x.unit.meshes.some(m=>m.visible);
    const pic=r?.image?'<img class="thumb" src="'+e(r.image)+'" alt="">':'<span class="thumb">'+icon(symbol)+'</span>';
    return action('slot',id,pic+'<span class="bits"><b>'+e(label)+'　'+e(r?.name||'')+'</b><small>'+e(x.file)+'</small></span>'+(visible?icon('Eye',15):'<small>遮挡</small>'),id===s.slot?'active':'')
   }).join('')+'</div>'
  }).join('');
  el.innerHTML='<div class="c-pad"><div class="head"><h2>装配槽位</h2><span class="badge">'+doc.parts.length+' 件</span><i class="space"></i>'+action('empty','',s.empty?'隐藏空槽':'显示空槽','link')+'</div><select class="long" data-ctrl="example" aria-label="示例穿搭">'+options([['P01','00 号 · 经典水手服 P01'],['maker','00 号 · 制作页默认常服']],s.example)+'</select></div>'+tree;
  el.scrollTop=scroll
 }
 function bar(){
  const any=layers.some(([key])=>s.layers[key]);
  $('stageBar').innerHTML=action('layer','none','外观',!any?'active':'')+layers.map(([key,t,c])=>action('layer',key,marker(c)+t,s.layers[key]?'active':'','aria-pressed="'+s.layers[key]+'"')).join('');
  $('roleTools').innerHTML=['正面','侧面','背面'].map((label,i)=>action('view',i,label)).join('')+action('focus','part',icon('Focus',15)+'部件')+action('focus','all',icon('Maximize',14)+'全身');
  $('stageBar').querySelector('[data-id=weights]').disabled=!inf().skin.rows.length||!inf().unit.meshes.some(m=>m.visible);
  $('stageBar').querySelector('[data-id=bones]').disabled=!api.assembly.cloth?.inspect().points.length
 }
 function status(stats){
  if(!api)return;
  const el=$('roleLegend');
  const rows=[];
  if(s.layers.rig)rows.push(marker('#246ee1')+e(slotName(s.slot))+' · '+inf().skin.rows.length+' 个有权重关节');
  if(s.layers.weights)rows.push('<span class="legend">0<i></i>1</span>'+e(s.bone));
  if(s.layers.bones)rows.push(marker('#ed9900')+stats.nodes+' 个粒子 · '+stats.links+' 条横向约束');
  if(s.layers.bodies)rows.push(marker('#00aeca')+'当前 '+stats.colliders+' 个碰撞体');
  if(s.layers.mask)rows.push(marker('#bd39dc')+fmt(stats.covered)+' 面 · 整套裁切并集');
  if(s.layers.wire)rows.push('可见网格线框');
  if(!rows.length)rows.push('MToon · 着装预览');
  const html=rows.map(x=>'<span>'+x+'</span>').join('');
  if(el.dataset.mark!==html){el.dataset.mark=html;el.innerHTML=html}
 }
 function tracks(){
  const {doc}=api,clip=data.actions.find(c=>c.id===doc.clip);
  const opts=options([['','静置姿态'],...data.actions.map(c=>[c.id,c.name])],doc.clip||'');
  $('timeline').innerHTML='<div class="c-controls"><select data-ctrl="clip" aria-label="预览动作">'+opts+'</select>'+action('play','',icon(playing?'CircleStop':'CirclePlay',18)+(playing?'暂停':'播放'))+action('step','',icon('ArrowRight',15)+'单帧')+'<input type="range" data-ctrl="seconds" min="0" max="'+(clip?.duration||0)+'" value="'+s.time+'" step=".001" aria-label="动作时间" '+(clip?'':'disabled')+'><output id="seconds">'+s.time.toFixed(2)+' s</output></div><div class="c-note">角色副本 · MToon<i class="space"></i>拖动旋转　滚轮缩放　右键平移</div>'
 }
 function detail(section,x){
  const p=x.part,u=x.unit,r=recipe(p),doc=api.doc,skin=x.skin;
  if(section==='mesh')return line('绑定方式',roleName(p))+line('模型',x.file)+line('内容 ID',p.asset.slice(0,12))+
   u.meshes.map(m=>'<div class="c-entity">'+icon('Box',14)+'<span class="bits"><b>'+e(m.name)+'</b><small>'+fmt(m.geometry.attributes.position.count)+' 顶点 · '+fmt((m.geometry.index?.count||m.geometry.attributes.position.count)/3)+' 面</small></span><small>'+(m.visible?'显示':'遮挡')+'</small></div>').join('')+action('focus','part','适应所选部件','outline');
  if(section==='skin'){
   const cur=skin.rows.find(b=>b.name===s.bone);
   if(!cur)return line('绑定',roleName(p))+hint('当前部件没有直接蒙皮权重。');
   const boneKey='bone:'+(s.slot==='head'?'head':'base')+'/'+cur.name;
   return line('绑定',roleName(p))+
    (r&&u.cloth?line('原始网格',r.raw.joints+' 个关节 · '+r.raw.bones.length+' 个有权重'):'')+
    line('当前装配',skin.joints+' 个关节 · '+skin.rows.length+' 个有权重')+
    (u.cloth?'<small>已接入 '+u.cloth.bones.length+' 个服装物理节点，按实际蒙皮计算。</small>':'')+
    '<div class="c-toggle">'+action('whole','all','整副骨架',s.wholeRig?'active':'')+action('whole','slot','仅部件关节',!s.wholeRig?'active':'')+'</div>'+
    '<select aria-label="角色绑定关节" class="long" data-ctrl="joint">'+options(skin.rows.map(b=>[b.name,b.name+' · '+fmt(b.count)+' 顶点']),s.bone)+'</select>'+
    line('父级',nameOf(cur.bone.parent)||'根节点')+line('最大权重',cur.max.toFixed(4))+
    (g().has(boneKey)?assetLink(boneKey,'定位到资产骨架树'):'')+
    '<div class="c-influences">'+skin.rows.map(b=>action('joint',b.name,'<span class="short">'+e(b.name)+'</span><i><b style="width:'+100*b.count/skin.rows[0].count+'%"></b></i><small>'+fmt(b.count)+'</small>',b.name===s.bone?'active':'','title="查看影响顶点和热图"')).join('')+'</div>'
  }
  if(section==='shape'){
   if(s.slot!=='head')return hint('当前部件包含 '+u.source.morphs.length+' 个形态键。')+action('head','','查看头部表情与形态键','outline');
   const exp=data.expressions.find(a=>a.id===doc.expression?.id);
   return '<select class="long" aria-label="示例表情" data-ctrl="expression">'+options([['','中性'],...data.expressions.map(x=>[x.id,x.name])],exp?.id||'')+'</select>'+
    (exp?range('strength','混合强度',doc.expression.weight)+exp.targets.map(t=>line('#'+t.index+' '+t.name,Number(u.source.morphs[t.index].value.toFixed(3)))).join('')+assetLink('expression:'+exp.id,'查看预设的目标权重'):'')+
    '<details><summary>查看全部形态键 · '+u.source.morphs.length+'</summary>'+data.morphs.map(m=>assetLink('morph:'+m.index,'#'+m.index+' '+m.name)).join('<br>')+'</details>'
  }
  if(section==='surface')return u.settings.map(m=>{
   const setting=p.materials[m.id]||{},maps=resourceChannels.filter(ch=>setting[ch]);
   const fields=resourceChannels.map(ch=>{
    const id=setting[ch],key='texture:'+id,tex=g().get(key);
    if(!id)return line(labels[ch]||ch,m.source[ch]?.isTexture?'模型内嵌':'无');
    const file=api.source.files[id],src=tex?.image||(file?'data:'+file.type+';base64,'+file.content:'');
    const content='<img class="thumb mini" src="'+e(src)+'" alt="">'+e(labels[ch])+'<i class="space"></i><code>'+id.slice(0,8)+'</code>';
    return tex?action('asset',key,content+icon('ArrowUpRight',13),'ref'):'<div class="c-entity">'+content+'<small>角色内置</small></div>'
   }).join('');
   const colors=setting.tints?.map((c,i)=>'<span class="c-chip" style="background:'+e(c)+'" title="色区 '+(i+1)+' · '+e(c)+'"></span>').join('');
   return '<details '+(m.id===0?'open':'')+'><summary>'+e(m.name)+' · '+maps.length+'/'+resourceChannels.length+'</summary><h3>纹理绑定</h3>'+fields+
    '<div class="row"><span>分区染色</span><span>'+(colors||'无')+'</span></div><h3>材质参数</h3>'+
    line('粗糙度',setting.roughness??m.source.roughness??'无')+line('金属度',setting.metalness??m.source.metalness??'无')+
    line('不透明度',setting.opacity??m.source.opacity??'无')+line('透明模式',setting.alphaMode||'默认')+
    (r?assetLink('material:'+r.id+'/'+m.id,'核对源材质及参数'):'')+'</details>'
  }).join('');
  if(section==='param'){
   const names=new Set(skin.rows.map(b=>b.name));
   const affected=data.parameters.filter(param=>param.bindings.some(b=>b.slot===(p.mode==='skin'?'base':p.slot)&&names.has(b.target)));
   const test=data.parameters.find(a=>a.id==='body0');
   return range('body0','身高',doc.values.body0)+assetLink('param:'+test.id,'检查身高曲线')+line('本件直接权重骨骼',affected.length+' 个输入命中')+
    affected.map(v=>'<div class="row">'+assetLink('param:'+v.id,v.name)+'<code>'+Number(doc.values[v.id]?.toFixed(4))+'</code></div>').join('')+hint('按关节名匹配直接驱动。父骨骼引起的间接变化不计入。')
  }
  if(section==='cloth'){
   const rig=u.cloth?.data,active=api.assembly.cloth?.inspect();
   return line('本件物理节点',rig?rig.nodes.length+' 个绑定节点':'无')+line('本件骨链',rig?rig.groups.length+' 组 · '+rig.groups.reduce((n,g)=>n+g.nodes.length,0)+' 个链节点':'无')+line('当前角色',active?.points.length?active.points.length+' 个粒子 · '+active.links.length+' 条横向约束':'无动态衣物')+
    (rig?rig.groups.map((group,i)=>'<details><summary>链 '+(i+1)+' · '+group.nodes.length+' 个节点</summary>'+group.nodes.map(n=>'<code>'+e(rig.nodes[n][0])+'</code>').join('<br>')+'</details>').join(''):'')+
    line('身体碰撞体定义',api.assembly.physics.colliders.length+' 个')+line('本次装配启用',active?.bodies.length?active.bodies.length+' 个碰撞体':'使用基础骨架')+line('整套裁切并集',fmt(api.assembly.covered||0)+' 面')+
    (r&&g().has('physics:'+r.id)?assetLink('physics:'+r.id,'查看物理配置'):'')+
    hint('青色线框表示碰撞体，橙色表示动态链，紫色表示身体裁切。碰撞体重叠需要结合画面复核。')
  }
  if(section==='light')return ['key','fill','rim','environment','azimuth','elevation'].map((k,i)=>range(k,['主光','补光','轮廓光','环境光','方位角','仰角'][i],doc.light[k],i<4?5:i===4?180:90,i<4?0:i===4?-180:-90,i<4?.01:1)).join('')+assetLink('light:00','查看灯光对照图');
 }
 function right(keep=false){
  const el=$('binding'),old=el.scrollTop,x=inf(),u=x.unit,p=x.part,r=recipe(p);
  const list=[['mesh','Box','模型与网格',u.meshes.length+' 个网格'],['skin','Bone','骨骼绑定与蒙皮',x.skin.rows.length+' 个有权重关节'],
   ['cloth','Workflow','骨链、碰撞与遮罩',u.cloth?u.cloth.data.groups.length+' 组骨链':'场景检查'],
   ['shape','Blend','形态键与表情',u.source.morphs.length+' 个形态键'],
   ['surface','Palette','材质与贴图',u.settings.length+' 材质 · '+Object.values(p.materials).reduce((n,m)=>n+resourceChannels.filter(ch=>m[ch]).length,0)+' 处绑定'],
   ['param','SlidersHorizontal','参数联动',api.doc.bindings.length+' 条全局规则'],['light','SunMedium','灯光配置','整个场景']];
  el.innerHTML='<div class="c-pad"><div class="head"><h2>装配清单</h2><i class="space"></i>'+(r?assetLink(r.key,'定位源配方'):'')+'</div><div class="c-entity">'+
   (r?'<img class="thumb" alt="" src="'+e(r.image)+'">':icon('Box',20))+'<span class="bits"><b>'+e(slotName(s.slot))+'　'+e(r?.name||'')+'</b><small>'+e(x.file)+'</small></span></div></div>'+
   (!u.meshes.some(m=>m.visible)?hint('此部件在当前装配中被遮挡。可查看原配方的独立模型。'):'')+
   list.map(([id,ico,title,value])=>action('section',id,icon(ico,16)+title+'<i class="space"></i><small>'+value+'</small>'+icon(s.section===id?'ChevronDown':'ChevronRight',14),'c-accordion '+(s.section===id?'active':''))+(id===s.section?'<div class="c-detail">'+detail(id,x)+'</div>':'')).join('');
  el.scrollTop=keep?old:0;
  if(!keep&&s.section){const a=el.querySelector('.c-accordion.active');if(a&&a.getBoundingClientRect().top>el.getBoundingClientRect().bottom-230)el.scrollTop=a.getBoundingClientRect().top-el.getBoundingClientRect().top-12}
 }
 function sync(keep=false){bar();api.display();right(keep)}
 function slot(id){
  s.slot=api.info[id]?id:'top';const x=inf();
  s.bone=x.skin.rows[0]?.name||'';
  if(!s.bone||!x.unit.meshes.some(m=>m.visible))s.layers.weights=false;
  left();sync()
 }
 function layer(key,forced=false){
  if(key==='none')s.layers=none();
  else if(layers.some(([k])=>k===key)){
   if(key==='weights'&&(!s.bone||!inf().unit.meshes.some(m=>m.visible)))return;
   s.layers[key]=forced||!s.layers[key];
   if(s.layers[key])s.section=['rig','weights'].includes(key)?'skin':key==='wire'?'mesh':'cloth';
   if(key==='bones')s.layers.links=s.layers.bones
  }
  sync()
 }
 function joint(name){s.bone=name;s.layers.weights=inf().unit.meshes.some(m=>m.visible);s.section='skin';sync(true)}
 function playstop(){
  playing=false;cancelAnimationFrame(tick);
  if(api)tracks()
 }
 const clip=()=>data.actions.find(c=>c.id===api.doc.clip);
 function setClip(id){
  playstop();s.time=0;
  if(id){api.doc.clip=id;api.doc.motion={}}else{delete api.doc.clip;delete api.doc.motion}
  api.update();tracks()
 }
 function seek(t){
  const item=clip();if(!item)return;
  s.time=t>item.duration?0:t;api.sample(s.time);
  $('seconds').value=s.time.toFixed(2)+' s';$('timeline').querySelector('input').value=s.time
 }
 function loop(now){
  if(!playing||host.hidden)return;
  seek(s.time+Math.min(.1,(now-last)/1000));last=now;tick=requestAnimationFrame(loop)
 }
 async function change(example){
  playstop();s.time=0;s.example=example;host.inert=true;
  try{
   await api.use(example);angle=0;s.layers=none();s.layers.rig=true;
   tracks();slot(s.slot)
  }finally{host.inert=false}
 }
 host.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-role-action]');if(!b||!api)return;
  const id=b.dataset.id;
  switch(b.dataset.roleAction){
   case 'empty':s.empty=!s.empty;return left();
   case 'asset':return openAsset(id);
   case 'slot':return slot(id);
   case 'section':s.section=s.section===id?'':id;
    if(s.section==='skin')s.layers.rig=true;
    if(s.section==='cloth'&&api.assembly.cloth?.inspect().points.length)s.layers.bones=s.layers.links=true;
    if(s.section==='shape'&&s.slot==='head')api.frame(true);
    return sync();
   case 'head':s.section='shape';s.layers=none();slot('head');return api.frame(true);
   case 'joint':return joint(id);
   case 'layer':return layer(id);
   case 'view':angle=Number(id)*Math.PI/2;return api.frame(false,angle);
   case 'focus':return api.frame(id==='part',angle);
   case 'whole':s.wholeRig=id==='all';s.layers.rig=true;return sync(true);
   case 'play':if(playing)return playstop();if(!clip())setClip(data.actions[0].id);playing=true;last=performance.now();tracks();tick=requestAnimationFrame(loop);return;
   case 'step':if(!clip())setClip(data.actions[0].id);playstop();return seek(s.time+1/60)
  }
 });
 host.addEventListener('input',ev=>{
  const x=ev.target,k=x.dataset.tune;
  if(x.dataset.ctrl==='seconds')return seek(x.valueAsNumber);
  if(!k)return;
  const val=x.valueAsNumber;x.nextElementSibling.value=val;
  if(k==='body0'){api.doc.values[k]=val;api.update()}
  else if(k==='strength'){api.doc.expression.weight=val;api.update()}
  else{api.doc.light[k]=val;api.relight()}
 });
 host.addEventListener('change',ev=>{
  const x=ev.target,id=x.value;
  if(x.dataset.tune==='strength')return right(true);
  switch(x.dataset.ctrl){
   case 'example':return change(id);
   case 'joint':return joint(id);
   case 'clip':return setClip(id);
   case 'expression':delete api.doc.facials;api.doc.expression={id,weight:1};api.update();return right(true)
  }
 });
 async function load(){
  layout();
  api=await characterScene($('stageHost'),s,status,joint);
  tracks();slot('top');return api
 }
 return {get api(){return api},pause:playstop,
  async show(target,overlay,bone){
   try{
    await (loading??=load());
    if(target){slot(target);angle=0;api.frame(false,angle)}
    if(bone&&inf().skin.rows.some(b=>b.name===bone))s.bone=bone;
    if(overlay){s.layers=none();layer(overlay,true)}
    if(!host.hidden)requestAnimationFrame(()=>api.draw());
    return api
   }catch(err){
    console.error(err);host.innerHTML='<div class="empty">角色副本载入失败 · '+e(err.message)+'</div>';loading=null
   }
  }
 }
}
