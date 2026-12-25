import {strictJSON,demand,num,isObject} from '../../Shared/document.mjs';
import {getSurfaceLandmarks,fitDefaults,fitReference,projectLandmarks,calibrateView,surfaceKeys} from '../../Engine/Measurement/fit.mjs';
import {icon} from '../Components/icons.mjs';

const front=['crown','chin','noseTip','mouth','eyeOuterRight','eyeInnerRight','eyeInnerLeft','eyeOuterLeft',
 'cheekRight','cheekLeft','chinRight','chinLeft','mouthRight','mouthLeft','eyeUpperRight','eyeLowerRight','eyeUpperLeft','eyeLowerLeft'];
const side=['crown','chin','noseTip','noseBridge','mouth','forehead','earLeft'];
const names={crown:'头顶（不含头发）',chin:'下巴尖',noseTip:'鼻尖',noseBridge:'鼻梁',mouth:'唇中',forehead:'前额',
 nape:'后颈',navel:'腹部中点',eyeInner:'内眼角',eyeOuter:'外眼角',eyeUpper:'上眼睑',eyeLower:'下眼睑',
 temple:'太阳穴',ear:'耳廓外缘',cheek:'脸颊',jaw:'下颌',shoulder:'肩端',waist:'腰侧',hip:'髋侧',knee:'膝盖',
 heel:'脚跟',wrist:'手腕',elbow:'手肘'};
const label=k=>k.endsWith('Left')||k.endsWith('Right')?
 (k.endsWith('Left')?'左':'右')+(k.startsWith('mouth')?'嘴角':k.startsWith('chin')?'下巴侧缘':names[k.replace(/Left|Right$/,'')]):names[k];
const valid=p=>Array.isArray(p)&&p.length===2&&p.every(v=>num(v,-1e6,1e6));
const empty=()=>({points:{},history:[],width:768,height:1024});
const input=(id,title,type)=>'<button data-file="'+id+'">'+icon('Upload',15)+title+'</button><input id="'+id+'" type="file" hidden accept="'+type+'">';
const imageType='image/png,image/jpeg,image/webp';
const template=`<section class="fit-panel">
 <div class="fit-work">
  <div class="fit-line"><select id="fit-view" aria-label="参考视图"><option value="front">正面</option><option value="side">侧面</option></select>
   ${input('fit-front','正面图',imageType)}${input('fit-side','侧面图',imageType)}</div>
  <div class="fit-surface">
   <canvas id="fit-canvas" width="900" height="1000" aria-label="参考图与标记点"></canvas>
   <button id="fit-zoom" hidden>放大面部</button>
  </div>
  <div class="fit-line"><select id="fit-key" aria-label="标记位置"></select>
   <button id="fit-undo" title="撤销标记" aria-label="撤销标记">${icon('Undo2')}</button>
   <button id="fit-clear">清空本视图</button></div>
  <div class="fit-line fit-legend"><i></i>已标记<i></i>模型投影<span class="grow"></span><span id="fit-count"></span></div>
 </div>
 <div class="fit-side">
  <h3>标记五官与轮廓</h3>
  <p id="fit-hint"></p>
  <p>先点头顶与下巴尖校准，继续标记鼻尖、眼角和嘴角。可选已有点重新标记。可见点越多，拟合约束越充分。</p>
  <div class="fit-line">${input('fit-import','读入标点','.json')}<button id="fit-export">${icon('Download',15)}保存标点</button></div>
  <small>只读写 JSON 坐标。图片仅在当前弹窗中使用。</small>
  <div class="fit-status" id="fit-status" role="status"></div>
  <button id="fit-run" class="tinted">${icon('ScanFace')}试算参数</button>
  <button id="fit-apply" class="primary" disabled>${icon('Check')}应用到角色</button>
  <small>拟合采用当前静态表情和姿势。应用后可以撤销。</small>
 </div>
</section>`;

export function openReferencePanel({assembly,modal,close,change,message}){
 getSurfaceLandmarks(assembly);
 demand(!assembly.mixer&&!assembly.motionLayer?.period,'请先切换到静止姿势并关闭自动眨眼。');
 modal('fit','参考图拟合',template,true);
 const root=document.querySelector('#modal .fit-panel'),el=id=>root.querySelector('#fit-'+id);
 const canvas=el('canvas'),ctx=canvas.getContext('2d');
 let views={front:empty(),side:empty()},view='front',result,projections={},rect;
 let importedKeys,measurements;
 const status=(text,error=false)=>{el('status').textContent=text;el('status').classList.toggle('err',error)};
 const invalidate=()=>{
  projections={};result=null;el('apply').disabled=true;
  status('正、侧面可独立使用。每张图至少标记 3 个位置。')
 };
 function keys(){
  const first=view==='front'?front:side;
  return [...first,...surfaceKeys.filter(k=>!first.includes(k))]
 }
 function camera(v,obj){
  if(obj.camera)return obj.camera;
  const {crown,chin}=obj.points;
  return calibrateView(assembly,v,crown&&chin?{crown,chin}:obj.points)
 }
 function draw(){
  const obj=views[view],{image,width,height,points}=obj;
  const {width:w,height:h}=canvas;
  const {crown,chin}=points;
  const span=crown&&chin?Math.hypot(crown[0]-chin[0],crown[1]-chin[1]):0;
  if(span<2)obj.zoom=false;
  el('zoom').hidden=span<2;
  el('zoom').textContent=obj.zoom?'查看全图':'放大面部';
  const scale=obj.zoom?h*.73/span:Math.min(w/width,h/height);
  const x=(w-scale*(obj.zoom?crown[0]+chin[0]:width))/2;
  const y=(h-scale*(obj.zoom?crown[1]+chin[1]:height))/2;
  rect={x,y,scale};
  ctx.clearRect(0,0,w,h);
  if(image)ctx.drawImage(image,x,y,width*scale,height*scale);
  else if(!Object.keys(points).length){
   ctx.fillStyle='#536d7f';ctx.font='600 34px sans-serif';ctx.textAlign='center';
   ctx.fillText('载入'+(view==='front'?'正面':'侧面')+'参考图',w/2,h/2);
   ctx.font='27px sans-serif';ctx.fillText('PNG  /  JPEG  /  WebP',w/2,h/2+55);return
  }
  const map=p=>[x+p[0]*scale,y+p[1]*scale];
  const dot=(p,r,color,hollow=false)=>{
   ctx.beginPath();ctx.arc(...p,r,0,2*Math.PI);
   ctx.fillStyle=color;ctx.strokeStyle=hollow?color:'#fff';ctx.lineWidth=hollow?4:3;
   if(!hollow)ctx.fill();ctx.stroke()
  };
  const radius=!obj.zoom&&span*scale<300?5:8;
  for(const [k,p] of Object.entries(points))dot(map(p),k===el('key').value?radius+3:radius,'#008b89');
  let model=projections[view];
  if(!model&&Object.keys(points).length>=2)try{
   model=projectLandmarks(assembly,view,camera(view,obj)).points
  }catch{/* A partial pair can be corrected before fitting. */}
  if(model)for(const k of Object.keys(points))dot(map(model[k]),radius+3,'#f08b29',true)
 }
 function render(next){
  const obj=views[view],list=keys(),n=Object.keys(obj.points).length;
  el('view').value=view;
  el('key').replaceChildren(...list.map(k=>new Option((obj.points[k]?'✓ ':'')+label(k),k)));
  el('key').value=next??list.find(k=>!obj.points[k])??list[0];
  el('undo').disabled=!obj.history.length;el('clear').disabled=!n;
  el('count').textContent='正面 '+Object.keys(views.front.points).length+' · 侧面 '+Object.keys(views.side.points).length;
  el('hint').textContent=view==='front'?'左右按人物自身区分。画面左边是人物右侧。':'侧面图请使用鼻尖朝画面左边的正侧面。';
  draw()
 }
 function edit(points,next){
  const obj=views[view];
  if(obj.history.length>=100)obj.history.shift();
  obj.history.push(obj.points);obj.points=points;invalidate();render(next)
 }
 canvas.addEventListener('click',e=>{
  const obj=views[view];
  if(!obj.image)return;
  const b=canvas.getBoundingClientRect(),{x,y,scale}=rect;
  const u=((e.clientX-b.left)*canvas.width/b.width-x)/scale;
  const v=((e.clientY-b.top)*canvas.height/b.height-y)/scale;
  if(u>=0&&v>=0&&u<=obj.width&&v<=obj.height)edit({...obj.points,[el('key').value]:[u,v]})
 });
 el('view').onchange=e=>{view=e.target.value;render()};
 el('key').onchange=draw;
 el('zoom').onclick=()=>{views[view].zoom=!views[view].zoom;draw()};
 el('undo').onclick=()=>{
  const obj=views[view],previous=obj.history.pop();
  const key=Object.keys(obj.points).find(k=>obj.points[k]!==previous[k]);
  obj.points=previous;invalidate();render(key)
 };
 el('clear').onclick=()=>edit({});
 for(const b of root.querySelectorAll('[data-file]'))b.onclick=()=>root.querySelector('#'+b.dataset.file).click();
 async function loadImage(file,v){
  demand(file.size<=24*1024*1024&&['image/jpeg','image/png','image/webp'].includes(file.type),'请选择不超过 24 MiB 的 PNG、JPEG 或 WebP。');
  const image=new Image(),url=URL.createObjectURL(file);
  try{image.src=url;await image.decode()}finally{URL.revokeObjectURL(url)}
  if(!root.isConnected)return;
  const width=image.naturalWidth,height=image.naturalHeight;
  demand(width*height<=32000000,'请将参考图缩小到 3200 万像素以内。');
  const obj=views[v];
  // A JSON-first import can be paired with the original image. Replacing
  // an existing picture starts a fresh set of annotations for that view.
  views[v]={...(obj.image||obj.width!==width||obj.height!==height?empty():obj),image,width,height};
  view=v;invalidate();render()
 }
 function importPoints(data){
  demand(isObject(data.views)&&Object.keys(data.views).length&&Object.keys(data.views).every(k=>Object.hasOwn(views,k)),'标点文件需要正面或侧面视图。');
  const next={};
  for(const [key,old] of Object.entries(views)){
   const item=data.views[key];
   next[key]={...empty(),width:old.width,height:old.height,image:old.image};
   if(item===undefined)continue;
   const {width=old.width,height=old.height,points}=item;
   demand(num(width,1,1e6)&&num(height,1,1e6)&&isObject(points)&&Object.keys(points).length&&
     Object.entries(points).every(([k,p])=>surfaceKeys.includes(k)&&valid(p)),'标点名称或尺寸无效。');
   if(old.image)demand(width===old.width&&height===old.height,'图片与标点文件的尺寸不一致。');
   const obj=next[key];Object.assign(obj,{width,height,points});
   if(item.scale!==undefined||item.origin!==undefined){
    demand(num(item.scale,1e-3,1e8)&&valid(item.origin),'相机标定数值无效。');
    obj.camera={scale:item.scale,origin:item.origin}
   }else if(item.anchors)obj.camera=calibrateView(assembly,key,item.anchors)
  }
  demand(data.parameters===undefined||Array.isArray(data.parameters)&&data.parameters.every(k=>typeof k==='string'),'拟合参数格式无效。');
  views=next;view=data.views.front?'front':'side';
  importedKeys=data.parameters;measurements=data.measurements;invalidate();render()
 }
 for(const key of ['front','side','import'])el(key).onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{
   if(key==='import'){
    demand(file.size<=128*1024,'标点文件不能超过 128 KiB。');
    importPoints(strictJSON(await file.text()))
   }else await loadImage(file,key)
  }catch(err){status(err.message,true)}
 };
 function target(){
  const data={views:{},measurements};
  for(const [v,obj] of Object.entries(views)){
   const {points,width,height}=obj,n=Object.keys(points).length;
   if(!n)continue;
   demand(obj.camera||n>=3,(v==='front'?'正面':'侧面')+'至少需要三个标点。');
   data.views[v]={points,width,height,...camera(v,obj)}
  }
  demand(Object.keys(data.views).length,'请载入参考图并标记位置，或读入标点 JSON。');
  const keys=new Set(fitDefaults);
  if(data.views.side)for(const k of ['face10','face36','face38','face41'])keys.add(k);
  const any=pattern=>Object.values(views).some(obj=>Object.keys(obj.points).some(k=>pattern.test(k)));
  if(any(/^eye(Upper|Lower)/))keys.add('face34');
  for(const [pattern,k] of [[/^shoulder/,'body14'],[/^waist/,'body22'],[/^hip/,'body26']])if(any(pattern))keys.add(k);
  if(measurements?.height)keys.add('body0');
  data.parameters=importedKeys??[...keys];
  return data
 }
 el('export').onclick=()=>{
  try{
   const bytes=new Blob([JSON.stringify(target(),null,2)],{type:'application/json'});
   const url=URL.createObjectURL(bytes),link=document.createElement('a');
   link.href=url;link.download='charaAuto-reference.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
  }catch(err){status(err.message,true)}
 };
 el('run').onclick=()=>{
  invalidate();
  try{
   const data=target(),doc=assembly.doc,plan=assembly.plan;
   result=fitReference(assembly,data,{parameters:data.parameters});
   try{
    assembly.apply({...doc,values:{...doc.values,...result.values}});
    for(const [v,obs] of Object.entries(data.views))projections[v]=projectLandmarks(assembly,v,obs).points
   }finally{assembly.apply(doc,plan)}
   const changed=Object.keys(result.values).filter(k=>Math.abs(result.values[k]-(doc.values[k]??.5))>1e-7).length;
   status('投影误差（均方根）\n'+result.initialErrorMm.toFixed(3)+' → '+result.errorMm.toFixed(3)+' mm\n'+
    result.iterations+' 次迭代，'+changed+' 项变化'+(result.unresponsive.length?'，'+result.unresponsive.length+' 项缺少约束':''));
   el('apply').disabled=!changed||result.errorMm>=result.initialErrorMm;draw()
  }catch(err){status(err.message,true)}
 };
 el('apply').onclick=async()=>{
  const values=result.values;
  el('apply').disabled=true;
  try{
   await change(d=>Object.assign(d.values,values));
   if(root.isConnected){close();message('已应用参考图拟合，可撤销。')}
  }catch(err){status(err.message,true);el('apply').disabled=false}
 };
 invalidate();render()
}
