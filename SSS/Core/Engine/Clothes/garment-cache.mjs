// Only the renderer opts in. Hold detached registered garments, never scenes,
// arbitrary imports, poses or documents. Keys are content hashes and texture
// bindings must still match exactly. Evict least recently worn first.
const MiB=1024**2;
export class GarmentCache {
 constructor(catalog,limit=320*MiB){
  this.catalog=catalog;this.limit=limit;this.entries=new Map();this.bytes=0
 }
 lookup(part){
  const entry=this.entries.get(part.asset);
  return entry?.unit.slot===part.slot?entry:null
 }
 has(unit){return this.entries.get(unit.id)?.unit===unit}
 take(unit){
  if(!this.has(unit))return;
  const item=this.entries.get(unit.id);
  this.entries.delete(unit.id);this.bytes-=item.bytes;
  return item
 }
 retain(unit,active){
  if(this.catalog?.[unit.id]?.slot!==unit.slot||this.entries.has(unit.id))return false;
  const textures=new Map();
  // Budget mip chains, the half-float dye target, the portable composite and
  // shadow atlas. This estimates graphics storage, not total browser memory.
  let bytes=4*MiB;
  for(const [key,binding] of active){
   if(binding.unit!==unit)continue;
   const {width,height}=binding.texture.image;
   bytes+=width*height*(key.endsWith('|map')?16:4)*4/3;
   textures.set(key,binding)
  }
  if(!Number.isFinite(bytes)||bytes>this.limit)return false;
  this.entries.set(unit.id,{unit,textures,bytes});this.bytes+=bytes;
  return true
 }
 trim(clear=false){
  while(this.entries.size&&(clear||this.entries.size>12||this.bytes>this.limit)){
   const item=this.take(this.entries.values().next().value.unit);
   item.unit.dispose();
   for(const value of item.textures.values())value.texture.dispose()
  }
 }
}
