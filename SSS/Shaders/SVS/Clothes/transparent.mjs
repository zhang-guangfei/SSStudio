import * as T from 'three';

// 18_ShaderValidation/Variants/Transparent. PS97 of 0483 has its own cb4,
// texture transforms, continuous coverage and render state. Its only registered
// material has no liquid-region inputs. RGB shares the delivery lighting helpers.
const surfaceEntry=`
uniform vec4 legwear[24];
vec2 lwUV(int i){return st0*legwear[i].xy+legwear[i].zw;}
float lwCoverage(float p){
 const int ranks[16]=int[16](1,9,3,11,13,5,15,7,4,12,2,10,16,8,14,6);
 ivec2 cell=ivec2(mod(vec2(gl_FragCoord.x,screenSize.y-gl_FragCoord.y),4.));
 float d=step(float(ranks[cell.x+4*cell.y])/16.,m[18].x);
 vec2 uv=mix(st0,st1,legwear[20].y)*legwear[4].xy+legwear[4].zw;
 vec3 top=texture(maskTop,uv).rgb,bot=texture(maskBot,uv).rgb;
 float a=roundEven(legwear[20].z),b=roundEven(legwear[23].z);
 float va=min(cs(max(a,2.-top.g)-1.),max(a,1.-max(top.r,bot.b)));
 float vb=min(cs(max(b,2.-bot.g)-1.),max(b,1.-max(top.b,bot.r)));
 float q=p;
 if(legwear[17].z!=0.){
  float h=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   if(x!=0||y!=0)h=max(h,texture(composite,st0+.0018*m[21].z*vec2(x,y)).a);
  }
  q=max(roundEven(2.*h-1.45),textureLod(composite,st0,0.).a);
  q=mix(q,roundEven(q),legwear[19].w);
 }
 return min(mix(p,q,legwear[17].z),d*roundEven(min(va,vb)));
}
void main(){
 vec4 base=texture(composite,lwUV(12)),d=texture(detail1,lwUV(16));
 float original=base.a;
 if(legwear[23].x!=0.){
  vec3 z=texture(region,lwUV(15)).rgb;
  base*=mix(mix(mix(legwear[11],legwear[10],z.r),legwear[8],z.g),legwear[9],z.b);
 }
 float p=min(mix(original,roundEven(original),legwear[19].w),base.a);
 float alpha=lwCoverage(p);
 if(alpha<legwear[17].y)discard;
 vec4 t=texture(clothNormal,lwUV(6));
 vec2 xy=2.*vec2(t.r,1.-t.g)-1.;
 vec3 world=mat3(T,B,N)*vec3(xy,sqrt(max(0.,1.-dot(xy,xy))));
 vec3 n=normalize(world),V=normalize(camera-P),C=base.rgb;
 #ifdef SVS_CAP
 vec2 at=(cameraRotation*n).xy*.5+.5;
 vec3 mask=texture(capMask,lwUV(7)).rgb;
 C=clothCap(C,texture(cap1,at),mask.r*legwear[21].z);
 C=clothCap(C,texture(cap2,at),mask.g*legwear[21].y);
 C=clothCap(C,texture(cap3,at),mask.b*legwear[20].x);
 #endif
 float nd=dot(n,normalize(sun)),bias=1.-d.g*legwear[1].z;
 float u=cs(cs(nd)*bias),v=cs(cs(.5*(.8*nd+n.y)+.3)*bias);
 float raw=max(texture(ramp,vec2(u)).g*legwear[1].x,texture(ramp,vec2(v)).b*legwear[18].z*legwear[1].y)+d.g*legwear[1].w;
 float gate=mix(1.,(1.-d.g)*(1.-raw),legwear[18].w);
 float vis=visibility*shadowFactor(worldToAtlas(P,splitFor(P)));
 vec3 E=irradiance(world),surf=clamp(C,0.,.95);
 float curve=.5*smoothstep(.05,.1,pow(max(.0001,1.-dot(world,V)),10.));
 vec3 rim=curve*clamp(energy,0.,1.)*(.85*E+.15)*(.5*surf+.5)*legwear[19].z;
 vec3 lit=surf*(clothLit(C,E,energy,vis,raw,d.g)+clamp(localLight(n,P),0.,1.+99.*(1.-d.g)))+gate*rim;
 vec3 ink=clamp(mix(C,legwear[3].rgb,.2+.8*legwear[21].x),0.,.95);
 lit=clothWetFinish(lit,clothProbe(world,V,1.-d.g),1.-d.g);
 lit=mix(lit,mix(ink,lit,p),legwear[17].z);
 pixel=vec4(clamp(mix(lit,d.r*ink,d.r),0.,.95),alpha);
}
`;
export function installTransparent(pass,spec){
 const {surface,ink,caster}=pass.materials;
 if(spec.transparent?.length!==96||!spec.transparent.every(Number.isFinite)||!Number.isFinite(spec.threshold))
  throw Error('SVS 0483 · invalid PS97 parameters');
 pass.uniforms.legwear={value:new Float32Array(spec.transparent)};
 pass.uniforms.cutShadow={value:spec.threshold};
 const replaceEntry=(material,body)=>{
  const i=material.fragmentShader.lastIndexOf('void main()');
  if(i<0)throw Error('SVS 0483 · incompatible ClothPass');
  material.fragmentShader=material.fragmentShader.slice(0,i)+body;
  material.needsUpdate=true
 };
 replaceEntry(surface,surfaceEntry);
 replaceEntry(caster,`uniform float cutShadow;
 void main(){
  if(texture(composite,st0).a<cutShadow)discard;
  depthReadback=vec4(vec3(1.-gl_FragCoord.z),1.);
 }`);
 surface.name='SVS 0483 / 97 legwear';
 caster.side=surface.side=T.FrontSide;
 for(const mat of [surface,ink])Object.assign(mat,{
  transparent:true,premultipliedAlpha:false,blending:T.CustomBlending,
  blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,blendEquation:T.AddEquation,
  blendSrcAlpha:T.SrcAlphaFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,blendEquationAlpha:T.AddEquation,
  depthWrite:true,depthTest:true,depthFunc:T.LessEqualDepth
 })
}
