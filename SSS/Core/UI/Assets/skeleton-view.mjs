// Orthographic view of the selected GLB in its own rest space. Keep the
// camera when a click selects another node and the workbench remounts us.
const views=new WeakMap();
const colors={current:'#235ee0',parent:'#d37112',child:'#008e83'};
const initial=()=>({yaw:-.16,pitch:.08,zoom:1,x:0,y:0});
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

export function showSkeleton(container,r,g,onSelect){
 const {name,slot}=r.raw;
 const rows=g.lists.bone.filter(b=>b.raw.slot===slot&&b.raw.position?.length===3);
 if(!rows.length)return ()=>{};
 if(!views.has(g))views.set(g,{});
 const view=views.get(g)[slot]??=initial();
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab;';
 canvas.tabIndex=0;
 canvas.setAttribute('aria-label',(slot==='head'?'头部':'身体')+'静置骨架 · '+name+'。方向键旋转，加减键缩放，Home 复位。');
 container.append(canvas);
 const points=rows.map(({raw:b,key})=>({
  ...b,key,role:b.name===name?'current':b.parent===name?'child':b.name===r.raw.parent?'parent':''
 }));
 const byName=new Map(points.map(p=>[p.name,p]));
 const selected=byName.get(name);
 const bounds=[0,1,2].map(i=>{
  const a=points.map(p=>p.position[i]),min=Math.min(...a),max=Math.max(...a);
  return {mid:(min+max)/2,size:max-min};
 });
 const edges=points.filter(p=>byName.has(p.parent)).map(p=>{
  const from=byName.get(p.parent);
  const length=Math.hypot(...p.position.map((v,i)=>v-from.position[i]));
  return {from,to:p,kind:p===selected?'parent':from===selected?'child':'',
   guide:length>bounds[1].size*.48};
 });
 const controller=new AbortController();
 const on=(event,fn,options={})=>canvas.addEventListener(event,fn,{...options,signal:controller.signal});
 let width=0,height=0,scale=1,drag=null,hover=null,frame=0,first=true;
 let sy,cy,sp,cp;
 function rotate(x,y,z){
  const u=x*cy+z*sy,w=z*cy-x*sy;
  return {x:u,y:-y*cp+w*sp,z:y*sp+w*cp};
 }
 function project(position){
  const p=rotate(...position.map((v,i)=>v-bounds[i].mid));
  return {x:width/2+view.x+p.x*scale,y:height/2+view.y+p.y*scale,z:p.z};
 }
 function line(a,b,color,size=1,dash=[]){
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
  ctx.strokeStyle=color;ctx.lineWidth=size;ctx.setLineDash(dash);ctx.stroke();
 }
 function circle(p,rad,fill,stroke,weight=1){
  ctx.beginPath();ctx.arc(p.x,p.y,rad,0,Math.PI*2);
  if(fill){ctx.fillStyle=fill;ctx.fill()}
  if(stroke){ctx.lineWidth=weight;ctx.strokeStyle=stroke;ctx.setLineDash([]);ctx.stroke()}
 }
 function axes(){
  if(width<195||height<165)return;
  const origin={x:35,y:33};
  ctx.font='600 10px Segoe UI, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  for(const [label,d,col] of [['X',[1,0,0],'#bf5d59'],['Y',[0,1,0],'#14887a'],['Z',[0,0,1],'#446ac2']]){
   const a=rotate(...d),len=Math.hypot(a.x,a.y);
   if(len<.3)continue;
   line(origin,{x:origin.x+a.x*18,y:origin.y+a.y*18},col,1.5);
   ctx.fillStyle=col;
   ctx.fillText(label,origin.x+a.x*(18+8/len),origin.y+a.y*(18+8/len));
  }
  circle(origin,2.5,'#526d90');
 }
 function segment({from:a,to:b,kind,guide}){
  const length=dist(a,b);
  if(length<2)return;
  const accent=colors[kind];
  if(guide||length<10){
   line(a,b,accent||'#8da4bd',accent?2:1.2,guide?[4,4]:[]);return;
  }
  // Taper from parent towards the joint. The tip and pivot lie on the
  // exact projected positions, including when an axis is foreshortened.
  const dx=b.x-a.x,dy=b.y-a.y;
  const k=Math.min(4,length*.085)/length;
  const x=a.x+dx*.26,y=a.y+dy*.26;
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(x-dy*k,y+dx*k);
  ctx.lineTo(b.x,b.y);ctx.lineTo(x+dy*k,y-dx*k);ctx.closePath();
  ctx.fillStyle=accent||'#b6c9df';ctx.fill();
  ctx.strokeStyle=accent||'#708bab';ctx.lineWidth=accent?1.6:1;ctx.setLineDash([]);ctx.stroke();
 }
 function caption(p){
  if(p.x<0||p.y<0||p.x>width||p.y>height||width<85)return;
  const same=points.filter(q=>dist(p,q)<2).length;
  const label=p.name+(same>1?'  ×'+same:'');
  ctx.font='600 12px Consolas, monospace';ctx.textAlign='left';ctx.textBaseline='middle';
  const size=Math.min(width-12,Math.ceil(ctx.measureText(label).width)+18);
  const x=clamp(p.x+(p.x>width/2?-size-17:17),6,width-size-6);
  const y=clamp(p.y+(p.y>height*.5?-40:16),5,Math.max(5,height-30));
  const color=colors[p.role]||'#354f73';
  line(p,{x:clamp(p.x,x+6,x+size-6),y:y+12},color,1.2);
  ctx.beginPath();ctx.roundRect(x,y,size,24,5);ctx.fillStyle=color;ctx.fill();
  ctx.fillStyle='white';ctx.fillText(label,x+9,y+12.5,size-18);
 }
 function draw(){
  frame=0;
  const rect=canvas.getBoundingClientRect();
  width=rect.width;height=rect.height;
  if(width<1||height<1)return;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  if(canvas.width!==Math.round(width*dpr))canvas.width=Math.round(width*dpr);
  if(canvas.height!==Math.round(height*dpr))canvas.height=Math.round(height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,width,height);ctx.lineJoin='round';ctx.lineCap='round';
  sy=Math.sin(view.yaw);cy=Math.cos(view.yaw);sp=Math.sin(view.pitch);cp=Math.cos(view.pitch);
  const [x,y,z]=bounds.map(t=>t.size);
  const fit=Math.min(Math.max(20,width-50)/Math.hypot(x,z),Math.max(20,height-50)/Math.hypot(y,z));
  scale=fit*view.zoom;
  for(const p of points)Object.assign(p,project(p.position));
  if(first&&selected&&(selected.x<10||selected.x>width-10||selected.y<10||selected.y>height-10)){
   view.x+=width/2-selected.x;view.y+=height/2-selected.y;
   for(const p of points)Object.assign(p,project(p.position));
  }
  first=false;
  const center=project(bounds.map(b=>b.mid));
  line({x:12,y:center.y},{x:width-12,y:center.y},'#d5e2f0',1,[2,6]);
  line({x:center.x,y:10},{x:center.x,y:height-10},'#d5e2f0',1,[2,6]);
  edges.sort((a,b)=>Number(!!a.kind)-Number(!!b.kind)||a.from.z+a.to.z-b.from.z-b.to.z);
  for(const edge of edges)segment(edge);
  for(const p of [...points].sort((a,b)=>a.z-b.z)){
   if(!p.role)circle(p,p.joint?2.7:2,p.joint?'#47688e':'#f6fbff',p.joint?'#fff':'#6787ab',1);
  }
  const relatives=points.filter(p=>p.role&&p!==selected);
  for(const p of relatives){
   if(!selected||dist(p,selected)>7)circle(p,5,colors[p.role],'white',1.6);
  }
  if(selected){
   // Stacked pivots cannot be displaced without distorting the rig.
   // Use concentric rings and cycle through all of them on repeated clicks.
   let size=10;
   for(const role of ['child','parent']){
    if(relatives.some(p=>p.role===role&&dist(p,selected)<=7)){
     circle(selected,size,null,colors[role],2);size+=3;
    }
   }
   circle(selected,7,colors.current,'#fff',2.2);
  }
  if(hover&&hover!==selected)circle(hover,7,null,'#354f73',1.5);
  axes();
  if(hover||selected)caption(hover||selected);
 }
 function refresh(){if(!frame)frame=requestAnimationFrame(draw)}
 function hit(e){
  const box=canvas.getBoundingClientRect(),m={x:e.clientX-box.left,y:e.clientY-box.top};
  const near=points.filter(p=>dist(p,m)<(e.pointerType==='touch'?14:9)).sort((a,b)=>dist(m,a)-dist(m,b)||b.z-a.z);
  if(!near.length)return null;
  const cluster=near.filter(p=>dist(p,near[0])<2),i=cluster.indexOf(selected);
  return cluster[(i+1)%cluster.length];
 }
 function zoom(factor,x=width/2,y=height/2){
  const previous=view.zoom;
  view.zoom=clamp(view.zoom*factor,.45,12);
  view.x+=(x-width/2-view.x)*(1-view.zoom/previous);
  view.y+=(y-height/2-view.y)*(1-view.zoom/previous);
  hover=null;refresh();
 }
 const reset=()=>{Object.assign(view,initial());hover=null;refresh()};
 on('pointerdown',e=>{
  if(drag)return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...view},moved:false,pan:e.button!==0||e.shiftKey};
  canvas.setPointerCapture(e.pointerId);canvas.style.cursor=drag.pan?'move':'grabbing';
  hover=null;refresh();
 });
 on('pointermove',e=>{
  if(!drag){
   const p=hit(e);
   if(p!==hover){hover=p;canvas.style.cursor=p?'pointer':'grab';refresh()}
   return;
  }
  if(drag.id!==e.pointerId)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<4)return;
  drag.moved=true;
  if(drag.pan){view.x=drag.start.x+dx;view.y=drag.start.y+dy}
  else{view.yaw=drag.start.yaw+dx*.012;view.pitch=clamp(drag.start.pitch+dy*.012,-1.55,1.55)}
  refresh();
 });
 function release(){drag=null;canvas.style.cursor='grab'}
 on('pointerup',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const p=!drag.moved&&!drag.pan&&hit(e);
  release();
  if(p&&p.key!==r.key)onSelect(p.key);
 });
 on('lostpointercapture',release);
 on('pointerleave',()=>{hover=null;refresh()});
 on('contextmenu',e=>e.preventDefault());
 on('dblclick',reset);
 on('wheel',e=>{
  e.preventDefault();
  const box=canvas.getBoundingClientRect();
  zoom(Math.exp(-clamp(e.deltaY,-200,200)*.0016),e.clientX-box.left,e.clientY-box.top);
 },{passive:false});
 on('keydown',e=>{
  switch(e.key){
   case 'ArrowLeft':view.yaw-=.12;break;
   case 'ArrowRight':view.yaw+=.12;break;
   case 'ArrowDown':view.pitch=Math.min(1.55,view.pitch+.12);break;
   case 'ArrowUp':view.pitch=Math.max(-1.55,view.pitch-.12);break;
   case '+':case '=':zoom(1.2);break;
   case '-':zoom(1/1.2);break;
   case 'Home':reset();break;
   default:return;
  }
  e.preventDefault();refresh();
 });
 const observer=new ResizeObserver(refresh);
 observer.observe(container);draw();
 return ()=>{
  observer.disconnect();controller.abort();cancelAnimationFrame(frame);canvas.remove();
 };
}
