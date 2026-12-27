'use strict';
// Standalone design review, outside the editor build and the user's catalog.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../..');
const use=require('node:module').createRequire(path.join(root,'SSS/package.json'));
const {selectedFoundation}=use('./editor-inputs.cjs');
const dist=path.join(root,'Tests/Reports/sss/0000/asset-view');
const assetPath=path.relative(dist,root).replaceAll('\\','/')+'/';
const copy=name=>fs.copyFileSync(path.join(__dirname,name),path.join(dist,name));
fs.mkdirSync(dist,{recursive:true});

async function index(source){
 const catalog=require('./catalog.cjs')(source);
 const drivers=await require('./drivers.cjs')(source);
 const {readCard,svForCoordinate}=use('./Core/IO/Cards/cards.mjs');
 const bytes=Buffer.from(source.svCard,'base64');
 const raw=await readCard(new File([bytes],'00.png',{type:'image/png'}));
 let end=8;
 while(end+12<=bytes.length){
  const type=bytes.toString('ascii',end+4,end+8);
  end+=12+bytes.readUInt32BE(end);
  if(type==='IEND')break;
 }
 const card={name:raw.name,values:raw.values,icon:bytes.subarray(0,end).toString('base64'),sets:[]};
 for(let i=0;i<3;i++){
  const set=svForCoordinate(raw.source,i),ids=[];
  for(const [slot,value] of Object.entries(set.slots)){
   const item=slot.startsWith('item');
   if(item&&value.type===120)continue;
   const part=source.looks.catalog.find(r=>r.slot===(item?'item0':slot)&&r.selection===value.id&&(!item||r.category===value.type));
   if(part)ids.push(part.slot+'/'+value.id);
  }
  card.sets.push(ids);
 }
 for(const t of catalog.textures)t.path=assetPath+t.path;
 for(const [i,a] of catalog.items.entries()){
  const r=source.looks.catalog[i],rig=source.looks.physics.rigs[a.model];
  a.anchor=r.socket||r.p.anchor;
  a.chains=rig?.groups.map(g=>g.nodes.map(n=>rig.nodes[n][0]))||[];
  a.hem=r.hemModes||[];
  a.dye=r.palette?.enabled||[];
 }
 for(const [i,o] of catalog.outfits.entries()){
  const def=source.looks.outfits[i];o.slots=def.slots;o.shirtType=def.shirtType;
 }
 const revision=use('./DefaultData/Character/0000/runtime.json').sha256;
 const data={...catalog,...drivers,card,revision};
 fs.writeFileSync(path.join(dist,'inventory.js'),'globalThis.inventory='+JSON.stringify(data)+';');
 const counts=Object.fromEntries(Object.entries(data).filter(([,a])=>Array.isArray(a)).map(([k,a])=>[k,a.length]));
 console.log(counts,'→',dist);
 return catalog;
}
async function build(){
 if(!process.argv.includes('--ui')){
  const source=selectedFoundation();
  const data=await index(source);
  if(!process.argv.includes('--index')){
   await require('./sample.cjs')(source,dist);
   console.log('Preview geometry',require('./geometry.cjs')(source,data.items,dist));
  }
 }
 if(process.argv.includes('--data')||process.argv.includes('--index'))return;
 for(const n of fs.readdirSync(__dirname).filter(n=>n==='index.html'||n.endsWith('.css')))copy(n);
 use('esbuild').buildSync({bundle:true,entryPoints:[path.join(__dirname,'workbench.mjs')],
  outfile:path.join(dist,'workbench.js'),format:'iife',target:'chrome113',charset:'utf8',
  nodePaths:[path.join(root,'SSS/node_modules')],minify:true});
}
build().catch(e=>{console.error(e);process.exitCode=1});
