import {DataTexture,LinearFilter} from 'three';

// mt_ramp[000_00]: ID 1/2/3/4 -> jm_lamp_04/05/06/00.
// The delivery already contains the exact 04 and 05 textures. 06 is
// sampled only at (u,u), so retain its linear G/B profile every 16 texels.
const green=[246,244,242,240,237,234,230,228,224,219,215,210,205,200,194,190,183,177,172,166,160,153,148,142,135,129,123,117,111,105,99,92,86,81,75,69,64,58,53,47,44,38,34,30,26,23,19,16,14,12,10,8,6,5,4,3,2,2,1,1,1,0,0,0,0];
const blue=[255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,253,250,248,245,241,238,234,230,222,213,204,193,183,171,160,147,135,123,111,99,90,81,74,65,57,49,42,36,28,23,16,11,7,4,1,1,1,0,0,0,0,0,0,0,0,0,0,0];
function profile(soft){
 const n=soft?1024:2,bytes=new Uint8Array(n*4);
 for(let i=0;i<n;i++){
  const j=i>>4,t=(i&15)/16;
  if(soft){
   bytes[i*4+1]=Math.round(green[j]*(1-t)+green[j+1]*t);
   bytes[i*4+2]=Math.round(blue[j]*(1-t)+blue[j+1]*t)
  }
  bytes[i*4+3]=255
 }
 const texture=new DataTexture(bytes,n,1);
 texture.name=soft?'jm_lamp_06 profile':'jm_lamp_00';
 texture.magFilter=texture.minFilter=LinearFilter;texture.needsUpdate=true;
 return texture
}
export function lampSet(maps,owned){
 const find=part=>[...maps].find(([name])=>name.includes(part))?.[1];
 const soft=profile(true),none=profile(false);
 owned.add(soft);owned.add(none);
 return {sharp:find('/jm_lamp_04__'),blur:find('neck11/'),soft,none}
}

// The hard lamp switches G at texel 350 and has no B lobe. Preserve
// the texture at close range and cover a pixel at grazing incidence.
export function skinLamp(material,sharp){
 const u=material.uniforms;
 if(!u.caSharpLamp){
  u.caSharpLamp={value:false};
  material.onBeforeCompile=shader=>{
   const src=shader.fragmentShader;
   const anchor='float compareAt(';
   if(!src.includes(anchor)||!src.includes('texture(lamp,vec2(u)).g'))throw Error('SVS 皮肤明暗程序不兼容');
   shader.fragmentShader=src.replaceAll('texture(lamp,vec2(u)).g',
    'caLampGreen(u,texture(lamp,vec2(u)).g)').replace(anchor,`
    uniform bool caSharpLamp;
    float caLampGreen(float u,float sampleG){
      if(!caSharpLamp)return sampleG;
      float pixel=fwidth(u);
      float w=max(.5*pixel,.5/1024.);
      float filtered=1.-smoothstep(350./1024.-w,350./1024.+w,u);
      return mix(sampleG,filtered,smoothstep(1./1024.,2./1024.,pixel));
    }
    `+anchor)
  }
 }
 u.caSharpLamp.value=sharp
}
