import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {inflateSync} from 'three/addons/libs/fflate.module.js';
import {mainLight,studioOrientation} from '../../../SSS/Core/Renderer/Lighting/light.mjs';

const decode=(text,Type=Uint8Array)=>{
 const binary=Uint8Array.fromBase64?Uint8Array.fromBase64(text):Uint8Array.from(atob(text),c=>c.charCodeAt(0));
 const raw=inflateSync(binary);
 return new Type(raw.buffer,raw.byteOffset,raw.byteLength/Type.BYTES_PER_ELEMENT)
};
function load(id){
 if(!/^[a-f0-9]{64}\.glb$/.test(id))throw Error('无法识别模型编号');
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='geometry/'+id+'.js';
  script.onload=script.onerror=()=>{
   const data=script.assetData;script.remove();script.onload=script.onerror=null;
   if(data)resolve(data);else reject(Error('几何预览缺失，请检查 geometry 目录'))
  };
  document.head.append(script)
 })
}
// This is a material-region proof, using a downsampled mask on the actual UVs.
// It intentionally omits baked surface detail and the full character shader.
function dyeTexture(mask,colors,raw=false){
 const rgba=new Uint8Array(256*256*4);
 const tints=[0,1,2].map(i=>new T.Color(colors[i]||'#ffffff').toArray());
 for(let i=0,j=0;i<mask.length;i+=3,j+=4){
  if(raw){
   rgba[j]=mask[i];rgba[j+1]=mask[i+1];rgba[j+2]=mask[i+2];rgba[j+3]=255;
   continue
  }
  const a=mask[i]/255,b=mask[i+1]/255,c=mask[i+2]/255;
  for(let k=0;k<3;k++){
   const red=1-a+a*tints[0][k],green=(1-b)*red+b*tints[1][k];
   rgba[j+k]=Math.round(((1-c)*green+c*tints[2][k])*255)
  }
  rgba[j+3]=255
 }
 const map=new T.DataTexture(rgba,256,256);
 if(raw)map.colorSpace=T.SRGBColorSpace;
 map.wrapS=map.wrapT=T.RepeatWrapping;
 map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
 map.generateMipmaps=map.needsUpdate=true;
 return map
}
const stops=['#26395c','#1876c9','#2ee3dc','#ffcc46','#e33832'].map(c=>new T.Color(c));
function weightColors(part,bone){
 const attr=part.geometry.attributes.color??new T.BufferAttribute(new Float32Array(part.geometry.attributes.position.count*3),3);
 const colors=attr.array,mix=new T.Color();
 const index=part.bones?.indexOf(bone)??-1;
 for(let i=0;i<colors.length/3;i++){
  let weight=0;
  if(index>=0)for(let k=i*4;k<i*4+4;k++)if(part.joints[k]===index)weight+=part.weights[k];
  const p=Math.min(1,weight)*4,n=Math.min(3,Math.floor(p));
  mix.lerpColors(stops[n],stops[n+1],p-n).toArray(colors,i*3)
 }
 attr.needsUpdate=true;
 return attr
}
function unpack(data){
 return data.parts.map(p=>{
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(decode(p.positions,Float32Array),3));
  geometry.setAttribute('normal',new T.BufferAttribute(decode(p.normals,Int8Array),3,true));
  geometry.setIndex(new T.BufferAttribute(decode(p.triangles,Uint16Array),1));
  if(p.uv)geometry.setAttribute('uv',new T.BufferAttribute(decode(p.uv,Float32Array),2));
  const mask=data.masks[data.materialMasks[p.material]];
  const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({side:T.DoubleSide}));
  mesh.name=p.name||'';mesh.applyMatrix4(new T.Matrix4().fromArray(p.matrix));
  return {geometry,mesh,material:p.material,mask:mask&&decode(mask),bones:p.bones,
   joints:p.joints&&decode(p.joints),weights:p.weights&&decode(p.weights)}
 })
}
function style(part,item,{bone,wire,tints,mask:raw}){
 const {mesh,geometry,mask,material:i}=part;
 const setting=item.materials[i]||{};
 const signature=JSON.stringify([item.id,bone,wire,tints,raw,setting.tints,setting.color,setting.roughness]);
 if(part.signature===signature)return;
 part.signature=signature;
 let m=mesh.material;
 m.map?.dispose();
 if(!!m.isMeshBasicMaterial!==!!(raw&&!bone)){
  m.dispose();
  m=mesh.material=raw&&!bone?new T.MeshBasicMaterial({side:T.DoubleSide}):new T.MeshStandardMaterial({side:T.DoubleSide})
 }
 m.map=null;m.color.set(0xffffff);
 m.vertexColors=!!bone;m.wireframe=!!wire;
 m.roughness=setting.roughness??.74;
 if(bone){
  geometry.setAttribute('color',weightColors(part,bone))
 }else if(mask){
  m.map=dyeTexture(mask,i===0&&tints?.length?tints:setting.tints||[],raw)
 }else m.color.set(raw?'#7b8490':setting.color||(/line/i.test(mesh.name)?'#594c61':'#abbcd7'));
 m.needsUpdate=true
}

// Projecting the model-space joints after every camera update keeps markers
// legible at any zoom. The overlay never changes mesh bounds or orbit picking.
function rigOverlay(canvas,camera){
 const layer=document.createElement('canvas'),ctx=layer.getContext('2d');
 layer.style.cssText='position:absolute;inset:0;display:none;width:100%;height:100%;pointer-events:none';
 layer.setAttribute('aria-hidden','true');
 canvas.after(layer);
 let points=[],hover=null,focus='',onBone,down=null;
 const temp=new T.Vector3();
 function marker(x,y,r,fill,stroke,width){
  ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);
  ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()
 }
 function line(a,b,color,width){
  ctx.strokeStyle=color;ctx.lineWidth=width;
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke()
 }
 function draw(){
  if(!points.length)return;
  if(layer.width!==canvas.width||layer.height!==canvas.height){
   layer.width=canvas.width;layer.height=canvas.height
  }
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  ctx.setTransform(layer.width/w,0,0,layer.height/h,0,0);
  ctx.clearRect(0,0,w,h);ctx.lineCap='round';
  let selected;
  for(const p of points){
   const v=temp.copy(p.position).project(camera);
   p.x=(1+v.x)*w/2;p.y=(1-v.y)*h/2;p.z=v.z;
   p.inside=v.z>=-1&&v.z<=1&&Math.abs(v.x)<=1&&Math.abs(v.y)<=1;
   if(p.name===focus&&p.inside)selected=p
  }
  const active=hover||selected;
  // Connect through unweighted parents. Omit zero-length links between
  // colocated adjustment, driver and skinning nodes.
  for(const cloth of [false,true])for(const p of points){
   const a=points[p.parent];
   if(!a||cloth!==(p.kind==='cloth')||(!p.inside&&!a.inside)||
    Math.abs(a.z)>1||Math.abs(p.z)>1||Math.hypot(p.x-a.x,p.y-a.y)<1.2)continue;
   const hot=active&&(p===active||a===active);
   line(a,p,'rgba(255,255,255,.8)',hot?5:3.5);
   line(a,p,hot?'#8b37ef':cloth?'#ce6000':'#137d9e',hot?2.8:1.65)
  }
  for(const p of points){
   if(!p.inside||p.kind!=='cloth')continue;
   marker(p.x,p.y,p.parent<0?4:2.8,'#ffac24','#763609',1.1)
  }
  for(const p of points){
   if(!p.inside||p.kind!=='joint')continue;
   marker(p.x,p.y,4,'#39dff6','#083b61',1.35)
  }
  if(selected)marker(selected.x,selected.y,7,'#7b26d9','#ffffff',2);
  if(!active?.inside)return;
  marker(active.x,active.y,6,'#922bed','#ffffff',2);
  const {x,y,name}=active;
  ctx.font='600 12px Consolas, monospace';
  const width=Math.min(w-8,ctx.measureText(name).width+18);
  const tx=Math.max(4,Math.min(w-width-4,x+(x>w*.52?-width-17:17)));
  const ty=Math.max(4,Math.min(h-28,y+(y<55?26:-43)));
  line(active,{x:tx+width/2,y:ty+12},'#6f25c9',1.4);
  ctx.fillStyle='#342359';ctx.beginPath();ctx.roundRect(tx,ty,width,24,5);ctx.fill();
  ctx.fillStyle='#fff';ctx.textBaseline='middle';ctx.fillText(name,tx+9,ty+12,Math.max(1,width-18))
 }
 function hit(e){
  const box=canvas.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;
  const radius=e.pointerType==='touch'?15:9;
  let nearest,dist=radius;
  for(const p of points){
   if(!p.inside||p.kind!=='joint')continue;
   const d=Math.hypot(x-p.x,y-p.y);
   if(d<dist||d===dist&&p.z<(nearest?.z??1)){nearest=p;dist=d}
  }
  return nearest
 }
 function pointer(e){
  if(!points.length)return;
  if(e.type==='pointerdown'){
   down=e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
  }else if(e.type==='pointerup'){
   const click=down?.id===e.pointerId&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<5;
   down=null;
   const point=click&&hit(e);
   if(point)onBone?.(point.name)
  }else if(e.type==='pointercancel'||e.type==='pointerleave')down=null;
  else if(down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>=5)down=null;
  const next=e.type==='pointermove'&&!e.buttons?hit(e):null;
  if(next!==hover){
   hover=next;canvas.style.cursor=hover?'pointer':'';draw()
  }
 }
 const events=['pointerdown','pointermove','pointerup','pointerleave','pointercancel'];
 for(const type of events)canvas.addEventListener(type,pointer);
 function set(rig,options={}){
  onBone=options.onBone;focus=options.focusBone||options.bone||'';
  down=hover=null;canvas.style.cursor='';
  points=options.rig&&rig?rig.map(p=>({...p,position:new T.Vector3(...p.xyz)})):[];
  layer.style.display=points.length?'block':'none'
 }
 function dispose(){
  for(const type of events)canvas.removeEventListener(type,pointer);
  set();layer.remove()
 }
 return {draw,set,dispose}
}

export function makeViewer(container){
 const scene=new T.Scene(),group=new T.Group(),camera=new T.PerspectiveCamera(33,1,.001,100);
 const sky=new T.HemisphereLight(0xfffaff,0xe0efff,1.5);
 const key=new T.DirectionalLight(),fill=new T.DirectionalLight(),rim=new T.DirectionalLight();
 const basis=new T.Matrix3();
 scene.add(group,sky,key,fill,rim);
 let lighting=null;
 function setLights(s){
  lighting=s;
  sky.intensity=s?.environment??1.5;
  key.color.set(s?.keyColor??0xfff6ed);key.intensity=s?.key??1.75;
  fill.color.set(s?.fillColor??0xd9ebff);fill.intensity=s?.fill??(s ? .48 : 0);
  rim.color.set(s?.rimColor??0xc1dbff);rim.intensity=s?.rim??(s ? .35 : 2.1);
  if(!s){
   key.position.set(-2,3,4);fill.position.set(.8,.24,.55);rim.position.set(3,1,-3)
  }
 }
 const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
 const canvas=renderer.domElement;
 canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none';
 canvas.setAttribute('aria-label','单件静置模型，拖动旋转，滚轮缩放，右键平移');
 container.append(canvas);
 const overlay=rigOverlay(canvas,camera);
 const controls=new OrbitControls(camera,canvas);
 let disposed=false,request=0,parts=[],current='',size,center,rig;
 const draw=()=>{
  if(disposed)return;
  if(lighting){
   camera.updateMatrixWorld(true);studioOrientation(camera,basis);
   mainLight({azimuth:lighting.azimuth??12,elevation:lighting.elevation??25},basis,key.position);
   fill.position.set(.8,.24,.55).applyMatrix3(basis);
   rim.position.set(.24,.71,-1).applyMatrix3(basis)
  }
  renderer.render(scene,camera);overlay.draw()
 };
 controls.addEventListener('change',draw);
 function resize(){
  const w=Math.max(1,container.clientWidth),h=Math.max(1,container.clientHeight);
  renderer.setPixelRatio(Math.min(2,devicePixelRatio||1));renderer.setSize(w,h,false);
  camera.aspect=w/h;camera.updateProjectionMatrix();draw()
 }
 const observer=new ResizeObserver(resize);observer.observe(container);resize();
 function reset(){
  if(!center||disposed)return;
  const span=Math.max(.001,size.length());
  const distance=Math.max(size.y,size.x/camera.aspect)*.62/Math.tan(T.MathUtils.degToRad(camera.fov/2))+size.z*.55;
  camera.near=span*.001;camera.far=span*100;
  camera.position.copy(center).add(new T.Vector3(0,0,distance));
  camera.updateProjectionMatrix();
  controls.minDistance=span*.06;controls.maxDistance=Math.max(span*20,distance*3);
  controls.target.copy(center);controls.update();draw()
 }
 function clear(){
  for(const {mesh} of parts){mesh.geometry.dispose();mesh.material.map?.dispose();mesh.material.dispose()}
  parts=[];group.clear();current='';center=null;rig=null;overlay.set()
 }
 async function show(item,options={}){
  if(disposed)return;
  const token=++request,id=item.model,update=current!==id;
  if(update){
   clear();draw();
   let data;
   try{data=await load(id)}catch(error){if(token===request&&!disposed)throw error;return}
   if(token!==request||disposed)return;
   parts=unpack(data);current=id;rig=data.rig;
   for(const p of parts)group.add(p.mesh);
   const box=new T.Box3().setFromObject(group);
   center=box.getCenter(new T.Vector3());size=box.getSize(new T.Vector3())
  }
  setLights(options.light);
  for(const p of parts)style(p,item,options);
  overlay.set(rig,options);
  if(update)reset();else draw()
 }
 function dispose(){
  if(disposed)return;
  disposed=true;request++;
  observer.disconnect();controls.removeEventListener('change',draw);controls.dispose();
  clear();overlay.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove()
 }
 return {show,reset,dispose}
}
