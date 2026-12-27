import * as T from 'three';

// Inspect the active skin on the GPU. A joint can be at different palette
// indices in separate primitives, and an influence can occupy multiple lanes.
function heatMaterial(index){
 const material=new T.MeshBasicMaterial({side:T.DoubleSide,toneMapped:false});
 material.onBeforeCompile=shader=>{
  shader.uniforms.caJoint={value:index};
  shader.vertexShader='uniform float caJoint; varying float caWeight;\n'+shader.vertexShader.replace(
   '#include <skinning_vertex>',
   `#include <skinning_vertex>
    caWeight = dot(skinWeight, vec4(equal(skinIndex, vec4(caJoint))));`
  );
  shader.fragmentShader='varying float caWeight;\n'+shader.fragmentShader.replace(
   '#include <color_fragment>',
   `float w = clamp(caWeight,0.0,1.0)*4.0;
    vec3 ca = mix(vec3(.021,.044,.112),vec3(.013,.227,.687),min(1.,w));
    ca = mix(ca,vec3(.009,.604,.527),clamp(w-1.,0.,1.));
    ca = mix(ca,vec3(1.,.730,.098),clamp(w-2.,0.,1.));
    diffuseColor.rgb = mix(ca,vec3(.871,.058,.036),clamp(w-3.,0.,1.));`
  )
 };
 return material
}

// A synchronous post-pass uses the current pose without retaining cloned
// skinned meshes. The original geometry, materials and render targets stay
// owned by the character. Rebuild depth because SVS resolves a separate FBO.
export function assemblyOverlay(){
 const depth=new T.MeshBasicMaterial({colorWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
 const materials=new Map(),surfaces=new Map();
 // Use the built-in neutral matcap gradient for form. Only cutout / blended
 // surfaces need their original opacity channels (e.g. eyelashes and lace).
 function releaseSurface({target}){
  target.removeEventListener('dispose',releaseSurface);
  surfaces.get(target).dispose();surfaces.delete(target)
 }
 function whiteModel(source){
  let m=surfaces.get(source);
  if(!m){
   m=new T.MeshMatcapMaterial({toneMapped:false,fog:false});
   // MeshMatcapMaterial has no default width for Three's line pass.
   m.wireframeLinewidth=1;
   m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',
     '#include <color_fragment>\n diffuseColor.rgb = vec3(1.0);')
   };
   surfaces.set(source,m);source.addEventListener('dispose',releaseSurface)
  }
  const masked=source.transparent||source.alphaTest>0;
  const map=masked?source.map??null:null,alphaMap=masked?source.alphaMap??null:null;
  const vertexColors=masked&&source.vertexColors;
  if(m.map!==map||m.alphaMap!==alphaMap||m.vertexColors!==vertexColors||
     m.transparent!==source.transparent||m.side!==source.side)m.needsUpdate=true;
  m.map=map;m.alphaMap=alphaMap;m.vertexColors=vertexColors;
  m.transparent=source.transparent;m.side=source.side;m.visible=source.visible;
  m.alphaTest=source.alphaTest;m.opacity=source.opacity;
  m.depthTest=source.depthTest;m.depthWrite=source.depthWrite;
  return m
 }
 // Three caches wire indices by geometry and index version. The isolated
 // body's full index and the outfit's clipped index can both be version 0.
 // Give the full index its own cache key while sharing the live vertex data.
 let fullBody;
 function releaseBody(){
  if(!fullBody)return;
  fullBody.index=null;fullBody.attributes={};
  fullBody.dispose();fullBody=null
 }
 function bodyEdges(source){
  if(fullBody?.index!==source.index)releaseBody();
  fullBody??=new T.BufferGeometry();
  for(const key of ['index','attributes','morphAttributes','morphTargetsRelative','groups','drawRange'])
   fullBody[key]=source[key];
  return fullBody
 }
 function draw(stage,unit,focus,wire,textureView=false){
  if(!focus&&!wire&&!textureView)return;
  const {renderer,assembly,camera,scene,grid}=stage;
  const saved=[],clear=renderer.autoClear,show=grid.visible,shadows=renderer.shadowMap.autoUpdate;
  const switchWire=wire&&!assembly.wireframe;
  const body=wire&&assembly.covered&&stage.solo?.unit.slot==='base'&&unit?.meshes[0];
  if(!body)releaseBody();
  try{
   grid.visible=false;renderer.autoClear=false;renderer.shadowMap.autoUpdate=false;
   // Use the same per-material wireframe as the asset viewer, for this
   // draw only. Keep live dyes, skinning and both sides of each mesh.
   if(switchWire)assembly.setWire(true);
   assembly.group.traverseVisible(mesh=>{
    if(!mesh.isMesh)return;
    const selected=focus&&mesh.isSkinnedMesh&&unit?.meshes.includes(mesh);
    if(wire&&!selected&&!textureView&&mesh!==body)return;
    saved.push([mesh,mesh.material,mesh.renderOrder,mesh.geometry]);
    if(mesh===body)mesh.geometry=bodyEdges(mesh.geometry);
    const idx=selected?mesh.skeleton.bones.indexOf(focus):-1;
    if(selected&&!materials.has(idx))materials.set(idx,heatMaterial(idx));
    const surface=source=>{
     if(!selected&&!textureView)return wire?source:depth;
     const material=selected?materials.get(idx):whiteModel(source);
     material.wireframe=wire;
     return material
    };
    mesh.material=Array.isArray(mesh.material)?mesh.material.map(surface):surface(mesh.material);
    if(!wire&&!textureView)mesh.renderOrder=selected?1:0
   });
   // Clear both colour and depth so gaps reveal the background and rear
   // edges. Only a standalone weight overlay needs the original surface.
   if(wire||textureView)renderer.clear();
   else renderer.clearDepth();
   renderer.render(scene,camera);
  }finally{
   for(const [mesh,original,order,geometry] of saved){mesh.material=original;mesh.renderOrder=order;mesh.geometry=geometry}
   if(switchWire)assembly.setWire(false);
   grid.visible=show;renderer.shadowMap.autoUpdate=shadows;renderer.autoClear=clear
  }
 }
 function dispose(){
  for(const m of materials.values())m.dispose();
  materials.clear();releaseBody();
  for(const target of surfaces.keys())releaseSurface({target});
  depth.dispose()
 }
 return {draw,dispose}
}
