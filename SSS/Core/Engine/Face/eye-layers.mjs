const clamp=x=>Math.min(1,Math.max(0,x));
const mix=(x,y,t)=>x+(y-x)*t;
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const srgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
// Treat the card's UI colours as sRGB swatches. RGB *masks* and alpha are
// scalar weights. Never run the PNG colour transfer function on those.
const color=rgba=>[...rgba.slice(0,3).map(linear),rgba[3]??1];
function sampler(bytes){
 const {width:w,height:h,data:d}=bytes;
 const out=[0,0,0,0];
 return (u,v)=>{
  if(u<0||v<0||u>1||v>1)return out.fill(0);
  const x=Math.max(0,u*w-.5),y=Math.max(0,v*h-.5),a=Math.floor(x),b=Math.floor(y);
  const i=4*(a+b*w),j=a+1<w?i+4:i,stride=b+1<h?w*4:0;
  for(let k=0;k<4;k++){
   const p=i+k,q=j+k;
   out[k]=mix(mix(d[p],d[q],x-a),mix(d[p+stride],d[q+stride],x-a),y-b)/255;
  }
  return out
 }
}
function bake(size,paint){
 const png={width:size,height:size,data:new Uint8ClampedArray(4*size*size)},rgb=[0,0,0];
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const index=(x+y*size)*4,alpha=paint((x+.5)/size,(y+.5)/size,rgb);
  for(let k=0;k<3;k++)png.data[index+k]=Math.round(255*srgb(clamp(rgb[k])));
  png.data[index+3]=Math.round(255*clamp(alpha))
 }
 return png
}
// Recenter coverage for samples.cjs cutout materials with alphaTest=.45.
const coverage=(value,cut)=>value<cut?.45*value/cut:.45+.55*(value-cut)/(1-cut);
const black=[0,0,0,1];
function strokes(rgb,base,second,third,r,g,b){
 for(let k=0;k<3;k++){
  const c=mix(base[k],second[k],r*second[3]);
  rgb[k]=mix(mix(c,third[k],g*third[3]),0,b)
 }
}
function highlight(sample,info){
 const a=(info.rotation-.5)*Math.PI*2,cos=Math.cos(a),sin=Math.sin(a);
 const sx=1/(.18+.73*info.width),sy=1/(.18+.73*info.height);
 const dx=(info.x-.5)*.38,dy=(info.y-.5)*.46;
 return {color:color(info.color),at(x,y){
  x=(x+dx)*sx;y=(y+dy)*sy;
  return sample(.5+cos*x-sin*y,.5+sin*x+cos*y)
 }}
}
function iris(m,f,side){
 const p=f.pupil[side],base=color(f.whiteBaseColor),shade=color(f.whiteSubColor);
 const e1=color(p.eye01Color),e2=color(p.eye02Color),e3=color(p.eye03Color);
 const p1=color(p.pupil01Color),p2=color(p.pupil02Color),p3=color(p.pupil03Color);
 const grade=p.gradMaskId?color(p.eyeGradColor):null;
 const lights=[m.hiA,m.hiB,m.hiC].map((sample,i)=>highlight(sample,p.highlightInfos[i]));
 // cf_O_hitomi_L/R both increase in U towards +X. Mirror the gaze offset
 // only. The same highlight should stay on the same side in both eyes.
 const cx=.5+(side?-1:1)*(.014+.04*(f.eyeX-.82762)),cy=.56+.08*(f.eyeY-.61734);
 const sx=1.4/(.55+.5*f.eyeWidth),sy=1.56/(.55+.49*f.eyeHeight);
 const px=1.15/(.54+f.pupilWidth),py=1.24/(.61+f.pupilHeight);
 return bake(768,(u,v,rgb)=>{
  const x=u-cx,y=v-cy,w=m.white(u,v),e=m.eye(.5+x*sx,.5+y*sy);
  const t=m.pupil(.5+x*px,.5+y*py);
  const grad=grade&&m.grade(.5+x*sx,.5+y*sy*(1.5-p.gradScale)+p.gradOffsetY-.5);
  for(let k=0;k<3;k++){
   const white=mix(base[k],w[k]*shade[k],w[3]*shade[3]);
   let c=mix(e1[k],e2[k],e[0]*e[3]*e2[3]);
   c=clamp(c+(2*e3[k]-1)*e[1]*e[3]*e3[3]);
   c=mix(c,p1[k],t[3]*p1[3]);
   c=mix(c,p2[k],t[3]*t[0]*p2[3]);
   c=mix(c,p3[k],t[3]*t[1]*p3[3]);
   c=mix(c,0,t[2]*t[3]+e[2]);
   if(grade)c=mix(c,grade[k],clamp(grad[0]*p.gradBlend));
   rgb[k]=mix(white,c,e[3])
  }
  const r=rgb[0],g=rgb[1],b=rgb[2];
  let total=0,line=0;
  for(const light of lights){
   const h=light.at(x,y),a=h[3]*light.color[3];
   total+=a;line+=h[2]*a;
   for(let k=0;k<3;k++)rgb[k]=mix(rgb[k],light.color[k],a)
  }
  total=clamp(total);
  rgb[0]=mix(r,rgb[0]*(1-line),total);
  rgb[1]=mix(g,rgb[1]*(1-line),total);
  rgb[2]=mix(b,rgb[2]*(1-line),total);
  return 1
 })
}
export function eyeMap(key,read,f){
 const m={};
 const required={brow:['brow'],lashes:['lash','lower'],lid:['lid']};
 for(const k of required[key]||['eye','pupil','white','hiA','hiB','hiC','grade'])m[k]=sampler(read(k));
 if(key==='brow'){
 const brow1=color(f.eyebrowColor),brow2=color(f.eyebrowColor2);
 const bx=f.eyebrowWidth<=.5?2-2*f.eyebrowWidth:1.2-.4*f.eyebrowWidth,by=1.3-.6*f.eyebrowHeight;
 return bake(1024,(u,v,c)=>{
  const t=m.brow(.2+(u-.2)*bx,.5+(v-.5)*by);
  // The 00 brow mask has no green channel coverage.
  strokes(c,brow1,brow2,black,t[0]*t[3],t[1]*t[3],t[2]*t[3]);
  return coverage(t[3],.5)
 });
 }
 if(key==='lashes'){
 const lashColors=[f.eyelineColor,f.eyelineColor2,f.eyelineColor3].map(color);
 return bake(1024,(u,v,c)=>{
  const up=m.lash(u,v),low=m.lower(u,v),a=low[3];
  strokes(c,lashColors[0],lashColors[1],lashColors[2],
   mix(up[0],low[0],a),mix(up[1],low[1],a),mix(up[2],low[2],a));
  return coverage(Math.max(up[3]*(.75+.25*f.eyelineUpWeight),a),.9)
 });
 }
 if(key==='lid'){
 const ink=color(f.eyelidColor),angle=(.5-f.eyelidRotation)*Math.PI*.1;
 const scale=1-.4*f.eyelidSize,cos=Math.cos(angle)*scale,sin=Math.sin(angle)*scale;
 return bake(1024,(u,v,c)=>{
  const x=u-.5+.08*(f.eyelidPos[0]-.5),y=v-.5+.12*(f.eyelidPos[1]-.5);
  const tx=.5+cos*x-sin*y,ty=.5+sin*x+cos*y;
  // Preserve the contour's centre. Most of this G mask is saturated, so
  // increasing the cutoff alone barely changes its width.
  const green=m.lid(tx,ty)[1],trim=2.5/1024;
  const line=green<.1?0:Math.min(green,m.lid(tx,ty-trim)[1],m.lid(tx,ty+trim)[1]);
  for(let k=0;k<3;k++)c[k]=mix(ink[k],[.54,.205,.16][k],.84);
  return coverage(line,.1)
 });
 }
 return iris(m,f,key==='left'?0:1)
}
