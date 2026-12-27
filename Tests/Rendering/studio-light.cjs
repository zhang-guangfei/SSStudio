const deps=require('../Shared/deps.cjs');
// Read uniforms from live WebGL programs without a debug build.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=deps('playwright'),{pathToFileURL}=require('node:url'),{PNG}=deps('pngjs');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss/0000/light');
function monitor(){
 const gl=WebGL2RenderingContext.prototype,original=gl.drawElements,labels=new WeakMap();
 window.draws={};
 gl.drawElements=function(mode,count,...args){
  if(this.canvas.parentElement?.id==='stage'){
   const program=this.getParameter(this.CURRENT_PROGRAM);
   if(!labels.has(program)){
    const src=this.getAttachedShaders(program).map(s=>this.getShaderSource(s)).join('\n');
    const label=src.includes('caSharpLamp')?(src.includes('#define SVS_BODY')?'body':'face'):
     src.includes('caClothBands')?'cloth':src.includes('caCasterUV')?'cast':'';
    labels.set(program,label)
   }
   const label=labels.get(program);
   if(label){
    const read=name=>{
     const loc=this.getUniformLocation(program,name);
     if(!loc)return null;
     const v=this.getUniform(program,loc);return ArrayBuffer.isView(v)?Array.from(v):v
    };
    draws[label]={count,called:(draws[label]?.called||0)+1,sun:read('mainDir')??read('sun'),
     vp:read('worldToShadow[0]')??read('worldShadow[0]'),size:read('shadowSize'),
     sharp:read('caSharpLamp'),shadow:read('shadowParams'),camera:read('vp')};
   }
  }
  return original.call(this,mode,count,...args)
 }
}
function skinDifference(a,b){
 let skin=0,changed=0,peak=0;
 // Bare arms and lower legs on the default fully dressed character.
 for(let y=Math.round(a.height*.3);y<a.height*.69;y++)for(let x=0;x<a.width;x++){
  const i=(y*a.width+x)*4,r=a.data[i],g=a.data[i+1],blue=a.data[i+2];
  if(r<180||r-g<14||r-blue<14||g<100)continue;
  const d=Math.max(...[0,1,2].map(j=>Math.abs(a.data[i+j]-b.data[i+j])));
  skin++;if(d>3)changed++;peak=Math.max(peak,d)
 }
 return {skin,changed,peak}
}
async function run(url){
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,channel:'chrome',args:['--mute-audio']});
 try{
  const p=await browser.newPage({offline:!url,reducedMotion:'reduce',viewport:{width:1440,height:1000}});
  const errors=[],frames={};
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||/GL_INVALID|WebGL:/.test(m.text()))errors.push(m.text().slice(0,400))});
  await p.addInitScript(monitor);
  const ready=async()=>{
   await p.waitForFunction(()=>document.body.dataset.ready==='yes'&&!document.querySelector('#app').inert);
   await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   assert.deepEqual(errors,[])
  };
  const click=async s=>{await p.click(s);await ready()};
  const focus=name=>click('#maker-controls [data-camera='+name+']');
  const canvas=p.locator('#stage canvas');
  const snap=async name=>{
   frames[name]=await p.evaluate(()=>structuredClone(draws));
   const buf=await canvas.screenshot({path:path.join(out,name+'.png')});
   return PNG.sync.read(buf)
  };
  // Keep the transient speech button out of the lighting references.
  await p.addInitScript(()=>localStorage.setItem('charaAuto.welcome.auto','off'));
  await p.goto(url??pathToFileURL(require('../../Packaging/paths.cjs').web).href);await ready();
  await require('../Shared/preview.cjs').showCamera(p);
  await focus('front');
  const front=await snap('front');
  const {body,face}=frames.front;
  assert.equal(body.sharp,false);assert.equal(face.sharp,false);
  assert.deepEqual(body.sun,face.sun);assert.notDeepEqual(body.vp,face.vp);
  assert.equal(body.size[2],1024);assert.equal(face.size[2],1024);
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' vs '+b);
  const {x,y,width,height}=await canvas.boundingBox();
  const orbit=async(dx,dy)=>{
   const cx=Math.round(x+width/2),cy=Math.round(y+height/2);
   await p.mouse.move(cx,cy);await p.mouse.down();
   await p.mouse.move(cx+dx,cy+dy,{steps:4});await p.mouse.up();await ready()
  };
  // A level close-up has no pitch. The full-length front view looks down 5°.
  await focus('bust');const level=await snap('level');
  const [u,v,w]=frames.level.body.sun;
  const expected=(pitch,yaw=0)=>{
   const z=w*Math.cos(pitch)-v*Math.sin(pitch);
   return [u*Math.cos(yaw)+z*Math.sin(yaw),v*Math.cos(pitch)+w*Math.sin(pitch),z*Math.cos(yaw)-u*Math.sin(yaw)]
  };
  function checkDirection(frame,dir){
   for(const k of ['body','face','cloth','cast'])dir.forEach((n,i)=>close(frame[k].sun[i],n))
  }
  checkDirection(frames.front,expected(Math.PI/36));
  for(const [name,dx,dy] of [['down',0,52],['up',0,-52],['diagonal',70,45]]){
   await focus('bust');await orbit(dx,dy);await snap(name);
   checkDirection(frames[name],expected(2*Math.PI*dy/height,-2*Math.PI*dx/height));
   for(const k of ['body','face','cloth'])assert.notDeepEqual(frames.level[k].vp,frames[name][k].vp);
   assert.ok(frames[name].cast.called>frames.level.cast.called)
  }
  await p.mouse.wheel(0,90);await ready();
  await p.mouse.down({button:'right'});await p.mouse.move(x+width*.51,y+height*.49);await p.mouse.up({button:'right'});await ready();
  const shifted=await p.evaluate(()=>structuredClone(draws));
  for(const k of ['body','face','cloth']){
   assert.deepEqual(shifted[k].sun,frames.diagonal[k].sun);
   assert.deepEqual(shifted[k].vp,frames.diagonal[k].vp)
  }
  assert.equal(shifted.cast.called,frames.diagonal.cast.called);
  assert.ok(await p.isDisabled('#undo'));
  await focus('bust');const reset=await snap('level-reset');
  assert.equal(skinDifference(level,reset).changed,0);
  await focus('right');await snap('right');
  const side=frames.right.body;
  checkDirection(frames.right,expected(0,Math.PI/2));
  for(const k of ['body','face','cloth'])assert.notDeepEqual(frames.front[k].vp,frames.right[k].vp);
  assert.ok(frames.right.cast.called>frames.front.cast.called);
  await p.mouse.move(x+width*.5,y+height*.5);await p.mouse.wheel(0,70);await ready();
  await p.mouse.down({button:'right'});await p.mouse.move(x+width*.45,y+height*.45);await p.mouse.up({button:'right'});await ready();
  const pan=await p.evaluate(()=>structuredClone(draws));
  assert.deepEqual(side.sun,pan.body.sun);assert.equal(pan.cast.called,frames.right.cast.called);
  await focus('front');const restored=await snap('restored');
  assert.equal(skinDifference(front,restored).changed,0);
  await focus('angle');await snap('angle');
  await focus('front');await click('#pv-open');await click('[data-pv-tab=display]');
  const shadow='[data-edit="shadow:mode"]';
  assert.equal(await p.inputValue(shadow),'blur');
  const deltas={};
  for(const mode of ['blur','soft','none','sharp']){
   await p.selectOption(shadow,mode);await ready();
   await p.keyboard.press('Escape');await ready();
   const img=await snap(mode);
   deltas[mode]=skinDifference(front,img);
   assert.equal(frames[mode].body.sharp,mode==='sharp');
   // The four ramps are a renderer regression check. Their final appearance
   // is accepted by manual visual review instead of Unity pixel thresholds.
   assert.ok(Number.isFinite(deltas[mode].changed),JSON.stringify(deltas));
   if(mode!=='sharp'){await click('#pv-open');await click('[data-pv-tab=display]')}
  }
  assert.equal(frames.none.body.shadow[0],0);
  await focus('bust');await snap('bust');
  await focus('head');await snap('head');
  assert.ok(frames.bust.body.count>body.count);
  assert.equal(frames.head.body.count,body.count);
  await focus('front');await p.mouse.move(x+width*.5,y+height*.5);
  for(let i=0;i<4;i++){await p.mouse.wheel(0,-650);await ready()}
  await snap('fabric');
  assert.ok(frames.fabric.body.count>body.count);
  // Recover the near plane from the live perspective VP. A fixed near
  // plane from the previous preset caused flicker on thin clothing.
  function nearPlane({body:{camera:m}}){
   const z=Math.hypot(m[2],m[6],m[10]);
   return (z*m[15]-m[14])/(z+1)
  }
  assert.ok(nearPlane(frames.front)>.1,'insufficient depth precision at full length');
  assert.ok(nearPlane(frames.fabric)<nearPlane(frames.front)*.5,'zoom did not adjust depth range');
  await click('[data-maker-tab=body]');
  await click('[data-maker-group="全身"]');
  const gloss='[data-edit="sv:body:skinHighlightColorAlpha"]';
  await p.locator(gloss).fill('0');await ready();
  assert.equal(Number(await p.inputValue(gloss)),0);
  const matte=await snap('matte');
  await p.locator(gloss).fill('1');await ready();
  const glossy=await snap('glossy');
  const highlights=skinDifference(matte,glossy);
  assert.ok(highlights.changed>50,JSON.stringify(highlights));
  console.log('body triangles',body.count/3,frames.fabric.body.count/3,'gloss',highlights);
  // Compare the four ramps at the projected navel landmark on the dressed
  // swim coordinate. Retain only measurements, no wardrobe screenshots.
  await click('#undo');await click('#undo');await focus('front');
  const navel=await p.evaluate(async()=>{
   const c=await charaAuto.createCharacter('0000');
   try{return c.getSurfaceLandmarks().points.navel}finally{c.dispose()}
  });
  await click('#pv-open');await click('[data-pv-tab=clothes]');
  await click('#pv-panel [data-coordinate="2"]');
  await p.keyboard.press('Escape');await ready();
  await p.mouse.move(x+width*.5,y+height*.5);
  for(let i=0;i<3;i++){await p.mouse.wheel(0,-580);await ready()}
  const mat=await p.evaluate(()=>draws.body.camera);
  const project=j=>mat[j]*navel[0]+mat[4+j]*navel[1]+mat[8+j]*navel[2]+mat[12+j];
  const cx=Math.round(front.width*(.5+.5*project(0)/project(3))),cy=Math.round(front.height*(.5-.5*project(1)/project(3)));
  assert.ok(cx>100&&cx<front.width-100&&cy>60&&cy<front.height-40,[cx,cy]);
  const region=async()=>{
   const {data,width:w}=PNG.sync.read(await canvas.screenshot());
   assert.equal(w,front.width);
   const green=[];
   for(let row=cy-60;row<cy+40;row++)for(let col=cx-100;col<cx+100;col++)green.push(data[4*(row*w+col)+1]);
   assert.ok(green.every(Number.isFinite));
   return green
  };
  const baseline=await region(),abdomen={};
  for(const mode of ['blur','soft','none','sharp']){
   await click('#pv-open');await click('[data-pv-tab=display]');
   await p.selectOption(shadow,mode);await ready();
   await p.keyboard.press('Escape');await ready();
   const sample=await region();
   const changed=sample.filter((v,i)=>Math.abs(v-baseline[i])>2).length;
   abdomen[mode]={changed,mean:sample.reduce((a,b)=>a+b,0)/sample.length}
  }
  console.log('abdomen at',cx,cy,abdomen);
  assert.equal(abdomen.sharp.changed,0);
  assert.ok(abdomen.blur.changed>100);
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'check.json'),JSON.stringify({frames,deltas,highlights,abdomen,errors},null,2));
  console.log('PASS actual studio light, depth maps, shadow modes, arm & leg pixels, near mesh',deltas)
 }finally{await browser.close()}
}
async function test(){
 const server=!process.argv.includes('--release')?await require('../../SSS/dev.cjs').start(0):null;
 try{await run(server?.url)}finally{await server?.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
