import {esc as e,icon as ico} from '../Components/icons.mjs';
import {lerpRule} from '../../Engine/Parameters/parameters.mjs';
import {resourceChannels} from '../../Shared/document.mjs';
import {channelTable} from '../Components/texture-channels.mjs';
import {labels,kinds,slotNames,materialKey,findEdit,format as fmt,colorContext,modelRecipe} from '../../Shared/Assets/index-model.mjs';
export {e,ico};
export const btn=(cmd,body,ref='',cls='',attr='')=>'<button class="'+cls+'" data-cmd="'+cmd+'" data-ref="'+e(ref)+'" '+attr+'>'+body+'</button>';
export const badge=(text,cls='')=>'<span class="badge '+cls+'">'+e(text)+'</span>';
export const pick=(name,label,arr,v,cls='')=>'<select class="'+cls+'" data-select="'+name+'" aria-label="'+e(label)+'">'+arr.map(([x,t])=>'<option value="'+e(x)+'" '+(v===x?'selected':'')+'>'+e(t)+'</option>').join('')+'</select>';
export const thumb=(r,mini=false)=>r.photo?'<ca-asset-photo class="thumb '+(mini?'mini':'')+'" data-id="'+e(r.photo)+'" title="'+e(r.name)+'"></ca-asset-photo>':r?.image?'<img alt="" loading="lazy" decoding="async" class="thumb '+(mini?'mini':'')+'" src="'+e(r.image)+'">':'<span class="thumb '+(mini?'mini':'')+'">'+ico(kinds[r.type][1],mini?16:21)+'</span>';
export const bits=(title,sub)=>'<span class="bits"><b title="'+e(title)+'">'+e(title)+'</b>'+(sub?'<small title="'+e(sub)+'">'+e(sub)+'</small>':'')+'</span>';
export const opts=(cmd,list,value)=>list.map(([k,t])=>btn(cmd,e(t),k,k===value?'active':'','aria-pressed="'+(k===value)+'"')).join('');
const mini=(name,value)=>'<div><strong>'+e(value)+'</strong><small>'+e(name)+'</small></div>';
const stats=items=>'<div class="triplet">'+items.map(x=>mini(...x)).join('')+'</div>';
const block=(name,body,extra='')=>'<section class="block"><div class="head"><h3>'+e(name)+'</h3><i class="space"></i>'+extra+'</div>'+body+'</section>';
const row=(name,content)=>'<div class="row"><span>'+e(name)+'</span><span>'+content+'</span></div>';
const note=t=>'<div class="meta">'+e(t)+'</div>';
const tabs=(names,current)=>'<div class="tabs">'+opts('tab',names.map((v,i)=>[i,v]),current)+'</div>';
const number=x=>Number(x.toFixed(5));
export function inspector(r,g,s){
 const a=r.raw,refs=g.assets,read=(f,v,key=r.key)=>findEdit(s.edits,key,f,v);
 const ref=(key,title,sub,right='')=>{
  const n=refs.get(key);
  return n?btn('goto',thumb(n,true)+bits(title||n.name,sub??n.sub)+right+ico('ChevronRight',14),key,'ref'):'';
 };
 const links=(rels)=>rels.map(x=>ref(x.key,null,x.label+' · '+x.info)).join('');
 const input=(prop,label,v,min,max,step=.01,key=r.key)=>{
  const value=read(prop,v,key);
  const attrs=' aria-label="'+e(label)+'" data-change="'+prop+'" data-key="'+e(key)+'" data-base="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'"';
  return '<div class="slider"><span>'+e(label)+'</span><input type="range"'+attrs+' value="'+value+'"><input type="number"'+attrs.replace('step="'+step+'"','step="any"')+' value="'+number(value)+'"></div>'
 };
 const color=(key,prop,v,name,enabled=true)=>'<input type="color" '+(enabled?'':'disabled ')+'aria-label="'+e(name)+'" data-change="'+prop+'" data-key="'+e(key)+'" data-base="'+e(v)+'" value="'+e(read(prop,v,key))+'">';
 function mats(item,i){
  const m=item.materials[i],k=materialKey(item.id,i);
  const material={...m,...Object.fromEntries(resourceChannels.map(ch=>[ch,read('map.'+ch,m.maps[ch],k)]))};
  const maps=channelTable({material,resolve:id=>{
    const t=refs.get('texture:'+id);
    return t?{...t.raw,file:()=>g.data.library.file(id,'texture')}:null
   },actions:(ch,bound)=>{
    const link=bound?btn('goto',ico('ArrowUpRight',14),'texture:'+material[ch],'link','aria-label="定位'+e(labels[ch])+'" title="定位贴图"'):'';
    return link+btn('bind',bound?'替换':'绑定',k+'|'+ch,'link')
  }});
  const {outfits,outfit,slot}=colorContext(item,g,s);
  const scope=outfits.length?pick('paletteKey','配色作用范围',[['','材质默认值'],...outfits.map(o=>[o.key,'仅 '+o.id+' · '+o.name])],outfit?.key||'','palette'):badge('材质默认值');
  const stripes=(slot?.colors||m.tints).map((v,j)=>{
   const label=item.id==='top/1'?['领口与袖口','衣身','领巾','附加'][j]:'色区 '+(j+1);
   const key=outfit?.key||k,prop=slot?'palette.'+item.slot+'.'+j:'tint.'+j,enabled=!slot||item.dye[j]!==false;
   const alpha=slot?.alpha?.[j];
   return '<label class="'+(enabled?'':'off')+'">'+e(label)+' '+('RGB'[j]||'')+color(key,prop,v,label,enabled)+'<code>'+e(read(prop,v,key))+'</code>'+(slot?'<small>'+(enabled?'α '+number(alpha??1):'未启用')+'</small>':'')+'</label>'
  }).join('');
  const scalar=v=>v==null?'无':number(v);
  const chip=v=>v?'<i class="surface-swatch" style="background:'+e(v)+'"></i><code>'+e(v)+'</code>':'无';
  const dye=stripes?'<div class="swatches '+(slot?'four':'')+'">'+stripes+'</div>'+
   (slot?note('仅改本套'+slotNames[item.slot]+'。前三色同步到所有可染材质。第四色和透明度需用 SVS 复核。'):''):
   note(m.role==='hair'?'无服装色区。发色、发根与发梢由角色发型设置控制。':'无分区遮罩。');
  const colorMode={mask:'裁切',blend:'混合',opaque:'不透明'}[m.alphaMode]??'默认';
  const cloth=m.clothParams;
  return '<div class="block">'+maps+'</div>'+
   block('材质参数',row('基础色',color(k,'color',m.color??'#ffffff','基础色'))+
    (m.normalScale==null?row('法线强度','无'):input('normalScale','法线强度',m.normalScale,0,4,.01,k))+
    (m.roughness==null?row('粗糙度','无'):input('roughness','粗糙度',m.roughness,0,1,.01,k))+
    input('metalness','金属度',m.metalness??0,0,1,.01,k)+row('自发光色',chip(m.emissive))+row('自发光强度',scalar(m.emissiveIntensity))+
    input('opacity','不透明度',m.opacity??1,0,1,.01,k)+row('透明模式',colorMode)+row('透明裁切阈值',scalar(m.alphaTest))+
    row('绘制面',['正面','背面','双面'][m.side]??'默认')+row('光照',m.unlit?'不受光':'受光')+
    note('单件使用独立材质预览，具体效果取决于着色器。'),badge('材质实例'))+
   (cloth?block('衣料参数',row('描线宽度',scalar(cloth.lineWidth))+row('阴影强度',scalar(cloth.shadow))+
    row('边缘光',scalar(cloth.rim))+row('反射 1',scalar(cloth.cap))+row('反射 2',scalar(cloth.cap2))):'')+
   (m.role==='hair'?block('发丝参数',row('高光颜色',chip(m.glossColor))+row('高光范围',scalar(m.glossSize))):'')+block('分区染色',dye,stripes?scope:badge('无'))
 }
 function meshes(item){
  return block('网格与材质槽',item.meshes.map(m=>ref(materialKey(item.id,m.material),m.name,'槽 '+m.material+' · '+item.materials[m.material]?.name,badge(fmt(m.triangles)+' 面'))).join(''))+
   block('结构统计',stats([['顶点',fmt(item.meshes.reduce((n,x)=>n+x.vertices,0))],['三角面',fmt(item.meshes.reduce((n,x)=>n+x.triangles,0))],['形态键',item.morphs]]))
 }
 function bones(item){
  return block('蒙皮关节',stats([['关节总数',item.joints],['有权重',item.bones.length],['动态链',item.physics.length]])+
   (item.bones.length?'<p class="dim" style="margin:12px 0 4px">选中骨骼查看权重 · 按影响顶点数排序</p>':'')+
   item.bones.map(b=>'<div class="row">'+btn('bone',ico('Bone',15)+bits(b.name),b.name,'ref '+(s.bone===b.name?'active':''))+'<small>'+fmt(b.count)+'</small>'+
    (!item.personal&&refs.has('bone:'+(item.slot==='head'?'head':'base')+'/'+b.name)?btn('goto',ico('ArrowUpRight',15),'bone:'+(item.slot==='head'?'head':'base')+'/'+b.name,'link','title="打开身体节点"'):'')+'</div>').join(''))
 }
 function physics(item){
  return block('身体与遮挡',row('绑定方式',e(item.anchor||({skin:'共享身体骨架',socket:'骨骼挂点',world:'场景坐标'})[item.mode]))+
    row('独立裁切',item.coverage==null?'未登记':fmt(item.coverage)+' 个身体三角面')+
    row('衣摆选项',e(item.hem.join(' / ')||'无独立选项'))+note('裁切面数来自单件规则。套装按遮罩并集计算。'))+
   block('布料约束',item.chains.length?item.chains.map((chain,i)=>'<details '+(i===0?'open':'')+'><summary>骨链 '+(i+1)+' · '+chain.length+' 个节点</summary>'+chain.map((n,j)=>row('节点 '+(j+1),'<code>'+e(n)+'</code>')).join('')+'</details>').join(''):note('未登记独立动态链。'))
 }
 switch(r.type){
  case 'part':{
   const nav=tabs(['构成','材质','蒙皮','适配'],s.tab);
   if(s.tab===1)return nav+(a.materials.length>1?block('材质槽',pick('mat','选择材质',a.materials.map((m,i)=>[i,m.name]),s.mat,'long')):'')+mats(a,s.mat);
   if(s.tab===2)return nav+bones(a);
   if(s.tab===3)return nav+physics(a)+(a.chains.length?block('独立配置',ref('physics:'+a.id)):'');
   return nav+block('部件配方',row('目标槽位',e(slotNames[a.slot])+' · <code>'+e(a.id)+'</code>')+row('绑定',e(a.anchor||({skin:'共享身体骨架',socket:'骨骼挂点',world:'场景坐标'})[a.mode]))+ref('model:'+a.model),badge(a.male?'男款':'内置'))+
    block('网格 → 材质实例',a.meshes.map(x=>ref(materialKey(a.id,x.material),x.name,a.materials[x.material]?.name,badge('槽 '+x.material))).join(''),btn('tab','配置材质 '+ico('ChevronRight',13),1,'link'))+
    block('贴合与驱动',row('蒙皮权重',a.bones.length+' / '+a.joints+' 个关节有权重')+row('动态链',a.physics.length? a.physics.length+' 链 · '+a.physics.reduce((n,x)=>n+x,0)+' 点':'无')+row('身体裁切',a.coverage==null?'未登记':fmt(a.coverage)+' 面'),btn('tab','查看适配 '+ico('ChevronRight',13),3,'link'))+
    block('来源记录',row('原名',e(a.sourceName||a.name))+note(a.model))
  }
  case 'model':{
   const item=modelRecipe(r,g,s);
   if(item.personal){
    if(!item.info)return note('正在读取模型结构…');
    const info=item.info;
    return tabs(['网格','蒙皮','来源'],s.tab)+(s.tab===1?bones(item):s.tab===2?block('登记记录',row('格式',e(info.sourceFormat))+note(item.model)+row('内嵌图像',info.textures.length)+row('动作片段',info.animations.length)+row('灯光',info.lights.length)+row('相机',info.cameras.length)):
     block('网格与材质槽',info.meshes.map(m=>row(m.name,e(m.materials.map(i=>info.materials[i]?.name).join('、'))+' · '+fmt(m.triangles)+' 面')).join(''))+
     block('材质实例',info.materials.map(m=>row(m.name,e(m.type)+' · '+Object.keys(m.maps).length+' 张图')).join(''))+
     block('结构统计',stats([['顶点',fmt(item.stats.vertices)],['三角面',fmt(item.stats.triangles)],['形态键',item.stats.morphs]])))
   }
   const choice=r.in.length>1?block('按配方检查',pick('modelRecipe','关联配方',r.in.map(x=>{const n=refs.get(x.key);return [n.key,n.name+' · '+n.id]}),'part:'+item.id,'long')+note('几何文件相同。切换后查看各自的材质槽、贴图和款式图。')):'';
   return tabs(['网格','蒙皮','来源'],s.tab)+choice+(s.tab===0?meshes(item):s.tab===1?bones(item):block('模型内容 ID',note(a.model))+block('配方引用',links(r.in)))
  }
  case 'material':return block('所属配方',ref('part:'+a.item.id,a.item.name,'材质槽 '+a.i))+mats(a.item,a.i);
  case 'texture':return block('图像属性',stats([['宽度',a.width],['高度',a.height],['引用款式',r.uses]])+row('来源名称','<code>'+e(a.name)+'</code>')+row('文件大小',fmt(a.bytes)+' 字节')+row('引用通道',e(r.channels.map(x=>labels[x]).join('、')||'无')))+
    block('引用位置',links(r.in)||note('当前范围内没有引用。'),r.in.length?btn('swap','选择改绑范围','','outline'):'')+block('文件内容 ID',note(a.id));
  case 'set':return block('槽位配置',r.parts.map((id,i)=>{
   const p=refs.get('part:'+id),slot=p.raw.slot;
   const item=a.slots[slot],isAccessory=slot==='item0';
   const dots=item?.colors?.map((c,j)=>'<i class="'+(p.raw.dye[j]?'':'off')+'" style="background:'+e(read('palette.'+slot+'.'+j,c))+'"></i>').join('');
   const action=dots?btn('editPalette',dots+ico('Pencil',14),p.key,'paletteDots','title="编辑本套配色" aria-label="编辑'+e(p.name)+'套装配色"'):'';
   return '<div class="row">'+ref(p.key,p.name,slotNames[slot]+' · '+p.id)+action+(isAccessory?badge('随套饰物'):btn('pickpart','替换',i,'outline','style="flex:none"'))+'</div>'
  }).join(''),badge(r.parts.length+' 件'))+
  note('点击色块调整本套配色，淡色虚线表示未启用。替换衣物保留槽位颜色，需核对新款色区。')+
  (a.accessories.length?block('饰物安装记录',a.accessories.map((v,i)=>{
   const p=refs.get('part:'+r.parts[r.parts.length-a.accessories.length+i]);
   const triplet=field=>['X','Y','Z'].map(x=>v[field+x]).join(' / ');
   return '<details open><summary>'+e(p.name)+' · '+v.type+' / '+v.id+'</summary>'+row('挂点类型',v.parentKeyType)+row('主色',e(v.color))+row('位移',triplet('position'))+row('旋转',triplet('rotation'))+row('缩放',triplet('scale'))+'</details>'
  }).join('')):'');
  case 'physics':return block('适用部件',ref('part:'+a.id))+physics(a);
  case 'param':{
   const inputValue=read('value',a.value),active=a.bindings[s.axis];
   const maker=refs.get('profile:02')?.raw.parameters.find(p=>p.id===a.id);
   return block(maker?'00 号预设输入':'预设输入',input('value',a.id,a.value,0,1,.001)+
    (maker?row('02 号预设值',number(maker.value)):'')+
    row('当前轴输出',number(lerpRule({curve:active.points},inputValue)))+row('曲线采样',active.points.length+' 点'))+
    block('驱动目标',a.bindings.map((b,i)=>btn('axis',bits(b.kind==='morph'?'形态键 #'+b.target:b.target,b.kind==='morph'?slotNames[b.slot]:b.kind+' · '+b.axis.toUpperCase())+'<code>'+number(lerpRule({curve:b.points},inputValue))+'</code>',i,'ref '+(s.axis===i?'active':''))).join(''),badge(a.bindings.length+' 条'))
  }
  case 'expression':return block('形态键目标',a.targets.map(t=>'<div class="row">'+btn('goto',bits('#'+t.index+' · '+t.name,'头部 → 形态键'),'morph:'+t.index,'ref')+'</div>'+input('weight.'+t.index,'目标值',t.value,0,1)).join(''),badge(a.targets.length+' 个'))+note('这里改的是表情预设内的目标值，同一形态键在其他表情的目标值保持独立。');
  case 'morph':return block('预览权重','<input type="range" aria-label="预览形态键权重" id="av-morph" value="'+s.morph+'" min="0" max="1" step="0.01"><output>'+s.morph+'</output>')+block('形态键记录',row('头部序号','#'+a.index)+row('网格',e(a.mesh))+row('键名',e(a.name)))+block('使用此键的表情',links(r.in)||note('当前表情预设没有直接引用。'));
  case 'clip':return block('源片段',row('片段 ID',e(a.id))+row('时长',number(a.duration)+' 秒')+row('旋转轨道',a.tracks)+row('位移通道','cf_j_hips'))+block('身体目标',links(r.out),badge(r.out.length+' 个节点'));
  case 'light':{
   const light=allLights(s,g);
   return block('全局渲染模式',pick('shader','全局着色器',[['svs','SVS'],['mtoon','MToon']],light.style,'long')+
    ref('shader:'+light.style,null,'查看同机位着色对照'))+
    block('三点布光',['key','fill','rim'].map((k,i)=>{
     const label=['主光','补光','轮廓光'][i];
     return '<div class="row">'+color(r.key,k+'Color',a[k+'Color'],label+'颜色')+'<div style="flex:1">'+input(k,label,a[k],0,8)+'</div></div>'
    }).join('')+input('environment','环境光',a.environment,0,5)+input('azimuth','主光方位 °',a.azimuth,-180,180,.1)+input('elevation','仰角 °',a.elevation,-90,90,.1)+
    note('模型试光展示单件受光，效果对照比较角色副本在当前方案和侧光下的差异。'))+
    block('显示参数',row('灯光坐标','透视机位 · 相机空间')+row('曝光',a.exposure)+row('色调映射',a.tone==='none'?'关闭':e(a.tone))+
    row('阴影',({none:'关闭',soft:'柔和',blur:'模糊',sharp:'清晰',custom:'自定义'})[a.shadowMode]??e(a.shadowMode))+
    (light.style==='svs'?row('采样上限',a.svsSamples+'×')+row('泛光 / 锐化',a.svsBloom+' / '+a.svsSharpen):note('MToon 下保留 SVS 专项数值。')))
  }
  case 'shader':{
   const style=allLights(s,g).style,svs=r.id==='svs';
   return block('着色器对照',row('查看模式',svs?'SVS':'MToon')+
    row('参考人物','角色装配副本')+row('参考光照','校准光 · 同一机位')+
    note(svs?'留意发丝的高光范围、鼻翼与颈部的投影，以及衣袖褶皱的明暗过渡。':'留意面部的明暗分界、衣袖的轮廓线，以及头发两侧的反光。'))+
    block('场景方案',pick('shader','全局着色器',[['svs','SVS'],['mtoon','MToon']],style,'long')+
     ref('light:00',null,'查看灯位与侧光对照')+note('全局模式写入灯光草稿。在独立副本上渲染两份结果，拖动分界线比较。'),badge(style===r.id?'当前引用':'未引用',style===r.id?'green':''))+
    block('另一种模式',ref('shader:'+(svs?'mtoon':'svs')))
  }
  case 'card':return block('底卡字段',row('格式','SVChara PNG')+row('形态参数',Object.keys(a.values).length)+row('搭配记录',a.sets.length)+note(a.missing.length?'未收录款式 · '+a.missing.join('、'):'所列款式均可在库中定位。'))+a.sets.map((ids,i)=>block(['常服','职业装','泳装'][i],ids.map(id=>ref('part:'+id)).join(''))).join('');
  case 'profile':return block(a.builtin?'内置 '+a.id+' 号':'已登记配置',stats([['参数',a.parameters.length],['联动规则',a.rules],['表情',a.expressions]])+row('数据格式',e(a.format||'charaAuto.Profile'))+row('内含灯光',a.hasLight?'是':'无')+note(a.file))+(r.out.length?block('联动与预设',links(r.out)):'');
 }
}
export function allLights(s,g){
 return Object.fromEntries(Object.entries(g.data.lights).map(([k,v])=>[k,findEdit(s.edits,'light:00',k,v)]))
}
