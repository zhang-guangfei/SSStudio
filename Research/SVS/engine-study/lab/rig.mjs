/* 原创巡检机器人。只使用 Three.js 的几何图元和本文件构造的蒙皮。 */
import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
const C={dark:0x172d42,joint:0x344655,steel:0x92a4ab,white:0xeeeadd,mint:0x0eb6a0,
         amber:0xff8437,light:0xaffff9,visor:0x092134,black:0x132130,red:0xfe5429,blue:0x5175d1};
export function makeRig(){
 const scene=new T.Scene(),points=[],links=[],colors={},materials=new Map();
 function mat(name){
  if(!materials.has(name)){
   const m=new T.MeshStandardMaterial({color:C[name],roughness:name==='visor'?.23:.58,metalness:name==='joint'?.42:.09});
   if(name==='light'){m.emissive=new T.Color(C.light);m.emissiveIntensity=.84}
   materials.set(name,m);
  }
  return materials.get(name)
 }
 function at(parent,o,x=0,y=0,z=0){parent.add(o);o.position.set(x,y,z);return o}
 function bone(parent,name,x,y,z,link=true){
  const o=at(parent,new T.Bone(),x,y,z);o.name=name;points.push(o);
  if(link&&parent.isBone)links.push([parent,o]);
  return o
 }
 function part(parent,geo,m,x,y,z){return at(parent,new T.Mesh(geo,mat(m)),x,y,z)}
 const box=(p,m,w,h,d,r,x,y,z)=>part(p,new RoundedBoxGeometry(w,h,d,r>.09?3:1,r),m,x,y,z);
 const cyl=(p,m,r,h,x,y,z)=>part(p,new T.CylinderGeometry(r,r,h,24),m,x,y,z);
 const ball=(p,m,r,x,y,z)=>part(p,new T.SphereGeometry(r,16,12),m,x,y,z);
 const root=bone(scene,'底座',0,0,0),hip=bone(root,'骨盆',0,1.56,0),mid=bone(hip,'腰段',0,.43,0),
       upper=bone(hip,'胸段',0,.91,0),head=bone(upper,'头盔',0,.82,0);
 // 以胸段和腰段的非串联关系避免腰围变更错误地拉宽肩间距。
 links.push([mid,upper]);links.splice(links.findIndex(a=>a[0]===hip&&a[1]===upper),1);
 const waist=box(mid,'dark',.98,.18,.71,.08,0,-.01,0);
 box(mid,'amber',.31,.136,.063,.025,0,-.005,.37);
 box(mid,'dark',.13,.065,.034,.015,0,-.005,.405);
 box(hip,'joint',.89,.35,.61,.135,0,.04,0);
 box(hip,'steel',.43,.16,.14,.04,0,.02,.27);
 box(upper,'white',1.27,.63,.82,.17,0,.06,0);
 box(upper,'dark',.88,.355,.067,.06,0,.055,.407);
 box(upper,'mint',.39,.21,.03,.032,-.165,.055,.45);
 for(let i=0;i<3;i++)box(upper,'light',.04,.042+.042*i,.022,.01,.127+.09*i,.009+.021*i,.452);
 // 后背电池包和可替换肩甲。
 box(upper,'joint',.86,.87,.29,.095,0,.02,-.43);
 box(upper,'amber',.62,.56,.075,.035,0,.05,-.6);
 cyl(upper,'joint',.28,.33,0,.42,0);
 cyl(upper,'steel',.31,.08,0,.43,0);
 box(head,'white',1.43,.99,1.04,.298,0,.12,0);
 box(head,'dark',1.314,.725,.665,.205,0,.125,.247);
 box(head,'visor',1.15,.565,.19,.09,0,.126,.492);
 const antenna=bone(head,'信号灯',.43,.97,-.085);
 cyl(head,'joint',.027,.395,.43,.753,-.085);
 ball(antenna,'amber',.078,0,0,0);
 box(head,'amber',.4,.065,.69,.03,0,.602,-.012);
 box(head,'steel',.36,.04,.07,.02,0,-.286,.387);
 const hands=[],shoulders=[],plates=[],legs=[];
 for(const dir of [-1,1]){
  const sign=dir<0?'左':'右';
  box(head,'light',.104,.249,.036,.048,.25*dir,.12,.593);
  cyl(head,'joint',.26,.135,dir*.711,.13,0).rotation.z=Math.PI/2;
  cyl(head,'amber',.192,.077,dir*.79,.13,0).rotation.z=Math.PI/2;
  cyl(head,'white',.111,.082,dir*.809,.13,0).rotation.z=Math.PI/2;
  const sh=bone(upper,sign+'肩',dir*.8,.125,0);shoulders.push(sh);
  sh.rotation.z=dir*.166;
  ball(sh,'joint',.25,0,0,0);cyl(sh,'steel',.135,.6,0,-.285,0);
  box(sh,'white',.335,.36,.381,.08,0,-.31,0);
  const pa=box(sh,'amber',.476,.362,.588,.117,0,.069,0);plates.push(pa);
  box(sh,'dark',.215,.064,.026,.016,0,.047,.299);
  const elbow=bone(sh,sign+'肘',0,-.618,0);elbow.rotation.x=-.128;
  ball(elbow,'dark',.175,0,0,0);
  box(elbow,'white',.393,.53,.416,.106,0,-.332,0);
  cyl(elbow,'mint',.207,.105,0,-.494,0);
  const hand=bone(elbow,sign+'手',0,-.693,0);hands.push(hand);
  box(hand,'joint',.363,.268,.36,.084,0,0,0);
  for(let finger=0;finger<3;finger++)box(hand,'dark',.109,.195,.264,.041,.114*(finger-1),-.147,.012);
  box(hand,'steel',.166,.203,.18,.055,-dir*.155,-.034,.131).rotation.z=-dir*.37;
  const leg=bone(hip,sign+'髋',dir*.324,-.109,0);
  const knee=bone(leg,sign+'膝',0,-.576,0);legs.push(knee);
  const foot=bone(knee,sign+'踝',0,-.6,0);
  ball(leg,'dark',.203,0,0,0);
  box(leg,'white',.433,.53,.45,.12,0,-.267,0);
  ball(knee,'dark',.212,0,0,0);
  box(knee,'amber',.32,.228,.135,.061,0,-.007,.178);
  box(knee,'white',.463,.46,.532,.114,0,-.327,0);
  cyl(knee,'joint',.18,.204,0,-.547,0);
  box(foot,'dark',.571,.204,.836,.074,0,-.167,.102);
  box(foot,'mint',.557,.224,.778,.086,0,-.083,.134);
  box(foot,'steel',.353,.073,.041,.025,0,-.06,.514);
 }
 scene.updateMatrixWorld(true);
 // 环状躯干有三根骨骼。保留原始绑定姿态，用同一权重计算 WebGL 与 CPU 显示几何。
 const g=new T.BufferGeometry(),positions=[],weights=[],indices=[],faces=[];
 const rows=12,sides=28,levels=[hip,mid,upper];
 for(let j=0;j<=rows;j++){
  const t=j/rows,cut=.79+.21*Math.abs(2*t-1)**1.3;
  for(let n=0;n<sides;n++){
   const a=2*Math.PI*n/sides;
   positions.push(.56*cut*Math.cos(a),1.56+.91*t,.396*cut*Math.sin(a));
   indices.push(0,1,2,0);
   weights.push(Math.max(0,1-2*t),1-Math.abs(2*t-1),Math.max(0,2*t-1),0);
   if(j<rows){const k=j*sides+n,l=j*sides+(n+1)%sides;faces.push(k,k+sides,l,l,k+sides,l+sides)}
  }
 }
 g.setIndex(faces);
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));
 g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
 const source=new T.SkinnedMesh(g,mat('mint')),skeleton=new T.Skeleton(levels);
 source.bind(skeleton,new T.Matrix4());
 const surface=g.clone();
 const shell=part(scene,surface,'mint',0,0,0);shell.frustumCulled=false;
 function skin(){
  scene.updateMatrixWorld(true);
  const v=new T.Vector3(),att=surface.attributes.position;
  for(let i=0;i<att.count;i++){
   v.fromBufferAttribute(g.attributes.position,i);
   source.applyBoneTransform(i,v);
   att.setXYZ(i,v.x,v.y,v.z);
  }
  att.needsUpdate=true;surface.computeVertexNormals();
 }
 const amb=new T.HemisphereLight(0xe0f4ff,0xb8cae3,1.98);scene.add(amb);
 at(scene,new T.DirectionalLight(0xfff0dc,2.54),4,8,6);
 at(scene,new T.DirectionalLight(0x98cffa,2.05),-4,4,-3);
 function set(v,outfit){
  root.scale.y=v.h;
  mid.scale.set(v.width,1,v.depth);
  head.rotation.z=T.MathUtils.degToRad(v.tilt);
  for(let i=0;i<2;i++){
   shoulders[i].position.x=(i*2-1)*v.shoulder;
   hands[i].scale.set(v.hand,1,.81+.19*v.hand);
   plates[i].material=mat(outfit==='guard'?'amber':outfit==='plain'?'white':'blue');
   plates[i].scale.setScalar(outfit==='guard'?1.14:1);
  }
  shell.material=mat(outfit==='light'?'blue':'mint');
  skin();
 }
 return {scene,points,links,set,geometry:surface,source,root,mid,upper,head,hands,antenna,shoulders};
}
