import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {Assembly} from '../../Engine/Assembly/assembly.mjs';
import {Compositor} from '../Materials/compositor.mjs';
import {mainLight,studioOrientation} from '../Lighting/light.mjs';
import {shaderFor} from '../../../Shaders/Registry/index.mjs';
import {empty,piece} from '../../Shared/document.mjs';
import {textureKey} from '../Materials/appearance.mjs';
import {poseBounds} from '../../Engine/Measurement/geometry.mjs';

export function lightRig(scene){
 const hemi=new T.HemisphereLight(0xf7fbff,0xf1e7df,1);
 const [key,fill,rim]=Array.from({length:3},()=>new T.DirectionalLight());
 scene.add(hemi,key,fill,rim);
 return (a,camera)=>{
  const s=a.doc.light;
  camera.updateMatrixWorld(true);
  const basis=studioOrientation(camera);
  mainLight(s,basis,key.position);fill.position.set(.8,.24,.55).applyMatrix3(basis);
  rim.position.set(.24,.71,-1).applyMatrix3(basis);
  hemi.intensity=s.environment;
  for(const [k,l] of Object.entries({key,fill,rim})){l.intensity=s[k];l.color.set(s[k+'Color'])}
  shaderFor(s.style).orient?.(a.units,key.position,fill.position);
  return basis
 }
}

const gradient=['#26395c','#1876c9','#2ee3dc','#ffcc46','#e33832'].map(v=>new T.Color(v));
const name=b=>b.userData.name||b.name;
function weights(mesh,joint){
 const {skinIndex,skinWeight,position}=mesh.geometry.attributes;
 const color=new T.Float32BufferAttribute(new Float32Array(position.count*3),3),c=new T.Color();
 const ids=new Set(mesh.skeleton?.bones.map((b,i)=>name(b)===joint?i:-1).filter(i=>i!==-1));
 for(let i=0;i<position.count;i++){
  let sum=0;
  if(skinWeight&&skinIndex)for(let j=0;j<4;j++)if(ids.has(skinIndex.getComponent(i,j)))sum+=skinWeight.getComponent(i,j);
  const t=T.MathUtils.clamp(sum,0,1)*4,k=Math.min(3,Math.floor(t));
  c.lerpColors(gradient[k],gradient[k+1],t-k);color.setXYZ(i,c.r,c.g,c.b)
 }
 return color
}
function rigOverlay(unit,canvas,camera,options,dpr){
 const rect=canvas.getBoundingClientRect(),ctx=canvas.getContext('2d'),joints=new Map();
 const {bone,focusBone}=options,highlight=bone||focusBone;
 for(const skin of unit.skins.values())for(const b of skin.bones){
  const v=new T.Vector3().setFromMatrixPosition(b.matrixWorld).project(camera);
  if(Math.abs(v.z)>1)continue;
  joints.set(b,{name:name(b),x:(v.x+1)*rect.width*.5,y:(1-v.y)*rect.height*.5})
 }
 ctx.save();ctx.scale(dpr,dpr);ctx.lineWidth=1.3;
 for(const [b,q] of joints){
  let parent=b.parent;
  while(parent&&!joints.has(parent))parent=parent.parent;
  if(!parent)continue;
  const p=joints.get(parent);
  ctx.strokeStyle=q.name===highlight?'#8432e8':'#1552b1b8';
  ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke()
 }
 const sorted=[...joints.values()].sort((a,b)=>Number(a.name===highlight)-Number(b.name===highlight));
 for(const q of sorted){
  const active=q.name===highlight;
  ctx.fillStyle=active?'#8b37ec':'#2061da';ctx.strokeStyle='#fff';
  ctx.beginPath();ctx.arc(q.x,q.y,active?5:2.8,0,2*Math.PI);ctx.fill();ctx.stroke()
 }
 ctx.restore();return sorted
}

// Independent assembly and camera, one shared WebGL context. The editor can
// keep its own view, selection, shader state and animation timeline intact.
export function makeViewer(host,{stage,library}){
 const renderer=stage.renderer,scene=new T.Scene(),a=new Assembly(library);
 const camera=new T.PerspectiveCamera(32,1,.0001,100),orient=lightRig(scene);
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 const target=new T.WebGLRenderTarget(1,1,{colorSpace:T.SRGBColorSpace,samples:2});
 const heat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false});
 const mask=new T.MeshBasicMaterial({side:T.DoubleSide,toneMapped:false});
 const controls=new OrbitControls(camera,canvas);
 const status=document.createElement('small');
 status.className='asset-load-state';
 canvas.setAttribute('aria-label','资产独立三维预览');
 host.replaceChildren(canvas,status);
 a.compositor=new Compositor(renderer);scene.add(a.group);
 let frame=0,disposed=false,serial=0,options={},current='',fitted=false,pixels,screen,marks=[],start,unit;
 function frameModel(){
  const box=poseBounds(a.group),size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
  const span=Math.max(size.x,size.y,size.z,.0001),distance=.56*Math.max(size.x/camera.aspect,size.y,.2*span)/Math.tan(camera.fov*Math.PI/360)+size.z*.5;
  camera.near=span/2000;camera.far=span*250;camera.position.copy(center);camera.position.z+=distance;
  camera.updateProjectionMatrix();controls.target.copy(center);controls.minDistance=span*.02;controls.maxDistance=span*50;
  controls.update();controls.saveState();fitted=true
 }
 function draw(){
  frame=0;
  if(disposed||!unit||!a.visible)return;
  const w=host.clientWidth,h=host.clientHeight;
  if(!w||!h)return;
  const scale=Math.min(1.75,devicePixelRatio||1,Math.sqrt(1000000/w/h)),width=Math.round(w*scale),height=Math.round(h*scale);
  const resize=!pixels||width!==canvas.width||height!==canvas.height;
  if(resize){
   canvas.width=width;canvas.height=height;target.setSize(width,height);
   pixels=new Uint8Array(width*height*4);screen=ctx.createImageData(width,height);
   camera.aspect=w/h;camera.updateProjectionMatrix()
  }
  if(!fitted)frameModel();
  orient(a,camera);
  const before=renderer.getRenderTarget(),shadows=renderer.shadowMap.enabled;
  try{
   renderer.shadowMap.enabled=false;renderer.setRenderTarget(target);
   renderer.render(scene,camera);renderer.readRenderTargetPixels(target,0,0,width,height,pixels)
  }finally{renderer.setRenderTarget(before);renderer.shadowMap.enabled=shadows}
  for(let y=0;y<height;y++)screen.data.set(pixels.subarray(y*width*4,(y+1)*width*4),(height-y-1)*width*4);
  ctx.putImageData(screen,0,0);
  marks=options.rig?rigOverlay(unit,canvas,camera,options,scale):[]
 }
 function invalidate(){if(!frame&&!disposed)frame=requestAnimationFrame(draw)}
 const observer=new ResizeObserver(invalidate);observer.observe(host);
 controls.addEventListener('change',invalidate);
 canvas.addEventListener('pointerdown',e=>start=[e.clientX,e.clientY]);
 canvas.addEventListener('click',ev=>{
  if(!marks.length||!start||Math.hypot(ev.clientX-start[0],ev.clientY-start[1])>4)return;
  const b=canvas.getBoundingClientRect(),dist=p=>Math.hypot(ev.clientX-b.left-p.x,ev.clientY-b.top-p.y);
  const hit=marks.filter(p=>dist(p)<8).sort((p,q)=>dist(p)-dist(q))[0];
  if(hit)options.onBone(hit.name)
 });
 canvas.addEventListener('dblclick',()=>controls.reset());
 const original=new Map();
 function clearWeights(){
  for(const [geo,previous] of original){
   if(previous)geo.setAttribute('color',previous);else geo.deleteAttribute('color')
  }
  original.clear()
 }
 async function show(item,config){
  const tag=++serial;
  const p=piece(item.slot||'base',item.model),doc=empty();
  p.materials=item.materials;
  p.morphs=config.morphs??{};
  doc.parts.push(p);
  doc.light={...doc.light,...config.light,style:config.light?.style??'mtoon'};
  if(item.model!==current){status.textContent='正在读取模型与材质…';canvas.style.opacity='0';fitted=false;unit=null}
  clearWeights();
  try{await a.sync(doc)}catch(error){if(tag===serial&&!disposed)throw error;return}
  if(disposed||tag!==serial)return;
  current=item.model;unit=a.units.get(p.slot);options=config;
  a.setWire(!!config.wire);
  if(config.bone){
   for(const mesh of unit.meshes){
    const g=mesh.geometry;
    if(!original.has(g))original.set(g,g.getAttribute('color'));
    g.setAttribute('color',weights(mesh,config.bone));mesh.material=heat
   }
  }else if(config.mask){
   const i=Object.keys(p.materials).find(j=>p.materials[j].layerMask);
   mask.map=a.textures.get(textureKey(p,i,'layerMask'))?.texture??null;mask.needsUpdate=true;
   for(const mesh of unit.meshes)mesh.material=mask
  }
  status.textContent='';canvas.style.opacity='1';invalidate();
  config.loaded?.(unit)
 }
 function dispose(){
  if(disposed)return;
  disposed=true;serial++;cancelAnimationFrame(frame);observer.disconnect();controls.dispose();
  clearWeights();heat.dispose();mask.dispose();target.dispose();a.dispose();host.replaceChildren()
 }
 return {show,dispose,reset(){fitted=false;invalidate()}}
}
