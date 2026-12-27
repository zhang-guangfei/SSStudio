// Exercise the editor recipes and changes without a browser, WebGL or personal saves.
const assert=require('node:assert/strict');
const {PNG}=require('../Shared/deps.cjs')('pngjs');
const {selectedFoundation}=require('../../SSS/editor-inputs.cjs');
const {empty,checked,references}=require('../../SSS/Core/Shared/document.mjs');
const {defaultSV}=require('../../SSS/Core/IO/Cards/cards.mjs');
const {makerActions}=require('../../SSS/Core/UI/Controls/maker-actions.mjs');
const {clothesSlots,dress,recipeFor,wearOutfit}=require('../../SSS/Core/Engine/Clothes/wardrobe.mjs');

const start=selectedFoundation(),{catalog,outfits}=start.looks;
const lib={assets:new Set(references({parts:catalog.map(r=>r.p)}))},ref=defaultSV(start);
const draft=()=>({...empty(),sv:structuredClone(ref)});
const part=(doc,slot)=>doc.parts.find(p=>p.slot===slot);
const items=doc=>doc.parts.filter(p=>p.slot.startsWith('item'));
const apply=(doc,code)=>wearOutfit(doc,outfits.find(o=>o.code===code),start,lib,ref);

// Mirror the whole-slot rules in Assembly.apply. This checks the draw list,
// not the pixel coverage of individual meshes.
function visiblePieces(worn){
 const result={...worn};
 if(result.top&&!result.top.layerOver?.includes(result.innerTop?.p.asset))delete result.innerTop;
 const upper=result.top||result.innerTop;
 if(upper?.coversBottom){
  if(result.top)delete result.bottom;
  if(!upper.openHem)delete result.innerBottom
 }
 if(result.bottom&&!result.bottom.openHem){delete result.innerBottom;delete result.legwear}
 if(result.socks&&!result.socks.layerOver?.includes(result.legwear?.p.asset))delete result.legwear;
 return Object.values(result).map(r=>r.slot+'/'+r.selection)
}

async function collection(){
 const doc=draft(),combinations=new Set(),visible=new Set(),used=new Set(),shown=new Set();
 const linked=[];
 assert.equal(outfits.length,95);
 const casual=outfits.filter(o=>o.category==='casual');
 const series=Array.from({length:10},(_,i)=>'私服'+String(i+1).padStart(3,'0'));
 assert.deepEqual(casual.filter(o=>o.sourceName.startsWith('私服')).map(o=>o.sourceName),series);
 for(const [i,name] of series.entries()){
  const entry=casual[i];
  assert.equal(entry.sourceName,name);
  assert.ok(entry.name.startsWith(name+' · '));
  assert.equal(outfits.indexOf(entry),outfits.indexOf(casual[0])+i)
 }
 for(const outfit of outfits){
  const {code,slots,accessories}=outfit;
  assert.equal(await wearOutfit(doc,outfit,start,lib,ref),0,code);
  checked(doc);
  const worn={};
  assert.equal(doc.sv.slots.top.shirtType,outfit.shirtType,code);
  for(const key of clothesSlots){
   const actual=doc.sv.slots[key],expected=slots[key],p=part(doc,key);
   assert.equal(actual.id,expected.id,code+'/'+key);
   assert.equal(actual.hideOpt1,!!expected.hideOpt1,code);
   assert.equal(actual.hideOpt2,!!expected.hideOpt2,code);
   if(!expected.id){assert.ok(!p,code+'/'+key);continue}
   const r=worn[key]=recipeFor(start,key,actual);
   assert.ok(r&&!r.male&&p.visible&&p.asset===r.p.asset,code+'/'+key);
   used.add(key+'/'+actual.id)
  }
  const drawn=visiblePieces(worn);
  if(code==='F02')assert.ok(drawn.includes('innerTop/24'),'Open jacket needs its training top');
  if(['P09','P36','N06','N07'].includes(code)){
   assert.ok(drawn.includes('legwear/'+slots.legwear.id)&&drawn.includes('socks/'+slots.socks.id),code)
  }
  if(code==='P26'){
   assert.deepEqual(drawn,['top/54','bottom/35','innerBottom/24','gloves/13','socks/10','shoes/17']);
   // Imported cards can still pair the original shorts with the tabi.
   const shorts=recipeFor(start,'legwear',{id:7});
   assert.ok(worn.socks.layerOver.includes(shorts.p.asset));
   assert.ok(!start.looks.coverage.rules.some(r=>r.asset===shorts.p.asset&&r.removed),'Imported shorts lost legs')
  }
  if(code==='P27'){
   assert.ok(!start.looks.coverage.rules.some(r=>r.asset===worn.legwear.p.asset&&r.removed),code+' lost legs')
  }
  combinations.add(clothesSlots.map(k=>slots[k].id).join(','));
  visible.add(drawn.join(','));
  for(const key of drawn)shown.add(key);
  assert.equal(items(doc).length,accessories.length,code);
  if(accessories.length)linked.push(code);
  for(const selection of accessories){
   const p=items(doc).find(p=>p.asset===recipeFor(start,p.slot,selection)?.p.asset);
   assert.ok(p?.visible&&p.outfitAccessory,code);
   assert.deepEqual(doc.sv.slots[p.slot],selection,code)
  }
 }
 assert.equal(combinations.size,95);
 assert.equal(visible.size,95);
 assert.equal(used.size,224);
 assert.deepEqual(shown,used);
 assert.deepEqual(catalog.filter(r=>clothesSlots.includes(r.slot)&&!r.male)
  .map(r=>r.slot+'/'+r.selection).filter(k=>!used.has(k)).sort(),['bottom/17','legwear/7','socks/5']);
 assert.deepEqual(linked,['P08','P09','P12','P13','P14','P15','P25','P27','F07']);
 console.log('PASS 95 distinct outfits before and after occlusion, 10 consecutive casual cards, 224 garments, 9 accessory sets')
}

async function ownership(){
 const doc=draft(),s=doc.sv.slots;
 // Accessory ID 0 is valid. Only type 120 means an empty SV slot.
 Object.assign(s.item0,{type:122,id:0,visible:false});
 Object.assign(s.item1,{positionX:2,color:'#13579b',visible:false});
 delete s.item2.positionX; // An old card can lack the optional addMove matrix.
 Object.assign(s.item3,{positionX:3,color:'#13579b'});
 const before=structuredClone(s);
 await apply(doc,'P08');await apply(doc,'P08');
 assert.equal(items(doc).length,2);
 assert.deepEqual(s.item0,before.item0);
 assert.ok(!part(doc,'item0'));
 assert.deepEqual(items(doc).map(p=>p.slot),['item3','item4']);
 assert.deepEqual(s.item1,before.item1);
 assert.deepEqual(s.item2,before.item2);
 await apply(doc,'P01');
 assert.deepEqual(s.item1,before.item1);
 assert.deepEqual(s.item2,before.item2);
 assert.deepEqual(s.item3,before.item3);

 const hat=recipeFor(start,'item0',{type:122,id:52});
 await dress(doc,'item3',hat,start,lib,ref);
 s.item3.visible=part(doc,'item3').visible=false;
 const own=structuredClone(part(doc,'item3'));
 assert.equal(await apply(doc,'P09'),0);
 assert.deepEqual(items(doc),[own]);
 await apply(doc,'P13');
 const auto=items(doc).find(p=>p.outfitAccessory);
 const ui=makerActions({doc,lib},start,{change:fn=>fn(doc)});
 await ui.action('item-copy',auto.slot+':item19');
 const copied=structuredClone(part(doc,'item19'));
 assert.equal(copied.asset,auto.asset);
 auto.materials[0].color='#183256';
 await apply(doc,'P01');
 assert.deepEqual(part(doc,'item19'),copied);
 assert.deepEqual(part(doc,'item3'),own);
 assert.equal(part(doc,auto.slot).materials[0].color,'#183256');
 assert.equal(items(doc).length,3);

 const old=draft();
 for(let i=0;i<20;i++)delete old.sv.slots['item'+i].rotationX;
 assert.equal(await apply(old,'F07'),1);
 assert.equal(items(old).length,0);
 const hidden=draft();
 await apply(hidden,'F07');
 const ribbon=items(hidden)[0];
 hidden.sv.slots[ribbon.slot].visible=ribbon.visible=false;
 await apply(hidden,'F07');await apply(hidden,'P01');
 assert.deepEqual(items(hidden),[ribbon]);
 assert.equal(ribbon.visible,false);
 assert.equal(ribbon.outfitAccessory,undefined);

 const full=draft();
 for(let i=0;i<20;i++)await dress(full,'item'+i,hat,start,lib,ref);
 const occupied=structuredClone(items(full));
 assert.equal(await apply(full,'P14'),2);
 assert.equal(full.sv.slots.top.id,40);
 assert.deepEqual(items(full),occupied);
 console.log('PASS accessory ownership, ID 0, duplicate, previous settings, copied and edited items, 20 occupied slots')
}

function icons(){
 const images=new Set();
 for(const {code,icon} of outfits){
  const {width,height,data}=PNG.sync.read(Buffer.from(icon,'base64'));
  assert.deepEqual([width,height],[80,112],code);
  assert.ok(data.some((a,i)=>i%4===3&&a),code+' is transparent');
  images.add(data.toString('base64'))
 }
 assert.equal(images.size,outfits.length,'Duplicate thumbnail pixels');
 console.log('PASS 95 distinct 80 x 112 outfit thumbnails')
}
collection().then(ownership).then(icons).catch(e=>{console.error(e);process.exitCode=1});
