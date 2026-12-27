// This shader variant has no dedicated gloss register for the local layer.
// Keep zero delta at the original preset and reuse the sampled UV1 coverage.
export function localSkinGloss(material,delta){
 const u=material.uniforms;
 if(!u.caLocalGloss){
  const previous=material.onBeforeCompile;
  u.caLocalGloss={value:0};
  material.onBeforeCompile=(shader,renderer)=>{
   previous.call(material,shader,renderer);
   const anchor='float limit=max(0.,1.-max(weight,attenuation));';
   const sample='vec4 a=texture(localA,address);';
   if(!shader.fragmentShader.includes(sample)||!shader.fragmentShader.includes(anchor))return;
   shader.fragmentShader=shader.fragmentShader
    .replace('vec3 bodyColor(', 'uniform float caLocalGloss;\nfloat caLocalCoverage;\nvec3 bodyColor(')
    .replace(sample,sample+' caLocalCoverage=a.a*(1.-red);')
    .replace(anchor,'hi=max(0.,hi+caLocalGloss*caLocalCoverage*pow(max(0.,dot(n,normalize(V+L))),32.));\n'+anchor)
  }
 }
 u.caLocalGloss.value=Number.isFinite(delta)?delta:0
}
