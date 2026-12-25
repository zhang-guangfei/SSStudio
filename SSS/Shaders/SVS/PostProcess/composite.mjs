// The film curve cannot produce pure white or a deep charcoal. Composite on
// a neutral plate near the selected swatch and replace only its uncovered
// contribution in the final pass, preserving antialiased edges and bloom.
// Values are linear neutral inputs and their calibrated Beautify outputs.
export const bright={input:[.87,.87,.87],output:.845603};
export const dark={input:[.013,.013,.013],output:.03498};
export const finalFragment=`precision highp float;
uniform highp sampler2D image,studio,coverage;
uniform float exposure,neutral;
out vec4 pixel;
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 vec3 color=texelFetch(image,p,0).rgb;
 if(neutral>0.){
  float uncovered=1.-clamp(texelFetch(coverage,p,0).a,0.,1.);
  color+=uncovered*(texelFetch(studio,p,0).rgb-vec3(neutral));
 }
 vec3 linear=max(vec3(0.),color*exposure);
 vec3 encoded=mix(12.92*linear,1.055*pow(linear,vec3(1./2.4))-.055,step(vec3(.0031308),linear));
 pixel=vec4(encoded,1.);
}`;
