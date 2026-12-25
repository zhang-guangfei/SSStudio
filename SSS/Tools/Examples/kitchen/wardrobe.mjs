import * as T from 'three'
import {dress} from './clothing.mjs'

function shadeSkin(m,face) {
  m.roughness=face?.69:.58
  // Diffuse wrap on skin only. Keep the PBR specular lobe and real shadowing.
  m.customProgramCacheKey=()=>face?'portrait':'skin'
  m.onBeforeCompile=shader=>{
    const chunk=T.ShaderChunk.lights_physical_pars_fragment.replace(
      'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      'float wrap = smoothstep(-'+(face?'0.68':'0.31')+', 1.16, dot(geometryNormal, directLight.direction)); reflectedLight.directDiffuse += wrap * directLight.color * BRDF_Lambert(material.diffuseColor);')
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_pars_fragment>',chunk)
    if(face){
      shader.vertexShader='varying vec3 faceCoord;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nfaceCoord = position;')
      shader.fragmentShader='varying vec3 faceCoord;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 blush=(vec2(abs(faceCoord.x),faceCoord.y)-vec2(.053,.026))/vec2(.032,.018);
        diffuseColor.rgb*=mix(vec3(1.),vec3(1.03,.84,.835), exp(-dot(blush,blush)));
      `)
    }
  }
}
export function costume(root){
  root.traverse(o=>{
    if(!o.isMesh)return
    const m=o.material, n=o.name
    o.castShadow=!m.isMeshBasicMaterial
    o.receiveShadow=true
    if(n==='cf_O_face'){
      const {normal,position}=o.geometry.attributes
      const v=new T.Vector3(),v2=v.clone()
      for(let i=0;i<normal.count;i++){
        v.fromBufferAttribute(position,i)
        v.set(v.x*.81,(v.y-.064)*.7,v.z+.035).normalize()
        v2.fromBufferAttribute(normal,i)
        v2.lerp(v,.57).normalize()
        normal.setXYZ(i,...v2)
      }
      shadeSkin(m,true)
    }else if(n==='o_body'){
      shadeSkin(m,false)
      m.normalScale.setScalar(.24)
    }else if(n.startsWith('hair_')){
      if(n.endsWith('line')){o.visible=false;return}
      m.roughness=.46
      m.onBeforeCompile=shader=>{
        shader.vertexShader='varying vec3 strand;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nstrand=position;')
        shader.fragmentShader='varying vec3 strand;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
          #include <map_fragment>
          float base=diffuseColor.r;
          float band=exp(-pow(abs((strand.y-.146-.8*strand.x*strand.x)*82.),2.));
          vec3 rose=mix(vec3(.59,.25,.256),vec3(.98,.55,.59),1.-smoothstep(-.032,.212,strand.y));
          diffuseColor.rgb=rose*clamp(base*3.1+.43,.5,1.)+vec3(.21,.108,.085)*band*clamp(base*4.,.05,1.);
        `)
      }
    }else if(n.includes('tshirt')){
      m.normalScale.setScalar(.59)
      m.onBeforeCompile=shader=>{
        shader.vertexShader='varying float sleeve;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsleeve=abs(position.x);')
        shader.fragmentShader='varying float sleeve;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
          #include <map_fragment>
          float aa=max(fwidth(sleeve),.0003);
          float stripes=1.-smoothstep(.003-aa,.003+aa,abs(abs(sleeve-.218)-.0058));
          diffuseColor.rgb*=mix(vec3(.0296,.063,.15),vec3(.78,.84,.92),stripes);
        `)
      }
    }else if(n.includes('hitomi')){
      m.color.set(0xf2eded)
      m.onBeforeCompile=s=>{
        s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
          #include <map_fragment>
          vec3 rgb=diffuseColor.rgb;
          float chroma=max(rgb.r,max(rgb.g,rgb.b))-min(rgb.r,min(rgb.g,rgb.b));
          diffuseColor.rgb=mix(rgb,vec3(.43,.58,.78)*(rgb.r*.56+rgb.b*.43),smoothstep(.027,.24,chroma)*(1.-smoothstep(.34,.85,min(rgb.g,rgb.b))));
        `)
      }
    }
  })
  dress(root)
}
