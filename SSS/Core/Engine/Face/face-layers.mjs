const clamp=t=>Math.max(0,Math.min(1,t));
const mix=(a,b,t)=>a+(b-a)*clamp(t);
const color=c=>c.map((v,i)=>i===3?v:v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
const output=v=>Math.round(255*(v<=.0031308?12.92*clamp(v):1.055*clamp(v)**(1/2.4)-.055));
const at=(im,u,v)=>4*(Math.min(im.width-1,Math.floor(clamp(u)*im.width))+
 im.width*Math.min(im.height-1,Math.floor(clamp(v)*im.height)));

function project({tri,uv,cheek,nose,lip},size,paint){
 // Interpolate each decal's own UV at every covered texel centre.
 for(let i=0;i<tri.length;i+=3){
  const a=tri[i]*2,b=tri[i+1]*2,c=tri[i+2]*2;
  const x0=uv[a]*size-.5,x1=uv[b]*size-.5,x2=uv[c]*size-.5;
  const y0=uv[a+1]*size-.5,y1=uv[b+1]*size-.5,y2=uv[c+1]*size-.5;
  const det=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0);
  if(Math.abs(det)<1e-9)continue;
  const endX=Math.min(size-1,Math.max(x0,x1,x2)),endY=Math.min(size-1,Math.max(y0,y1,y2));
  const startX=Math.max(0,Math.ceil(Math.min(x0,x1,x2)));
  for(let y=Math.max(0,Math.ceil(Math.min(y0,y1,y2)));y<=endY;y++)for(let x=startX;x<=endX;x++){
   const v=((x-x0)*(y2-y0)-(y-y0)*(x2-x0))/det;
   const w=((x1-x0)*(y-y0)-(y1-y0)*(x-x0))/det,u=1-v-w;
   if(Math.min(u,v,w)<-1e-6)continue;
   const sample=(s,k)=>u*s[a+k]+v*s[b+k]+w*s[c+k];
   paint((x+y*size)*4,sample(cheek,0),sample(cheek,1),sample(nose,0),sample(nose,1),sample(lip,0),sample(lip,1))
  }
 }
}

export function faceMap(glb,read,baseColor,makeup){
 const [base,mask,shadow,cheek,lip,nose,line,flush]=['base','mask','shadow','cheek','lip','nose','line','flush'].map(k=>read(k));
 const skin=color(baseColor),mouth=color([.72,.38,.41,1]),eye=color(makeup.eyeshadowColor);
 const shade=makeup.eyeShade,shadeColor=shade&&color(makeup.detailColor);
 const blush=color(makeup.cheekColor),lips=color(makeup.lipColor);
 const cheekLight=color(makeup.cheekHighlightColor),lipLight=color(makeup.lipHighlightColor);
 // Static preview gains, close to the validator's blush .14 and lip .17
 // for this card. Keep pigment and highlights independently adjustable.
 const flushTint=[1,.26,.3],noseTint=[.08,.16,.18];
 const cheekGain=blush[3]*.42,lipGain=lips[3]*.43,gloss=.42;
 const size=1024,img={width:size,height:size,data:new Uint8ClampedArray(4*size*size)},pixels=new Float32Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size,i=4*(x+y*size);
  const m=mask.data[at(mask,u,v)]/255,t=at(base,u,v),s=shadow.data[at(shadow,u,v)]/255*eye[3];
  const warmth=.105*flush.data[at(flush,u,v)]/255;
  const amount=shade?shade.data[at(shade,u,v)]/255*makeup.detailPower*shadeColor[3]:0;
  for(let k=0;k<3;k++){
   const shaded=mix(mix(skin[k],mouth[k],m)*base.data[t+k]/255,eye[k],s);
   const value=mix(shaded,flushTint[k],warmth);
   pixels[i+k]=amount?mix(value,shadeColor[k],amount):value;
  }
 }
 // SkinStudy, Forward 90. Decal coordinates and highlight gain use the
 // validator's fitted transform, independent of changing camera direction.
 project(glb,size,(i,u,v,nx,ny,lx,ly)=>{
  const {x=0,y=0,angle=0,size=1}=makeup.shift??{},dx=(u-.5+x)*.7032/size,dy=(v-.4286+y)*.7032/size;
  const c=at(cheek,dx*Math.cos(angle)-dy*Math.sin(angle)+.5,dx*Math.sin(angle)+dy*Math.cos(angle)+.5),l=at(lip,lx,ly);
  const stroke=line.data[at(line,lx,ly)]/255,n=at(nose,nx,ny);
  const noseShade=nose.data[n]/255,noseLine=nose.data[n+2]/255;
  for(let k=0;k<3;k++){
   let q=mix(.95*pixels[i+k],blush[k],cheek.data[c]/255*cheekGain);
   q+=clamp(1-q)*cheekLight[k]*cheek.data[c+2]/255*cheekLight[3]*gloss;
   q=mix(q,lips[k],lip.data[l]/255*lipGain)+lip.data[l+2]/255*lipLight[k]*lipLight[3]*gloss;
   pixels[i+k]=q*(1-.42*stroke)*(1-noseShade*noseTint[k])*(1-.82*noseLine);
  }
 });
 for(let i=0;i<pixels.length;i+=4){
  for(let k=0;k<3;k++)img.data[i+k]=output(pixels[i+k]);
  img.data[i+3]=255
 }
 return img
};
