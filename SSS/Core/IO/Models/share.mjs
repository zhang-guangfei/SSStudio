import {BufferAttribute,BufferGeometry,Mesh,MeshBasicMaterial,MeshStandardMaterial,Scene,Texture,Vector3} from 'three';
import {demand} from '../../Shared/document.mjs';
import {encodeGLB,readModel,snapshotModel} from './models.mjs';
import {bakeMotion,embeddedClips,expressionClips} from './share-animation.mjs';

// GLB has no portable cloth solver. Ordinary readers play the sampled tracks.
// An interested importer can also inspect the rig definitions in node extras.
function clothMetadata(assembly,visible){
 const rigs=[];
 for(const [slot,{cloth}] of assembly.units){
  if(!cloth?.bones.some(b=>visible.has(b.uuid)))continue;
  rigs.push({slot,bones:cloth.bones.map(b=>b.name),groups:cloth.data.groups})
 }
 if(rigs.length)return {version:1,enabled:assembly.doc.motion?.physics!==false,
  clearance:assembly.doc.motion?.clearance!==false,rigs,colliders:assembly.physics.colliders}
}

// A garment bound to the shared skeleton retains a complete original armature
// solely for undo and detaching. Do not expose a second unused rig for each
// garment in downstream editors. Never drop a skin joint or a mesh ancestor.
function pruneUnboundCopies(assembly,copy){
 const candidates=new Set(),overlays=new Set(),leaves=[];
 const eye=assembly.units.get('head')?.gag?.mesh;
 if(eye)overlays.add(eye.uuid);
 for(const {mesh} of assembly.units.get('base')?.nails?.values()??[])overlays.add(mesh.uuid);
 for(const unit of assembly.units.values()){
  if(!unit.linked.length)continue;
  for(const node of unit.nodes)candidates.add(node.uuid);
  candidates.add(unit.node.uuid)
 }
 function keep(node){
  for(let p=node;p;p=p.parent)candidates.delete(p.uuid)
 }
 copy.traverseVisible(node=>{
  if(overlays.has(node.uuid))leaves.push(node);
  if(node.isMesh||node.isLight||node.isCamera||node.isLine||node.isPoints)keep(node);
  if(node.isSkinnedMesh){
   // Some source palettes remap even the padding lanes. The glTF convention
   // is joint zero for every unused lane, irrespective of palette order.
   const {skinWeight,skinIndex}=node.geometry.attributes;
   for(let i=0;i<skinWeight.count;i++)for(let k=0;k<4;k++){
    if(!skinWeight.getComponent(i,k))skinIndex.setComponent(i,k,0)
   }
  }
  for(const joint of node.skeleton?.bones??[]){
   keep(joint);
   // A hem change can leave unweighted cloth joints in the skin palette.
   if(joint.isBone)joint.visible=true
  }
 });
 // The editor parents eye and nail overlays to the surface for visibility.
 // Separate only the visible copies so the GLB writer can put both skins
 // at the scene root without disturbing joints or authored mesh hierarchies.
 for(const mesh of leaves)copy.attach(mesh);
 copy.traverse(node=>{if(candidates.has(node.uuid))node.visible=false})
}

async function fullModel(assembly,copy){
 pruneUnboundCopies(assembly,copy);
 const visible=new Set();
 copy.traverseVisible(node=>visible.add(node.uuid));
 const physics=clothMetadata(assembly,visible);
 if(physics)copy.userData.charaAutoCloth=physics;
 const clips=[...embeddedClips(assembly,visible),...expressionClips(assembly,visible)];
 const baked=await bakeMotion(assembly,visible);
 if(baked)clips.unshift(baked);
 return encodeGLB(copy,clips)
}

function liteMaterial(source,tracked){
 const material=source.isMeshBasicMaterial?new MeshBasicMaterial():new MeshStandardMaterial();
 tracked.add(material);
 for(const key of ['name','side','transparent','alphaTest','opacity','vertexColors','roughness','metalness']){
  if(key in material&&key in source)material[key]=source[key]
 }
 material.color.copy(source.color);
 if(source.map){
  const input=source.map;
  let image=input.image;
  if(input.isDataTexture){
   // Three's GLB writer crops raw data textures when reducing the image size.
   // Supply a drawable source so its normal scaling path also handles these.
   const canvas=document.createElement('canvas');
   canvas.width=image.width;canvas.height=image.height;
   const pixels=new Uint8ClampedArray(image.data);
   canvas.getContext('2d').putImageData(new ImageData(pixels,image.width,image.height),0,0);
   image=canvas
  }
  const map=new Texture(image);
  for(const key of ['channel','flipY','rotation','minFilter','magFilter','wrapS','wrapT','colorSpace'])
   map[key]=input[key];
  for(const key of ['repeat','offset','center'])map[key].copy(input[key]);
  tracked.add(map);
  // A mask, semi-transparent fabric or a cutout hairline needs its alpha.
  map.userData.mimeType=source.transparent||source.alphaTest>0?'image/png':'image/jpeg';
  material.map=map
 }
 return material
}

// Flatten socket transforms into positions. A rotated child of a non-uniform
// parent can otherwise end up with a shear matrix forbidden by glTF.
function liteModel(copy,tracked){
 const scene=new Scene(),materials=new Map(),point=new Vector3();
 const surface=source=>{
  if(!materials.has(source))materials.set(source,liteMaterial(source,tracked));
  return materials.get(source)
 };
 copy.traverseVisible(node=>{
  if(!node.isMesh)return;
  const g=node.geometry,geometry=new BufferGeometry();
  tracked.add(geometry);
  const position=new BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
  for(let i=0;i<position.count;i++){
   node.getVertexPosition(i,point);
   if(!node.isInstancedMesh)point.applyMatrix4(node.matrixWorld);
   position.setXYZ(i,point.x,point.y,point.z)
  }
  geometry.setAttribute('position',position);
  if(!node.isInstancedMesh&&node.matrixWorld.determinant()<0){
   const indices=[],at=i=>g.index?g.index.getX(i):i;
   for(let i=0;i<(g.index?.count??position.count);i+=3)indices.push(at(i),at(i+2),at(i+1));
   geometry.setIndex(indices)
  }else geometry.setIndex(g.index);
  for(const {start,count,materialIndex} of g.groups)geometry.addGroup(start,count,materialIndex);
  for(const source of [node.material].flat()){
   if(source.map){
    const key=source.map.channel?'uv'+source.map.channel:'uv';
    if(g.attributes[key])geometry.setAttribute(key,g.attributes[key])
   }
   if(source.vertexColors&&g.attributes.color)geometry.setAttribute('color',g.attributes.color)
  }
  geometry.computeVertexNormals();
  const normals=geometry.attributes.normal;
  for(let i=0;i<normals.count;i++){
   if(!point.fromBufferAttribute(normals,i).lengthSq())normals.setXYZ(i,0,1,0)
  }
  const mesh=node.isInstancedMesh?node.clone(false):new Mesh();
  mesh.name=node.name;mesh.geometry=geometry;
  mesh.material=Array.isArray(node.material)?node.material.map(surface):surface(node.material);
  if(node.isInstancedMesh){mesh.matrixAutoUpdate=false;mesh.matrix.copy(node.matrixWorld)}
  scene.add(mesh)
 });
 return encodeGLB(scene,[],512)
}

// Shareable GLBs are independent of the editor's raw model export and of a
// charaAuto transfer ZIP. Always re-import the actual bytes before download.
export async function exportSharedGLB(assembly,preset='full',onRead){
 demand(preset==='full'||preset==='lite','请选择完整版或极简版 GLB。');
 demand(assembly?.visible,'请先显示至少一个网格。');
 const tracked=new Set();
 try{
  const copy=snapshotModel(assembly.group,tracked);
  const blob=await (preset==='full'?fullModel(assembly,copy):liteModel(copy,tracked));
  const model=await readModel(new File([blob],'shared.glb'));
  try{
   demand(model.stats.triangles>0,'导出的 GLB 没有可见三角面。');
   const gltf=model.sourceJSON;
   onRead?.({meshes:model.stats.meshes,triangles:model.stats.triangles,images:gltf.images?.length??0,
    skins:gltf.skins?.length??0,morphs:model.morphs.length,clips:model.clips.map(c=>c.name),
    cloth:gltf.nodes?.find(n=>n.extras?.charaAutoCloth)?.extras.charaAutoCloth.rigs.length??0})
  }
  finally{model.dispose()}
  return blob
 }finally{
  for(const resource of tracked)resource.dispose()
 }
}
