import * as T from 'three';
import {HairShadow,onTarget,shadowCamera} from '../Vendor/svs.mjs';

// The portrait depth map spans only 42 cm. Body 0418 uses the same
// reversed Z and wetness phase channels, but needs its own projection.
const size=1024;
const texel=new Float32Array([1/size,1/size,size,size]);
const point=new T.Vector3();
function projection(unit,sun){
 const root=unit.node.matrixWorld;
 const scale=root.getMaxScaleOnAxis();
 const hips=unit.names.get('cf_j_hips');
 const center=hips?new T.Vector3().setFromMatrixPosition(hips.matrixWorld):
  new T.Vector3(0,.81,0).applyMatrix4(root);
 // Joint extents follow poses and height without skinning the vertex buffer
 // on the CPU. Round up the span to avoid rescaling it for every idle frame.
 let radius=.92*scale;
 for(const key of ['cf_s_headlink','cf_j_hand_L','cf_j_hand_R','cf_j_foot_L','cf_j_foot_R']){
  const joint=unit.names.get(key);
  if(!joint)continue;
  const extra=key==='cf_s_headlink' ? .32 : .22;
  radius=Math.max(radius,point.setFromMatrixPosition(joint.matrixWorld).distanceTo(center)+extra*scale)
 }
 const span=Math.ceil(radius*20)/10;
 const camera=shadowCamera(sun.toArray(),{center:center.toArray(),size,span,depth:span+.2,
  bias:[-1.15,-1.8]});
 // Index 4 in the Unity receiver is the unshadowed fallback. Leave a
 // border for tent filtering instead of clamping out-of-range comparisons.
 const matrices=new Float32Array(80),spheres=new Float32Array(16),radii=new Float32Array(4);
 matrices.set(camera.matrix);center.toArray(spheres);radii[0]=(span*(.5-4/size))**2;
 return {camera,matrices,spheres,radii}
}

export function createBodyShadow(renderer,cells){
 const pass=new HairShadow({size,cells}),{material,uniforms:u}=pass;
 const scene=new T.Scene(),proxies=new WeakMap();
 const mat=new Float32Array(68);mat[66]=1;
 pass.texture.name='SVS body directional depth';
 material.name='SVS body and garment caster';
 material.side=T.DoubleSide;
 // Cuffs can contain two opposite copies of a face. Always displace both
 // away from the light, including backfacing normals on the inner lining.
 material.vertexShader=material.vertexShader
  .replace('out vec4 pass1;', 'out vec4 pass1; out vec2 caCasterUV;')
  .replace('void main(){','void main(){caCasterUV=uv;')
  .replace('r0.w=clamp(dot(vec4(mainDir,0.).xyz,r0.xyz),0.,1.);',
   'if(dot(mainDir,r0.xyz)<0.)r0.xyz=-r0.xyz; r0.w=clamp(dot(mainDir,r0.xyz),0.,1.);');
 material.fragmentShader=material.fragmentShader.replace('void main(){',`
  in vec2 caCasterUV;
  uniform sampler2D caCutout;
  uniform float caCutoff;
  void main(){
    if(caCutoff>0. && texture(caCutout,caCasterUV).a<caCutoff)discard;
  `);
 u.caCutout={value:null};u.caCutoff={value:0};
 material.onBeforeRender=(_r,_scene,_camera,_geometry,mesh)=>{
  u.world.value=mesh.matrixWorld;
  u.caCutout.value=mesh.caCutout;u.caCutoff.value=mesh.caCutoff;
  material.uniformsNeedUpdate=true
 };
 function cast(source,map,cutoff){
  let m=proxies.get(source);
  if(!m){
   m=source.clone(false);m.frustumCulled=false;m.matrixAutoUpdate=false;
   m.layers.set(0);m.visible=true;m.material=material;
   proxies.set(source,m)
  }
  m.geometry=source.geometry;
  m.matrix.copy(source.matrixWorld);m.matrixWorldNeedsUpdate=true;
  m.morphTargetInfluences=source.morphTargetInfluences;
  if(m.isSkinnedMesh){
   m.skeleton=source.skeleton;m.bindMode=source.bindMode;
   m.bindMatrix.copy(source.bindMatrix);m.bindMatrixInverse.copy(source.bindMatrixInverse)
  }
  m.caCutout=map;m.caCutoff=cutoff;
  scene.add(m)
 }
 let active=false,last,projector;
 return {
  prepare(assembly,binding,sun,light,cloth){
   active=false;
   const body=assembly.units.get('base');
   if(!body||light.shadowMode==='none'||light.stylize===0||!binding.rows.some(r=>r.kind==='body'))return;
   const casters=[];
   for(const row of binding.rows){
    if(['face','body','hairWorld','hairTangent'].includes(row.kind))
     casters.push([binding.object(row),null,0])
   }
   for(const spec of cloth?.visible??[]){
    if(spec.family==='transparent')continue;
    const unit=assembly.units.get(spec.slot),part=assembly.doc.parts.find(p=>p.slot===spec.slot);
    if(!part?.visible||!unit?.node.visible)continue;
    for(const [i,mesh] of unit.meshes.entries()){
     if(!mesh.visible||part.hidden.includes(i)||!cloth.meshes.has(mesh))continue;
     const route=cloth.byMesh?.get(mesh)??spec,index=route.index??0;
     const settings=part.materials[index];
     if(route.family==='transparent'||route.family==='socksAlpha'||settings.alphaMode==='blend'||settings.opacity===0)continue;
     const map=mesh.material.map??assembly.textures.get(spec.slot+'|'+index+'|map')?.texture;
     const cutoff=map&&settings.alphaMode==='mask'?(settings.alphaTest??.5)/(settings.opacity??1):0;
     casters.push([mesh,cutoff?map:null,cutoff])
    }
   }
   const revision=assembly.poseRevision;
   const key=revision==null?null:JSON.stringify([revision,sun.toArray(),casters.map(([m,map,cutoff])=>[
    m.id,m.geometry.id,m.geometry.attributes.position.version,m.geometry.index?.version,
    m.geometry.index?.count,m.matrixWorld.elements,m.morphTargetInfluences,map?.id,map?.version,cutoff
   ])]);
   if(key===null||key!==last){
    projector=projection(body,sun);
    const {camera}=projector;
    pass.draw(renderer,null,{...camera,world:body.node.matrixWorld,mat});
    try{
     for(const args of casters)cast(...args);
     onTarget(renderer,pass.target,()=>renderer.render(scene,pass.camera));
     last=key
    }finally{scene.clear();u.caCutout.value=null}
   }
   active=true
  },
  apply(receiver){
   if(!active)return;
   const uniforms=receiver.uniforms;
   uniforms.shadowAtlas.value=pass.texture;
   uniforms.worldToShadow.value=projector.matrices;
   uniforms.spheres.value=projector.spheres;
   uniforms.sqrRadius.value=projector.radii;
   uniforms.shadowSize.value=texel;
   // The sharp mode already has a hard lighting ramp. On the larger body
   // frustum, keep the 0418 tent filter for the depth comparison itself so
   // cuffs, the jaw and hems do not staircase across the skin.
   uniforms.shadowParams.value=[uniforms.shadowParams.value[0],1];
   receiver.uniformsNeedUpdate=true
  },
  invalidate(){last=null;active=false;pass.invalidate()},
  dispose(){scene.clear();pass.dispose();active=false;last=projector=null}
 }
}
