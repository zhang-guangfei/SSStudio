// Static front view of the submitted 00 head. Forward pass channel evidence:
// 14_FaceShaderStudy/Eyes/lif_main_{eye,eyebrow,eyelash_up,eyelid}.
// Normalized slider -> iris size/position and highlight placement are fitted
// to the submitted GLB. The baked maps omit view parallax, dither and shadows.
const {PNG}=require('pngjs');
const {eyeMap}=require('../../Core/Engine/Face/eye-layers.mjs');
module.exports=function eyeMaps(read,f){
 const load=key=>PNG.sync.read(read(key==='grade'?'white':key));
 return Object.fromEntries(['brow','lashes','lid','left','right'].map(k=>[k,PNG.sync.write(eyeMap(k,load,f))]))
}
