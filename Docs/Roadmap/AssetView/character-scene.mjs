import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {Assembly} from '../../../SSS/Core/Engine/Assembly/assembly.mjs';
import {Compositor} from '../../../SSS/Core/Renderer/Materials/compositor.mjs';
import {references} from '../../../SSS/Core/Shared/document.mjs';
import {physicsOverlay} from '../../../SSS/Shaders/Debug/physics-overlay.mjs';
import {poseBounds} from '../../../SSS/Core/Engine/Measurement/geometry.mjs';
import {bytesOf} from '../../../SSS/Core/IO/Packages/assets.mjs';
let pending;
function input(){
 return pending??=new Promise((resolve,reject)=>{
  const tag=document.createElement('script');
  tag.src='example-data.js';
  tag.onload=tag.onerror=()=>{const v=tag.snapshot;tag.remove();tag.snapshot=null;
   if(v)resolve(v);else reject(Error('缺少示例装配快照，请运行完整原型构建。'))};
  document.head.append(tag)
 })
}
export const nameOf=b=>b?.userData?.name||b?.name||'';
export function skinStats(unit){
 const influences=new Map(),joints=new Set();let skinned=0,invalid=0,vertices=0;
 for(const m of unit.meshes){
  if(!m.isSkinnedMesh)continue;
  skinned++;
  const {skinIndex:index,skinWeight:weights}=m.geometry.attributes;
  for(const b of m.skeleton.bones)joints.add(b);
  for(let i=0;i<weights.count;i++){
   vertices++;let total=0;
   for(let k=0;k<weights.itemSize;k++){
    const w=weights.getComponent(i,k);
    if(w===0)continue;
    const b=m.skeleton.bones[index.getComponent(i,k)];
    if(!b||!Number.isFinite(w)||w<0){total=NaN;continue}
    total+=w;
    let rec=influences.get(b);if(!rec){rec={bone:b,name:nameOf(b),count:0,max:0};influences.set(b,rec)}
    if(rec.mesh!==m||rec.last!==i){rec.count++;rec.last=i;rec.mesh=m}
    rec.max=Math.max(rec.max,w)
   }
   if(!Number.isFinite(total)||Math.abs(1-total)>.001)invalid++
  }
 }
 return {joints:joints.size,skinned,vertices,invalid,rows:[...influences.values()].sort((a,b)=>b.count-a.count)}
}
const ramp=['#283b5e','#1e83d8','#18ccc0','#ffde58','#f04435'].map(x=>new T.Color(x));
function weightsFor(mesh,name){
 const {skinIndex,skinWeight,position}=mesh.geometry.attributes;
 const values=new Float32Array(position.count*3),c=new T.Color();
 const index=mesh.skeleton?.bones.findIndex(b=>nameOf(b)===name)??-1;
 for(let i=0;i<position.count;i++){
  let w=0;
  if(index!==-1)for(let j=0;j<skinWeight.itemSize;j++)if(skinIndex.getComponent(i,j)===index)w+=skinWeight.getComponent(i,j);
  const t=Math.min(1,w)*4,j=Math.min(3,Math.floor(t));
  c.lerpColors(ramp[j],ramp[j+1],t-j).toArray(values,i*3)
 }
 return new T.BufferAttribute(values,3)
}
export async function characterScene(host,s,refreshStats,pickBone){
 const source=await input(),files=new Map();
 const lib={
  check(d){for(const id of references(d))if(!source.files[id])throw Error('未登记 '+id)},
  file(id,kind){
   const r=source.files[id];if(!r||r.kind!==kind)throw Error('资源类型不匹配 '+id);
   if(!files.has(id))files.set(id,new File([bytesOf(r.content)],r.name,{type:r.type}));
   return files.get(id)
  }
 };
 const assembly=new Assembly(lib,source.looks),scene=new T.Scene(),camera=new T.PerspectiveCamera(26,1,.001,100);
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
 const {domElement:canvas}=renderer;
 const overlay=document.createElement('canvas');overlay.className='jointLabels';
 canvas.setAttribute('aria-label','当前角色，拖动旋转，滚轮缩放，右键平移');host.replaceChildren(canvas,overlay);
 const controls=new OrbitControls(camera,canvas),physics=physicsOverlay();
 const hemi=new T.HemisphereLight(0xfff9f8,0xe2ecff,1.4),key=new T.DirectionalLight(),fill=new T.DirectionalLight(),rim=new T.DirectionalLight();
 scene.add(hemi,key,fill,rim,assembly.group);
 assembly.compositor=new Compositor(renderer);
 const heat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),restore=[];
 let full,doc,ready=false,width,height,marks=[],info={},light;
 function untint(){while(restore.length)restore.pop()()}
 function display(){
  untint();if(!ready)return;
  assembly.setWire(s.layers.wire);
  if(s.layers.weights&&s.bone)for(const mesh of assembly.units.get(s.slot).meshes){
   if(!mesh.visible||!mesh.isSkinnedMesh)continue;
   const old=mesh.material,geom=mesh.geometry;
   const copy=geom.clone();copy.setAttribute('color',weightsFor(mesh,s.bone));
   mesh.material=heat;mesh.geometry=copy;
   restore.push(()=>{mesh.material=old;mesh.geometry=geom;copy.dispose()})
  }
  draw()
 }
 const point=b=>{const v=new T.Vector3().setFromMatrixPosition(b.matrixWorld).project(camera);return {x:(1+v.x)*width/2,y:(1-v.y)*height/2,z:v.z}};
 function rig(){
  const ctx=overlay.getContext('2d');ctx.clearRect(0,0,width,height);marks=[];
  if(!s.layers.rig)return;
  const joints=new Map(),focus=info[s.slot].skin.rows;
  const focused=new Set(focus.map(x=>x.bone));
  const all=s.wholeRig?[...assembly.units.values()]:[assembly.units.get(s.slot)];
  for(const u of all){
   if(s.wholeRig&&!u.linked.length)for(const b of u.rest.keys())joints.set(b,point(b));
   for(const r of info[u.slot].skin.rows)joints.set(r.bone,point(r.bone))
  }
  let hot;
  for(const [b,p] of joints){
   const name=nameOf(b),highlight=name===s.bone&&focused.has(b);
   if(highlight)hot=p;
   if(focused.has(b))marks.push({...p,name});
   let parent=b.parent;
   while(parent&&!joints.has(parent))parent=parent.parent;
   if(!parent||p.z>1)continue;
   const q=joints.get(parent);
   const line=(color,w)=>{ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(p.x,p.y);ctx.lineWidth=w;ctx.strokeStyle=color;ctx.stroke()};
   line('rgba(255,255,255,.8)',3.8);line(highlight?'#9e36ce':focused.has(b)?'#146ae9':'#6688ac',highlight?3:1.85)
  }
  for(const [b,p] of joints){
   ctx.beginPath();ctx.arc(p.x,p.y,focused.has(b)?3.6:2.35,0,2*Math.PI);ctx.fillStyle=focused.has(b)?'#1767e0':'#698aa9';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=1;ctx.stroke()
  }
  if(hot){
   ctx.fillStyle='#9430bb';ctx.beginPath();ctx.arc(hot.x,hot.y,5,0,Math.PI*2);ctx.fill();ctx.stroke();
   ctx.font='600 12px Consolas,monospace';
   const w=ctx.measureText(s.bone).width+14,xx=Math.max(5,Math.min(width-w-5,hot.x+39)),y=Math.max(16,Math.min(height-15,hot.y-16));
   ctx.strokeStyle='#8020be';ctx.beginPath();ctx.moveTo(hot.x,hot.y);ctx.lineTo(xx,y);ctx.stroke();
   ctx.beginPath();ctx.roundRect(xx,y-12,w,24,5);ctx.fillStyle='#66238d';ctx.fill();ctx.fillStyle='white';ctx.fillText(s.bone,xx+7,y+4)
  }
 }
 function draw(){
  if(!ready||!host.clientWidth)return;
  renderer.render(scene,camera);
  const stats=physics.draw({assembly,renderer,camera},s.layers);
  rig();refreshStats(stats)
 }
 let start;
 canvas.addEventListener('pointerdown',ev=>start=[ev.clientX,ev.clientY]);
 canvas.addEventListener('pointerup',ev=>{
  if(!start||Math.hypot(start[0]-ev.clientX,start[1]-ev.clientY)>4)return;
  const box=canvas.getBoundingClientRect(),dist=p=>Math.hypot(ev.clientX-box.left-p.x,ev.clientY-box.top-p.y);
  const mark=marks.sort((a,b)=>dist(a)-dist(b))[0];if(mark&&dist(mark)<11)pickBone(mark.name)
 });
 function frame(focus=false,angle=0){
  if(!ready)return;
  const unit=assembly.units.get(s.slot);
  const box=focus&&unit.meshes.some(m=>m.visible)?poseBounds(unit.node):full;
  if(box.isEmpty())return;
  const center=box.getCenter(new T.Vector3()),span=box.getSize(new T.Vector3());
  const z=Math.max(span.y,span.x/camera.aspect,.05)*.545/Math.tan(T.MathUtils.degToRad(camera.fov/2))+.4*span.z;
  camera.position.copy(center).add(new T.Vector3(Math.sin(angle)*z,0,Math.cos(angle)*z));
  controls.target.copy(center);controls.minDistance=.045;controls.maxDistance=14;controls.update();draw()
 }
 function resize(){
  if(!host.clientWidth||!host.clientHeight)return;
  width=host.clientWidth;height=host.clientHeight;const dpr=Math.min(devicePixelRatio||1,1.75);
  renderer.setPixelRatio(dpr);renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();
  overlay.width=width*dpr;overlay.height=height*dpr;overlay.getContext('2d').setTransform(dpr,0,0,dpr,0,0);draw()
 }
 const observer=new ResizeObserver(resize);observer.observe(host);resize();
 controls.addEventListener('change',draw);
 function relight(){
  const a=light.azimuth*Math.PI/180,e=light.elevation*Math.PI/180;
  key.position.set(-Math.cos(e)*Math.sin(a),Math.sin(e),Math.cos(e)*Math.cos(a));fill.position.set(.8,.24,.55);rim.position.set(.24,.71,-1);
  for(const [k,lamp] of [['key',key],['fill',fill],['rim',rim]]){lamp.color.set(light[k+'Color']);lamp.intensity=light[k]}
  hemi.intensity=light.environment;draw()
 }
 async function use(example){
  ready=false;untint();doc=structuredClone(source.examples[example]);light=doc.light;light.style='mtoon';
  await assembly.sync(doc);
  info={};
  for(const p of doc.parts){
   const u=assembly.units.get(p.slot);
   info[p.slot]={part:p,skin:skinStats(u),file:source.files[p.asset].name,unit:u}
  }
  full=poseBounds(assembly.group);ready=true;relight();frame();
 }
 function update(){
  untint();assembly.apply(doc);if(s.time)assembly.sample(s.time);display()
 }
 const api={use,display,frame,draw,relight,update,assembly,source,get doc(){return doc},get info(){return info},
  sample(t){assembly.sample(t);draw()},
  dispose(){ready=false;untint();controls.dispose();observer.disconnect();physics.dispose();heat.dispose();assembly.dispose();renderer.dispose();renderer.forceContextLoss();host.replaceChildren()}
 };
 try{await use(s.example);return api}catch(err){api.dispose();throw err}
}
