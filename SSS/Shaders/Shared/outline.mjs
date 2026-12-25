import * as T from 'three';

// Inverted hull in screen space. This draw is kept outside the asset graph
// and uses the current skin and morph transforms, including animated poses.
export function outlinePass(){
 const width={value:new T.Vector2()},viewport=new T.Vector2(),masks=new Map();
 const hidden=new T.MeshBasicMaterial({visible:false});
 function compile(s){
  s.uniforms.caOutline=width;
  // MeshBasic omits the normal path on unskinned meshes. Undo the sign
  // of FLIP_SIDED after Three applies the skin, morph and instance matrices.
  s.vertexShader='uniform vec2 caOutline;\n'+s.vertexShader
   .replace('#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )','#if 1')
   .replace('#include <project_vertex>',`
   #include <project_vertex>
   vec2 edgeDir=-transformedNormal.xy / max(1.e-6,length(transformedNormal));
   gl_Position.xy += edgeDir / max(0.23, length(edgeDir)) * caOutline * gl_Position.w;
   gl_Position.z += .000012 * gl_Position.w;
  `);
  // Keep the surface alpha (including alphaMap and the chosen UV channel)
  // but never multiply ink RGB by fabric colours or vertex tint.
  s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
   #include <alphatest_fragment>
   diffuseColor.rgb=diffuse;
  `)
 }
 function hull(){
  const m=new T.MeshBasicMaterial({color:'#463647',side:T.BackSide,depthWrite:false});
  m.onBeforeCompile=compile;return m
 }
 const opaque=hull();
 function release({target:src}){
  src.removeEventListener('dispose',release);
  masks.get(src).dispose();masks.delete(src)
 }
 function ink(src){
  // Transparent decals and lenses must not fill with opaque ink.
  if(!src?.visible||src.transparent||src.caSkipOutline)return hidden;
  if(!src.alphaTest)return opaque;
  let m=masks.get(src);
  if(!m){
   m=hull();masks.set(src,m);src.addEventListener('dispose',release)
  }
  const map=src.map??null,alphaMap=src.alphaMap??null;
  if(m.map!==map||m.alphaMap!==alphaMap||m.vertexColors!==src.vertexColors){
   m.map=map;m.alphaMap=alphaMap;m.vertexColors=src.vertexColors;m.needsUpdate=true
  }
  m.alphaTest=src.alphaTest;m.opacity=src.opacity;
  return m
 }
 return {dispose(){
  for(const target of masks.keys())release({target});
  opaque.dispose();hidden.dispose()
 },draw(renderer,scene,camera,assembly){
  renderer.render(scene,camera);
  const size=assembly.doc?.light.outline;
  if(!size||assembly.wireframe)return;
  const restore=[],old=scene.overrideMaterial,clear=renderer.autoClear,auto=renderer.shadowMap.autoUpdate;
  try{
   renderer.getSize(viewport);
   width.value.set(2*size/viewport.x,2*size/viewport.y);
   scene.traverseVisible(obj=>{
    if(!obj.isMesh&&!obj.isLine&&!obj.isPoints)return;
    const source=obj.material;
    restore.push([obj,source]);
    obj.material=!obj.isMesh||!obj.geometry?.attributes.normal?hidden:
     Array.isArray(source)?source.map(ink):ink(source)
   });
   renderer.autoClear=false;renderer.shadowMap.autoUpdate=false;scene.overrideMaterial=null;
   renderer.render(scene,camera)
  }finally{
   for(const [obj,source] of restore)obj.material=source;
   renderer.autoClear=clear;renderer.shadowMap.autoUpdate=auto;scene.overrideMaterial=old
  }
 }}
}
