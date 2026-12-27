import {knownHead} from '../../Engine/Face/heads.mjs';
import {pngSource} from '../../IO/Packages/assets.mjs';
import {icon,esc} from '../Components/icons.mjs';
import {ids,title,action,slider,color,chips,styleGrid} from '../Components/fields.mjs';

export const faceGroups=[
 ['脸部轮廓','轮廓',['脸部轮廓','下巴','脸颊','耳朵']],['眉','眉',['眉形','眉毛宽高']],
 ['眼睑','眼部变形',['眼睑']],['眼周围','眼周围',[]],['眼睛','眼睛',['眼睛']],
 ['鼻子','鼻子 / 口',['鼻子','嘴唇']],['化妆','化妆',[]],['变形','各种变形（面部）',[]],['表情','表情',[]]
];
function picker(state,ui,pages){
 const entry=pages.find(e=>e[0]===ui.layer)??pages[0];
 const [key,label,mask]=entry;
 const catalog=__CA_START__.looks.masks[mask],current=state.look.face[key];
 const options=Object.keys(catalog).map(Number);
 const pos=options.indexOf(current);
 const select=n=>' data-act="face-style" data-ref="'+key+':'+n+':'+ui.eye+'"';
 const arrow=(i,ic,aria)=>'<button class="plain small" aria-label="'+aria+'"'+select(options[(pos+i+options.length)%options.length])+'>'+icon(ic,17)+'</button>';
 ui.palette='<div class="row pick-title">'+icon('LayoutGrid',17)+'<b>'+esc(label)+'</b><i class="grow"></i><small>'+options.length+' 款</small></div>'+
  '<div class="row stepper">'+arrow(-1,'ChevronLeft','上一款')+'<b>'+(pos<0?'未收录 · '+current:ids(pos)+'　'+esc(catalog[current][2].replace(/^\u30bf\u30a4\u30d7\s*/, '款式 ')))+'</b>'+arrow(1,'ChevronRight','下一款')+'</div>'+
  '<div class="tiles">'+options.map((n,i)=>{
   const [,png,name]=catalog[n];
   return '<button class="tile" title="'+esc(name)+' · ID '+n+'" aria-label="'+esc(label)+' '+ids(i)+'" aria-pressed="'+(n===current)+'"'+select(n)+'>'+
    (png?'<img alt="" src="'+pngSource(png)+'">':icon('X',24))+'<span>'+ids(i)+'</span></button>'
  }).join('')+'</div>';
 return chips('style-layer',pages,key,'subtabs')+'<div class="inline-picks"></div>'
}

// SVS position and size are shared by both eyes. A single-eye selection
// must leave these six controls alone so the opposite eye stays unchanged.
export function eyeSettings(looks,defaultFace,key,side,colors){
 const native=key.startsWith('svs');
 const values=native?looks.eyePresets[key.slice(3)]:key==='default'?defaultFace:looks.eyes[key];
 const result={};
 for(const [field,v] of Object.entries(values)){
  if(field.startsWith('left')){
   if(!colors&&field.includes('Color'))continue;
   if(side!=='right')result[field]=v;
   if(side!=='left')result['right'+field.slice(4)]=v
  }else if(native&&side==='both')result[field]=v
 }
 return result
}
function eyeChoices(state,ui){
 const looks=__CA_START__.looks;
 const match=key=>Object.entries(eyeSettings(looks,state.defaultFace,key,ui.eye,ui.colors)).every(([k,v])=>state.look.face[k]===v);
 const native=Object.keys(looks.eyePresets).map(id=>({id,name:'预设 '+ids(+id)}));
 const saved=[['default',state.defaultFace],...Object.entries(looks.eyes)].map(([id,f],i)=>({
  id,name:i?'组合 '+ids(i-1):'默认',src:pngSource(looks.masks.eye[f.leftId][1]),
  colors:[f.leftEye01Color,f.leftEye02Color,f.leftEye03Color]
 }));
 const grid=(slot,label,items,prefix='')=>styleGrid(slot,label,items,items.find(item=>match(prefix+item.id))?.id,
  {action:'eye-preset',ref:id=>prefix+id+':'+ui.eye+':'+Number(ui.colors)});
 return '<details class="eye-preset"><summary>眼睛预设 · SVS '+native.length+' 组</summary>'+
  '<label><input type="checkbox" data-inc-color'+(ui.colors?' checked':'')+'> 应用预设颜色</label>'+
  grid('eyePreset','SVS 眼睛预设',native,'svs')+
  title('角色卡组合','虹膜与配色')+grid('cardEyes','角色卡组合',saved)+
  '<div class="copy-row">'+action('auto-eye','匹配虹膜颜色','Eye:'+ui.eye,'plain')+action('auto-eye','匹配瞳孔颜色','Pupil:'+ui.eye,'plain')+'</div></details>'
}

export function faceEditors(state,ui,group){
 if(!state.look||!state.doc.parts.some(p=>p.slot==='head'&&knownHead(__CA_START__?.looks,p.asset)))return '';
 const f=state.look.face,side=ui.eye==='both'?'left':ui.eye;
 const foreground=(field,label)=>'<label class="row">'+label+'<select data-edit="sv:face:'+field+'">'+
  ['随头发遮挡','显示在头发前'].map((name,n)=>'<option value="'+n+'"'+(Number(!!f[field])===n?' selected':'')+'>'+name+'</option>').join('')+'</select></label>';
 if(group==='脸部轮廓'&&__CA_START__.looks.heads?.length){
  const heads=__CA_START__.looks.heads;
  return title('基础头型',heads.length+' 款')+'<div class="head-kinds">'+heads.map(h=>
   '<button data-act="head-kind" data-ref="'+h.id+'" aria-pressed="'+(h.id===f.headId)+'">'+
   '<img alt="" src="'+esc(h.thumbnail)+'"><span>'+esc(h.name)+'</span></button>').join('')+'</div>'+
   title('特殊表现')+styleGrid('eyeShade','特殊表现',[{id:0,name:'无'},{id:1,name:'眼周阴影'}],f.detailId,
    {path:'sv:face:detailId'})+
   (f.detailId===1?color('sv:face:detailColor','阴影颜色',f.detailColor)+slider('sv:face:detailPower','阴影浓度',f.detailPower):'')
 }
 const edit=k=>'sv:face:'+k+':'+ui.eye;
 const ink=(k,n)=>color(edit(k),n,f[k]);
 const adjust=(k,n)=>slider(edit(k),n,f[k]);
 const section=(pages,content)=>{
  const [k]=pages.find(([id])=>id===ui.layer)??pages[0];
  return picker(state,ui,pages)+content(k)
 };
 if(group==='眉')return picker(state,ui,[['eyebrowId','眉毛种类','brow']])+ink('eyebrowColor','眉毛颜色')+ink('eyebrowColor2','辅色')+
  foreground('foregroundEyebrow','眉毛遮挡')+action('sync-hair','眉色应用到头发与体毛','brow','wide');
 if(group==='眼周围')return foreground('foregroundEyes','眼睛遮挡')+section([['eyelineUpId','上睫毛','lash'],['eyelineDownId','下睫毛','lower'],['eyelidId','双眼皮','lid'],['whiteId','眼白','white']],k=>
   k==='eyelidId'?ink('eyelidColor','线条颜色')+adjust('eyelidX','横向位置')+adjust('eyelidY','纵向位置')+adjust('eyelidRotation','旋转')+adjust('eyelidSize','大小'):
   k==='whiteId'?ink('whiteBaseColor','眼白底色')+ink('whiteSubColor','眼白阴影'):
   ink('eyelineColor','睫毛主色')+ink('eyelineColor2','辅色')+ink('eyelineColor3','阴影')+adjust('eyelineUpWeight','上睫毛浓度'));
 if(group==='眼睛'){
  const prefix=eyeChoices(state,ui)+chips('eye-side',[['both','双眼'],['left','左眼'],['right','右眼']],ui.eye,'subtabs sides')+
   '<div class="copy-row">'+action('copy-eye','左 → 右','left','plain')+action('copy-eye','右 → 左','right','plain')+'</div>';
  return prefix+section([[side+'Id','眼球','eye'],[side+'OverId','瞳孔','pupil'],[side+'GradMaskId','色调','grade'],
   ...[1,2,3].map(i=>[side+'Highlight'+i+'Id','高光 '+i,'hiA'])],k=>{
    const base=k.slice(0,-2);
    if(k.includes('Highlight'))return ink(base+'Color','高光颜色')+['X','Y','Width','Height','Rotation'].map((s,i)=>adjust(base+s,['横向位置','纵向位置','宽度','高度','旋转'][i])).join('');
    if(k.includes('Grad'))return ink(side+'EyeGradColor','渐变色')+adjust(side+'GradBlend','混合')+adjust(side+'GradScale','缩放')+adjust(side+'GradOffsetY','偏移');
    const iris=k===side+'Id';
    return [1,2,3].map(i=>ink(side+(iris?'Eye':'Pupil')+'0'+i+'Color',['主色','辅色','细节色'][i-1])).join('')+
     adjust(side+(iris?'Eye':'Pupil')+'03ColorAlpha','细节强度')+
     (iris?adjust('eyeWidth','虹膜宽度')+adjust('eyeHeight','虹膜高度')+adjust('eyeX','视线左右')+adjust('eyeY','视线上下'):
     adjust('pupilWidth','瞳孔宽度')+adjust('pupilHeight','瞳孔高度'))
   })
 }
 if(group==='鼻子')return picker(state,ui,[['noseId','鼻影','nose'],['lipLineId','唇线','line']]);
 if(group==='化妆')return section([['eyeshadowId','眼影','shadow'],['cheekId','腮红','cheek'],['lipId','唇彩','lip']],k=>{
  const id=k.slice(0,-2);
  return ink(id+'Color','颜色')+adjust(id+'ColorAlpha','浓度')+(id==='eyeshadow'?'':ink(id+'HighlightColor','高光'))+
   (id==='cheek'?adjust('cheekX','横向位置')+adjust('cheekY','纵向位置')+adjust('cheekRotation','旋转')+adjust('cheekSize','范围'):'')
 });
 return ''
}
