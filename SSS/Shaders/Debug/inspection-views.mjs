// Temporary stock Three.js materials, scoped to one capture. Geometry and
// materials used by the model exporter must remain unchanged.
import * as T from 'three';
import {demand} from '../../Core/Shared/document.mjs';

function rigOverlay(assembly){
 const edges=[],dots=[],v=new T.Vector3();
 assembly.group.updateMatrixWorld(true);
 for(const unit of assembly.units.values()){
  if(unit.linked.length||!unit.meshes.some(m=>m.visible))continue;
  const joints=new Set(unit.rest.keys());
  for(const joint of joints){
   const pos=v.setFromMatrixPosition(joint.matrixWorld).toArray();
   dots.push(...pos);
   let parent=joint.parent;
   while(parent&&parent!==unit.node&&!joints.has(parent))parent=parent.parent;
   if(joints.has(parent))edges.push(...pos,...v.setFromMatrixPosition(parent.matrixWorld).toArray())
  }
 }
 const positions=coords=>new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(coords,3));
 const onTop={depthTest:false,depthWrite:false,transparent:true};
 const lines=new T.LineSegments(positions(edges),new T.LineBasicMaterial({...onTop,color:0x1464bd}));
 const points=new T.Points(positions(dots),new T.PointsMaterial({...onTop,color:0xff562c,size:4,sizeAttenuation:false}));
 lines.renderOrder=100;points.renderOrder=101;
 return [lines,points]
}

function weights(assembly,slot,bone,undo){
 const joint=assembly.units.get(slot)?.names.get(bone);
 demand(joint&&typeof bone==='string','权重检查需要有效的部件和关节名称。');
 const color=new T.Color();let affected=0;
 assembly.group.traverseVisible(mesh=>{
  if(!mesh.isMesh)return;
  const old=mesh.geometry,copy=old.clone();
  undo.push(()=>{mesh.geometry=old;copy.dispose()});
  const {position,skinIndex,skinWeight}=copy.attributes;
  const index=mesh.skeleton?.bones.indexOf(joint)??-1;
  const rgb=new Float32Array(position.count*3);
  for(let i=0;i<position.count;i++){
   let w=0;
   if(index!==-1&&skinIndex&&skinWeight)for(let k=0;k<skinIndex.itemSize;k++){
    if(skinIndex.getComponent(i,k)===index)w+=skinWeight.getComponent(i,k)
   }
   if(w>0)affected++;
   if(w>0)color.setHSL(.62*(1-T.MathUtils.clamp(w,0,1)),.98,.48);
   else color.setHex(0x303c55);
   color.toArray(rgb,i*3)
  }
  copy.setAttribute('color',new T.BufferAttribute(rgb,3));mesh.geometry=copy
 });
 demand(affected>0,'该关节没有直接作用于可见顶点的权重。')
}

export function inspectView(scene,assembly,{mode,slot='base',bone},draw){
 const undo=[];
 try{
  if(mode==='pbr'){
   // Use the loader's exact materials, including arrays, maps and glTF
   // extensions. Leave unlit originals unlit and never dispose shared assets.
   for(const unit of assembly.units.values())for(const [mesh,original] of unit.originals){
    const active=mesh.material;
    undo.push(()=>{mesh.material=active});
    mesh.material=original
   }
   return draw()
  }
  if(mode==='skeleton')for(const obj of rigOverlay(assembly)){
   // These helpers draw over the gray surface using their own materials.
   obj.material.allowOverride=false;
   scene.add(obj);
   undo.push(()=>{obj.removeFromParent();obj.geometry.dispose();obj.material.dispose()})
  }
  if(mode==='weights')weights(assembly,slot,bone,undo);
  const mat=mode==='weights'?new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}):
   new T.MeshLambertMaterial({color:mode==='wireframe'?0x305069:0xbcbcbc,wireframe:mode==='wireframe',side:T.DoubleSide});
  undo.push(()=>mat.dispose());
  assembly.group.traverseVisible(mesh=>{
   if(!mesh.isMesh)return;
   const original=mesh.material;
   mesh.material=Array.isArray(original)?original.map(()=>mat):mat;
   undo.push(()=>{mesh.material=original})
  });
  draw()
 }finally{for(const reset of undo.reverse())reset()}
}
