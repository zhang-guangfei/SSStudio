// Register a separate catalog against the exact base body. The original
// runtime, assembly revision, and existing slot indices are left intact.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {piece,resourceChannels,references}=require('../../Core/Shared/document.mjs');
const {clothesSlots}=require('../../Core/Engine/Clothes/wardrobe.mjs');
const labels=require('../../DefaultData/Character/0000/wardrobe-zh.json');
const aliases=require('../../DefaultData/Character/0000/wardrobe-aliases.json');
const presets=require('../../DefaultData/Character/0000/wardrobe-presets.json');
const {optionId}=require('../../DefaultData/Character/0000/runtime.json');
const {ensureSafe}=require('../../editor-inputs.cjs');
const lib=path.resolve(__dirname,'../../abdata');
const directory=path.join(lib,'standard/wardrobe');
const pointer=path.join(lib,'source/manifests/wardrobe-svs-0000.json');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=file=>fs.readFileSync(ensureSafe(file));
const keyOf=part=>part.slot+'/'+part.selection;
const hex=color=>'#'+color.slice(0,3).map(x=>Math.round(255*Math.max(0,Math.min(1,x))).toString(16).padStart(2,'0')).join('');
function filePath(id){
 assert.match(id,/^[0-9a-f]{64}\.(glb|png)$/);
 return path.join(directory,id.endsWith('.glb')?'meshes':'textures',id)
}
function verified(id){
 const bytes=read(filePath(id));
 assert.equal(hash(bytes),id.slice(0,64),'Invalid wardrobe asset '+id);
 return bytes
}
function makeRecipe(source){
 const {slot,selection,category,sourceName,coversBottom,glb}=source;
 const name=labels[keyOf(source)];
 assert.ok(clothesSlots.includes(slot)&&name&&Number.isSafeInteger(selection)&&selection>0,keyOf(source));
 const p={...piece(slot,glb),mode:'skin',prefab:'samples.'+slot.toLowerCase()};
 for(const [i,m] of source.materials.entries()){
  const target=p.materials[i]={role:'clothes',side:2,roughness:.84,alphaMode:'mask',alphaTest:m.alphaTest,
   tints:m.colors.map(hex),clothParams:m.clothParams};
  for(const [key,texture] of Object.entries(m.textures)){
   assert.ok(resourceChannels.includes(key)&&texture.id,key);
   target[key]=texture.id
  }
  if(target.normalMap)target.normalScale=m.normalScale;
  assert.ok(target.map&&target.layerMask&&target.tints.length===3)
 }
 return {slot,selection,category,name,sourceName,coversBottom,extended:true,default:false,p}
}
function validate(source,looks){
 assert.equal(source.format,'charaAuto.Wardrobe');
 assert.equal(source.version,1);
 assert.equal(source.issues.length,0);
 const keys=new Set(looks.catalog.filter(r=>clothesSlots.includes(r.slot)).map(keyOf));
 assert.equal(keys.size,source.existing);
 for(const part of source.parts){
  const key=keyOf(part);
  assert.ok(!keys.has(key)&&labels[key]&&part.icon?.startsWith('iVBORw0KGgo'),key);
  keys.add(key)
 }
 assert.equal(keys.size,source.unique);
 assert.deepEqual([...keys].sort(),Object.keys(labels).sort())
}
function register(){
 const original=read(path.join(lib,'standard/presets',optionId+'.json'));
 assert.equal(hash(original),optionId);
 const looks=JSON.parse(original);
 const manifest=read(path.join(directory,'manifest.json')),source=JSON.parse(manifest);
 validate(source,looks);
 const body=read(path.join(lib,'standard/meshes',looks.base));
 assert.equal(hash(body),looks.base.slice(0,64));
 const used=new Set();
 const clothes=source.parts.map(part=>{
  const {p}=makeRecipe(part);
  for(const id of references({parts:[p]}))if(!used.has(id)){
   verified(id);used.add(id)
  }
  return {slot:p.slot,selection:part.selection,asset:p.asset,bytes:verified(p.asset),
   mask:part.textures.bodyMask&&verified(part.textures.bodyMask.id)}
 });
 const coverage=require('./coverage.cjs')({body,clothes,rulesOnly:true});
 const index={version:1,base:looks.base,sha256:hash(manifest),count:source.unique,coverage};
 fs.writeFileSync(ensureSafe(pointer),JSON.stringify(index,null,2)+'\n');
 console.log('Registered',source.unique,'garments,',source.parts.length,'additional,',used.size,'assets,',coverage.rules.length,'coverage rules')
}
function extend(looks){
 if(!fs.existsSync(ensureSafe(pointer)))return;
 const index=JSON.parse(read(pointer));
 assert.equal(index.version,1);
 assert.equal(index.base,looks.base);
 const manifest=read(path.join(directory,'manifest.json'));
 assert.equal(hash(manifest),index.sha256,'Wardrobe manifest changed. Run assets:wardrobe to verify and register.');
 const source=JSON.parse(manifest);
 validate(source,looks);
 looks.coverage={...index.coverage,base:index.base};
 for(const recipe of looks.catalog)if(aliases[keyOf(recipe)])recipe.sourceName=aliases[keyOf(recipe)];
 for(const part of source.parts){
  const recipe=makeRecipe(part);
  looks.catalog.push(recipe);
  looks.previews[keyOf(part)]={icon:part.icon};
  for(const id of references({parts:[recipe.p]})){
   if(looks.files[id])continue;
   const kind=id.endsWith('.glb')?'model':'texture';
   const entry=looks.files[id]={name:kind==='model'?part.root+'.glb':id,kind};
   // Dev only exposes registered digests, and verifies on demand. Node tools
   // that expect legacy .content can still access the same source bytes.
   Object.defineProperties(entry,{
    readBytes:{value:()=>verified(id)},
    content:{get:()=>verified(id).toString('base64')}
   })
  }
 }
 // Wearable IDs are stable, independent of list position or UI filtering.
 // Keep starter recipe tints intact: the original character card overrides
 // prefab colors for each of its coordinates.
 assert.equal(presets.version,1);
 assert.equal(Object.keys(presets.entries).length,source.unique);
 const assetOptions=new Map();
 for(const recipe of looks.catalog){
  if(!clothesSlots.includes(recipe.slot))continue;
  const key=keyOf(recipe),meta=presets.entries[key];
  assert.ok(meta&&meta.palette.colors.length===4&&meta.palette.enabled.some(Boolean),key);
  if(meta.options!==undefined){
   assert.ok(Array.isArray(meta.options)&&meta.options.length===2&&
    meta.options.every(list=>Array.isArray(list)&&list.every(name=>typeof name==='string'&&name.length>0))&&
    meta.options.some(list=>list.length>0),key+' invalid options');
   recipe.options=meta.options
  }
  if(meta.hemModes!==undefined){
   assert.ok(Array.isArray(meta.hemModes)&&meta.hemModes.length>1&&
    meta.hemModes.every(m=>['in','out','skout'].includes(m)),key+' invalid hemModes');
   recipe.hemModes=meta.hemModes
  }
  if(recipe.slot==='bottom')recipe.skirtType=meta.flags[136]??0;
  const sig=JSON.stringify(recipe.options??null);
  if(assetOptions.has(recipe.p.asset))assert.equal(assetOptions.get(recipe.p.asset),sig,key+' conflicting shared GLB options');
  else assetOptions.set(recipe.p.asset,sig);
  recipe.male=meta.male;
  recipe.palette=meta.palette;
  recipe.coversBottom=meta.flags[7]===2;
  // Closed trousers are fitted directly against the body. Open skirts
  // keep the underlayer; depth testing then resolves partial coverage.
  recipe.openHem=recipe.slot==='bottom'?meta.flags[62]===0:
   recipe.slot==='top'&&recipe.coversBottom&&!['top/42','top/44'].includes(key);
  // The prefab component is the source of the starter colours. This also
  // updates the 34 original recipes, whose legacy material record predates
  // the ChaClothesComponent palette.
  for(const m of Object.values(recipe.p.materials))
   if(m.tints)m.tints=meta.palette.colors.slice(0,3)
 }
 // The open hoodie needs its training top, and the garter meshes supply
 // straps without stockings. Only allow pairs that were fitted together.
 const byKey=new Map(looks.catalog.map(r=>[keyOf(r),r]));
 for(const [outer,inner] of [
  ['top/23',['innerTop/24']],['socks/13',['legwear/5','legwear/6']],
  ['socks/19',['legwear/10']],
  // Retain the original ninja card's layering for imports and manual wear.
  // The P26 preset itself now leaves the legwear slot empty.
  ['socks/10',['legwear/7']]
 ])byKey.get(outer).layerOver=inner.map(key=>byKey.get(key).p.asset);
 return source
}
module.exports={extend,register};
if(require.main===module)register();
