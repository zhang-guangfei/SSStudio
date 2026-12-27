import {Vector3} from 'three';

export const jointColors={parent:'#1464e6',current:'#8a2cbb',child:'#ec7709'};
const levels=['#037e91','#6472b5','#229763','#bf537a'];

// Keep labels in screen pixels. Geometry comes from the post-motion world
// matrices, so rotating the orbit or advancing a single frame also moves picks.
export function assemblyRig(stage,onPick){
 const host=stage.mount,model=stage.renderer.domElement;
 const labels=document.createElement('canvas');
 labels.className='ca-bone-labels';labels.setAttribute('aria-hidden','true');
 labels.hidden=true;host.after(labels);
 const ctx=labels.getContext('2d'),world=new Vector3(),marks=[];
 let start;
 model.addEventListener('pointerdown',e=>{
  start=(!labels.hidden&&e.button===0)?[e.clientX,e.clientY]:null
 });
 model.addEventListener('pointerup',e=>{
  if(labels.hidden||!start||Math.hypot(start[0]-e.clientX,start[1]-e.clientY)>4)return;
  const r=labels.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  let best,nearest=11;
  for(const p of marks){
   const d=Math.hypot(x-p.x,y-p.y);
   if(d<nearest){best=p;nearest=d}
  }
  if(best)onPick(best.row)
 });
 function draw(skin,current,whole){
  const width=host.clientWidth,height=host.clientHeight;
  if(!width||!height||!skin){labels.hidden=true;return}
  labels.hidden=false;
  const dpr=Math.min(devicePixelRatio||1,2);
  if(labels.width!==Math.round(width*dpr)||labels.height!==Math.round(height*dpr)){
   labels.width=Math.round(width*dpr);labels.height=Math.round(height*dpr);
   ctx.setTransform(dpr,0,0,dpr,0,0)
  }
  ctx.clearRect(0,0,width,height);marks.length=0;
  const joints=new Map();
  function insert(b){
   if(!b||joints.has(b))return;
   const v=world.setFromMatrixPosition(b.matrixWorld).project(stage.camera);
   if(v.z>1||v.z< -1)return;
   const row=skin.counts.get(b);
   const p={x:(1+v.x)*width/2,y:(1-v.y)*height/2,row};
   joints.set(b,p);if(row)marks.push(p)
  }
  if(whole)for(const unit of stage.assembly.units.values()){
   if(!unit.linked.length)for(const b of unit.rest.keys())insert(b);
   for(const bone of unit.cloth?.bones??[])insert(bone)
  }
  for(const {bone} of skin.rows)insert(bone);
  // A part can omit intermediate pivots. Link to the closest joint in the
  // displayed set and assign colours by tree depth, independent of skin order.
  const active=joints.get(current?.bone);
  for(const [bone,p] of joints){
   let ancestor=bone.parent;
   while(ancestor&&!joints.has(ancestor))ancestor=ancestor.parent;
   p.parent=joints.get(ancestor)
  }
  const depth=p=>p.depth??=(p.parent?depth(p.parent)+1:0);
  const children=[];
  for(const p of joints.values()){
   if(p===active)p.color=jointColors.current;
   else if(p===active?.parent)p.color=jointColors.parent;
   else if(active&&p.parent===active){p.color=jointColors.child;children.push(p)}
   else p.color=levels[depth(p)%levels.length]
  }
  ctx.lineCap='round';
  function edge(p,highlight=false){
   const q=p.parent;
   if(!q)return;
   ctx.beginPath();ctx.moveTo(q.x,q.y);ctx.lineTo(p.x,p.y);
   ctx.lineWidth=highlight?4.6:3.2;ctx.strokeStyle='rgba(255,255,255,.8)';ctx.stroke();
   ctx.lineWidth=highlight?2.8:p.row?1.8:1.35;ctx.strokeStyle=p.color;ctx.stroke()
  }
  function dot(p,r){
   ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.fill();
   ctx.strokeStyle='white';ctx.lineWidth=1;ctx.stroke()
  }
  for(const p of joints.values())edge(p);
  for(const p of joints.values())dot(p,p.row?3.5:2.5);
  const p=active;
  if(!p)return;
  edge(p,true);
  for(const child of children)edge(child,true);
  // Rotation pivots often coincide. Draw the larger rings first so the
  // parent, children and selection can still be distinguished end-on.
  const overlaps=q=>Math.hypot(q.x-p.x,q.y-p.y)<5;
  if(p.parent)dot(p.parent,overlaps(p.parent)?9:4.7);
  for(const child of children)dot(child,overlaps(child)?7:4.4);
  if(p.x<0||p.y<0||p.x>width||p.y>height)return;
  dot(p,5);ctx.font='600 12px Consolas,monospace';
  const w=Math.min(width-10,ctx.measureText(current.name).width+14);
  const x=Math.max(5,Math.min(width-w-5,p.x+32)),y=Math.max(16,Math.min(height-15,p.y-18));
  ctx.strokeStyle=jointColors.current;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(x,y);ctx.stroke();
  ctx.fillStyle='#622387';ctx.beginPath();ctx.roundRect(x,y-12,w,24,5);ctx.fill();
  ctx.fillStyle='white';ctx.fillText(current.name,x+7,y+4,Math.max(5,w-14))
 }
 return {draw,hide(){labels.hidden=true;marks.length=0}}
}
