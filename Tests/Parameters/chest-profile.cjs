// Called by body-shape.cjs on the real 00 skin. Read absolute source tracks
// independently of the generated, bind-relative drive table.
const assert=require('node:assert/strict');
const {Euler}=require('../Shared/deps.cjs')('three');
const {tracks}=require('../../SSS/abdata/source/manifests/body-0000.json');
const angle=x=>(x+540)%360-180;
function close(actual,expected,where,epsilon=1e-6){
 assert.ok(Math.abs(actual-expected)<epsilon,where+' '+actual+' vs '+expected)
}

function controls(unit,indices){
 const [size,height,opening,spacing,tilt,depth,shape,root,back,torso]=indices;
 const read=(name,i)=>Object.fromEntries(Object.entries(tracks['cf_a_bust'+name])
  .map(([axis,a])=>[axis,axis[0]==='R'?angle(a[i]):a[i]]));
 const a=read('01_size',size),b=read('02_size',size),c=read('03_size',size);
 const f=read('01_shape1',shape),g=read('02_shape1',shape),h=read('03_shape1',shape);
 const rootPos=read('01_shape2',root),rootPitch=read('01_shape3',root);
 const ty=read('_ty',height),rx=read('_rx',tilt),tz=read('_tz',depth),gain=read('_tz_size',size);
 const cx=read('00_C_rx',tilt),cy=read('00_C_ty',height),cs=read('00_C_size',size),cf=read('00_C_shape1',shape);
 function check(name,fields){
  const joint=unit.names.get('cf_'+name),e=new Euler().setFromQuaternion(joint.quaternion,'YXZ');
  for(const [axis,expected] of Object.entries(fields)){
   const kind=axis[0],k=axis[1],v=kind==='R'?e[k]*180/Math.PI:kind==='P'?joint.position[k]:joint.scale[k];
   close(v,expected,name+'.'+axis+' @ '+indices,kind==='R'?.001:1e-6)
  }
 }
 check('s_bust00_C',{Py:cx.Py+cy.Py,Pz:cs.Pz+cx.Pz+cy.Pz+cf.Pz+
  read('00_C_ry',opening).Pz+read('00_C_aid03',back).Pz,Rx:cx.Rx,Sx:cs.Sx*cf.Sx,Sy:cs.Sy*cf.Sy,Sz:cs.Sz});
 for(const side of ['L','R']){
  const sign=side==='L'?-1:1,ry=read('_'+side+'_ry',opening);
  check('s_bust00_'+side,{Py:ty.Py+rx.Py,Pz:ty.Pz+rx.Pz+read('_L_ry',opening).Pz+
   read('00_aid03',back).Pz+read('00_aid02',torso).Pz,Rx:rx.Rx+rootPos.Rx});
  check('t_bust01_'+side,{Px:-read('_'+side+'_tx',spacing).Px,Py:a.Py+rootPos.Py,Pz:a.Pz+rootPos.Pz,
   Rx:a.Rx+rootPitch.Rx,Ry:sign*a.Ry-ry.Ry,Rz:0});
  check('t_bust02_'+side,{Py:0,Pz:b.Pz+tz.Pz/2,Rx:0,Ry:0,Rz:0});
  check('t_bust03_'+side,{Py:0,Pz:c.Pz+tz.Pz/3,Rx:-3,Ry:0,Rz:0});
  check('s_bust01_'+side,{Pz:f.Pz,Rx:f.Rx,Ry:sign*f.Ry,Sx:a.Sx+f.Sx,Sy:a.Sy+f.Sy,Sz:a.Sz+tz.Sz*gain.Sz});
  check('s_bust02_'+side,{Pz:g.Pz,Ry:sign*g.Ry,Sx:b.Sx+g.Sx+tz.Sx*gain.Sx,
   Sy:b.Sy+g.Sy+tz.Sy*gain.Sy,Sz:b.Sz+g.Sz});
  check('s_bust03_'+side,{Py:0,Pz:h.Pz,Rx:h.Rx,Sx:c.Sx+h.Sx+tz.Sx*gain.Sx,
   Sy:c.Sy+h.Sy+tz.Sy*gain.Sy,Sz:c.Sz+h.Sz+tz.Sz*gain.Sz});
  for(const prefix of ['bnip01','bnip02_root','bnip02_tip']){
   const name=prefix+'_bustsize_'+side;
   for(const [axis,samples] of Object.entries(tracks['cf_a_'+name]))check('s_'+name,{[axis]:samples[size]})
  }
 }
}

// Intersect projected skinned triangle edges with horizontal scan lines.
// Sampling the contour above and below the apex catches a pointed profile
// even if a solver preserves the maximum reach at every size.
function outline(mesh,chest){
 const region=new Set(chest),index=mesh.geometry.index,edges=[];
 for(let i=0;i<index.count;i+=3){
  const ids=[index.getX(i),index.getX(i+1),index.getX(i+2)];
  if(ids.some(j=>region.has(j)))for(let k=0;k<3;k++)edges.push([3*ids[k],3*ids[(k+1)%3]])
 }
 return (v,y)=>{
  const depths=[-Infinity,-Infinity];
  for(const [a,b] of edges){
   const t=(y-v[a+1])/(v[b+1]-v[a+1]);
   if(!(t>=0&&t<=1))continue;
   const side=v[a]+t*(v[b]-v[a])<0?0:1;
   depths[side]=Math.max(depths[side],v[a+2]+t*(v[b+2]-v[a+2]))
  }
  return depths
 }
}

module.exports=(unit,mesh,chest,snapshot)=>{
 const ids=[3,4,5,6,7,8,9,10,15,17],scan=outline(mesh,chest);
 // 00 card, all other values unchanged. Millimetres at Y=1090..1210, step 20.
 const profiles=[
  [67.346,65.106,67.803,65.425,49.315,33.400,21.045],
  [67.384,65.567,74.968,71.510,56.008,36.138,22.538],
  [67.427,76.027,81.817,76.742,62.298,40.527,24.259],
  [105.839,120.953,123.145,112.757,90.933,57.071,27.110],
  [161.192,164.431,156.751,141.044,119.687,84.728,36.864]
 ];
 for(let i=0;i<25;i++){
  for(const indices of [[i,...Array(9).fill(12)],ids.map((_,k)=>(i+7*k)%25)]){
   snapshot(Object.fromEntries(ids.map((id,k)=>['body'+id,indices[k]/24])));
   controls(unit,indices)
  }
  const v=snapshot({body3:i/24});
  const tip=sign=>chest.filter(j=>sign*v[3*j]>0).reduce((a,b)=>v[3*a+2]>v[3*b+2]?a:b);
  const l=tip(1),r=tip(-1);
  for(const k of [1,2])close(v[3*l+k],v[3*r+k],'apex symmetry @ '+i,.01);
  for(let y=1090;y<=1210;y+=5){
   const [right,left]=scan(v,y);
   close(right,left,'side symmetry @ '+i+'/'+y,.4);
   if(i%6===0&&(y-1090)%20===0)close(left,profiles[i/6][(y-1090)/20],'profile @ '+i+'/'+y,.05)
  }
 }
 console.log('PASS 25 source sizes, 25 mixed settings, 625 bilateral contour samples')
};
