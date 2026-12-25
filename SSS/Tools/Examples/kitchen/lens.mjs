import * as T from 'three'

// Run all optical effects in linear light. The geometry pass shares its depth
// buffer with the lens, so lashes, moving hair and the whisk occlude correctly.
export function createLens(renderer,camera){
  const color=renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType
  const target=new T.WebGLRenderTarget(1,1,{
    type:color, samples:4, depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType)
  })
  const screen=new T.Scene()
  const ortho=new T.OrthographicCamera(-1,1,1,-1,0,2)
  const uniforms={
    picture:{value:target.texture}, depth:{value:target.depthTexture},
    pixel:{value:new T.Vector2()}, focus:{value:1.71},
    clip:{value:new T.Vector2(camera.near,camera.far)}, focal:{value:1}
  }
  const material=new T.ShaderMaterial({
    depthWrite:false,depthTest:false,uniforms,
    vertexShader:`
      varying vec2 st;
      void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 st;
      uniform sampler2D picture,depth;
      uniform vec2 pixel,clip;
      uniform float focus,focal;
      float distanceAt(vec2 coord){
        float d=textureLod(depth,coord,0.).x;
        return clip.x*clip.y/(clip.y-d*(clip.y-clip.x));
      }
      const mat2 stepAngle=mat2(-.737369,.67549,-.67549,-.737369);
      // Estimate a local tangent from the least discontinuous depth differences.
      float slope(vec2 delta, float z){
        float l=z-distanceAt(st-delta), r=distanceAt(st+delta)-z;
        return abs(l)<abs(r)?l:r;
      }
      float occlusion(float z,vec2 dir){
        vec2 slopePx=vec2(slope(vec2(pixel.x,0.),z),slope(vec2(0.,pixel.y),z));
        float radius=min(58.,.044*focal/z);
        float ao=0.;
        for(int i=1;i<=22;i++){
          float f=float(i)/22.;
          vec2 off=dir*(1.1+f*f*radius);
          float diff=z-distanceAt(st+pixel*off);
          float len=length(off)*z/focal;
          float along=diff+clamp(dot(slopePx,off),-len,len);
          ao+=smoothstep(.00045,.001+len*.86,along)*(1.-smoothstep(.021,.082,abs(diff)));
          dir=stepAngle*dir;
        }
        return clamp(1.-ao*.044,.49,1.);
      }
      vec3 bokeh(float z,float radius,vec2 dir) {
        vec3 accum=texture2D(picture,st).rgb;
        if(radius<.38)return accum;
        float total=1.;
        for(int i=0;i<40;i++){
          float size=sqrt((float(i)+.55)/40.);
          vec2 sampleAt=st+dir*size*radius*pixel;
          float other=distanceAt(sampleAt);
          float w=mix(smoothstep(-.22,-.018,other-z),1.,smoothstep(.16,.31,other-focus));
          vec3 rgb=textureLod(picture,sampleAt,0.).rgb;
          w*=1.+.34*clamp(dot(rgb,vec3(.21,.69,.10))-.48,0.,1.);
          accum+=w*rgb;
          total+=w;
          dir=stepAngle*dir;
        }
        return accum/total;
      }
      void main(){
        float z=distanceAt(st);
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        vec2 ray=vec2(cos(grain*6.283185),sin(grain*6.283185));
        float delta=z-focus;
        float radius=min(.012, .028*max(0.,abs(delta)-(delta>0.?.097:.177))/z)/pixel.y;
        vec3 rgb=bokeh(z,radius,ray);
        float ao=mix(occlusion(z,ray),1.,smoothstep(1.7,6.,radius));
        rgb*=mix(vec3(1.),vec3(ao),vec3(.80,.98,1.));
        float far=smoothstep(.24,.71,delta);
        rgb*=1.-far*(.23+.19*smoothstep(.22,.97,st.y));
        vec2 p=st-.5;
        rgb*=1.025-.48*dot(p,p);
        float l=dot(rgb,vec3(.2126,.7152,.0722));
        rgb=mix(vec3(l),rgb,.908-.064*far);
        rgb*=vec3(1.,1.006,1.036);
        rgb+=vec3(.009,.011,.017)*(1.-smoothstep(0.,.31,l));
        gl_FragColor=vec4(rgb,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb+=(grain-.5)*.009;
      }
    `
  })
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),material)
  plane.frustumCulled=false
  screen.add(plane)
  const size=new T.Vector2()
  return (scene,focus)=>{
    renderer.getDrawingBufferSize(size)
    target.setSize(size.x,size.y)
    uniforms.pixel.value.set(1/size.x,1/size.y)
    uniforms.focus.value=focus
    uniforms.focal.value=size.y*camera.projectionMatrix.elements[5]*.5
    renderer.setRenderTarget(target)
    renderer.render(scene,camera)
    renderer.setRenderTarget(null)
    renderer.render(screen,ortho)
  }
}
