import * as T from 'three';
import {withBodyGeometry} from '../../Core/Engine/Parameters/coverage.mjs';

// This scene is drawn only by the interactive RAF, after the SVS resolve or
// the normal Three pass. Neither the export graph nor the HDR target owns it.
const V=T.Vector3;
const overlay={depthTest:false,depthWrite:false,transparent:true,toneMapped:false};
const circle=Array.from({length:21},(_,i)=>[Math.cos(i*Math.PI/10),Math.sin(i*Math.PI/10)]);
function batch(scene,color,order,size=0){
 const options={...overlay,color,opacity:size?.98:.69};
 const object=size?new T.Points(new T.BufferGeometry(),new T.PointsMaterial({...options,size,sizeAttenuation:false})):
  new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial(options));
 object.renderOrder=order;object.frustumCulled=false;scene.add(object);
 const values=[];
 return {
  reset(){values.length=0},
  push(p){values.push(p.x,p.y,p.z)},
  line(a,b){this.push(a);this.push(b)},
  update(){
   object.visible=values.length>0;
   if(!object.visible)return;
   let attr=object.geometry.attributes.position;
   if(!attr||attr.array.length<values.length){
    object.geometry.dispose();
    attr=new T.BufferAttribute(new Float32Array(3*T.MathUtils.ceilPowerOfTwo(values.length/3)),3);
    attr.setUsage(T.DynamicDrawUsage);object.geometry.setAttribute('position',attr)
   }
   attr.array.set(values);attr.clearUpdateRanges();attr.addUpdateRange(0,values.length);
   attr.needsUpdate=true;object.geometry.setDrawRange(0,values.length/3)
  },
  dispose(){object.geometry.dispose();object.material.dispose()}
 }
}

// Wireframe of two spherical caps and a potentially tapered barrel. Radius
// and world-space endpoints follow the same convention as cloth-simulation.
function capsules(lines){
 const a=new V(),b=new V(),axis=new V(),u=new V(),v=new V(),from=new V(),to=new V();
 function arc(center,r,x,y,half=false){
  from.copy(center).addScaledVector(x,r);
  for(let i=1;i<=(half?10:20);i++){
   const [c,s]=circle[i];
   to.copy(center).addScaledVector(x,r*c).addScaledVector(y,r*s);
   lines.line(from,to);from.copy(to)
  }
 }
 return (start,delta,r0,r1)=>{
  a.copy(start);b.copy(a).add(delta);
  const sphere=delta.lengthSq()<1e-12;
  if(sphere)axis.set(0,1,0);else axis.copy(delta).normalize();
  u.set(0,1,0);
  if(Math.abs(axis.y)>.98)u.set(1,0,0);
  u.cross(axis).normalize();v.crossVectors(axis,u);
  arc(a,r0,u,v);
  if(sphere){arc(a,r0,u,axis);arc(a,r0,v,axis);return}
  arc(b,r1,u,v);
  for(const x of [u,v]){
   for(const sign of [-1,1])lines.line(from.copy(a).addScaledVector(x,sign*r0),to.copy(b).addScaledVector(x,sign*r1));
   arc(b,r1,x,axis,true);axis.negate();arc(a,r0,x,axis,true);axis.negate()
  }
 }
}

// Coverage preserves triangle order. Subtract the visible index stream once
// per mask revision, then let Three skin the missing triangles each frame.
function clippedFaces(scene){
 let original,visible,mesh;
 const material=new T.MeshBasicMaterial({...overlay,color:0xc13bfb,opacity:.42,side:T.FrontSide});
 function release(){
  if(mesh){scene.remove(mesh);mesh.geometry.dispose()}
  original=visible=mesh=null
 }
 function update(assembly,show){
  const base=assembly.units.get('base')?.meshes[0],index=base?.geometry.index;
  if(!show||!index||!assembly.covered||!base.isSkinnedMesh){release();return 0}
  if(original!==base||index!==visible){
   release();
   const all=withBodyGeometry(assembly.units,()=>base.geometry.index.array);
   const drawn=index.array,removed=[];
   let j=0;
   for(let i=0;i<all.length;i+=3){
    if(all[i]===drawn[j]&&all[i+1]===drawn[j+1]&&all[i+2]===drawn[j+2])j+=3;
    else removed.push(all[i],all[i+1],all[i+2])
   }
   if(j!==drawn.length||!removed.length)return 0;
   original=base;visible=index;
   mesh=base.clone(false);mesh.geometry=base.geometry.clone();mesh.geometry.setIndex(removed);
   mesh.material=material;mesh.visible=true;mesh.layers.set(0);mesh.matrixAutoUpdate=false;
   mesh.renderOrder=-1;mesh.frustumCulled=false;scene.add(mesh)
  }
   mesh.matrix.copy(base.matrixWorld);mesh.matrixWorldNeedsUpdate=true;mesh.skeleton=base.skeleton;
   mesh.bindMode=base.bindMode;mesh.bindMatrix.copy(base.bindMatrix);mesh.bindMatrixInverse.copy(base.bindMatrixInverse);
  mesh.morphTargetInfluences=base.morphTargetInfluences;
  return mesh.geometry.index.count/3
 }
 return {update,dispose(){release();material.dispose()}}
}

const diff=new V();
export function penetrationDepth(position,particle){
 let depth=0;
 for(const c of particle.bodies){
  diff.subVectors(position,c.a);
  const u=T.MathUtils.clamp(diff.dot(c.line)*c.invLengthSq,0,1);
  const d=c.radius+c.change*u+particle.radius-diff.addScaledVector(c.line,-u).length();
  if(d>depth)depth=d
 }
 return depth
}

export function physicsOverlay(){
 const scene=new T.Scene(),mask=clippedFaces(scene);
 const bodies=batch(scene,0x00afca,1),ties=batch(scene,0x9461fd,2),bones=batch(scene,0xff9d00,3);
 const fixed=batch(scene,0x6f3c06,4,5),points=batch(scene,0xffc73c,5,4),hits=batch(scene,0xff144e,6,9);
 const batches=[bodies,ties,bones,fixed,points,hits],capsule=capsules(bodies);
 const a=new V(),b=new V();
 function draw(stage,options){
  const {renderer,assembly,camera}=stage;
  const live=assembly.cloth?.inspect(),base=assembly.units.get('base');
  const stats={nodes:0,colliders:0,links:0,inside:0,depth:0,covered:mask.update(assembly,options.mask)};
  for(const batch of batches)batch.reset();
  if(options.bodies){
   if(live?.bodies.length){
    for(const c of live.bodies){capsule(c.a,c.line,c.radius,c.radius+c.change);stats.colliders++}
   }else if(base&&assembly.physics?.base===base.id){
    // The base rig also has colliders when the chosen outfit is rigid.
    for(const c of assembly.physics.colliders){
     const matrix=base.names.get(c.anchor)?.matrixWorld;
     if(!matrix)continue;
     const scale=matrix.getMaxScaleOnAxis();
     a.fromArray(c.a).applyMatrix4(matrix);b.fromArray(c.b).applyMatrix4(matrix).sub(a);
     capsule(a,b,c.radii[0]*scale,c.radii[1]*scale);stats.colliders++
    }
   }
  }
  if(live){
   stats.nodes=live.points.length;stats.links=live.links.length;
   for(const p of live.points){
    a.setFromMatrixPosition(p.bone.matrixWorld);
    if(options.bones){
     (p.fixed?fixed:points).push(a);
     if(p.parent)bones.line(a,b.setFromMatrixPosition(p.parent.bone.matrixWorld))
    }
    if(options.hits&&!p.fixed){
     const depth=penetrationDepth(a,p);
     if(depth>.0001){hits.push(a);stats.inside++;stats.depth=Math.max(stats.depth,depth)}
    }
   }
   if(options.links)for(const link of live.links)
    ties.line(a.setFromMatrixPosition(link.a.bone.matrixWorld),b.setFromMatrixPosition(link.b.bone.matrixWorld))
  }
  for(const batch of batches)batch.update();
  const clear=renderer.autoClear;
  try{renderer.autoClear=false;renderer.render(scene,camera)}
  finally{renderer.autoClear=clear}
  return stats
 }
 return {draw,dispose(){mask.dispose();for(const b of batches)b.dispose();scene.clear()}}
}
