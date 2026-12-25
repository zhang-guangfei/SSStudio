// Procedural preview surfaces for the uploaded untextured parts. All UV coordinates
// here are expressed in the upload's glTF convention, with V=0 at the top.
const {PNG}=require('pngjs');
const assert=require('node:assert/strict');
const clamp=x=>Math.max(0,Math.min(1,x));
function mix(a,b,t){
 t=clamp(t);return a.map((v,i)=>v+(b[i]-v)*t)
}
const spot=(x,y,rx,ry)=>Math.exp(-((x/rx)**2+(y/ry)**2));
function tex(size,paint){
 const img=new PNG({width:size,height:size});
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const c=paint((x+.5)/size,(y+.5)/size),i=(x+size*y)*4;
  for(let k=0;k<4;k++)img.data[i+k]=Math.max(0,Math.min(255,Math.round(c[k]??255)))
 }
 return PNG.sync.write(img)
}
function eye(center){
 return tex(512,(u,v)=>{
  const x=(u-center)/.193,y=(v-.562)/.230,r=Math.hypot(x,y),a=Math.atan2(y,x);
  const white=mix([255,250,249],[186,151,176],(.51-v)*3.6);
  if(r>1.01)return white;
  let c=mix([54,27,67],[194,83,173],y+.77);
  c=mix(c,[255,165,207],y*1.25+.23);
  c=mix(c,[255,224,229],.35*spot(x,y-.72,.72,.13));
  c=mix(c,[51,25,52],.83*clamp((r-.85)*8));
  c=mix(c,[56,24,59],.78*clamp((.365-Math.hypot(x,y*.79))*22));
  c=mix(c,[255,186,214],.16*spot(x,y-.28,.88,.5)*Math.cos(a*33)**2);
  c=mix(c,[255,242,254],.72*spot(x+.41,y+.41,.25,.225));
  c=mix(c,[255,255,255],clamp((.161-Math.hypot(x+.42,(y+.41)*1.2))*42));
  c=mix(c,[255,255,255],clamp((.091-Math.hypot(x-.48,y-.38))*42));
  c=mix(c,[255,236,243],clamp((.06-Math.hypot(x+.42,y-.55))*48));
  return mix(c,white,(r-.98)*36)
 })
}
function face(u,v){
 const x=Math.abs(u-.5);
 let c=mix([255,231,223],[255,153,151],.37*spot(x-.135,v-.642,.065,.034));
 c=mix(c,[247,149,151],.19*spot(x,v-.656,.017,.012));
 c=mix(c,[180,89,77],.7*spot(x,v-.659,.0015,.004));
 c=mix(c,[248,133,139],.6*spot(x,v-.731,.035,.009));
 c=mix(c,[148,55,59],.88*spot(x,v-(.73-2*x*x),.036,.0023));
 c=mix(c,[255,246,222],.8*spot(x-.006,v-.737,.011,.0016));
 c=mix(c,[214,122,117],.20*spot(x-.118,v-.502,.075,.02));
 c=mix(c,[255,245,239],.74*spot(x-.156,v-.623,.003,.002));
 return c
}
function brow(u,v){
 const t=(u-.138)/.68;
 const arch=.547-.083*Math.sin(Math.PI*t*.99);
 const width=t<0||t>1?0:.022*Math.pow(Math.sin(Math.PI*t),.43)*(1.25-.64*t);
 return [90,54,55,255*clamp((width-Math.abs(v-arch))*440)]
}
const lashPath=[[.18,.414],[.262,.558],[.284,.502],[.298,.453],[.327,.417],[.365,.386],
 [.409,.367],[.448,.356],[.498,.350],[.55,.352],[.603,.364],[.649,.383],[.678,.403],
 [.706,.430],[.727,.472],[.739,.513],[.744,.561]];
function eyelash(u,v){
 let d=1;
 for(let i=1;i<lashPath.length;i++){
  const [x,y]=lashPath[i-1],[xx,yy]=lashPath[i];
  if(i===1)continue;
  const a=xx-x,b=yy-y,t=clamp(((u-x)*a+(v-y)*b)/(a*a+b*b));
  const k=(u-.262)/.482;
  const thick=.007+.015*(1-clamp(k))+.008*Math.sin(clamp(k)*Math.PI);
  const fade=clamp((.749-u)*40)*clamp((.566-v)*14);
  d=Math.min(d,Math.hypot(u-x-a*t,v+.006-y-b*t)-thick*fade)
 }
 for(const [a,b,x,y] of [[.327,.418,.226,.374],[.296,.454,.216,.447],[.373,.385,.307,.321]]){
  const t=clamp(((u-a)*(x-a)+(v-b)*(y-b))/((x-a)**2+(y-b)**2));
  d=Math.min(d,Math.hypot(u-a-t*(x-a),v-b-t*(y-b))-.021*(1-t))
 }
 const lower=.745-1.86*(u-.51)**2;
 if(u>.307&&u<.65)d=Math.min(d,Math.abs(v-lower)-.0068*Math.sin((u-.307)*9.16));
 return [55,31,41,255*clamp(-d*480)]
}
function eyelid(u,v){
 const arch=.477+1.7*(u-.514)**2;
 return [171,100,91,255*clamp((.008*Math.max(0,1-Math.abs(u-.5)*3.7)-Math.abs(v-arch))*340)]
}
// Keep positions, indices, joints, texture coordinates and skinning byte-for-byte.
// Mark the two unweighted pivot nodes on the working copy. Rest transforms
// and the original archive stay intact.
function body(bytes){
 const end=20+bytes.readUInt32LE(12),g=JSON.parse(bytes.toString('utf8',20,end));
 const pivots=g.nodes.filter(n=>/^cf_j_arm00_[LR]$/.test(n.name));
 assert.equal(pivots.length,2);
 for(const n of pivots)n.extras={...n.extras,charaAutoJoint:true};
 const raw=Buffer.from(JSON.stringify(g)),json=Buffer.concat([raw,Buffer.alloc((-raw.length)&3,32)]);
 const out=Buffer.concat([bytes.subarray(0,20),json,bytes.subarray(end)]);
 out.writeUInt32LE(out.length,8);out.writeUInt32LE(json.length,12);
 return out
}
module.exports={face:()=>tex(1024,face),brow:()=>tex(512,brow),lashes:()=>tex(512,eyelash),
 lid:()=>tex(512,eyelid),left:()=>eye(.514),right:()=>eye(.486),body};
