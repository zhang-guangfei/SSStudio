// Bake reversible per-garment triangle masks against the uploaded rest mesh.
// Only metadata is added to the working GLB. No vertex or UV is discarded.
const assert=require('node:assert/strict');
const {PNG}=require('pngjs');
const {preflight}=require('../../Core/IO/Models/models.mjs');
// Fit names are baked against an exact garment asset, including multi-mesh
// parts. Some have no mask at all (open swimwear / footwear).
const fits=new Map([
 ['o_shoes_03','sandal03'],['o_shoes_01','sneakers'],['o_cm_socks_00','sportSocks'],
 ['o_cf_top_tshirt00_a_out','tshirt'],['o_cf_bot_denim00','denim'],
 ['o_cf_top_suit2_a','suit'],['o_bot_tsk00_a','skirt'],
 ['o_bra_bikini00_a','swimTop'],['o_shorts_bikini00_a','swimBottom'],
 ['o_shoes_flipflops','flipflops'],
 ['o_cf_top_nosleeven_00','knit'],['o_top_shirts01','vest'],
 ['o_cf_top_jersey00_a','sport'],['o_cf_top_parker01a','hoodie'],
 ['o_top_blous00_t_a','blouse'],['o_top_ssg00_t_a','security'],
 ['o_cf_bot_pants_00','rolled'],['o_bra_a','inner'],['o_shorts_a','innerShorts'],['o_shoes_00','trainer'],
 ['o_shose_cusual','highTop'],['cf_o_loafer_00','loafer'],['o_cf_socks_heroine00','midSocks']
]);

module.exports=function coverage({body,clothes,rulesOnly=false}){
 const bytes=Buffer.from(body),doc=preflight(bytes),offset=20+bytes.readUInt32LE(12);
 const primitive=doc.meshes[0].primitives[0];
 assert.equal(doc.meshes[0].name,'o_body');
 function data(id,Type,width){
  const a=doc.accessors[id],v=doc.bufferViews[a.bufferView];
  assert.equal(a.componentType,Type===Float32Array?5126:5123);
  assert.ok(!v.byteStride||v.byteStride===width*Type.BYTES_PER_ELEMENT);
  return new Type(bytes.buffer,bytes.byteOffset+offset+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*width)
 }
 const pos=data(primitive.attributes.POSITION,Float32Array,3);
 const uv=data(primitive.attributes.TEXCOORD_0,Float32Array,2);
 const index=data(primitive.indices,Uint16Array,1);
 const triangles=index.length/3,rules=[];
 assert.equal(triangles,19382);
 for(const {slot,selection,asset,bytes:garment,mask} of clothes){
  const gltf=preflight(garment);
  const name=gltf.meshes[0].name,fit=fits.get(name);
  // Two registered sport jackets use the same Unity mesh name. Read the
  // sleeve length from this exact mesh to avoid clipping a shorter sleeve.
  const bounds=gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  if(gltf.meshes.length!==1&&!mask&&!fit)continue;
  const image=mask&&PNG.sync.read(Buffer.from(mask));
  const bits=Buffer.alloc(Math.ceil(triangles/8));
  const masked=i=>{
   if(!image)return false;
   const px=(v,size)=>Math.min(size-1,Math.max(0,Math.floor(v*size)));
   const x=px(uv[2*i],image.width),y=px(uv[2*i+1],image.height);
   return image.data[(x+y*image.width)*4+1]<128
  };
  // The supplied pants map only covers the waist. Extend it to the
  // measured inner cuff, leaving an overlap of intact skin at each edge.
  // Use the original rest positions so the same triangles stay attached
  // through changes of pose, height, and body shape.
  function inside(i){
   const x=Math.abs(pos[i*3]),y=pos[i*3+1],z=pos[i*3+2];
   switch(name){
    case 'o_cf_top_nosleeven_00':return y>1.1235&&y<1.18;
    case 'o_bot_tsk00_a':return y>.85&&y<1.086;
    case 'o_bot_sgtsk00_a':return y>.872&&y<1.089;
    case 'o_cf_socks_tundere00':return y<.423;
    case 'cf_o_loafer_00':return y<.056;
    case 'o_cf_top_suit2_a':return x>.145&&x<.398&&y>1.218||
      x<.035&&y>1.214&&y<1.274&&z>.055||
      x>.036&&x<.08&&y>1.34&&y<1.399&&z>-.075&&z<.005;
    case 'o_top_shirts01':return y>1.26&&y<1.397&&x>.086&&x<.25||
      x<.019&&y>1.29&&y<1.333&&z>.025;
    case 'o_top_ssg00_t_a':return y>1.06&&y<1.16||y>1.25&&y<1.398&&x>.13&&x<.25||
      x<.064&&y>1.22&&y<1.329&&z>.038;
    case 'o_top_blous00_t_a':return y>1.05&&y<1.16||y>1.25&&x>.143&&x<.522||
      x<.025&&y>1.33&&y<1.397&&z<-.006;
    case 'o_cf_top_parker01a':
    case 'o_cf_top_jersey00_a':return y>1.232&&x<bounds.max[0]-.013&&
      (x>.135||x>.061&&y<1.37&&z<.022);
    case 'o_cf_bot_slimjersey00':return y>.23&&y<1.073;
    case 'o_cf_bot_pants_00':return y>.828&&y<1.092;
    case 'o_cm_socks_02':return y<.093;
    case 'o_cf_socks_heroine00':return y<.139;
    case 'o_shose_cusual':return y<.1;
    case 'o_shoes_00':return y<.059;
    case 'o_cf_bot_denim01':return y>.126&&y<1.072;
    case 'o_cf_bot_denim00':return y>.95&&y<1.084;
    case 'o_cf_bot_jersey00':
    case 'o_cf_bot_pants01':return y>.135&&y<1.073;
    case 'o_cm_socks_00':return y<.169;
    case 'o_shoes_01':return y<.062;
    case 'o_cm_socks_01':return y<.112;
    case 'o_shoes_03':return y<.021&&x>.05&&x<.11;
    case 'o_gloves_short_00':return x>.504;
    // The shorts and western garters reuse the tights mesh with large
    // transparent cutouts. Keep the legs beneath those cutouts intact.
    case 'o_panst_a':return selection!==7&&selection!==9&&y<1.09;
    default:return false
   }
  }
  let removed=0;
  for(let t=0;t<triangles;t++){
   const a=index[3*t],b=index[3*t+1],c=index[3*t+2];
   if(masked(a)||masked(b)||masked(c)||(inside(a)&&inside(b)&&inside(c))){
    bits[t>>3]|=1<<(t&7);removed++
   }
  }
  assert.ok(removed<triangles,'Body coverage would remove entire model: '+slot);
  if(removed||fit)rules.push({slot,asset,mask:bits.toString('base64'),removed,fit})
 }
 if(rulesOnly)return {version:1,triangles,rules};
 doc.asset.extras={...doc.asset.extras,charaAutoCoverage:{version:1,triangles,rules}};
 const json=Buffer.from(JSON.stringify(doc));
 const out=Buffer.concat([bytes.subarray(0,20),json,Buffer.alloc((-json.length)&3,32),bytes.subarray(offset)]);
 out.writeUInt32LE(out.length,8);out.writeUInt32LE(json.length+((-json.length)&3),12);
 return out
}
