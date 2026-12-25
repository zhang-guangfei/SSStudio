import * as T from 'three';

export function shadowOnlyMaterial(){
 return new T.ShaderMaterial({
  vertexShader:'void main(){gl_Position=vec4(2.,2.,2.,1.);}',
  fragmentShader:'void main(){discard;}',depthWrite:false,colorWrite:false
 });
}

export function maskPedestal(material,coverage,masked){
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,{portraitCoverage:coverage,maskPortrait:masked});
  shader.fragmentShader='uniform highp sampler2D portraitCoverage; uniform bool maskPortrait;\n'+
   shader.fragmentShader.replace('#include <opaque_fragment>',`
    #include <opaque_fragment>
    if(maskPortrait)gl_FragColor.a*=1.-clamp(texelFetch(portraitCoverage,ivec2(gl_FragCoord.xy),0).a,0.,1.);
   `)
 };
}
