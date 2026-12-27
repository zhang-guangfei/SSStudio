const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('../Shared/deps.cjs')('playwright');
const {PNG}=require('../Shared/deps.cjs')('pngjs');
const {url}=require('../Shared/preview.cjs');
const dir=path.join(__dirname,'../Reports/sss/0000/advanced');
fs.mkdirSync(dir,{recursive:true});

async function test(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio','--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1500,height:950},reducedMotion:'reduce'});
  page.setDefaultTimeout(26000);
  const errors=[];
  page.on('pageerror',error=>{console.error(error);errors.push(error.message)});
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:/.test(m.text()))errors.push(m.text())});
  const idle=async()=>{
   await page.waitForFunction(()=>document.body.dataset.ready&&!document.querySelector('#app').inert);
   assert.equal(await page.getAttribute('body','data-ready'),'yes',await page.textContent('#modal'));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.deepEqual(errors,[]);
   assert.equal(await page.locator('#notice.bad:visible').count(),0,await page.textContent('#notice'))
  };
  const click=async selector=>{await page.locator(selector).first().click();await idle()};
  const step=key=>click('#tabs>.ca-step[data-ref="'+key+'"]');
  const layer=key=>click('#tools [data-ca-layer="'+key+'"]');
  const checkTools=async()=>{
   const buttons=page.locator('#tools button:visible');
   assert.deepEqual(await buttons.allTextContents(),['外观','线框','贴图','骨骼','蒙皮','遮罩','碰撞体','动作']);
   assert.ok(await buttons.evaluateAll(items=>{
    const view=document.querySelector('#viewport').getBoundingClientRect();
    const rects=items.map(b=>b.getBoundingClientRect());
    return rects.every(r=>r.x>=view.x&&r.right<=view.right&&r.y===rects[0].y)
   }))
  };
  const names=['模型与网格','材质与贴图','骨骼与蒙皮','可见性与身体遮罩','参数联动','形态键与表情','姿势与动作','骨链与碰撞','灯光与着色器'];
  const tabs=page.locator('#tabs');
  const checkTabs=async()=>{
   const {width,labels,titles,tops,issues}=await tabs.evaluate(list=>{
    const items=Array.from(list.querySelectorAll(':scope>.ca-step'));
    const box=list.getBoundingClientRect(),panel=document.querySelector('#right').getBoundingClientRect();
    const rects=items.map(item=>item.getBoundingClientRect()),issues=[];
    if(list.scrollWidth>list.clientWidth+1||box.left<panel.left||box.right>panel.right)issues.push('tablist overflow');
    items.forEach((item,i)=>{
     const r=rects[i];
     if(item.scrollWidth>item.clientWidth+1||r.left<box.left||r.right>box.right||r.top<box.top||r.bottom>box.bottom)
      issues.push(item.id+' overflow');
     if(!item.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))issues.push(item.id+' covered');
     if(rects.slice(0,i).some(p=>p.left<r.right&&r.left<p.right&&p.top<r.bottom&&r.top<p.bottom))issues.push(item.id+' overlap')
    });
    return {width:list.clientWidth,labels:items.map(item=>item.innerText.trim()),titles:items.map(item=>item.title),
     tops:rects.map(r=>r.top),issues}
   });
   assert.deepEqual(issues,[],'Tab layout at '+width+'px: '+issues.join(', '));
   assert.deepEqual(tops,[...Array(5).fill(tops[0]),...Array(4).fill(tops[5])]);
   assert.ok(tops[0]<tops[5]);
   assert.ok(titles.every((title,i)=>title.startsWith(names[i]+' · ')));
   assert.ok(labels.every(Boolean));
   if(width>=390)assert.deepEqual(labels.slice(0,3),names.slice(0,3));
   if(width<=300)assert.ok(labels.slice(0,3).every((label,i)=>label.length<names[i].length));
   for(const name of names)assert.equal(await tabs.getByRole('tab',{name,exact:true}).count(),1,name)
  };
  const slot=key=>click('#slots [data-act=select][data-ref="'+key+'"]');
  const shot=async name=>{await page.mouse.move(2,2);await page.screenshot({path:path.join(dir,'assembly-'+name+'.png')})};
  const capture=async()=>{
   await click('#file-tools [data-act=export]');
   const [file]=await Promise.all([page.waitForEvent('download'),click('#popover [data-act=capture]')]);
   return fs.readFileSync(await file.path())
  };
  await page.goto(await url(browser));await idle();
  const canvas=await page.locator('#stage canvas').elementHandle();
  await click('[data-maker-tab=clothes]');await click('.garment-grid [data-number="1"]');
  await click('#settings-open');await click('#popover [data-act=advanced][data-ref=assets]');
  await slot('top');
  await checkTabs();
  assert.equal(await page.locator('#left [data-act=library]').count(),0);
  assert.equal(await page.locator('#left .panel-heading [data-ca-action]').count(),2);
  await checkTools();
  assert.equal(await page.locator('#views,#floor,#tools svg,#tools-right,#ca-checks,#ca-layers-toggle').count(),0);
  assert.equal(await page.getAttribute('#tools [data-ca-layer=clear]','aria-pressed'),'true');
  assert.equal(await page.isVisible('.ca-clock'),false);
  await shot('mesh');
  await page.locator('#ca-tab-assets').focus();
  for(const [key,target] of [['ArrowRight','materials'],['ArrowLeft','assets'],['ArrowDown','shape'],['ArrowUp','assets'],['End','light'],['Home','assets']]){
   await page.keyboard.press(key);await idle();
   assert.equal(await tabs.locator('#ca-tab-'+target+'[aria-selected=true]:focus').count(),1,key);
   assert.equal(await page.getAttribute('#ca-tab-body','data-step'),target,key)
  }
  const widthOf=async s=>(await page.locator(s).boundingBox()).width;
  const rightWidth=await widthOf('#right'),divider=page.locator('#ca-divider');
  const drag=async delta=>{
   const r=await divider.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+delta,y,{steps:4});await page.mouse.up();await idle()
  };
  await drag(-148);
  assert.ok(Math.abs(await widthOf('#right')-rightWidth-148)<2);
  await checkTabs();
  await click('#ca-hide-right');
  assert.equal(await page.isVisible('#right'),false);
  assert.equal(await page.isVisible('#ca-divider'),false);
  await click('#ca-show-right');
  assert.ok(Math.abs(await widthOf('#right')-rightWidth-148)<2);
  await checkTabs();
  await divider.press('ArrowRight');await idle();
  assert.ok(Math.abs(await widthOf('#right')-rightWidth-132)<2);
  await drag(-900);
  assert.ok(Math.abs(await widthOf('#viewport')-320)<2);
  await checkTools();await checkTabs();
  await click('#ca-playback');await checkTools();await click('#ca-playback');
  await drag(640);
  assert.ok(Math.abs(await widthOf('#right')-300)<2);
  await checkTabs();
  await divider.dblclick();await idle();
  assert.ok(Math.abs(await widthOf('#right')-rightWidth)<2);
  await checkTabs();
  await click('[data-ca-action=empty]');assert.ok(await page.locator('#slots [data-status=empty]:visible').count());
  await click('[data-ca-action=empty]');assert.equal(await page.locator('#slots [data-status=empty]:visible').count(),0);
  const original=await capture();
  const solo='#left .panel-heading [data-ca-action=solo]';
  const visibility=()=>page.locator('#slots [data-slot]').evaluateAll(items=>items.map(b=>b.dataset.status));
  const initialStatus=await visibility();
  const sameImage=(source,result)=>{
   // Independent WebGL resolves can round by one level at anti-aliased edges.
   const before=PNG.sync.read(source),after=PNG.sync.read(result);
   assert.equal(before.width,after.width);assert.equal(before.height,after.height);
   let changed=0,peak=0;
   for(let i=0;i<after.data.length;i++){
    const d=Math.abs(before.data[i]-after.data[i]);
    if(d){changed++;peak=Math.max(peak,d)}
   }
   assert.ok(peak<=1&&changed<before.data.length*.001,'Unexpected change: '+changed+' channels, peak '+peak)
  };
  const viewport=options=>page.locator('#stage canvas').screenshot(options);
  await page.mouse.move(2,2);
  const full=await viewport();
  await click(solo);await shot('solo');
  assert.equal(await page.getAttribute(solo,'aria-pressed'),'true');
  const topOnly=await viewport();
  assert.ok(!full.equals(topOnly));
  assert.match(await page.textContent('.ca-legend'),/仅显示上装/);
  await layer('wire');await shot('wire');
  assert.equal(await page.getAttribute('#tools [data-act=wire]','aria-pressed'),'true');
  const wireOnly=await viewport();
  // Compare against the actual backdrop at each pixel of the dyed collar and
  // tie. A filled overlay hides the backdrop, a blank canvas has no edges.
  const backdrop=await viewport({style:'#stage canvas{opacity:0!important}'});
  const dyedPixels=bytes=>{
   const {width,height,data}=PNG.sync.read(bytes),pixels=[];
   for(let y=Math.floor(height*.2);y<height*.8;y++)for(let x=Math.floor(width*.25);x<width*.75;x++){
    const i=(y*width+x)*4;
    if(Math.abs(data[i]-data[i+2])>35)pixels.push(i)
   }
   return pixels
  };
  const dyed=dyedPixels(topOnly),lines=PNG.sync.read(wireOnly).data,bg=PNG.sync.read(backdrop).data;
  let gaps=0,red=0,blue=0;
  for(const i of dyed){
   const diff=Math.max(Math.abs(lines[i]-bg[i]),Math.abs(lines[i+1]-bg[i+1]),Math.abs(lines[i+2]-bg[i+2]));
   if(diff<=2)gaps++;
   else if(lines[i]-lines[i+2]>35)red++;
   else if(lines[i+2]-lines[i]>35)blue++
  }
  // Front and rear edges overlap densely at the knot and the folded collar.
  assert.ok(gaps>dyed.length*.07&&red>dyed.length*.05&&blue>dyed.length*.05,
   'Wireframe over '+dyed.length+' dyed pixels: '+red+' red, '+blue+' blue, '+gaps+' gaps');
  sameImage(original,await capture());
  await page.mouse.move(2,2);sameImage(wireOnly,await viewport());
  await page.keyboard.press('w');await idle();
  assert.equal(await page.getAttribute('#tools [data-act=wire]','aria-pressed'),'false');
  sameImage(topOnly,await viewport());
  await layer('texture');await shot('texture');
  assert.match(await page.textContent('.ca-legend'),/白模 · 无贴图/);
  const white=await viewport();
  assert.ok(!topOnly.equals(white));
  // The dyed sailor collar and tie must disappear from the untextured model.
  assert.ok(dyed.length>1000&&dyedPixels(white).length<100);
  await layer('wire');assert.ok(!white.equals(await viewport()));
  assert.equal(await page.getAttribute('#tools [data-ca-layer=texture]','aria-pressed'),'true');
  assert.equal(await page.getAttribute('#tools [data-act=wire]','aria-pressed'),'true');
  await layer('wire');
  await layer('weights');await shot('texture-weights');
  assert.match(await page.textContent('.ca-legend'),/顶点.*白模/);
  sameImage(original,await capture());
  await layer('clear');
  await page.mouse.move(2,2);sameImage(topOnly,await viewport());
  await slot('innerTop');
  assert.equal(await page.getAttribute('#slots [data-slot=innerTop]','data-status'),'covered');
  assert.equal(await page.getAttribute(solo,'aria-pressed'),'true');
  assert.ok(!topOnly.equals(await viewport()));
  await layer('weights');
  assert.match(await page.textContent('.ca-legend'),/仅显示内搭上装.*顶点/);
  await layer('clear');await slot('shoes');await shot('solo-shoes');
  // These shoes fit differently when the outfit's sock adjustment is off.
  // Look for both blue uppers, with no character above them, in either state.
  const shoesOnly=async()=>{
   const {width,height,data}=PNG.sync.read(await viewport());
   const pixel=(x,y)=>data.subarray((Math.floor(y*height)*width+Math.floor(x*width))*4).slice(0,3);
   for(const x of [.25,.75]){
    const [r,g,b]=pixel(x,.5);
    assert.ok(b-r>50&&g-r>40,'Missing shoe at '+x);
    assert.ok(pixel(x,.25).every(c=>c>225),'Unexpected leg above shoe at '+x)
   }
  };
  await shoesOnly();
  assert.deepEqual(await visibility(),initialStatus);
  await page.keyboard.press('Escape');await idle();
  assert.equal(await page.getAttribute(solo,'aria-pressed'),'false');
  await page.mouse.move(2,2);sameImage(full,await viewport());
  await click('#slots [data-act=visible][data-ref=shoes]');
  const hiddenStatus=await visibility();
  await click(solo);await page.mouse.move(2,2);
  assert.equal(await page.getAttribute('#slots [data-slot=shoes]','data-status'),'off');
  await shoesOnly();
  await slot('top');await click(solo);
  assert.deepEqual(await visibility(),hiddenStatus);
  await click('#undo');assert.deepEqual(await visibility(),initialStatus);
  await click(solo);await slot('base');await layer('mask');
  assert.match(await page.textContent('.ca-legend'),/仅显示基础模型.*整套裁切 9,492 面/);
  await layer('clear');await click('[data-ca-action=empty]');await slot('eyes');
  assert.equal(await page.getAttribute(solo,'aria-pressed'),'false');
  assert.ok(await page.isDisabled(solo));
  await slot('top');await click('[data-ca-action=empty]');
  await layer('rig');
  await page.waitForFunction(()=>document.querySelector('[data-ca-original]')?.textContent.includes('103'));
  assert.match(await page.textContent('[data-step=rig]'),/111 个关节 · 33 个有权重/);
  assert.match(await page.textContent('[data-step=rig]'),/1,866 顶点/);
  assert.equal(await page.locator('[data-step=rig] [data-ca-layer]').count(),0);
  assert.equal(await page.getAttribute('[data-ca-whole=part]','aria-pressed'),'true');
  assert.equal(await page.getAttribute('[data-ca-whole=all]','aria-pressed'),'false');
  assert.match(await page.textContent('.ca-legend'),/父级当前子级/);
  await shot('rig');
  await click('[data-ca-whole=all]');
  assert.equal(await page.getAttribute('[data-ca-whole=all]','aria-pressed'),'true');
  await click('#ca-playback');
  const joint=await page.locator('.ca-bone-labels').evaluate(el=>{
   const pixels=el.getContext('2d').getImageData(0,0,el.width,el.height).data;
   const box=el.getBoundingClientRect();
   const [parent,current,child]=Array.from(document.querySelectorAll('.ca-legend i'),i=>parseInt(i.style.getPropertyValue('--marker').slice(1),16));
   const colors=new Set();
   let x=0,y=0,n=0;
   for(let i=0;i<pixels.length;i+=4){
    if(pixels[i+3]!==255)continue;
    const color=(pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2];
    colors.add(color);
    if(color===current){x+=i/4%el.width;y+=Math.floor(i/4/el.width);n++}
   }
   return {family:[parent,current,child].every(c=>colors.has(c))&&new Set([parent,current,child]).size===3,
    x:box.x+x/n*box.width/el.width,y:box.y+y/n*box.height/el.height}
  });
  assert.ok(joint.family);
  await click('[data-ca-joint="1"]');
  await page.mouse.click(joint.x,joint.y);await idle();
  assert.equal(await page.inputValue('[data-ca-select=bone]'),'0');
  await click('#ca-playback');
  await layer('weights');
  await shot('weights');await click('[data-ca-joint="1"]');await click('[data-ca-whole="part"]');
  assert.equal(await page.inputValue('[data-ca-select=bone]'),'1');
  await step('physics');await click('[data-step=physics] [data-ca-layer=bones]');await layer('bodies');await layer('mask');await layer('wire');
  await shot('layers');
  assert.match(await page.textContent('.ca-legend'),/碰撞体/);
  assert.match(await page.textContent('[data-step=coverage]'),/3,916 面/);
  sameImage(original,await capture());
  await layer('clear');
  assert.equal(await page.locator('.ca-legend:visible').count(),0);
  await step('physics');await page.selectOption('[data-ca-select=chain]','0');await idle();
  assert.match(await page.textContent('.ca-legend'),/5 个模拟点/);
  await layer('bodies');await shot('physics');await layer('clear');
  await step('materials');
  const channels=['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','alphaMap','layerMask',
   'clothDetail','clothExtra','clothCap','clothCap2','clothCapMask','hairGloss','hairCap','hairRamp','hairExtra','hairPigment'];
  const rows=selector=>page.locator('.tc-row'+selector).evaluateAll(items=>items.map(row=>row.dataset.channel));
  assert.deepEqual(await rows(''),channels);
  assert.deepEqual(await rows(':visible'),['map','normalMap','layerMask','clothDetail']);
  assert.equal(await page.getAttribute('.tc-table [data-empty-count]','data-empty-count'),'14');
  await click('.tc-table [data-empty-count]');
  assert.deepEqual(await rows(':visible'),channels);
  assert.equal(await page.textContent('.tc-row[data-channel=hairPigment] b'),'挑染与内层');
  await click('.tc-table [data-empty-count]');await shot('surface');
  const headings=await page.locator('[data-step=materials] h3').allTextContents();
  assert.ok(headings.findIndex(t=>t.startsWith('纹理绑定'))<headings.findIndex(t=>t.startsWith('材质参数')));
  assert.ok(headings.findIndex(t=>t.startsWith('材质参数'))<headings.findIndex(t=>t.startsWith('分区染色')));
  const tint='#inspector [data-edit="tint:0:2"]',initial=await page.inputValue(tint);
  await page.fill(tint,'#1c52b7');await idle();
  assert.equal(await page.inputValue(tint),'#1c52b7');
  await click('#undo');
  assert.equal(await page.inputValue(tint),initial);
  await step('drivers');await shot('rules');
  assert.ok(await page.locator('[data-ca-rule]:visible').count());
  await slot('head');await step('shape');
  assert.ok(await page.locator('.ca-morphs .slider').count()>100);
  const facial='#inspector [data-edit="facials:eyes"]',eyes=await page.inputValue(facial);
  await page.selectOption(facial,'2');await idle();
  assert.equal(await page.inputValue(facial),'2');
  await click('#undo');
  assert.equal(await page.inputValue(facial),eyes);
  await step('motion');await click('#ca-playback');await page.selectOption('.ca-clock select','wave');await idle();
  await click('[data-ca-player=toggle]');const t=await page.textContent('.ca-time');
  await click('[data-ca-player=step]');assert.notEqual(await page.textContent('.ca-time'),t);
  await shot('playback');
  await click('#ca-playback');assert.equal(await page.isVisible('.ca-clock'),false);
  await click('#ca-playback');assert.equal(await page.inputValue('.ca-clock select'),'wave');
  await step('light');await click('[data-act=pbr-check]');await click('[data-act=pbr-check]');
  await slot('top');await layer('weights');
  for(const [width,height] of [[1400,800],[1120,768],[880,720],[390,760],[320,568]]){
   await page.setViewportSize({width,height});await idle();
   await checkTools();await shot('size-'+width);
   if(width<=860)await click('#mobile-nav [data-act=mobile-right]');
   await checkTabs();
   if(width<=860)await click('#right [data-act=mobile-close]');
   assert.deepEqual(await page.evaluate(()=>Array.from(document.querySelectorAll('#tools,#left .panel-heading,#slots,#inspector,.ca-clock,.ca-layers')).filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth])),[])
  }
  await page.setViewportSize({width:1440,height:920});await click(solo);await click('#maker-shortcut');
  assert.equal(await page.locator('.ca-layers:visible,.ca-legend:visible,.ca-clock:visible,.ca-bone-labels:visible').count(),0);
  assert.ok(await canvas.evaluate(c=>c===document.querySelector('#stage canvas')));
  await click('#settings-open');await click('#popover [data-act=advanced][data-ref=assets]');
  assert.equal(await page.getAttribute(solo,'aria-pressed'),'false');
  assert.equal(await page.isVisible('.ca-clock'),false);
  console.log('PASS live assembly, solo preview, original vs patched skin, joint layers, cloth groups, 18 texture channels, timing and capture isolation')
 }finally{await browser.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1});
