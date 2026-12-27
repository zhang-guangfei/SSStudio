// Check the bytes from the actual packaged scripts, not a separate invocation
// of the packer. Requires release:personal and build:site for this version,
// or just build:site when invoked with --site.
// Shared digest entries (e.g. clothing detail textures) have a single disk file.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createInterface}=require('node:readline');
const {inflateSync}=require('node:zlib');
const {site,web,windows,fromApp}=require('../../Packaging/paths.cjs');
const {selectedFoundation,sha,welcome,welcomePath}=fromApp('./editor-inputs.cjs');
const {assetBytes,maskPixels,portraitPixels}=fromApp('./Core/IO/Packages/assets.mjs');
const {startupOutfit}=fromApp('./Core/App/embedded.mjs');
const {selectedStyleMasks}=fromApp('./Core/Engine/Character/styles.mjs');
const {defaultSV}=fromApp('./Core/IO/Cards/cards.mjs');
const defaults=fromApp('./DefaultData/Character/0000/character.json');
const reference=selectedFoundation();
const bytes=s=>Buffer.from(s,'base64');
const same=(a,b,label)=>assert.ok(Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(b),label);

// Find the JS boundary from the closing tag preceding the generated license.
// Feeding the entire file to readline would also concatenate the large
// single-line JS literal. Only the individual asset lines belong there.
async function checkStandalone(js,blocks){
 const close=Buffer.from('</script>\n<!--\n'),open=Buffer.from('<script>');
 const file=await fs.promises.open(web,'r');
 let start;
 try{
  const {size}=await file.stat();
  const tail=Buffer.alloc(Math.min(size,1024*1024));
  const pos=size-tail.length;
  const {bytesRead}=await file.read(tail,0,tail.length,pos);
  assert.equal(bytesRead,tail.length);
  const index=tail.lastIndexOf(close);
  assert.ok(index>=0,'Standalone script end or license missing');
  start=pos+index-js.length-open.length;
  assert.ok(start>0,'Truncated standalone page')
 }finally{await file.close()}
 let offset=0;
 for await(const chunk of fs.createReadStream(web,{start,end:start+open.length+js.length-1})){
  const data=offset?chunk:chunk.subarray(open.length);
  if(!offset)assert.ok(chunk.subarray(0,open.length).equals(open),'Standalone script tag missing');
  assert.ok(data.equals(js.subarray(offset,offset+data.length)),'Standalone and Windows JS differ at chunk '+offset);
  offset+=data.length
 }
 assert.equal(offset,js.length,'Truncated standalone JS');
 const lines=createInterface({input:fs.createReadStream(web,{end:start-1}),crlfDelay:Infinity});
 const remaining=new Map(blocks);
 // Exercise the file: branch of the runtime against exactly one live block.
 let block;
 globalThis.location={protocol:'file:'};
 globalThis.document={getElementById:id=>block?.id===id?block:null};
 try{
  for await(const line of lines){
   if(!line.startsWith('<script type="application/octet-stream"'))continue;
   const match=/^<script type="application\/octet-stream" id="sss-([a-f0-9]{64})">/.exec(line);
   assert.ok(match&&line.endsWith('</script>'),'Malformed standalone asset');
   const digest=match[1],item=remaining.get(digest);
   assert.ok(item,'Duplicate or unregistered standalone asset '+digest);
   remaining.delete(digest);
   block={id:'sss-'+digest,textContent:line.slice(match[0].length,-9)};
   const packed=bytes(block.textContent);
   assert.equal(sha(packed),digest,'Standalone asset digest '+digest);
   assert.ok(packed.toString('base64')===block.textContent,'Noncanonical asset encoding '+digest);
   assert.equal(sha(await assetBytes(item.entry)),item.id.slice(0,64),'Standalone asset '+item.id);
   block=null
  }
 }finally{
  lines.close();
  delete globalThis.document;delete globalThis.location
 }
 assert.equal(remaining.size,0,'Missing standalone data blocks')
}

async function check(file,deployed){
 const js=fs.readFileSync(file);
 const start=Buffer.from('const __CA_START__=/*CA_FOUNDATION*/');
 assert.ok(js.subarray(0,start.length).equals(start));
 const end=js.indexOf('/*CA_END*/;');
 assert.ok(end>start.length);
 const source=JSON.parse(js.toString('utf8',start.length,end));
 const root=deployed?path.dirname(site):windows;
 const used=new Set(),blocks=new Map();
 const listed=deployed?[]:JSON.parse(fs.readFileSync(path.join(windows,'assets/manifest.json'))).files
  .filter(r=>r.path.startsWith('app/library/'));
 const manifest=new Map(listed.map(r=>[r.path,r]));
 assert.equal(manifest.size,listed.length,'Duplicate Windows asset');
 async function read(entry){
  if(!entry.url){
   assert.ok(!deployed,'Deployment asset must be external');
   return assetBytes(entry)
  }
  assert.match(entry.url,/^app\/library\/[a-f0-9]{64}\.(bin|mp3|png)$/);
  assert.equal(entry.content,undefined,'Unexpected embedded copy of '+entry.url);
  used.add(entry.url);
  const data=fs.readFileSync(path.join(root,entry.url));
  const digest=sha(data);
  assert.equal(digest,path.basename(entry.url).split('.')[0]);
  assert.equal('sha256-'+sha(data,'base64'),entry.integrity);
  if(!deployed){
   assert.equal(manifest.get(entry.url)?.sha256,digest,entry.url);
   assert.equal(manifest.get(entry.url).bytes,data.length,entry.url)
  }
  const raw=await assetBytes({content:data,codec:entry.codec});
  if(!deployed)blocks.set(digest,{entry,id:sha(raw)});
  return raw
 }
 async function png(url,encoded,label){
  if(!encoded){assert.equal(url,encoded,label);return}
  const data=bytes(encoded);
  assert.equal(url,'app/library/'+sha(data)+'.png',label);
  same(await read({url,integrity:'sha256-'+sha(data,'base64')}),data,label)
 }
 assert.ok(source.runtime.url);
 same(await read(source.runtime),bytes(reference.runtime),'runtime.zip');
 const startup=deployed?fromApp('./Tools/Builtin/startup-runtime.cjs')(reference):null;
 if(startup){
  same(await read(source.startupRuntime),startup.bytes,'startup runtime');
  assert.deepEqual(source.startupClothes,startup.clothes);
  const html=fs.readFileSync(site,'utf8');
  assert.doesNotMatch(html,/<link rel="preload"/,'A preload bypasses the startup cache');
  const loader=html.match(/<script id="site-start">([\s\S]+?)<\/script>/)?.[1];
  assert.ok(loader,'Missing site bootstrap');
  const startupPlan=JSON.parse(loader.slice(loader.lastIndexOf(')(')+2,-2));
  const {script,bundles,sizes}=startupPlan;
  assert.deepEqual(script,{url:'app/charaAuto.js',bytes:js.length,integrity:'sha256-'+sha(js,'base64')});
  assert.deepEqual(bundles,[source.startupRuntime,source.svsShaders.portrait.imagePack]);
  const planned=[...bundles,...startupOutfit(source)];
  assert.deepEqual(sizes,Object.fromEntries(planned.map(({url})=>[url,fs.statSync(path.join(root,url)).size])));
  const csp=html.match(/script-src [^;]+/)[0];
  for(const body of [loader,js,html.match(/<script id="guide-start">([\s\S]+?)<\/script>/)[1]])
   assert.ok(csp.includes("'sha256-"+sha(body,'base64')+"'"),'Missing CSP digest');
  assert.doesNotMatch(csp,/unsafe-(inline|eval)/);
  if(fs.existsSync(welcomePath(welcome.portrait))){
   const art=html.match(/<img id="guide-art"[^>]+data-src="([^"]+)"/);
   await png(art?.[1],fs.readFileSync(welcomePath(welcome.portrait)).toString('base64'),'welcome art')
  }
 }
 same(await read(source.music),bytes(reference.music.content),'audio');
 assert.equal(source.svCard,reference.svCard);
 assert.deepEqual(source.maker,reference.maker);
 assert.equal(source.startupFace.layers.length,5);
 for(const layer of [source.startupFace,...source.startupFace.layers,source.startupFace.previous])
  assert.equal(sha(bytes(layer.content))+'.png',layer.id);
 assert.deepEqual(source.looks.catalog,reference.looks.catalog);
 if(reference.looks.physics){
  const {rigs,...meta}=reference.looks.physics,{rigs:stored,...info}=source.looks.physics;
  // The packaged JSON represents signed zero in mirrored collider axes as 0.
  assert.deepEqual(info,JSON.parse(JSON.stringify(meta)));
  assert.deepEqual(Object.keys(stored),Object.keys(rigs));
  for(const [id,rig] of Object.entries(rigs)){
   const entry=stored[id],data=Buffer.from(JSON.stringify(rig));
   same(await read(entry),data,id+' cloth rig');
  }
 }
 if(reference.looks.hems){
  assert.deepEqual(Object.keys(source.looks.hems),Object.keys(reference.looks.hems));
  for(const [id,hem] of Object.entries(reference.looks.hems)){
   const entry=source.looks.hems[id],data=Buffer.from(JSON.stringify(hem));
   same(await read(entry),data,id+' hem');
  }
 }
 const expectedFiles={...reference.looks.files,...startup?.files};
 assert.deepEqual(Object.keys(source.looks.files).sort(),Object.keys(expectedFiles).sort());
 for(const [id,f] of Object.entries(expectedFiles)){
  const item=source.looks.files[id];
  assert.equal(item.name,f.name);
  assert.equal(item.kind,f.kind);
  assert.ok(item.url,id);
  same(await read(item),f.readBytes?f.readBytes():bytes(f.content),id)
 }
 for(const scene of reference.scenes){
  same(await read(source.scenes.find(r=>r.id===scene.id)),bytes(scene.content),scene.name)
 }
 const portrait=source.svsShaders.portrait;
 const pack=await read(portrait.imagePack);
 for(const [id,encoded] of Object.entries(reference.svsShaders.cloth.images))
  await png(source.svsShaders.cloth.images[id],encoded,'cloth '+id);
 for(const [id,r] of Object.entries(reference.looks.previews))
  await png(source.looks.previews[id].icon,r.icon,'preview '+id);
 for(const [i,r] of reference.looks.outfits.entries())
  await png(source.looks.outfits[i].icon,r.icon,'outfit '+r.code);
 for(const [slot,rows] of Object.entries(reference.looks.makerThumbs))for(const [id,data] of Object.entries(rows)){
  const thumb=source.looks.makerThumbs[slot][id];
  if(deployed)await png(thumb,data.split(',')[1],slot+'/'+id);
  else assert.equal(thumb,data)
 }
 const skin=source.looks.skin;
 same(await read(skin.layers),bytes(reference.looks.skin.layers),'skin base');
 assert.ok(Array.isArray(skin.styles));
 for(const [i,s] of reference.looks.skin.styles.entries()){
  if(s.mask)same(await read(skin.styles[i].mask),bytes(s.mask),'body style '+i);
  else assert.equal(skin.styles[i].mask,s.mask)
 }
 for(const [id,stamp] of Object.entries(reference.looks.female.paint)){
  const row=source.looks.female.paint[id];
  await png(row.icon,stamp.icon,'stamp '+id);
  if(stamp.pixels)same(await read(row.pixels),bytes(stamp.pixels),'paint layer '+id)
 }
 let images=0,masks=0;
 for(const [id,blob] of Object.entries(reference.svsShaders.portrait.images)){
  same(await portraitPixels(portrait.images[id],pack),inflateSync(bytes(blob.data)),id);images++
 }
 const deferred=deployed&&!!reference.maker;
 assert.equal(!!source.looks.deferredStyles,deferred);
 const active=deferred?selectedStyleMasks(reference.looks,defaultSV(reference.maker,defaults.coordinate)):null;
 for(const [key,options] of Object.entries(reference.looks.masks)){
  for(const [id,[[,,data],icon]] of Object.entries(options)){
   const [[,,entry],thumb]=source.looks.masks[key][id],label=key+'/'+id;
   if(deferred)await png(thumb,icon,label);
   else assert.equal(thumb,icon,label);
   if(active?.has(data))assert.ok(!entry.url,'Unexpected first-frame fetch for '+label);
   const stored=entry.url?{data:await read(entry),filter:entry.filter}:entry;
   same(maskPixels(stored),inflateSync(bytes(data)),label);masks++
  }
 }
 async function layer(row,original,label){
  assert.equal(!!row?.pixels,!!original?.pixels,label);
  if(!original?.pixels)return;
  assert.equal(!!row.pixels.url,deferred&&!active.has(original.pixels),label);
  const data=row.pixels.url?await read(row.pixels):bytes(row.pixels);
  same(data,bytes(original.pixels),label)
 }
 for(const [field,rows] of Object.entries(reference.looks.bodyLayers))for(const [id,row] of Object.entries(rows))
  await layer(source.looks.bodyLayers[field][id],row,field+'/'+id);
 for(const [i,head] of reference.looks.heads.entries())
  await layer(source.looks.heads[i].detailMap,head.detailMap,'head/'+i);
 await layer(source.looks.female.eyeShade,reference.looks.female.eyeShade,'eye shade');
 const files=deployed?fs.readdirSync(path.join(root,'app/library')).map(f=>'app/library/'+f):[...manifest.keys()];
 assert.deepEqual(files.sort(),[...used].sort());
 if(!deployed)await checkStandalone(js,blocks);
 console.log(deployed?'Site':'Offline + Windows',{files:Object.keys(source.looks.files).length,images,masks,
  backgrounds:source.scenes.length,external:used.size,scriptBytes:js.length})
}
async function run(){
 if(!process.argv.includes('--site'))await check(path.join(windows,'app/charaAuto.js'),false);
 await check(path.join(path.dirname(site),'app/charaAuto.js'),true)
}
run().catch(e=>{console.error(e);process.exitCode=1});
