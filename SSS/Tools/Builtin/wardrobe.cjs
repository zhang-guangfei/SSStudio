// Build-time recipes only. Runtime loading never requires the Unity source tree.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {preflight}=require('../../Core/IO/Models/models.mjs');
const hair=require('./hair.cjs');
const hex=rgba=>'#'+rgba.slice(0,3).map(v=>Math.round(255*v).toString(16).padStart(2,'0')).join('');
// Preview palettes for clothing outside the three supplied outfits. An
// imported coordinate supplies its own colours through the normal tint path.
const palette={
 'top/24':['#30415c','#f6f7fa','#983c52'],
 'bottom/9':['#28344b','#405064','#242838'],
 'socks/11':['#242a40','#344055','#252737'],
 'shoes/2':['#463038','#241c23','#b99267'],
 'top/34':['#545d77','#f5f5f6','#b25065'],
 'top/46':['#385279','#f2f1ed','#cb4a53'],
 'bottom/29':['#385279','#f2f1ed','#cb4a53'],
 'bottom/18':['#5278a6','#2c4559','#dcb573'],
 'top/19':['#eaf2fb','#faf8f2','#abbcd0'],
 'top/52':['#97aecf','#293952','#ddad60'],
 'bottom/33':['#293952','#444a66','#ddad60'],
 'top/47':['#204a56','#b5dfd6','#f6faf6'],
 'bottom/30':['#204a56','#b5dfd6','#f6faf6'],
 'top/18':['#9e574a','#eee5d9','#563f49'],
 'bottom/4':['#536784','#8b9eb5','#c79f67'],
 'shoes/1':['#f3f2ec','#37646c','#d5d7d0'],
 'socks/6':['#f3f2ec','#37646c','#9aaca8'],
 'shoes/6':['#643f38','#e9d9c7','#af7d54'],
 'socks/2':['#f0e9dd','#a36b58','#825345']
};
const accessoryColor={
 8:'#363342',11:'#6f4837',13:'#d4a164',14:'#ffcb72',3:'#273552',
 5:'#672e41',6:'#bb425d',18:'#7b5957',54:'#825574',
 32:'#d88b5e',35:'#f9c264',39:'#ff8da1',
 48:'#f0e3cf',49:'#e2dce9',52:'#33425b',55:'#845642',
 33:'#dd7b6c',34:'#f3e5ce',36:'#e8b065',31:'#d04c58'
};

module.exports=function wardrobe({lib,standard,asset,look,preset}){
 const catalog=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/wardrobe-0000.json'),'utf8'));
 const cloth=JSON.parse(fs.readFileSync(path.join(lib,'source/manifests/cloth-materials-0000.json'),'utf8'));
 assert.equal(catalog.format,'charaAuto.Wardrobe');
 assert.equal(catalog.version,1);
 assert.equal(cloth.format,'charaAuto.ClothMaterials');
 assert.equal(cloth.version,1);
 return catalog.parts.map(source=>{
  const {slot,category,selection,name,mode,position,anchor,textures}=source;
  const filename=source.root+'.glb';
  let bytes=standard('meshes',source.glb);
  const model=preflight(bytes);
  assert.equal(model.asset.extras.rootGameObjectID,source.rootGameObjectID);
  assert.deepEqual(model.meshes.map(m=>m.extras.sourceMeshID),source.meshes.map(m=>m.pathID));
  const addTexture=key=>{
   const t=textures[key];
   return asset(source.root+'-'+key+'.png','texture',standard('textures',t.id),[t.source])
  };
  const bodyMask=textures.bodyMask?addTexture('bodyMask'):null;
  const setup={mode,position,materials:{}};
  if(anchor)setup.anchor=anchor;
  if(source.rotation)setup.rotation=source.rotation;
  if(mode==='skin'){
   assert.equal(model.skins[0].joints.length,103);
   assert.equal(model.materials.length,1);
   setup.materials[0]={role:'clothes',roughness:.84,side:2,alphaMode:'mask',alphaTest:.45,
    map:addTexture('map'),layerMask:addTexture('layerMask'),tints:palette[slot+'/'+selection]??source.colors.map(hex)}
   const spec=cloth.parts[slot+'/'+selection];
   if(spec){
    const m=setup.materials[0],ref=model.materials[0].extras;
    assert.equal(spec.glb,source.glb);
    assert.equal(spec.rootGameObjectID,source.rootGameObjectID);
    assert.equal(spec.cab,ref.cab);
    assert.equal(spec.pathID,ref.pathID);
    m.alphaTest=spec.floats._AlphaCutoff;
    if(spec.textures.normalMap)m.normalScale=spec.floats._BumpMapScale??1;
    m.clothParams=spec.clothParams;
    m.sampling={};
    for(const [key,t] of Object.entries(spec.textures)){
     assert.equal(ref.textures[t.shaderSlot]?.pathID,t.pathID);
     if(!t.id)continue; // Constant detail masks stay in the source manifest.
     m[key]=asset(source.root+'-'+key+'.png','texture',standard('textures',t.id),[t.source]);
     m.sampling[key]=t.sampler
    }
   }
  }else if(category>=101&&category<=104){
   const choice=look.hair.parts[category-101];
   const used=[];
   const pixels=hair.albedo(key=>{
    const t=textures[key];
    if(!t&&key==='_md_02')return null;
    used.push(t.source);
    return standard('textures',t.id)
   },choice.baseColor,{skin:preset.palette.skin,start:choice.startColor,end:choice.endColor});
   const map=asset(source.root+'-albedo.png','texture',pixels,used);
   const spec={hairGloss:addTexture('_Highlight_texture'),hairRamp:addTexture('_Lamp'),
    hairCap:addTexture('_Mat_cap'),glossColor:hex(choice.glossColor)};
   if(textures._md_02)spec.hairExtra=addTexture('_md_02');
   bytes=hair.outline(bytes,.00034);
   setup.materials={
    0:{role:'hair',map,roughness:.94,side:2,...spec},
    1:{role:'standard',color:'#352027',unlit:true,side:0}
   }
   if(model.materials.length===3)setup.materials[2]={role:'standard',color:'#4a3044',roughness:.8,side:2}
  }else if(category===123&&selection===1){
   setup.materials={
    0:{role:'standard',color:'#532f39',roughness:.44,metalness:.18,side:2},
    1:{role:'standard',color:'#d2eaff',opacity:.08,alphaMode:'blend',roughness:.12,side:2},
    2:{role:'standard',color:'#ffffff',opacity:.14,alphaMode:'blend',roughness:.12,side:2}
   }
  }else{
   assert.ok([121,122,123].includes(category)&&accessoryColor[selection]);
   setup.materials[0]={role:'standard',color:accessoryColor[selection],roughness:.53,
    metalness:[13,14,32,35].includes(selection)?.55:.1,side:2};
   if(model.materials.length===2){
    assert.ok(category===123&&[8,11].includes(selection));
    setup.materials[1]={role:'standard',color:'#324864',opacity:.58,alphaMode:'blend',roughness:.12,side:2}
   }
  }
  return {slot,category,selection,name,filename,bytes,setup,source,bodyMask,default:source.default}
 })
};
