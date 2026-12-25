// 18_ShaderValidation/Variants/Socks, LIF/lif_main_cloth_socks 0524 PS138.
// Only the forward fragment pass changes. Create, skinning, outlines and
// shadow casters still use the host cloth pipeline and its 0547 register layout.
// sock[] is the unmodified 21-row PS138 layout. The host updates the equivalent
// wetness, dither and outline width in m[] when the user edits the preview.
const forward=`
uniform vec4 sock[21];
vec2 sockUV(int row){return st0*sock[row].xy+sock[row].zw;}

float sockCoverage(){
    const int rank[16]=int[16](1,9,3,11,13,5,15,7,4,12,2,10,16,8,14,6);
    ivec2 p=ivec2(mod(vec2(gl_FragCoord.x,screenSize.y-gl_FragCoord.y),4.));
    float dither=step(float(rank[p.x+4*p.y])/16.,m[18].x);
    vec2 uvMask=mix(st0,st1,sock[17].x)*sock[1].xy+sock[1].zw;
    vec3 top=texture(maskTop,uvMask).rgb,bot=texture(maskBot,uvMask).rgb;
    float a=roundEven(sock[17].y),b=roundEven(sock[16].w);
    float va=min(cs(max(a,2.-top.g)-1.),max(a,1.-max(top.r,bot.b)));
    float vb=min(cs(max(b,2.-bot.g)-1.),max(b,1.-max(top.b,bot.r)));
    // Unlike the RGB lookup, PS138 measures coverage in untransformed UV0.
    float centerAlpha=textureLod(composite,st0,0.).a,largest=0.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        if(x!=0||y!=0)largest=max(largest,texture(composite,st0+.0018*m[21].z*vec2(x,y)).a);
    }
    return min(max(roundEven(2.*largest-1.45),centerAlpha),dither*roundEven(min(va,vb)));
}
void main(){
    vec4 n=texture(clothNormal,sockUV(13));
    // The standardized normal map already holds R*A and 1-G.
    vec2 xy=2.*vec2(n.r,1.-n.g)-1.;
    vec3 rawN=mat3(T,B,N)*vec3(xy,sqrt(max(0.,1.-dot(xy,xy))));
    vec3 normalWS=normalize(rawN),V=normalize(camera-P);
    vec2 d=texture(detail1,sockUV(0)).rg;
    vec4 base=texture(composite,sockUV(11));
    vec3 C=base.rgb;
    if(sock[20].y!=0.){
        vec3 zone=texture(region,sockUV(8)).rgb;
        C*=mix(mix(mix(sock[10].rgb,sock[14].rgb,zone.r),sock[7].rgb,zone.g),sock[6].rgb,zone.b);
    }
    float nd=dot(normalWS,normalize(sun)),bias=1.-d.g*sock[4].z;
    float u=cs(cs(nd)*bias),v=cs(cs(.5*(.8*nd+normalWS.y)+.3)*bias);
    float raw=max(texture(ramp,vec2(u)).g*sock[4].x,
                  texture(ramp,vec2(v)).b*sock[18].w*sock[4].y)+max(d.g,0.)*sock[4].w;
    float free=1.-d.g,gate=mix(1.,free*(1.-raw),sock[18].z);
    vec3 coords=splitInVertex?shadowFromVertex:worldToAtlas(P,splitFor(P));
    float vis=visibility*shadowFactor(coords);
    vec3 E=irradiance(rawN),surf=clamp(C,0.,.95);
    float curve=.5*smoothstep(.05,.1,pow(max(.0001,1.-dot(rawN,V)),10.));
    vec3 rim=curve*clamp(energy,0.,1.)*(.85*E+.15)*(.5*surf+.5)*float(gl_FrontFacing)*sock[19].y;
    // clothLit reads the equivalent shadow fields bound by material name in m.
    vec3 lit=surf*(clothLit(C,E,energy,vis,raw,d.g)+clamp(localLight(normalWS,P),0.,1.+99.*free))+gate*rim;
    vec3 ink=clamp(mix(lit,sock[2].rgb,.2+.8*sock[17].w),0.,.95);
    vec3 wet=clothWetFinish(lit,clothProbe(rawN,V,free),free);
    vec3 color=sock[16].z!=0.?mix(ink,wet,base.a):wet;
    float alpha=sockCoverage();
    if(alpha<.5)discard;
    pixel=vec4(clamp(mix(color,d.r*ink,d.r),0.,.95),alpha);
}
`;

export function installSocks(pass,spec){
 const surface=pass.materials.surface,src=surface.fragmentShader;
 const entry=src.lastIndexOf('void main()');
 if(entry<0||!src.includes('vec3 clothLit(')||!src.includes('vec3 clothWetFinish('))
  throw new Error('SVS 0524 · incompatible ClothPass');
 if(spec.socks?.length!==88||!spec.socks.every(Number.isFinite))
  throw new Error('SVS 0524 · invalid PS138 parameters');
 surface.uniforms.sock={value:new Float32Array(spec.socks.slice(0,84))};
 surface.name='SVS 0524 / 138 socks';
 surface.fragmentShader=src.slice(0,entry)+forward;
 surface.needsUpdate=true
}
