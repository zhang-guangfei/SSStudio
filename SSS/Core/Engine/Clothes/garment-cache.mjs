// Only the renderer opts in. Hold detached registered garments, never scenes,
// arbitrary imports, poses or documents. Keys are content hashes and texture
// bindings must still match exactly. Under pressure, drop render resources
// before evicting decoded models and images in least-recently-worn order.
const MiB=1024**2;
export class GarmentCache {
 constructor(catalog,limit=320*MiB){
  this.catalog=catalog;this.limit=limit;this.entries=new Map();this.bytes=0
 }
 lookup(part){
  const entry=this.entries.get(part.asset);
  return entry?.unit.slot===part.slot?entry:null
 }
 // The SVS renderer may park its passes only for intact bindings.
 has(unit){
  const item=this.entries.get(unit.id);
  return item?.unit===unit&&!item.images
 }
 take(unit){
  const item=this.entries.get(unit.id);
  if(item?.unit!==unit)return;
  this.entries.delete(unit.id);this.bytes-=item.bytes;
  return item
 }
 retain(unit,active){
  if(this.catalog?.[unit.id]?.slot!==unit.slot||this.entries.has(unit.id))return false;
  const textures=new Map();
  // Budget mip chains, the half-float dye target, the portable composite and
  // shadow atlas. This estimates graphics storage, not total browser memory.
  let bytes=4*MiB,decoded=4*MiB;
  for(const [key,binding] of active){
   if(binding.unit!==unit)continue;
   const {width,height}=binding.texture.image;
   bytes+=width*height*(key.endsWith('|map')?16:4)*4/3;
   decoded+=width*height*4;
   textures.set(key,binding)
  }
  if(!Number.isFinite(bytes)||decoded>this.limit)return false;
  this.entries.set(unit.id,{unit,textures,bytes,decoded});this.bytes+=bytes;
  return true
 }
 compact(){
  // Prefer covered layers. They do not need an SVS pass on the next
  // outfit either if the outer layer still covers them.
  let choice;
  for(const item of this.entries.values()){
   if(item.decoded>=item.bytes)continue;
   const hidden=!item.unit.meshes.some(m=>m.visible),saving=item.bytes-item.decoded;
   if(!choice||hidden&&!choice.hidden||hidden===choice.hidden&&saving>choice.saving)
    choice={item,hidden,saving}
  }
  if(!choice)return false;
  const {item,saving}=choice;
  item.images=new Map();
  for(const {id,texture} of item.textures.values()){
   item.images.set(id,texture.source);texture.dispose()
  }
  item.textures.clear();item.unit.releaseMaterials();
  this.bytes-=saving;item.bytes=item.decoded;
  return true
 }
 trim(clear=false){
  while(this.entries.size&&(clear||this.entries.size>12||this.bytes>this.limit)){
   if(!clear&&this.entries.size<=12&&this.compact())continue;
   const item=this.take(this.entries.values().next().value.unit);
   item.unit.dispose();
   for(const value of item.textures.values())value.texture.dispose()
  }
  if(!this.entries.size)this.bytes=0
 }
}
