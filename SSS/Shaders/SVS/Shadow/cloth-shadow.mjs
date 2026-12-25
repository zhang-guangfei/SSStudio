import {Color} from 'three';
import {svsNeutral} from '../../../Core/Renderer/Lighting/light.mjs';

// Stage 18: _Lamp.G and _Lamp.B are two independent material bands.
// Stage 20: the cascade atlas supplies visibility, not the band shape.
// Keep the exact authored lookup for the calibrated (custom) setting.
// For the editor presets, use the measured half-height positions of the
// registered ramps. Some socks and shoes have no blue lobe. Reading the
// endpoint of the garment's own lamp keeps that lobe disabled.
const widths={sharp:.01,soft:.20,blur:.33};
const neutral=new Color(svsNeutral.shade);
const bands=`
uniform float caBandWidth,caShadowDensity;
uniform vec3 caShadowTint;
vec2 caClothBands(float u,float v){
    if(caShadowDensity==0.)return vec2(0.);
    if(caBandWidth==0.)return vec2(texture(ramp,vec2(u)).g,texture(ramp,vec2(v)).b);
    vec2 uv=vec2(u,v),center=vec2(350.,546.)/1024.;
    // Cover at least a pixel on a foreshortened fold without a new blur pass.
    vec2 width=max(vec2(caBandWidth),.5*fwidth(uv));
    return textureLod(ramp,vec2(0.),0.).gb*(1.-smoothstep(center-width,center+width,uv));
}
`;

// The three Forward variants use different register layouts. Adapt just
// their lamp samples and shared final shadow weight, leaving detail masks,
// normal mapping, garment-specific power, rim and alpha tests in place.
export function installClothShadow(surface){
 const src=surface.fragmentShader;
 const lookup=/float raw=max\(texture\(ramp,vec2\((u1?)\)\)\.g/g;
 const end='return mix(bright,mix(dark,m[10].rgb,k),w);';
 if(!src.includes(end)||!src.includes('texture(ramp,vec2(v'))
  throw Error('SVS · 服装阴影程序不兼容');
 surface.fragmentShader=src
  .replace(lookup,(_,u)=>'vec2 lamp=caClothBands('+u+','+u.replace('u','v')+'); float raw=max(lamp.x')
  .replace(/texture\(ramp,vec2\(v1?\)\)\.b/g,'lamp.y')
  .replace('vec3 clothLit(',bands+'vec3 clothLit(')
  .replaceAll('1.-raw)','1.-raw*min(1.,caShadowDensity))')
  .replace(end,`
    // Preserve the original upper range for fabrics that add detail after
    // saturation. Above neutral, deepen midtones without clipping solids.
    w*=caShadowDensity-max(0.,caShadowDensity-1.)*cs(w);
    return mix(bright,clamp(mix(dark,m[10].rgb,k)+caShadowTint,0.,1.),w);`)
  // ClothPass always pairs tent filtering with bilinear comparisons. The
  // hard variant needs only the nearest depth, and zero strength needs none.
  .replace('float hard=compareAt(ivec2(floor(p)),z);','')
  .replace('return filterLinear?mix(c.x,c.y,f.x):hard;', 'return mix(c.x,c.y,f.x);')
  .replace('tent5(q):compareShadow(q.xy,q.z);','tent5(q):compareAt(ivec2(floor(q.xy*shadowSize.zw)),q.z);')
  .replace('if(q.z<=0.||q.z>=1.)','if(shadowParams.x<=0.||q.z<=0.||q.z>=1.)');
 const tint=new Color(),u=surface.uniforms;
 u.caShadowTint={value:tint};
 u.caShadowDensity={value:1};
 u.caBandWidth={value:0};
 const original=u.ramp.value;
 let previous;
 return (light,lamp)=>{
  const {shade=svsNeutral.shade,stylize=svsNeutral.stylize,shadowMode}=light;
  if(shade!==previous){
   tint.set(shade);
   tint.setRGB(tint.r-neutral.r,tint.g-neutral.g,tint.b-neutral.b);
   previous=shade
  }
  u.ramp.value=lamp??original;
  u.caBandWidth.value=lamp?(shadowMode==='sharp' ? .5/1024 : 0):widths[shadowMode]??0;
  u.caShadowDensity.value=shadowMode==='none'?0:stylize/svsNeutral.stylize;
  return u.caShadowDensity.value>0
 }
}
