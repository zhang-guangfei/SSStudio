import * as T from 'three';
import {makeRig} from './rig.mjs';
// 无 WebGL2 时用正交投影、深度缓冲和逐三角形光照画同一份 3D 网格。
function software(canvas){
 const ctx=canvas.getContext('2d'),light=new T.Vector3(.45,.72,.71).normalize(),s=new T.Vector3(),n=new T.Vector3();
 const viewProj=new T.Matrix4(),combined=new T.Matrix4(),normal=new T.Matrix3(),c=new T.Color();
 let width=0,height=0,pix,z;
 function resize(w,h){
  const ratio=Math.min(1.5,1000/Math.max(w,h));
  width=canvas.width=Math.max(1,Math.round(w*ratio));height=canvas.height=Math.max(1,Math.round(h*ratio));
  pix=ctx.createImageData(width,height);z=new Float32Array(width*height);
 }
 function draw(scene,camera){
  const data=pix.data;data.fill(0);z.fill(Infinity);
  viewProj.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  scene.traverseVisible(o=>{
   if(!o.isMesh)return;
   combined.multiplyMatrices(viewProj,o.matrixWorld);normal.getNormalMatrix(o.matrixWorld);
   const {position:p,normal:nn}=o.geometry.attributes,idx=o.geometry.index?.array;
   const len=idx?idx.length:p.count,pts=new Float32Array(4*p.count);
   c.copy(o.material.color).convertLinearToSRGB();
   for(let j=0;j<p.count;j++){
    s.fromBufferAttribute(p,j).applyMatrix4(combined);n.fromBufferAttribute(nn,j).applyMatrix3(normal).normalize();
    pts[4*j]=(s.x+1)*width/2;pts[4*j+1]=(1-s.y)*height/2;pts[4*j+2]=s.z;
    pts[4*j+3]=o.material.emissiveIntensity<1?1.17:.71+.39*Math.max(0,n.dot(light))+.06*n.y;
   }
   for(let j=0;j<len;j+=3){
    const a=4*(idx?idx[j]:j),b=4*(idx?idx[j+1]:j+1),d=4*(idx?idx[j+2]:j+2);
    const x=pts[a],y=pts[a+1],u=pts[b],v=pts[b+1],g=pts[d],h=pts[d+1];
    const area=(v-h)*(x-g)+(g-u)*(y-h);if(area>=-1e-8)continue;
    const l=Math.max(0,Math.floor(Math.min(x,u,g))),r=Math.min(width-1,Math.ceil(Math.max(x,u,g)));
    const top=Math.max(0,Math.floor(Math.min(y,v,h))),bottom=Math.min(height-1,Math.ceil(Math.max(y,v,h)));
    for(let py=top;py<=bottom;py++)for(let px=l;px<=r;px++){
     const i=py*width+px,dx=px+.5-g,dy=py+.5-h;
     const A=((v-h)*dx+(g-u)*dy)/area,B=((h-y)*dx+(x-g)*dy)/area,D=1-A-B;
     if(A<-.00001||B<-.00001||D<-.00001)continue;
     const depth=A*pts[a+2]+B*pts[b+2]+D*pts[d+2];if(depth>=z[i])continue;
     z[i]=depth;
     const bright=255*(A*pts[a+3]+B*pts[b+3]+D*pts[d+3]);
     data[4*i]=c.r*bright;data[4*i+1]=c.g*bright;data[4*i+2]=c.b*bright;data[4*i+3]=255;
    }
   }
  });ctx.putImageData(pix,0,0);
 }
 return {resize,draw}
}
export function stage(host,forceSoft=false){
 const rig=makeRig(),camera=new T.OrthographicCamera(-3,3,3,-3,.1,50);
 let canvas=document.createElement('canvas'),gpu,soft,overlay=document.createElement('canvas'),azimuth=.39,elevation=.13,visible=false;
 if(!forceSoft){
  try{
   const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:true});
   if(gl){
    gpu=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true,preserveDrawingBuffer:true});
    gpu.setClearColor(0x000000,0);gpu.setPixelRatio(Math.min(devicePixelRatio,2));
   }
  }catch{gpu=null}
 }
 if(!gpu){canvas=document.createElement('canvas');soft=software(canvas)}
 overlay.className='overlay';
 canvas.id='unit';host.append(canvas,overlay);
 const ctx=overlay.getContext('2d'),center=new T.Vector3(0,2.31,0);
 let w=1,h=1,frame=0;
 function paint(){
  frame=0;camera.position.set(10*Math.sin(azimuth)*Math.cos(elevation),2.31+10*Math.sin(elevation),10*Math.cos(azimuth)*Math.cos(elevation));
  camera.lookAt(center);camera.updateMatrixWorld();rig.scene.updateMatrixWorld(true);
  if(gpu)gpu.render(rig.scene,camera);else soft.draw(rig.scene,camera);
  const vec=new T.Vector3();
  function screen(v){return [(v.x+1)*w/2,(1-v.y)*h/2]}
  const [sx,sy]=screen(vec.set(0,0,0).project(camera));
  host.style.setProperty('--floor',String(sy)+'px');
  host.style.setProperty('--radius',String(Math.round(2.6*w/(camera.right-camera.left)))+'px');
  ctx.clearRect(0,0,w,h);
  if(visible){
   const pts=new Map(rig.points.map(p=>[p,screen(p.getWorldPosition(vec).project(camera))]));
   ctx.lineCap='round';ctx.lineJoin='round';
   for(const [a,b] of rig.links){
    ctx.beginPath();ctx.moveTo(...pts.get(a));ctx.lineTo(...pts.get(b));ctx.lineWidth=5;ctx.strokeStyle='#0a2c43aa';ctx.stroke();ctx.lineWidth=2;ctx.strokeStyle='#83ffe2';ctx.stroke();
   }
   for(const [o,[x,y]]of pts){
    ctx.fillStyle='#fcf9d7';ctx.strokeStyle='#0a2c43';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,4.1,0,Math.PI*2);ctx.fill();ctx.stroke();
   }
  }
 }
 function render(){if(!frame)frame=requestAnimationFrame(paint)}
 function resize(){
  w=Math.max(1,host.clientWidth);h=Math.max(1,host.clientHeight);
  const hh=Math.max(5.84,3.86*h/w)/2,hw=hh*w/h;
  Object.assign(camera,{left:-hw,right:hw,top:hh,bottom:-hh});camera.updateProjectionMatrix();
  overlay.width=Math.round(2*w);overlay.height=Math.round(2*h);ctx.scale(2,2);
  if(gpu)gpu.setSize(w,h,false);else soft.resize(w,h);render()
 }
 const observer=new ResizeObserver(resize);observer.observe(host);
 let dragging=null;
 host.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  host.setPointerCapture(e.pointerId);dragging={id:e.pointerId,x:e.clientX,y:e.clientY,azimuth,elevation};
 });
 host.addEventListener('pointermove',e=>{
  if(!dragging||e.pointerId!==dragging.id)return;
  azimuth=dragging.azimuth-(e.clientX-dragging.x)*.009;
  elevation=T.MathUtils.clamp(dragging.elevation+(e.clientY-dragging.y)*.006,-.36,.48);render()
 });
 host.addEventListener('lostpointercapture',()=>{dragging=null});
 host.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
  e.preventDefault();
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')azimuth+=(e.key==='ArrowLeft'?1:-1)*.18;
  else elevation=T.MathUtils.clamp(elevation+(e.key==='ArrowUp'?1:-1)*.06,-.36,.48);render()
 });
 resize();
 return {rig,mode:gpu?'WebGL 2':'CPU 3D',pose:(v,o)=>{rig.set(v,o);render()},skeleton:on=>{visible=on;render()},view:(angle)=>{azimuth=angle;elevation=angle===0?0:.13;render()}};
}
