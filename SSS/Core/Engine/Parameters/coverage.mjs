// The asset-level extras stay in the source JSON. GLB and OBJ exporters
// receive the actual visible indices, never the internal bit masks.
import {BufferAttribute,MathUtils,Vector3} from 'three';
import {looseHem} from '../Clothes/shirt-hems.mjs';

const states=new WeakMap(),fits=new WeakMap();
const ramp=(x,a,b)=>MathUtils.smoothstep(x,a,b);

export function fittedTop(units){
 for(const slot of ['top','innerTop']){
  const m=units.get(slot)?.meshes.find(m=>m.visible);
  if(m)return fits.get(m)?.mode
 }
}

function load(base){
 const spec=base.source?.sourceJSON?.asset?.extras?.charaAutoCoverage;
 const geometry=base.meshes[0]?.geometry,index=geometry?.index;
 if(spec?.version!==1||base.meshes.length!==1||!index||index.count!==spec.triangles*3||
    !Array.isArray(spec.rules)||spec.rules.length>64)return null;
 const rules=[];
 for(const rule of spec.rules){
  if(typeof rule?.mask!=='string'||rule.mask.length!==4*Math.ceil(spec.triangles/24))continue;
  let bits;
  try{bits=atob(rule.mask)}catch{continue}
  if(bits.length!==Math.ceil(spec.triangles/8))continue;
  rules.push({...rule,bits})
 }
 return {geometry,index,rules,signature:'',removed:0}
}

// Box-shaped blend weights across the two seam panels. The front and back
// runs are cut on the same grid, so coincident UV seam vertices stay welded.
const across=(x,a,b)=>MathUtils.clamp((x-a)/(b-a),0,1);
function easeSeam(p,i,pose,pressure){
 const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
 if(x<=0||x>=.07||y>.97)return;
 if(pose==='Default_Loop_001'){
  const w=pressure*across(x,.003,.016)*(1-across(x,.05,.069))*(1-across(y,.941,.97))*across(z,-.039,-.014);
  p.setXYZ(i,x-.0072*w,y,z+.0032*w)
 }else if(pose==='f_pose_00_03'){
  const w=pressure*across(x,.001,.012)*(1-across(x,.039,.06))*(1-across(y,.929,.964))*across(z,-.043,-.012);
  p.setXYZ(i,x-.003*w,y-.0015*w,z)
 }
}

// In rest coordinates (metres) before skinning. Move the garment, not the
// skin, at open edges and closures. Never accumulate scale on reapply.
function fitMesh(mesh,mode,pose='',pressure=0){
 const previous=fits.get(mesh);
 if((previous?.mode??'')===mode&&(!mode||previous.pose===pose&&previous.pressure===pressure))return;
 const g=mesh.geometry;
 const {position,normal}=previous??g.attributes;
 g.dispose();
 if(!mode){
  g.setAttribute('position',position);
  if(normal)g.setAttribute('normal',normal);
  fits.delete(mesh)
 }else{
  const p=position.clone(),n=normal?.clone(),v=new Vector3();
  const [sx,sy,sz,drop]=mode==='layer'?[1.10,1.20,1.03,.003]:[1.06,1.12,1.01,.002];
  for(let i=0;i<p.count;i++){
   const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
   const ax=Math.abs(x),center=Math.sign(x)*.081;
   if(mode==='layer'||mode==='bare'){
    p.setXYZ(i,center+(x-center)*sx,y-drop+Math.max(0,y-.02)*(sy-1),z*sz);
    if(n){
     v.set(normal.getX(i)/sx,normal.getY(i)/(y>.02?sy:1),normal.getZ(i)/sz).normalize();
     n.setXYZ(i,v.x,v.y,v.z)
    }
   }else if(mode==='vest'||mode==='security'||mode==='blouse'){
    // Ease the sleeve around the wrist and the collar along the nape.
    // Only the inset tail reaches this step, never the loose out1 mesh.
    const cuff=mode==='blouse'?.12*ramp(ax,.445,.507):0;
    const tuck=ramp(z,.032,.066)*(1-ramp(y,1.098,1.138))*(1-ramp(ax,.045,.09));
    const collar=(1-ramp(ax,.018,.05))*ramp(y,1.301,1.348)*(1-ramp(z,-.039,-.008));
    p.setXYZ(i,x,y+cuff*(y-1.34),z+cuff*(z+.047)-.004*tuck-.002*collar-(mode==='security'?.007*ramp(y,1.285,1.334)*(1-ramp(ax,.079,.107)):0))
   }else if(mode==='rolled'){
    const cuff=1-ramp(y,.85,.92),waist=ramp(y,1.01,1.08);
    p.setXYZ(i,x+(x-center)*.094*cuff+x*.04*waist,y+.007*waist+.004*ramp(y,1.06,1.085),z*(1+.08*waist+.04*cuff))
   }else if(mode==='hoodie'||mode==='sport'){
    const w=ramp(y,.965,1.005)*(1-ramp(y,1.09,1.124))*(1-ramp(ax,.035,.12))*ramp(z,.025,.06);
    p.setZ(i,z+(mode==='hoodie'?.016:.009)*w)
   }else if(mode==='sneakers'||mode==='trainer'){
    const w=ramp(y,.02,.064)*(mode==='trainer'?.66:1);
    p.setXYZ(i,x+(x-center)*.10*w,y+.015*w,z+(z+.035)*.06*w)
   }else if(mode==='loafer'){
    const w=1-ramp(y,.08,.119);
    p.setXYZ(i,x+(x-center)*.04*w,y+.002*w,z+(z+.018)*.032*w)
   }else if(mode==='sportSocks'||mode==='midSocks'||mode==='tuckedSock'){
    // Compress the sock inside the shoe collar, leaving its visible cuff
    // and the toes in their original positions.
    const w=ramp(y,.03,.07)*(1-ramp(y,.095,.14));
    const tight=mode==='tuckedSock'?.05:mode==='midSocks'?.16:.08;
    p.setXYZ(i,x-(x-center)*tight*w,y-.003*w,z-(z+.03)*tight*w)
   }else if(mode==='tshirt'){
    // Clear the thick rolled front waistband of the short denim bottoms.
    const w=ramp(y,.98,1.02)*(1-ramp(y,1.07,1.135));
    p.setXYZ(i,x*(1+.04*w),y,z*(1+(.03+.205*ramp(z,-.02,.04))*w))
   }else if(mode==='denim'){
    const w=ramp(y,1.025,1.067);
    p.setXYZ(i,x*(1+.018*w),y,z*(1+.018*w))
   }else if(mode==='suit'){
    const w=.06*ramp(ax,.315,.39);
    p.setXYZ(i,x,y+(y-1.345)*w,z+(z+.047)*w)
   }else if(mode==='skirt'){
    const w=pressure*(1-ramp(y,.82,.94));
    const back=w*(1-ramp(ax,.06,.12))*(1-ramp(z,-.058,-.025));
    p.setXYZ(i,x*(1+.02*w),y+.014*back,z*(1+.04*w)-.025*back)
   }else if(mode==='swimTop'){
    p.setZ(i,z-.004*ramp(y,1.35,1.39)*(1-ramp(z,-.065,-.04)))
   }else if(mode==='swimBottom'||mode==='swimBottomSeam'){
    const seam=mode==='swimBottomSeam'&&pose==='Default_Loop_001'?(1-ramp(y,.92,.968))*(1-ramp(ax,.044,.063)):0;
    // Ease the seam into the fold of the raised leg. Only affect a
    // narrow strip and leave the garment's side edges and waistband intact.
    const panel=pressure*(1-ramp(y,.945,.995))*(1-ramp(ax,.052,.085))*ramp(z,-.05,-.015);
    const bend=pose==='f_pose_00_05',inset=bend?.004:pose==='Default_Loop_001'?.002:0;
    p.setXYZ(i,x*(1+.02*ramp(ax,.08,.118))-Math.sign(x)*inset*panel*ramp(ax,.006,.02),
     y-.003*seam*pressure-(bend?.002*panel:0),z+(bend?.008:.006)*panel*ramp(z,-.025,.018))
    if(pressure)easeSeam(p,i,pose,pressure)
   }else if(mode==='flipflops'){
    const w=ramp(y,.021,.043);
    const strap=(1-ramp(Math.abs(z-.078),.005,.022))*(1-ramp(Math.abs(ax-.068),.004,.022));
    p.setXYZ(i,x,y+.003*w,z+.0016*strap)
   }
  }
  if(pressure>0&&(mode==='suit'||mode==='tshirt'))settleWaist(p,mode,pose,pressure,g);
  g.setAttribute('position',p);
  if(n)g.setAttribute('normal',n);
  fits.set(mesh,{mode,position,normal,pose,pressure})
 }
 g.computeBoundingBox();g.computeBoundingSphere()
}

// The suit stores both the jacket and its tucked shirt in one primitive.
// Identify the shirt's three connected panels by their hem and collar height
// once. Compressing both layers would push the tucked shirt into the skin.
const shirtPanels=new WeakMap();
function underlayer(geometry){
 if(shirtPanels.has(geometry))return shirtPanels.get(geometry);
 const p=geometry.attributes.position,idx=geometry.index.array;
 const roots=Uint32Array.from({length:p.count},(_,i)=>i);
 function root(i){
  while(i!==roots[i])i=roots[i]=roots[roots[i]];
  return i
 }
 for(let i=0;i<idx.length;i+=3){
  const a=root(idx[i]);
  roots[root(idx[i+1])]=a;
  roots[root(idx[i+2])]=a
 }
 const bounds=new Map();
 for(let i=0;i<p.count;i++){
  const id=root(i),y=p.getY(i);
  if(!bounds.has(id))bounds.set(id,{min:y,max:y});
  const b=bounds.get(id);
  b.min=Math.min(b.min,y);b.max=Math.max(b.max,y)
 }
 const panels=Uint8Array.from(roots,(_,i)=>{
  const {min,max}=bounds.get(root(i));
  return min>1.04&&min<1.06&&max>1.38
 });
 shirtPanels.set(geometry,panels);
 return panels
}

// These three authored loops rest the arms on different sides of the waist.
// Model fabric compression only in the contact patch, blending it out
// towards the waistband. The bind mesh and body geometry stay intact.
function settleWaist(p,mode,pose,pressure,g){
 const inner=mode==='suit'&&underlayer(g);
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i),ax=Math.abs(x);
  if(mode==='tshirt'&&pose==='Default_Loop_001'&&y>1.22){
   // The tucked-back arm compresses the left back panel below the sleeve.
   const w=ramp(y,1.22,1.28)*(1-ramp(y,1.34,1.405))*ramp(x,.035,.070)*
    (1-ramp(x,.117,.15))*(1-ramp(z,-.065,-.025));
   p.setZ(i,z+.010*pressure*w)
  }
  // Keep the lower front of the outer jacket clear of the skirt
  // as the left hand presses on the opposite side of the garment.
  if(mode==='suit'&&pose==='Default_Loop_001'&&y<1.05){
   const w=pressure*ramp(-x,.052,.09)*(1-ramp(y,1.01,1.05))*ramp(z,.003,.036);
   p.setXYZ(i,x-.002*w,y+.003*w,z+.001*w);continue
  }
  if(y<.99||y>1.23||ax<.04||ax>.20||inner[i])continue;
  if(pose==='Default_Loop_000'){
   const w=pressure*ramp(y,1.094,1.116)*(1-ramp(y,1.16,1.22))*ramp(ax,.043,.09)*
    (1-ramp(ax,.14,.17))*ramp(z,-.035,.02);
   p.setXYZ(i,x-Math.sign(x)*.009*w,y,z-.0045*w)
  }else if(pose==='Default_Loop_001'){
   const w=pressure*(mode==='suit'?.55:1)*ramp(y,1,1.025)*(1-ramp(y,1.085,1.14))*ramp(x,.045,.098)*
    (1-ramp(x,.17,.2))*(1-ramp(z,-.055,.005));
   p.setXYZ(i,x-.006*w,y,z+(mode==='suit'?.009:.006)*w)
  }else if(pose==='Default_Loop_002'){
   const w=pressure*ramp(y,1.012,1.046)*(1-ramp(y,1.10,1.15))*ramp(-x,.045,.095)*(1-ramp(-x,.17,.2));
   const suit=mode==='suit';
   p.setXYZ(i,x+(suit?.006:.0015)*w,y,z-(suit?.003:0)*Math.sign(z)*w*ramp(Math.abs(z),.01,.06))
  }
 }
}

// The editor may isolate the whole body for exactly one synchronous draw.
// No part, history, card or export ever sees this temporary visibility.
export function withBodyGeometry(units,draw){
 const hidden=[],base=units.get('base'),state=states.get(base);
 const old=state?.geometry.index;
 try{
  for(const [slot,u] of units)if(!['base','head','eyes','front','back','side','otherHair'].includes(slot)&&u.node.visible){
   u.node.visible=false;hidden.push(u.node)
  }
  if(state)state.geometry.setIndex(state.index);
  return draw()
 }finally{
  if(state)state.geometry.setIndex(old);
  for(const obj of hidden)obj.visible=true
 }
}
export function applyCoverage(units,doc){
 const base=units.get('base');
 if(base&&!states.has(base))states.set(base,load(base));
 const state=states.get(base);
 const active=state?.rules.filter(({slot,asset})=>{
  const p=doc.parts.find(p=>p.slot===slot),u=units.get(slot);
  return p?.visible&&p.mode==='skin'&&p.asset===asset&&u?.id===asset&&u.meshes[0]?.visible
 })??[];
 const layer=active.some(r=>r.slot==='socks'||r.slot==='legwear');
 const waistband=active.some(r=>r.slot==='bottom');
 for(const [slot,u] of units){
  let mode=active.find(r=>r.slot===slot)?.fit??'';
  if(mode==='sandal03')mode=layer?'layer':'bare';
  if(['sneakers','trainer'].includes(mode)&&!layer)mode='';
  if(mode==='sportSocks'&&active.some(r=>r.fit==='loafer'))mode='tuckedSock';
  if(mode==='loafer'&&!active.some(r=>r.fit==='sportSocks'))mode='';
  if((mode==='sportSocks'||mode==='midSocks'||mode==='tuckedSock')&&!active.some(r=>['sneakers','trainer','loafer'].includes(r.fit)))mode='';
  const clip=doc.motion?.clearance===false?'':doc.clip;
  // Extra ease at the seat when a pose bends a thigh across the body.
  if(mode==='swimBottom'&&['Default_Loop_000','Default_Loop_001','f_pose_00_03','f_pose_00_05'].includes(clip))mode='swimBottomSeam';
  if(mode==='skirt'&&clip!=='f_pose_00_03')mode='';
  if(mode==='tshirt'&&!active.some(r=>r.fit==='denim'))mode='';
  const contact=mode==='suit'||mode==='tshirt'&&clip!=='Default_Loop_000';
  const pose=(mode==='skirt'||mode==='swimBottomSeam'||contact&&/^Default_Loop_00[012]$/.test(clip))?clip:'';
  const pressure=pose?ramp(doc.motion?.strength??1,.72,1):0;
  const loose=!waistband&&(mode==='blouse'||mode==='security');
  for(const m of u.meshes){
   if(slot==='top'&&looseHem(m,u.id,loose))fits.delete(m);
   else fitMesh(m,mode,pose,pressure)
  }
 }
 if(!state)return 0;
 const signature=active.map(r=>r.asset).join('/');
 if(state.signature===signature)return state.removed;
 const {geometry,index}=state;
 let next=index;
 if(active.length){
  const src=index.array,visible=new src.constructor(src.length);
  let length=0;
  for(let i=0,t=0;i<index.count;i+=3,t++){
   if(active.some(r=>r.bits.charCodeAt(t>>3)&(1<<(t&7))))continue;
   visible[length++]=src[i];visible[length++]=src[i+1];visible[length++]=src[i+2]
  }
  if(length>0&&length<index.count)next=new BufferAttribute(visible.slice(0,length),1)
 }
 // Drop any VAO and previous GPU index buffer before changing the attribute.
 geometry.dispose();geometry.setIndex(next);
 state.signature=signature;state.removed=(index.count-next.count)/3;
 return state.removed
}
