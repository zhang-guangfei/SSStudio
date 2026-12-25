const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {inflateSync}=require('node:zlib');
const {PNG}=require('pngjs');
const {skinPixels}=require('../../Core/Engine/Body/skin.mjs');

module.exports=function skin(lib,standard,asset,body){
 const {styles,textures,layers}=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/skin-0000.json'),'utf8'));
 function layer(id){
  assert.match(id,/^[a-f0-9]{64}\.deflate$/);
  const bytes=fs.readFileSync(path.join(lib,'standard/textures',id));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),id.slice(0,64));
  return bytes
 }
 const ref=styles[body.detailId],source=k=>textures[k].bundle+'/'+k;
 assert.equal(ref.id,1);
 const png=PNG.sync.write({width:2048,height:2048,data:Buffer.from(skinPixels(inflateSync(layer(layers)),inflateSync(layer(ref.mask)),body))});
 const map=asset('00-skin.png','texture',png,['cf_t_body00md',ref.source+'md2','t_jm_body_line_exp_01'].map(source));
 for(const s of styles)if(s.normal){
  assert.equal(s.normal,asset(s.source+'nm.png','texture',standard('textures',s.normal),[source(s.source+'nm')]));
  s.mask=layer(s.mask).toString('base64')
 }
 return {material:{role:'skin',roughness:.94,map,normalMap:ref.normal,normalScale:.72,color:body.skinMainColor},
  options:{map,styles,layers:layer(layers).toString('base64')}}
}
