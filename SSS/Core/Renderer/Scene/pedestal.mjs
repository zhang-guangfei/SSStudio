import * as T from 'three';
import {shadowOnlyMaterial,maskPedestal} from '../../../Shaders/Shared/pedestal.mjs';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

// gemini-code-展台.html: surface, sky, ground, key, fill, room intensity.
// Teal is the additional editor palette.
const lighting={
 oat:[0xf2efe9,0xfffcf7,0xd8d0c5,0xfff8ee,0xe6eef8,0.65],
 haze:[0xeef3f7,0xf9fcff,0xc9d7e3,0xffffff,0xcce0f5,0.7],
 almond:[0xf8ece9,0xfffaf8,0xe3cfc9,0xfff5ef,0xf5e1ea,0.65],
 sage:[0xebf0eb,0xfdfffb,0xc8d6ca,0xfffdf6,0xd9e8dc,0.65],
 caramel:[0xf2e4d3,0xfff7eb,0xd6bfa6,0xffe8cb,0xdce6f2,0.68],
 night:[0x2c3340,0xdce6f5,0x1b2029,0xffe8d4,0x8fb8ff,0.48],
 apple:[0xf5f5f7,0xffffff,0xd2d2d7,0xffffff,0xe6f0ff,0.72],
 gemini:[0xf4f3fc,0xf5f8ff,0xd8d2ec,0xfff8fc,0xbad6ff,0.68],
 google:[0xf4f7fc,0xffffff,0xd6e1f0,0xfffdf8,0xd2e3fc,0.7],
 openai:[0xf0f4f2,0xf9fffd,0xc9d5d1,0xffffff,0xd1ebe3,0.66],
 microsoft:[0xf0f6fc,0xf7fcff,0xc4d8ec,0xffffff,0xc4e4ff,0.7],
 meta:[0xf1f5fe,0xf8fbff,0xc4d4f2,0xfffdff,0xc8ddff,0.68],
 tencent:[0xeef5ff,0xf7fbff,0xc2d8f5,0xffffff,0xbcd9ff,0.7],
 bytedance:[0xf3f5f8,0xf7ffff,0xd9d2dc,0xfff8fa,0xc2f2f0,0.68],
 teal:[0x293e42,0xe2f6f6,0x152327,0xfff3e4,0x88dbdf,.48]
};

// Cache support vertices on each sole. Only these points are skinned again
// during idle playback. Orbiting the camera does not rescan the model.
function supports(meshes,left,right){
 const cells=new Map(),v=new T.Vector3();
 for(const mesh of meshes){
  if(!mesh.visible||!mesh.isMesh)continue;
  for(let i=0;i<mesh.geometry.attributes.position.count;i++){
   mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
   const foot=v.distanceToSquared(left)<v.distanceToSquared(right)?left:right;
   if(v.y>foot.y+.035)continue;
   const key=Math.floor(v.x*20)+1000*Math.floor(v.z*20);
   if((cells.get(key)?.y??Infinity)>v.y)cells.set(key,{mesh,i,y:v.y})
  }
 }
 return [...cells.values()].sort((a,b)=>a.y-b.y).slice(0,48)
}

export const pedestalRadius=.5;
export function createPedestal(renderer){
 const clip=new T.Matrix4(),frustum=new T.Frustum(),bounds=new T.Box3();
 const scene=new T.Scene(),left=new T.Vector3(),right=new T.Vector3(),v=new T.Vector3();
 const material=new T.MeshStandardMaterial({roughness:.85,metalness:.02});
 const disk=new T.Mesh(new T.CylinderGeometry(.95*pedestalRadius,pedestalRadius,.06,64),material);
 disk.name='摄影棚展台';disk.receiveShadow=true;
 const sky=new T.HemisphereLight(0xffffff,0xffffff,.9);
 const key=new T.DirectionalLight(0xffffff,1.3),fill=new T.DirectionalLight(0xffffff,.6);
 sky.position.set(0,10,0);key.position.set(2.5,5,3.5);fill.position.set(-3,2.5,-2.5);
 key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.bias=-.0005;
 Object.assign(key.shadow.camera,{near:.5,far:15,left:-2,right:2,top:2,bottom:-2});
 key.shadow.camera.updateProjectionMatrix();
 scene.add(disk,sky,key,fill);
 const shadowDirection=new T.Vector3();
 let room,lastSole,points=[],lastPose=-1,preset,shadowPose=-1,lastBodyOnly=false;
 function prepare(a,id,camera,basis,bodyOnly=false){
  const base=a.units.get('base'),shoes=a.units.get('shoes');
  const l=base?.names.get('cf_j_foot_L'),r=base?.names.get('cf_j_foot_R');
  if(lastSole&&lastSole!==base&&lastSole!==shoes){lastSole=null;points=[]}
  if(!Object.hasOwn(lighting,id)||!l||!r||!base.meshes.some(m=>m.visible)||camera.isOrthographicCamera)return false;
  if(id!==preset){
   preset=id;
   const [surface,up,down,main,soft,intensity]=lighting[id];
   material.color.setHex(surface);sky.color.setHex(up);sky.groundColor.setHex(down);
   key.color.setHex(main);fill.color.setHex(soft);scene.environmentIntensity=intensity
  }
  // Temporary clothing visibility changes the casters without editing the pose.
  // A card capture also returns to the dressed state for just one draw.
  if(lastBodyOnly!==bodyOnly){lastBodyOnly=bodyOnly;shadowPose=-1}
  const sole=!bodyOnly&&shoes?.node.visible&&shoes.meshes.some(m=>m.visible)?shoes:base;
  if(lastPose!==a.poseRevision||lastSole!==sole){
   lastPose=a.poseRevision;
   l.getWorldPosition(left);r.getWorldPosition(right);
   if(lastSole!==sole){
    lastSole=sole;
    points=supports(sole.meshes,left,right)
   }
   let y=Infinity;
   for(const {mesh,i} of points){
    mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld);
    y=Math.min(y,v.y)
   }
   if(!Number.isFinite(y))return false;
   disk.position.copy(left).lerp(right,.5);
   // The soles leave the floor during the creator's short jump. Subtract
   // their animated lift so the platform stays under the character.
   const lift=a.doc.clip&&!a.mixer&&base.groundLift?
    base.groundLift*base.names.get('cf_j_hips').parent.matrixWorld.elements[5]:0;
   disk.position.z+=.045;disk.position.y=y-lift-.0305
  }
  if(!points.length||camera.position.y<=disk.position.y+.03)return false;
  if(!disk.geometry.boundingBox)disk.geometry.computeBoundingBox();
  camera.updateMatrixWorld();
  disk.updateMatrixWorld();
  clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  bounds.copy(disk.geometry.boundingBox).applyMatrix4(disk.matrixWorld);
  if(!frustum.setFromProjectionMatrix(clip).intersectsBox(bounds))return false;
  if(!room){
   const pmrem=new T.PMREMGenerator(renderer),env=new RoomEnvironment();
   try{room=pmrem.fromScene(env,.04);scene.environment=room.texture}
   finally{env.dispose();pmrem.dispose()}
  }
  key.castShadow=a.doc.light.shadowMode!=='none';
  key.position.set(2.5,5,3.5).applyMatrix3(basis);
  fill.position.set(-3,2.5,-2.5).applyMatrix3(basis);
  key.shadow.autoUpdate=false;
  key.shadow.needsUpdate=key.castShadow&&(shadowPose!==a.poseRevision||!shadowDirection.equals(key.position));
  if(key.shadow.needsUpdate){
   casters.clear();
   a.group.traverseVisible(m=>{
    if(!m.isMesh)return;
    let proxy=proxies.get(m);
    if(!proxy){
     proxy=m.isSkinnedMesh?new T.SkinnedMesh(m.geometry,shadowOnly):new T.Mesh(m.geometry,shadowOnly);
     proxy.matrixAutoUpdate=proxy.matrixWorldAutoUpdate=false;
     proxy.frustumCulled=false;proxy.castShadow=true;
     proxies.set(m,proxy)
    }
    proxy.geometry=m.geometry;proxy.matrixWorld.copy(m.matrixWorld);
    proxy.morphTargetInfluences=m.morphTargetInfluences;
    if(m.isSkinnedMesh){
     proxy.skeleton=m.skeleton;
     proxy.bindMatrix.copy(m.bindMatrix);proxy.bindMatrixInverse.copy(m.bindMatrixInverse)
    }
    casters.add(proxy)
   })
  }
  return true
 }
 // Three collects the colour list before projecting the shadow casters.
 // Expose the proxies only when this light builds its shadow frustum so
 // the colour pass never submits a second copy of the entire character.
 const casters=new T.Group(),proxies=new WeakMap();
 const shadowOnly=shadowOnlyMaterial();
 casters.visible=false;
 const updateShadow=key.shadow.updateMatrices.bind(key.shadow);
 key.shadow.updateMatrices=(...args)=>{
  updateShadow(...args);
  casters.visible=true
 };
 scene.add(casters);
 // SVS has already composited the character into the default framebuffer.
 // Apply the reference ACES pass only to visible platform pixels. MToon can
 // use the normal depth test against its live character meshes.
 const coverage={value:null},masked={value:false};
 material.transparent=true;
 maskPedestal(material,coverage,masked);
 function draw(camera,portrait=null){
  masked.value=!!portrait;coverage.value=portrait;material.depthTest=!portrait;
  const {autoClear,toneMapping,toneMappingExposure,shadowMap}=renderer;
  const {autoUpdate,enabled}=shadowMap;
  try{
   renderer.autoClear=false;shadowMap.enabled=key.castShadow;shadowMap.autoUpdate=true;
   renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
   renderer.render(scene,camera);
   if(key.castShadow){shadowPose=lastPose;shadowDirection.copy(key.position)}
  }finally{
   casters.visible=false;casters.clear();coverage.value=null;
   Object.assign(renderer,{autoClear,toneMapping,toneMappingExposure});
   Object.assign(shadowMap,{autoUpdate,enabled})
  }
 }
 function invalidate(){room?.dispose();room=null;shadowPose=-1}
 return {prepare,draw,invalidate,dispose(){
  invalidate();shadowOnly.dispose();key.shadow.dispose();material.dispose();disk.geometry.dispose()
 }}
}
