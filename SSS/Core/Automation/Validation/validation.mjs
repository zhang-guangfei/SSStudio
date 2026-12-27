import {Vector3,SRGBColorSpace,NoColorSpace,REVISION} from 'three';
import {params} from '../../IO/Cards/cards.mjs';
import {demand,texKeys} from '../../Shared/document.mjs';
import {drivenKeys,foundationStatus} from '../../Engine/Assembly/foundation.mjs';
import {decodeTexture} from './inspection.mjs';

const bodyKeys=params.filter(p=>p.area==='body').sort((a,b)=>a.id-b.id);
const faceKeys=params.filter(p=>p.area==='face');
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const visible=mesh=>{
 for(let o=mesh;o;o=o.parent)if(!o.visible)return false;
 return true
};

// Sample the selected unit only. Moving garments or hair cannot pass a
// facial or body control on behalf of its intended mesh.
async function measureChannels(assembly,doc,progress,slot,keys,label){
 const all=assembly.units.get(slot)?.meshes.filter(visible)??[];
 const meshes=all.filter(m=>!m.isInstancedMesh);
 const vertices=meshes.reduce((n,m)=>n+m.geometry.attributes.position.count,0);
 const stride=Math.max(1,Math.ceil(vertices/50000));
 const samples=meshes.reduce((n,m)=>n+Math.ceil(m.geometry.attributes.position.count/stride),0);
 const bound=drivenKeys(doc,assembly);
 const channels=keys.map(({key,name})=>({key,name,linked:bound.has(key)}));
 const result={vertices,samples,excludedInstances:all.length-meshes.length,channels,
  linked:channels.filter(c=>c.linked).length,responding:0,resetError:null,threshold:1e-7,
  units:'world',baseline:'current',levels:[0,.25,.5,.75,1]};
 if(!samples||!result.linked)return result;
 const base=new Float64Array(3*samples),v=new Vector3();
 function read(initial=false){
  let j=0,max=0,moved=0;
  for(const mesh of meshes){
   const count=mesh.geometry.attributes.position.count;
   for(let i=0;i<count;i+=stride){
    mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
    if(initial)v.toArray(base,j);
    const d=(v.x-base[j])**2+(v.y-base[j+1])**2+(v.z-base[j+2])**2;
    max=Math.max(max,d);if(d>result.threshold**2)moved++;
    j+=3
   }
  }
  demand(Number.isFinite(max),'网格含无效顶点，已中止形变验证。');
  return {max:Math.sqrt(max),moved}
 }
 assembly.group.updateMatrixWorld(true);
 read(true);
 const original=assembly.doc;
 let tick=performance.now(),done=0;
 for(const row of channels){
  if(!row.linked)continue;
  const levels=new Set(result.levels);
  for(const rule of doc.bindings)if(rule.key===row.key&&rule.curve){
   for(const [x] of rule.curve)levels.add(x)
  }
  // Very large sets of custom breakpoints are sampled rather than freezing the UI.
  row.extraLevelsOmitted=levels.size>65;
  row.probes=[];
  const trial={...doc,values:{...doc.values}};
  try{
   for(const value of row.extraLevelsOmitted?result.levels:[...levels].sort((a,b)=>a-b)){
    trial.values[row.key]=value;
    assembly.apply(trial);
    row.probes.push({value,...read()})
   }
  }finally{
   // Always restore before yielding to the render loop, including on invalid data.
   assembly.apply(original)
  }
  row.max=Math.max(...row.probes.map(p=>p.max));
  if(row.key==='body-4'&&assembly.plan.materialSize)row.material='bf._Nip_size';
  if(row.max>result.threshold)result.responding++;
  result.resetError=Math.max(result.resetError??0,read().max);
  done++;
  if(progress&&performance.now()-tick>45){
   progress('检查'+label+'参数 '+done+' / '+result.linked);
   await nextFrame();tick=performance.now()
  }
 }
 return result
}

// Node audits use the same breakpoints and meshes as the live inspector.
export async function measureShape(assembly,doc,progress){
 const body=await measureChannels(assembly,doc,progress,'base',bodyKeys,'身体');
 const face=await measureChannels(assembly,doc,progress,'head',faceKeys,'脸部');
 return {body,face}
}

function inspectMaterials(assembly,doc){
 const items=[];
 for(const part of doc.parts){
  const unit=assembly.units.get(part.slot);
  if(!unit)continue;
  const used=new Map();
  for(const mesh of unit.meshes.filter(visible))for(const m of [mesh.material].flat()){
   if(!m?.visible)continue;
   if(!used.has(m))used.set(m,[]);
   used.get(m).push(mesh)
  }
  for(const slot of unit.settings){
   const mat=slot.active,meshes=used.get(mat);
   if(!meshes)continue;
   const edit=part.materials[slot.id]??{},maps=[];
   for(const channel of texKeys){
    const tex=mat[channel];if(!tex)continue;
    const expected=channel==='map'||channel==='emissiveMap'?SRGBColorSpace:NoColorSpace;
    const uv=tex.channel?'uv'+tex.channel:'uv';
    maps.push({channel,uv,validUV:meshes.every(m=>!!m.geometry.attributes[uv]),colorSpace:tex.colorSpace,
     expected,validColor:tex.colorSpace===expected})
   }
   items.push({slot:part.slot,index:slot.id,name:slot.name,role:edit.role??'standard',maps,
    composite:!!edit.layerMask&&!!mat.map?.isRenderTargetTexture,
    mtoon:!!mat.isMToonMaterial,svsBase:!!mat.isSVSBaseMaterial,
    alphaTest:mat.alphaTest,transparent:mat.transparent})
  }
 }
 return {items,roles:['skin','eyes','hair'].map(role=>{
  const group=items.filter(m=>m.role===role);
  return {role,count:group.length,mapped:group.filter(m=>m.maps.some(t=>t.channel==='map')).length,
   composite:group.filter(m=>m.composite).length,svsBase:group.filter(m=>m.svsBase).length}
 }),issues:items.flatMap(m=>m.maps.filter(t=>!t.validUV||!t.validColor).map(t=>({material:m.name,...t})))}
}

function canvas2d(w,h){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 demand(ctx,'无法读取视口像素。');return ctx
}
// Read immediately after rendering. The drawing buffer is not preserved across frames.
function frame(stage){
 const {renderer,assembly,camera,grid,scene}=stage;
 const {width,height}=renderer.domElement;
 const gl=renderer.getContext();
 demand(!gl.isContextLost(),'WebGL 上下文已丢失。');
 const render={width,height,three:REVISION,webgl:gl.getParameter(gl.VERSION),background:stage.background,
  wireframe:assembly.wireframe,calls:0,triangles:0,pixels:0};
 if(!assembly.visible)return {render,canvas:null};
 const ctx=canvas2d(width,height),show=grid.visible;
 try{
  grid.visible=false;
  if(assembly.doc.light.style==='svs'){stage.draw();render.svs=stage.svs.info}
  else renderer.render(scene,camera);
  const {calls,triangles}=renderer.info.render;
  Object.assign(render,{calls,triangles,camera:{world:camera.matrixWorld.toArray(),projection:camera.projectionMatrix.toArray()}});
  ctx.drawImage(renderer.domElement,0,0);
  const data=ctx.getImageData(0,0,width,height).data;
  for(let i=3;i<data.length;i+=4)if(data[i])render.pixels++;
  ctx.globalCompositeOperation='destination-over';ctx.fillStyle=stage.background;ctx.fillRect(0,0,width,height);
  ctx.globalCompositeOperation='source-over';
  return {render,canvas:ctx.canvas}
 }finally{grid.visible=show;stage.invalidate()}
}

export async function validateScene(stage,doc,isDefault,progress=()=>{}){
 const a=stage.assembly;
 demand(!a.mixer,'请先暂停动作，再验证静止画面。');
 const {body,face}=await measureShape(a,doc,progress);
 const materials=inspectMaterials(a,doc);
 const {render,canvas}=frame(stage);
 const report={format:'charaAuto.SceneValidation',version:1,time:new Date().toISOString(),target:doc.target,
  isDefault,parts:doc.parts.map(p=>({slot:p.slot,id:p.asset,visible:p.visible})),foundation:foundationStatus(doc,a),
  body,face,materials,render,light:{...doc.light},warnings:[...a.warnings],comparison:null,
  scope:'只测量当前装配与视口。未验证人物身份、与原作的参数一致性或参考图来源。'};
 return {report,canvas}
}

export async function compareFrame(check,file){
 const {canvas,report}=check;
 demand(canvas&&report.render.pixels,'当前画面没有可供比对的模型。');
 const ref=await decodeTexture(file);
 const {width:w,height:h}=canvas;
 demand(ref.naturalWidth===w&&ref.naturalHeight===h,'参考图须与实测帧同尺寸（'+w+' × '+h+' 像素）。');
 const ctx=canvas2d(w,h);
 ctx.fillStyle=report.render.background;ctx.fillRect(0,0,w,h);ctx.drawImage(ref,0,0);
 const data=ctx.getImageData(0,0,w,h);
 const actual=canvas.getContext('2d').getImageData(0,0,w,h).data;
 let sum=0,squares=0,peak=0,changed=0;
 for(let i=0;i<actual.length;i+=4){
  let max=0;
  for(let j=i;j<i+3;j++){
   const d=Math.abs(actual[j]-data.data[j]);
   sum+=d;squares+=d*d;max=Math.max(max,d);data.data[j]=d
  }
  if(max)changed++;
  peak=Math.max(peak,max)
 }
 ctx.putImageData(data,0,0);
 report.comparison={file:file.name,channels:'sRGB8',width:w,height:h,mae:sum/(3*w*h),
  rmse:Math.sqrt(squares/(3*w*h)),peak,changed};
 return ctx.canvas
}
