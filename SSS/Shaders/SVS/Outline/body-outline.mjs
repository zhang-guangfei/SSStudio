import * as T from 'three';

// lif_main_skin_body 0418, ExtraPrePass VS 2. Expand *after* live morphs
// and skinning, before the world transform. The source UVs are bottom-up.
const vertexShader=`
uniform vec4 expressionST,detailST;
uniform sampler2D expressionMap,detailMap,dentMap;
uniform float lineWidth,dentPower;
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
void main(){
 #include <beginnormal_vertex>
 #include <begin_vertex>
 #include <morphnormal_vertex>
 #include <morphtarget_vertex>
 #include <skinbase_vertex>
 #include <skinnormal_vertex>
 #include <skinning_vertex>
 vec2 q=vec2(uv.x,1.-uv.y);
 float a=textureLod(expressionMap,q*expressionST.xy+expressionST.zw,0.).a;
 float mask=1.-textureLod(detailMap,q*detailST.xy+detailST.zw,0.).r;
 float dent=dentPower*textureLod(dentMap,q,0.).r;
 float w=(projectionMatrix*modelViewMatrix*vec4(transformed,1.)).w;
 float offset=min(w,.35)*.006*lineWidth*mask*(1.4*(a-.5)+.3);
 transformed+=objectNormal*mix(offset,-.006*dent,dent);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(transformed,1.);
}`;
// The registered body's _Line_power is 1. PS 5 then outputs just the
// clamped line colour. Clothing coverage is in the live index and depth.
const fragmentShader=`
uniform vec3 ink;
void main(){gl_FragColor=vec4(clamp(ink,0.,.95),1.);}`;

export function createBodyOutline(){
 const u={ink:{value:new T.Color()},expressionST:{value:new T.Vector4()},detailST:{value:new T.Vector4()},
  expressionMap:{value:null},detailMap:{value:null},dentMap:{value:null},lineWidth:{value:0},dentPower:{value:0}};
 const material=new T.ShaderMaterial({name:'SVS body outline',uniforms:u,vertexShader,fragmentShader,
  side:T.BackSide,blending:T.NoBlending,toneMapped:false,depthTest:true,depthWrite:true});
 let hull;
 function attach(scene,binding,resources,width){
  if(!(width>0))return;
  const row=binding.rows.find(r=>r.kind==='body');
  if(!row)return;
  const source=binding.object(row),m=row.mat;
  if(!hull){
   hull=new T.SkinnedMesh(source.geometry,material);
   hull.name='SVS body outline';hull.matrixAutoUpdate=false;hull.frustumCulled=false
  }
  hull.geometry=source.geometry;
  hull.matrix.copy(source.matrixWorld);hull.matrixWorldNeedsUpdate=true;
  hull.bindMode=source.bindMode;hull.skeleton=source.skeleton;
  hull.bindMatrix.copy(source.bindMatrix);hull.bindMatrixInverse.copy(source.bindMatrixInverse);
  hull.morphTargetInfluences=source.morphTargetInfluences;
  // Decode just the original Unity colour, never the mask or width registers.
  u.ink.value.fromArray(m,72).convertSRGBToLinear();
  u.expressionST.value.fromArray(m,0);u.detailST.value.fromArray(m,56);
  u.lineWidth.value=m[94]*(1+width);u.dentPower.value=m[95];
  u.expressionMap.value=resources.resolve(row.textures[8],true,row,8);
  u.detailMap.value=resources.resolve(row.textures[4],true,row,4);
  u.dentMap.value=resources.resolve(row.textures[10],false,row,10);
  scene.add(hull)
 }
 function detach(){hull?.removeFromParent()}
 function dispose(){detach();hull=null;material.dispose()}
 return {attach,detach,dispose}
}
