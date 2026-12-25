// Optional preview shell fitted to the uploaded head. Its own slot allows
// removing it without changing any of the four supplied meshes.
const T=require('three')
const {sin,cos,PI,abs,pow,exp}=Math
const mix=(a,b,t)=>a+(b-a)*t
const smooth=(a,b,x)=>{const t=T.MathUtils.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
const brown=new T.Color('#714f46'),shade=new T.Color('#291c22'),sheen=new T.Color('#ecc5c0')
// Vertical stations in millimetres. The ends curl inward above the shoulder.
const profile=[
 [231,0,0,-7],[227,30,33,-7],[215,56,65,-6],[192,83,93,-4],
 [161,101,110,-2],[125,109,116,-1],[93,112,116,-2],
 [51,114,113,-3],[14,114,109,-4],[-20,112,104,-3],
 [-55,106,94,1],[-89,92,83,9],[-115,78,75,15]
]
function section(y){
 const i=profile.findIndex((s,i)=>i&&y>=s[0]),a=profile[i-1],b=profile[i]
 const prev=profile[Math.max(0,i-2)],next=profile[Math.min(i+1,profile.length-1)]
 const t=(a[0]-y)/(a[0]-b[0]),t2=t*t,t3=t2*t
 return [1,2,3].map(k=>mix(a[k],b[k],3*t2-2*t3)+(a[0]-b[0])*(
  (t3-2*t2+t)*(b[k]-prev[k])/(prev[0]-b[0])+(t3-t2)*(next[k]-a[k])/(a[0]-next[0])))
}
module.exports=function previewHair(){
 const pos=[],idx=[],uv=[],rgb=[]
 function strip(n,m,shape){
  const start=pos.length/3
  for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
   const u=i/n,v=j/m
   const {a,y,lift,c}=shape(u,v)
   const [x,z,center]=section(y)
   const part=smooth(130,231,y)
   pos.push(((x+lift)*sin(a)+6*part)*.001,y*.001,((z+lift)*cos(a)+center)*.001)
   uv.push(u,v);rgb.push(c.r,c.g,c.b)
   if(i<n&&j<m){
    const p=start+j*(n+1)+i,q=p+n+1
    idx.push(p,q,p+1,p+1,q,q+1)
   }
  }
 }
 // A dark inner layer sits beneath the individually curved outer locks.
 strip(98,36,(u,v)=>{
  const a=(u*2-1)*PI
  const hairline=120+28*exp(-(((a+.39)/.13)**2))
  const end=mix(hairline,-77+2*cos(11*a)+2*sin(27*a),smooth(.75,1.05,abs(a)))
  const y=mix(230.99,end,v*v*(2-v))
  return {a,y,lift:-2.5*smooth(230.99,218,y),c:shade.clone().lerp(brown,.22+.23*pow(sin(a*12),2))}
 })
 // Seal the swirl at the part, rather than leaving an open crown.
 for(let i=1;i<97;i++)idx.push(0,i,i+1)
 // One clump follows a section of the crown profile. Tips and highlight
 // positions vary across the width to avoid a uniform horizontal fringe.
 let seed=0
 function lock(left,right,end,bend,tip,depth,side=false,sliver=false){
  const id=++seed,mid=(left+right)/2
  const lightness=.78+.11*cos(3.2*id)+.06*sin(7.3*id)
  const nx=sliver?4:10,ny=side?40:30
  strip(nx,ny,(u,v)=>{
   const k=u*2-1,arc=sin(u*PI),drop=smooth(.63,1,v)
   const curve=side?.11:.072,part=mid<0?-1:1
   const apex=side?226.5:227.2
   const edge=side?10:4
   const y=mix(apex,end,v*(.65+.35*v))+drop*(edge*k*k+tip*k)
   const width=(right-left)*.5*(1.065-(sliver?.998:.71)*pow(drop,2.4))
   const a=mid+k*width+part*curve*sin(PI*v)-bend*(1-v)+
     .036*cos(id*1.32)*sin(2*PI*v)+tip*.004*drop
   const taper=smooth(0,.28,v)
   const lift=mix(-2.4,depth+(sliver?.6:2.6)*arc+.85*sin(id),taper)-
     (sliver?2:3)*drop*drop
   const sheenY=165+5*cos(3*a)+2.1*cos(7*a)+1.4*sin(7*id)+1.7*k
   const h=y-sheenY
   const fine=pow(.5+.5*cos(34*u+id+1.1*v),4)
   const local=.90+.09*arc-.065*fine+.04*cos(7*u+4*id)
   const base=lightness*local*(.74+.26*smooth(10,150,y))
   const edgeShade=smooth(0,.13,Math.min(u,1-u))*(1-.34*drop*drop)
   const c=shade.clone().lerp(brown,edgeShade*base)
   const gloss=.085*exp(-h*h/480)+.52*(1-smooth(3,11,abs(h)))*(.34+.66*arc)
   const highlight=gloss*(.85+.15*cos(id*8))*(1-.35*fine)*edgeShade
   c.lerp(sheen,highlight)
   return {a,y,lift,c}
  })
 }
 // Back panels overlap the cheek locks at the temples.
 for(const sign of [-1,1]){
  const start=.88,step=(PI-start)/12
  for(let i=0;i<12;i++){
   const a=start+step*i,b=a+step
   lock(sign===1?a-.036:-b-.036,sign===1?b+.036:-a+.036,
     -66-6*sin(i*.22)-5*cos(4*i+sign),sign*(.12+.04*cos(i)),7*sin(i*3.8),1.8+sin(i*4),true)
  }
  lock(sign===1?.835:-1.07,sign===1?1.07:-.835,-44+sign*5,sign*.28,sign*7,5,true)
  lock(sign===1?.79:-.904,sign===1?.904:-.79,8+sign*5,sign*.22,sign*5,7,true,true)
  lock(sign===1?.758:-.802,sign===1?.802:-.758,48,sign*.32,sign*1.8,6,true,true)
 }
 // Roll the temple locks inward from the part and out again over the
 // separately supplied side pieces. A backing layer closes the visible join.
 for(const sign of [-1,1]){
  for(const [offset,width,end,lift,tip] of [[.885,.181,-42,1,.8],[.787,.091,-36,6,.93],[.78,.032,-4,8,.99],[.929,.132,-77,6,.61]]){
   strip(9,46,(u,v)=>{
    const k=2*u-1,drop=smooth(.56,1,v),arc=sin(PI*u)
    const y=mix(226,end,v)+drop*(sign*k*6+4*k*k)
    const drift=.055*sin(PI*v)-.069*smooth(.39,.75,v)+.139*drop*drop
    const a=sign*(offset-.36*(1-v)**3+drift)+k*width*(1-tip*drop**2)
    const depth=mix(-3,lift+.95*arc,smooth(0,.21,v))+.8*sin(PI*v)
    const c=shade.clone().lerp(brown,(.51+.28*arc+.06*cos(24*u))*(1-.48*drop))
    const gloss=.38*(1-smooth(1,13,abs(y-161+2*k)))*arc
    c.lerp(sheen,gloss+.09*exp(-(((y-8)*.05)**2))*arc)
    return {a,y,lift:depth,c}
   })
  }
 }
 // The visible gaps around the off-centre part open only near the brows.
 // Define the upper and lower arc independently to vary the fall of each lock.
 function fringe(root,topWidth,left,right,end,slope,bow,lift,shine,notch=0){
  strip(14,34,(u,v)=>{
   const k=2*u-1,arc=sin(PI*u),t=v*(.72+.28*v),drop=smooth(.58,1,v)
   const tip=slope*k+1.35*k*k+notch*exp(-(((u-.29)/.053)**2))
   const y=mix(227,end,t)+drop*tip
   const a=mix(root+k*topWidth,mix(left,right,u),v)+bow*sin(PI*v)+.015*sin(PI*v*2)
   const depth=mix(-3,lift+1.25*arc,smooth(.04,.4,v))-.82*drop
   const c=shade.clone().lerp(brown,.84*(.74+.26*arc)+.042*cos(u*29)-.48*(1-smooth(0,.072,1-abs(k))))
   const dy=y-164-2.6*cos(3*a)+1.6*k
   const glint=smooth(-22,-4,dy)*(1-smooth(7,11,dy))*(.8+.2*arc)
   const h=.05*exp(-dy*dy/670)+shine*glint*smooth(0,.16,Math.min(u,1-u))
   c.lerp(sheen,h)
   return {a,y,lift:depth,c}
  })
 }
 fringe(-.55,.32,-.911,-.674,92,13,-.052,3,.21)
 fringe(-.46,.26,-.78,-.473,108,13,-.052,5,.27)
 fringe(-.445,.16,-.646,-.633,91,1,-.055,7,.46)
 fringe(-.392,.14,-.531,-.487,113,5,-.012,6,.23)
 fringe(-.31,.24,-.119,.05,99,-1,-.105,3,.28,3)
 fringe(-.365,.162,-.175,-.062,105,-6,-.082,5,.32)
 fringe(-.333,.11,-.054,-.036,98,1,-.083,7,.07)
 fringe(-.144,.204,.093,.214,100,3,-.077,5,.74,2)
 fringe(-.176,.11,.168,.196,96,-1,-.08,7,.41)
 fringe(.074,.21,.182,.321,103,-3,-.065,3,.23)
 fringe(.22,.17,.323,.345,95,1,.014,5,.25)
 fringe(.346,.198,.386,.586,101,-1,.028,4,.32,5)
 fringe(.514,.24,.546,.746,98,-3,.089,3,.14)
 fringe(.54,.09,.621,.639,90,-1,.053,6,.29)
 fringe(.618,.18,.721,.93,87,-10,.112,5,.09)
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geometry.setIndex(idx);geometry.computeVertexNormals();geometry.computeBoundingBox()
 const views=[],accessors=[],blocks=[]
 let length=0
 function put(data,type,n,extra={},target=34962){
  const block=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
  const index=views.length
  views.push({buffer:0,byteOffset:length,byteLength:block.length,target})
  accessors.push({bufferView:index,count:data.length/n,componentType:data instanceof Uint16Array?5123:5126,type,...extra})
  const pad=(-block.length)&3
  blocks.push(block,Buffer.alloc(pad));length+=block.length+pad
  return index
 }
 const box=geometry.boundingBox
 const attributes={
  POSITION:put(geometry.attributes.position.array,'VEC3',3,{min:box.min.toArray(),max:box.max.toArray()}),
  NORMAL:put(geometry.attributes.normal.array,'VEC3',3),
  COLOR_0:put(new Float32Array(rgb),'VEC3',3),
  TEXCOORD_0:put(new Float32Array(uv),'VEC2',2)
 }
 const indices=put(geometry.index.array,'SCALAR',1,{},34963)
 const desc={asset:{version:'2.0',generator:'charaAuto preview'},scene:0,scenes:[{nodes:[0]}],
  nodes:[{name:'Preview bob',mesh:0}],meshes:[{name:'Preview bob',primitives:[{attributes,indices,material:0}]}],
  materials:[{name:'Preview chestnut',doubleSided:true,pbrMetallicRoughness:{roughnessFactor:.93,metallicFactor:0}}],
  buffers:[{byteLength:length}],bufferViews:views,accessors}
 const json=Buffer.from(JSON.stringify(desc)),n=(json.length+3)&~3
 const head=Buffer.alloc(28+n,32)
 for(const [i,value] of [[0,0x46546c67],[4,2],[8,28+n+length],[12,n],[16,0x4e4f534a],[20+n,length],[24+n,0x004e4942]])head.writeUInt32LE(value,i)
 json.copy(head,20)
 return Buffer.concat([head,...blocks])
}
