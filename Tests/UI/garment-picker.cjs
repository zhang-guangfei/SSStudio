const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {chromium}=require('../Shared/deps.cjs')('playwright');
const {selectedFoundation}=require('../../SSS/editor-inputs.cjs');
const {readCard}=require('../../SSS/Core/IO/Cards/cards.mjs');
const swatches=require('../../SSS/DefaultData/Character/0000/svs-swatches.json');
const {entries:presets}=require('../../SSS/DefaultData/Character/0000/wardrobe-presets.json');
const preview=require('../Shared/preview.cjs');
const out=path.resolve(__dirname,'../Reports/sss/0000/wardrobe');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const page=await browser.newPage({viewport:{width:1500,height:940},reducedMotion:'reduce'});
  const slots=['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'];
  const rows=selectedFoundation().looks.catalog.filter(r=>slots.includes(r.slot)&&!presets[r.slot+'/'+r.selection].male);
  const choices=key=>rows.filter(r=>r.slot===key).sort((a,b)=>a.selection-b.selection);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  const ready=async()=>{
   await page.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.deepEqual(errors,[]);
   assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'))
  };
  const click=async selector=>{await page.click(selector);await ready()};
  const group=key=>click('#maker-content [data-maker-group="'+key+'"]');
  const tab=key=>click('#maker-nav [data-maker-tab="'+key+'"]');
  const grid=page.locator('.garment-grid'),query=page.locator('.garment-search input');
  const visible=grid.locator('.recipe:not([hidden])');
  const selected=grid.locator('[aria-pressed=true]');
  const download=async key=>{
   await click('#header [data-act=export]');
   const pending=page.waitForEvent('download');
   await click('#popover [data-act="'+key+'"]');
   return fs.readFileSync(await (await pending).path())
  };
  const card=async key=>readCard(new File([await download(key)],'test.png',{type:'image/png'}));
  const project=async()=>JSON.parse(await download('save-project'));
  const checkList=async(slot,developer)=>{
   const expected=choices(slot).map(r=>r.selection);
   assert.deepEqual(await visible.evaluateAll(buttons=>buttons.map(b=>Number(b.dataset.number))),expected);
   assert.equal(await page.textContent('.garment-search output'),expected.length+' 款');
   assert.equal(await grid.locator('small').count(),developer?expected.length:0);
   assert.equal(await grid.locator('[title*="№"]').count(),developer?expected.length:0);
   assert.equal((await grid.innerText()).includes('№'),developer);
   assert.equal(await page.locator('#maker-content .maker-group-title small').first().textContent(),'共 '+rows.length+' 款')
  };
  const developer=async on=>{
   await click('#settings-open');await click('#popover [data-act=developer]');
   assert.equal(await page.getAttribute('#popover [data-act=developer]','aria-checked'),String(on));
   await page.keyboard.press('Escape');await ready()
  };
  const wear=n=>click('.garment-grid [data-number="'+n+'"]');
  const checkStatus=async status=>{
   assert.equal(await grid.locator('[data-worn]').getAttribute('data-worn'),status);
   assert.equal(await page.getAttribute('.garment-state','data-status'),status);
   assert.equal(await selected.count(),Number(status==='worn'))
  };
  const edit=async(selector,value)=>{
   const field=page.locator(selector);
   await field.fill(String(value));await field.press('Enter');await ready()
  };
  const colors=()=>page.locator('.garment-colors input[data-edit]').evaluateAll(elements=>Object.fromEntries(elements.map(el=>[el.dataset.edit.split(':')[2],el.value])));
  const colorKeys=['color','color2','color3','color4'];
  const originalColors=key=>{
   const {colors,enabled}=presets[key].palette;
   return Object.fromEntries(colorKeys.flatMap((name,i)=>enabled[i]?[[name,colors[i]]]:[]))
  };
  const checkPalette=async n=>{
   const key='top/'+n,doc=await project(),setting=doc.sv.slots.top;
   const {colors:rgb,alpha}=presets[key].palette;
   assert.equal(setting.id,n);
   assert.deepEqual(colorKeys.map(k=>setting[k]),rgb);
   assert.deepEqual(colorKeys.map(k=>setting[k+'Alpha']),alpha);
   assert.deepEqual(await colors(),originalColors(key));
   assert.deepEqual(doc.parts.find(p=>p.slot==='top').materials[0].tints,rgb.slice(0,3))
  };
  const shot=async name=>page.locator('#maker-drawer').screenshot({path:path.join(out,name+'.png')});
  fs.mkdirSync(out,{recursive:true});
  await page.goto(await preview.url(browser));await ready();
  await tab('clothes');
  const numbers=choices('top').map(r=>r.selection);
  await checkList('top',false);
  assert.equal(await selected.getAttribute('data-number'),'3');
  await page.waitForFunction(()=>document.querySelector('.garment-grid img')?.naturalWidth>0);
  assert.ok(await grid.locator('img[data-thumb]:not([src])').count()>0,'Preloaded every garment');
  await shot('picker');
  for(const slot of slots.slice(1)){await group(slot);await checkList(slot,false)}
  await group('top');await developer(true);await checkList('top',true);
  await group('bottom');await checkList('bottom',true);
  await group('top');await developer(false);await checkList('top',false);
  console.log('PASS',rows.length,'garments across all slots, developer numbering');
  const initial=await colors();
  assert.equal(await page.locator('#maker-content input[type=color]').count(),0);
  assert.equal(await page.locator('[data-act=wear-scheme]').count(),6);
  await click('[data-act=wear-scheme][data-ref="top:2"]');
  const scheme=await colors();
  assert.equal(scheme.color,'#305f54');
  assert.equal(await page.locator('[data-act=wear-scheme][aria-pressed=true]').count(),1);
  await click('#undo');assert.deepEqual(await colors(),initial);
  await click('#redo');assert.deepEqual(await colors(),scheme);
  await click('[data-zone="0"]');
  await click('.garment-colors > .garment-swatches [data-swatch="#3c817c"]');
  assert.equal((await colors()).color,'#3c817c');
  await click('.garment-colors [data-section=edit] summary');
  await edit('[data-hex]','f03');assert.equal((await colors()).color,'#ff0033');
  await edit('[data-hex]','mistake');assert.equal(await page.inputValue('[data-hex]'),'#FF0033');
  await edit('[data-rgb="1"]',55);assert.equal((await colors()).color,'#ff3733');
  await edit('[data-rgb="0"]',266);assert.equal(await page.inputValue('[data-rgb="0"]'),'255');
  const svs='[data-section=svs]';
  await click(svs+' summary');
  assert.equal(swatches.length,75);
  assert.deepEqual(await page.locator(svs+' [data-swatch]').evaluateAll(list=>list.map(el=>el.dataset.swatch)),swatches);
  await click(svs+' [data-swatch="'+swatches[49]+'"]');
  assert.equal((await colors()).color,swatches[49]);
  await page.locator(svs+' [data-swatch]').last().scrollIntoViewIfNeeded();
  await shot('svs-swatches');
  await click(svs+' summary');
  await edit('[data-hex]','#3773CA');
  const custom=await colors();
  assert.deepEqual(custom,{...scheme,color:'#3773ca'});
  await shot('colors');
  await wear(3);await checkStatus('off');
  for(const key of ['save-card','save-original']){
   const doc=await card(key),sv=doc.sv.slots.top;
   assert.equal(sv.id,3);assert.equal(sv.visible,false);
   for(const [k,v] of Object.entries(custom))assert.equal(sv[k],v);
   if(key==='save-card')assert.equal(doc.parts.find(p=>p.slot==='top').visible,false)
  }
  await wear(3);await checkStatus('worn');assert.deepEqual(await colors(),custom);
  await click('.maker-part [data-act=visible]');await checkStatus('off');
  await wear(3);await checkStatus('worn');assert.deepEqual(await colors(),custom);
  assert.equal((await project()).sv.slots.top.visible,true);
  await group('innerTop');await checkStatus('covered');
  await click('.garment-grid [data-worn=covered]');await checkStatus('worn');
  await group('top');await checkStatus('off');await wear(3);
  await checkStatus('worn');assert.deepEqual(await colors(),custom);
  await click('[data-act=wear-reset]');
  await checkPalette(3);
  await wear(6);
  await checkPalette(6);
  const single=(await project()).sv.slots.top;
  await click('[data-act=wear-scheme][data-ref="top:2"]');
  assert.deepEqual((await project()).sv.slots.top,{...single,color:'#305f54'});
  await wear(12);await checkPalette(12);
  await click('[data-act=wear-scheme][data-ref="top:0"]');
  await click('[data-zone="3"]');
  await edit('[data-hex]','#DEFAC0');
  const four={color:'#4775a6',color2:'#f3f5ef',color3:'#213c61',color4:'#defac0'};
  assert.deepEqual(await colors(),four);
  await shot('four-zones');
  for(const key of ['save-card','save-original']){
   const doc=await card(key),sv=doc.sv.slots.top;
   assert.equal(sv.id,12);assert.equal(sv.visible,true);
   for(const [k,v] of Object.entries(four))assert.equal(sv[k],v)
  }
  await click('[data-act=wear-reset]');
  await checkPalette(12);
  await wear(31);await checkPalette(31);
  await click('[data-act=wear-scheme][data-ref="top:3"]');
  const transparent=(await card('save-original')).sv.slots.top;
  assert.deepEqual(colorKeys.map(k=>transparent[k+'Alpha']),presets['top/31'].palette.alpha);
  // After switching styles, selecting a base garment restores all original
  // channels. Re-showing a hidden garment above preserves custom edits.
  await wear(3);await checkPalette(3);
  await click('[data-act=wear-scheme][data-ref="top:5"]');
  await wear(12);await checkPalette(12);
  await wear(3);await checkPalette(3);
  console.log('PASS color schemes, HEX/RGB, undo, both card formats, toggle and covered layers');
  for(const phrase of ['护士','ナース','Ｎｏ．３０','№ 30','３０']){
   await query.fill(phrase);
   assert.ok(await visible.count()>0,phrase);
   assert.ok(await grid.locator('[data-number="30"]:not([hidden])').count(),phrase)
  }
  assert.equal(await visible.count(),1);
  const ref=await visible.first().getAttribute('data-ref');
  await visible.first().click();await ready();
  assert.equal(await selected.getAttribute('data-number'),'30');
  assert.equal(await selected.getAttribute('data-ref'),ref);
  assert.equal(await query.inputValue(),'３０');
  await query.fill('0000000');assert.equal(await visible.count(),0);
  await query.press('Escape');await ready();assert.equal(await visible.count(),numbers.length);
  await grid.evaluate(g=>{g.scrollTop=g.scrollHeight});await ready();
  const scroll=()=>grid.evaluate(g=>g.scrollTop);
  const top=await scroll();
  assert.ok(top>0);
  await visible.last().click();await ready();
  assert.equal(await selected.getAttribute('data-number'),String(numbers.at(-1)));
  assert.equal(await scroll(),top);
  await group('innerBottom');
  for(const n of [10,11]){
   await wear(n);
   assert.equal(await selected.count(),1);
   assert.equal(await selected.getAttribute('data-number'),String(n));
   assert.equal(await page.textContent('#maker-content .maker-part .grow small'),await selected.locator('span').textContent())
  }
  await group('bottom');
  await wear(10);
  const opt1=page.locator('[data-act=wear-option][data-ref="bottom:1"]');
  const opt2=page.locator('[data-act=wear-option][data-ref="bottom:2"]');
  assert.equal(await page.locator('.garment-options [data-act=wear-option]').count(),1);
  assert.equal(await opt1.getAttribute('aria-pressed'),'true');
  await opt1.click();await ready();
  assert.equal(await opt1.getAttribute('aria-pressed'),'false');
  assert.equal((await project()).sv.slots.bottom.hideOpt1,true);
  const optCard=await download('save-original');
  for(const buf of [optCard,await download('save-card')]){
   const doc=await readCard(new File([buf],'opt.png',{type:'image/png'}));
   assert.equal(doc.sv.slots.bottom.id,10);
   assert.equal(doc.sv.slots.bottom.hideOpt1,true);
   assert.equal(doc.sv.slots.bottom.hideOpt2,false)
  }
  const glbNodes=async()=>{
   await click('#header [data-act=export]');
   const pending=page.waitForEvent('download');
   await click('#popover [data-act="save-model"][data-ref=glb]');
   const buf=fs.readFileSync(await (await pending).path());
   return JSON.parse(buf.toString('utf8',20,20+buf.readUInt32LE(12))).nodes.filter(n=>n.mesh!=null).map(n=>n.name)
  };
  const hiddenNodes=await glbNodes();
  assert.ok(hiddenNodes.includes('o_cf_bot_pleatskirt_00'));
  assert.ok(!hiddenNodes.includes('o_cf_bot_huriru_00_op'));
  await click('#undo');assert.equal(await opt1.getAttribute('aria-pressed'),'true');
  await click('#redo');assert.equal(await opt1.getAttribute('aria-pressed'),'false');
  await wear(1);
  assert.equal(await page.locator('.garment-options').count(),0);
  assert.equal((await project()).sv.slots.bottom.hideOpt1,false);
  await click('#header [data-act=import]');
  const [optChooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#popover [data-act=card]')]);
  await optChooser.setFiles({name:'opt-SVChara.png',mimeType:'image/png',buffer:optCard});await ready();
  await tab('clothes');await group('bottom');
  assert.equal(await opt1.getAttribute('aria-pressed'),'false');
  await opt1.click();await ready();
  assert.equal(await opt1.getAttribute('aria-pressed'),'true');
  assert.ok((await glbNodes()).includes('o_cf_bot_huriru_00_op'));
  await wear(37);
  assert.equal(await page.locator('.garment-options [data-act=wear-option]').count(),2);
  assert.equal(await opt1.getAttribute('aria-pressed'),'true');
  assert.equal(await opt2.getAttribute('aria-pressed'),'true');
  await opt2.click();await ready();
  assert.equal(await opt2.getAttribute('aria-pressed'),'false');
  assert.equal((await project()).sv.slots.bottom.hideOpt1,false);
  assert.equal((await project()).sv.slots.bottom.hideOpt2,true);
  await opt1.click();await ready();
  assert.equal((await project()).sv.slots.bottom.hideOpt1,true);
  assert.equal((await project()).sv.slots.bottom.hideOpt2,true);
  await wear(1);
  console.log('PASS garment objOpt toggles, GLB visibility, card roundtrip, undo & reset');
  await group('top');assert.equal(await scroll(),top);
  await tab('hair');assert.equal(await grid.count(),0);
  await tab('items');assert.equal(await grid.count(),0);
  await tab('clothes');
  const glbMeshInfo=async name=>{
   await click('#header [data-act=export]');
   const pending=page.waitForEvent('download');
   await click('#popover [data-act="save-model"][data-ref=glb]');
   const buf=fs.readFileSync(await (await pending).path());
   const doc=JSON.parse(buf.toString('utf8',20,20+buf.readUInt32LE(12)));
   const node=doc.nodes.find(n=>n.name===name&&n.mesh!=null);
   if(!node)return null;
   const acc=doc.accessors[doc.meshes[node.mesh].primitives[0].attributes.POSITION];
   return {vertices:acc.count,minY:acc.min[1],maxY:acc.max[1]}
  };
  await group('top');
  await wear(3);
  const hemIn=page.locator('[data-act=wear-shirt][data-ref="0"]');
  const hemOut=page.locator('[data-act=wear-shirt][data-ref="1"]');
  assert.equal(await page.locator('.garment-hem [data-act=wear-shirt]').count(),2);
  await hemIn.click();await ready();
  assert.equal(await hemIn.getAttribute('aria-pressed'),'true');
  assert.equal((await project()).sv.slots.top.shirtType,0);
  assert.equal((await glbMeshInfo('o_cf_top_tshirt00_a_out')).vertices,3335);
  await hemOut.click();await ready();
  assert.equal(await hemOut.getAttribute('aria-pressed'),'true');
  assert.equal((await project()).sv.slots.top.shirtType,1);
  assert.equal((await glbMeshInfo('o_cf_top_tshirt00_a_out')).vertices,3783);
  await click('#undo');
  assert.equal(await hemIn.getAttribute('aria-pressed'),'true');
  assert.equal((await project()).sv.slots.top.shirtType,0);
  const hemCard=await download('save-original');
  for(const buf of [hemCard,await download('save-card')]){
   const doc=await readCard(new File([buf],'hem.png',{type:'image/png'}));
   assert.equal(doc.sv.slots.top.id,3);
   assert.equal(doc.sv.slots.top.shirtType,0)
  }
  await click('#redo');
  assert.equal(await hemOut.getAttribute('aria-pressed'),'true');
  await wear(1);
  assert.equal(await page.locator('.garment-hem').count(),0);
  await wear(17);
  assert.equal(await page.locator('.garment-hem').count(),0);
  await group('bottom');await wear(12);
  const parkerOut=(await glbMeshInfo('o_cf_top_parker00a')).vertices;
  await wear(1);
  const parkerSk=(await glbMeshInfo('o_cf_top_parker00a')).vertices;
  assert.notEqual(parkerSk,parkerOut,'top/17 must auto-switch n_out <-> n_skout on skirt');
  await wear(12);
  assert.equal((await glbMeshInfo('o_cf_top_parker00a')).vertices,parkerOut);
  console.log('PASS shirtType toggle (n_in/n_out), card roundtrip, undo/redo & auto n_skout switching');
  await group('outfit');
  const outfits=require('../../SSS/DefaultData/Character/0000/wardrobe-outfits.json').entries;
  const original=Array.from({length:70},(_,i)=>'P'+String(i+1).padStart(2,'0'));
  const series=['F01','F02','F03','F04','P41','F06','F07','P43','P46','F10'];
  const codes=[...original.slice(0,36),...series,...original.slice(36).filter(code=>!series.includes(code)),'F35','F46',
   'N01','N02','N04','N05','N06','N07','N08','N09','N10','N11','N12','N13',
   'F41','N14','N15','N16'];
  assert.deepEqual(outfits.map(o=>o.code),codes);
  const variants={F41:'P19',F10:'P41',N14:'P14',N15:'P16',N16:'P22'};
  assert.equal(outfits.filter(o=>o.variantOf).length,5);
  for(const [variant,parent] of Object.entries(variants)){
   assert.equal(outfits[codes.indexOf(variant)].variantOf,outfits[codes.indexOf(parent)].id)
  }
  const linkedItems={
   P08:['121/36','122/54'],P09:['122/52'],P12:['122/49'],P13:['122/5'],P14:['122/48','123/8'],
   P15:['123/11'],P25:['122/49'],P27:['122/55'],F07:['122/6']
  };
  for(const {code,accessories=[]} of outfits){
   assert.deepEqual(accessories.map(a=>a.type+'/'+a.id).sort(),linkedItems[code]??[],code)
  }
  assert.equal(await page.textContent('.garment-search output'),'95 套');
  assert.deepEqual(await visible.evaluateAll(list=>list.map(b=>b.querySelector('span').textContent)),outfits.map(o=>o.name));
  const seriesNames=series.map((_,i)=>'私服'+String(i+1).padStart(3,'0'));
  await query.fill('私服');
  assert.deepEqual(await visible.evaluateAll(list=>list.map(b=>b.querySelector('span').textContent.split(' · ')[0])),seriesNames);
  for(const [i,name] of seriesNames.entries()){
   await query.fill(name);
   assert.equal(await visible.getAttribute('data-ref'),String(codes.indexOf(series[i])),name)
  }
  await query.fill('私服 ５');
  assert.equal(await visible.getAttribute('data-ref'),String(codes.indexOf('P41')));
  await query.fill('');
  for(const [cat,n] of [['uniform',17],['theme',24],['casual',27],['swim',9],['inner',18]]){
   await click('.outfit-cats [data-outfit-cat="'+cat+'"]');
   assert.equal(await visible.count(),n,cat);
   assert.equal(await page.textContent('.garment-search output'),n+' / 95 套');
   if(cat==='casual')assert.deepEqual(await visible.evaluateAll(list=>
    list.slice(0,10).map(b=>b.querySelector('span').textContent.split(' · ')[0])),seriesNames)
  }
  await click('.outfit-cats [data-outfit-cat="uniform"]');
  await click('.outfit-grid [data-act=wear-outfit][data-ref="0"]');
  const sailorDoc=await project();
  assert.equal(sailorDoc.sv.slots.top.id,1);
  assert.equal(sailorDoc.sv.slots.bottom.id,1);
  assert.equal(sailorDoc.sv.slots.socks.id,11);
  assert.equal(sailorDoc.sv.slots.shoes.id,2);
  assert.equal(await page.getAttribute('.outfit-cats [data-outfit-cat="uniform"]','aria-pressed'),'true');
  await click('#undo');
  await click('.outfit-cats [data-outfit-cat="all"]');
  assert.equal(await visible.count(),95);
  for(const [term,expected] of [['变体',5],['露脐吊带牛仔',2],['猫耳耳机',1],['配饰',9]]){
   await query.fill(term);
   assert.equal(await visible.count(),expected,term)
  }
  await query.fill('');
  const outfit=async code=>{
   const index=codes.indexOf(code);
   assert.notEqual(index,-1,code);
   await click('.outfit-grid [data-act=wear-outfit][data-ref="'+index+'"]');
   assert.equal(await selected.getAttribute('data-ref'),String(index),code);
   return project()
  };
  const checkItems=(doc,expected)=>{
   const actual=Object.entries(doc.sv.slots).filter(([k,s])=>k.startsWith('item')&&s.type!==120);
   assert.deepEqual(actual.map(([,s])=>s.type+'/'+s.id).sort(),[...expected].sort());
   assert.deepEqual(doc.parts.filter(p=>p.slot.startsWith('item')).map(p=>p.slot).sort(),actual.map(([k])=>k).sort());
   for(const [k,s] of actual){
    assert.equal(s.visible,true,k);
    assert.ok(doc.parts.find(p=>p.slot===k).visible,k)
   }
  };
  const findItem=(doc,type,id)=>Object.keys(doc.sv.slots).find(k=>
   k.startsWith('item')&&doc.sv.slots[k].type===type&&doc.sv.slots[k].id===id);
  // The assembly can hide a whole layer even when the saved slot says
  // visible. Check the picker status computed from the live meshes.
  for(const [code,layers] of [['P09',{legwear:6,socks:13}],['P26',{bottom:35,innerBottom:24,socks:10}],['F02',{top:23,innerTop:24}]]){
   const worn=await outfit(code);
   if(code==='P26'){
    assert.equal(worn.sv.slots.legwear.id,0);
    assert.ok(!worn.parts.some(p=>p.slot==='legwear'))
   }
   for(const [key,id] of Object.entries(layers)){
    await group(key);
    await checkStatus('worn');
    assert.equal(await selected.getAttribute('data-number'),String(id),code+'/'+key)
   }
   await group('outfit')
  }
  console.log('PASS numbered casual cards, P09 garters, P26 without shorts, F02 layered hoodie');
  await query.fill('№ 95');
  assert.equal(await visible.getAttribute('data-ref'),'94');
  const leather=await outfit('N16');
  assert.deepEqual(slots.map(k=>leather.sv.slots[k].id),[0,0,17,14,8,0,0,19]);
  await query.fill('N15');
  assert.equal(await visible.getAttribute('data-ref'),'93');
  const concierge=await outfit('N15');
  assert.deepEqual(slots.map(k=>concierge.sv.slots[k].id),[0,0,2,0,0,0,3,4]);
  await query.fill('海滨吊带');
  assert.equal(await visible.count(),1);
  const seaside=await outfit('F10');
  assert.deepEqual(slots.map(k=>seaside.sv.slots[k].id),[38,24,0,12,0,0,0,26]);
  await query.fill('巫女千早');
  assert.equal(await visible.count(),2);
  assert.equal((await outfit('F41')).sv.slots.top.hideOpt1,true);
  assert.equal((await outfit('P19')).sv.slots.top.hideOpt1,false);
  await query.fill('');
  // A manually fitted pair of glasses must keep its slot even if the
  // source outfit used that slot for an accessory of its own.
  await tab('items');await group('item0');
  await click('[data-act=wear][data-ref="item0:0"]');
  await edit('[data-edit="attachment:item0:positionX"]',.4);
  const manual=await project();
  checkItems(manual,['123/1']);
  assert.equal(manual.sv.slots.item0.positionX,.4);
  await tab('clothes');await group('outfit');
  await query.fill('中式');
  assert.equal(await visible.count(),1);
  await query.fill('サブカル');
  assert.equal(await visible.count(),1);
  await visible.first().click();await ready();
  const chinaDoc=await project();
  assert.equal(chinaDoc.sv.slots.top.id,56);
  assert.equal(chinaDoc.sv.slots.bottom.id,41);
  assert.deepEqual(chinaDoc.sv.slots.front,manual.sv.slots.front);
  assert.deepEqual(chinaDoc.sv.slots.item0,manual.sv.slots.item0);
  checkItems(chinaDoc,['123/1','122/54','121/36']);
  const t56Info=await glbMeshInfo('o_cf_top_chinajersey00_top_a');
  const t56BotInfo=await glbMeshInfo('o_cf_top_chinajersey00_bot_out');
  assert.ok(t56Info.minY>0.7&&t56BotInfo.minY>0.7,'top/56 must sit on torso, got '+JSON.stringify({t56Info,t56BotInfo}));
  await click('#undo');
  assert.deepEqual((await project()).sv.slots,manual.sv.slots);
  await click('#redo');
  assert.deepEqual((await project()).sv.slots,chinaDoc.sv.slots);
  await query.fill('');await ready();
  // Changing an automatic clip makes it personal. The unedited headphones
  // should disappear on the next change, without removing the clip.
  const clip=findItem(chinaDoc,121,36);
  await tab('items');await group(clip);
  await edit('[data-edit="attachment:'+clip+':positionX"]',.6);
  await tab('clothes');await group('outfit');
  const beach=await outfit('P14');
  checkItems(beach,['123/1','121/36','122/48','123/8']);
  assert.equal(beach.sv.slots[clip].positionX,.6);
  assert.deepEqual(beach.sv.slots.item0,manual.sv.slots.item0);
  assert.equal(beach.sv.slots.top.hideOpt1,false);
  assert.equal(beach.sv.slots.bottom.id,26);
  const shades=beach.sv.slots[findItem(beach,123,8)];
  assert.deepEqual([shades.parentKeyType,shades.positionY,shades.positionZ,shades.rotationX],[7,-9,6,320]);
  const training=await outfit('N14');
  assert.deepEqual(slots.map(k=>training.sv.slots[k].id),[0,0,23,0,0,0,0,26]);
  checkItems(training,['123/1','121/36']);
  for(const k of ['item0',clip])assert.deepEqual(training.sv.slots[k],beach.sv.slots[k]);
  await click('#undo');
  assert.deepEqual((await project()).sv.slots,beach.sv.slots);
  console.log('PASS 95 outfits, variants, filters, search, manual and automatic accessories, top/56 bounds & undo/redo');
  await group('top');
  for(const width of [820,390,320]){
   await page.setViewportSize({width,height:844});await ready();
   if(!await grid.isVisible())await click('#maker-panel-toggle');
   assert.ok(await grid.isVisible());
   assert.ok(await grid.evaluate(g=>g.scrollWidth<=g.clientWidth+1));
   assert.ok(await page.locator('#maker-content').evaluate(g=>g.scrollWidth<=g.clientWidth+1));
   if(width===320){
    await shot('picker-mobile');
    await page.locator('[data-hex]').scrollIntoViewIfNeeded();
    await shot('colors-mobile')
   }
  }
  console.log('PASS garment search, lazy previews, original indices, shared meshes, scroll & responsive sizing')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
