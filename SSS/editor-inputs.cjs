const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),dest=path.join(root,'SSS');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8').replaceAll('\r\n','\n').trim();
const sha=(data,encoding='hex')=>crypto.createHash('sha256').update(data).digest(encoding);
function ensureSafe(target){
 const rel=path.relative(root,target);
 if(!rel||path.isAbsolute(rel)||rel.split(path.sep).includes('..'))throw Error('Invalid build path');
 let dir=root;
 for(const name of rel.split(path.sep)){
  dir=path.join(dir,name);
  const entry=fs.lstatSync(dir,{throwIfNoEntry:false});
  if(entry?.isSymbolicLink())throw Error('Refusing a linked build path: '+dir)
 }
 return target
}
// Only an explicitly selected, content-addressed bundle is allowed into a build.
// Other material in the modelling workspace stays outside the application.
function selectedFoundation(){
 if(process.argv.includes('--empty'))return null;
 const pointer=ensureSafe(path.join(__dirname,'DefaultData/Character/0000/runtime.json'));
 if(!fs.existsSync(pointer))return require('./Tools/Builtin/compile.cjs')();
 const {sha256,hair,optionId}=JSON.parse(fs.readFileSync(pointer,'utf8'));
 if(hair&&!Object.entries(hair).every(([s,n])=>['front','back','side','otherHair'].includes(s)&&Number.isSafeInteger(n)&&n>=0))
  throw Error('Invalid builtin hair catalog');
 if(!/^[a-f0-9]{64}$/.test(sha256))throw Error('Invalid builtin package digest');
 const file=ensureSafe(path.join(dest,'abdata/bundles',sha256+'.sss.zip'));
 if(!fs.statSync(file).isFile()||fs.statSync(file).size>128*1024*1024)throw Error('Invalid builtin package size');
 const bytes=fs.readFileSync(file);
 if(sha(bytes)!==sha256)throw Error('Invalid builtin package content');
 const start={runtime:bytes.toString('base64'),hair};
 if(!optionId)return start;
 const library=path.join(dest,'abdata');
 function standard(dir,id){
  if(!/^[a-f0-9]{64}\.(glb|png|json|mp3)$/.test(id))throw Error('Invalid standard file');
  const b=fs.readFileSync(ensureSafe(path.join(library,'standard',dir,id)));
  if(sha(b)!==id.slice(0,64))throw Error('Invalid digest: '+id);
  return b
 }
 const {digest}=JSON.parse(fs.readFileSync(ensureSafe(path.join(library,'source/manifests/styles-0000.json'))));
 const looks=JSON.parse(standard('presets',optionId+'.json'));
 for(const [id,r] of Object.entries(looks.files))r.content=standard(r.kind==='model'?'meshes':'textures',id).toString('base64');
 looks.masks=JSON.parse(standard('presets',digest+'.json'));
 const catalog=name=>JSON.parse(fs.readFileSync(ensureSafe(path.join(library,'source/manifests',name+'-0000.json'))));
 // Keep transparent RGB intact. Canvas decoding would premultiply the mask channels.
 function pixelLayer({name,asset,encoding,width,height}){
  if(!asset)return {name};
  const image=require('pngjs').PNG.sync.read(standard('textures',asset));
  if(image.width!==width||image.height!==height||!['srgb','unorm'].includes(encoding))throw Error('Invalid skin texture: '+asset);
  const pixels=require('node:zlib').deflateSync(image.data).toString('base64');
  return {name,encoding,width,height,pixels}
 }
 const layers=catalog('body-layers').slots;
 looks.bodyLayers=Object.fromEntries(['nipId','underhairId'].map(k=>[k,
  Object.fromEntries(Object.entries(layers[k]).map(([id,row])=>[id,pixelLayer(row)]))]));
 looks.heads=catalog('heads').heads.map(({id,name,asset,thumbnail,detailMap})=>{
  const bytes=standard('meshes',asset);
  if(id===0&&asset!==looks.head)throw Error('Inconsistent default head');
  if(id!==0)looks.files[asset]={name:'p_cf_sv_head_'+String(id).padStart(2,'0')+'.glb',kind:'model',content:bytes.toString('base64')};
  return {id,name,asset,thumbnail,detailMap:id!==0&&detailMap?pixelLayer(detailMap):undefined}
 });
 // All special expressions share the same two skinned eye panels. Keep their
 // geometry separate from the head's original morph arrays.
 const gag=catalog('gag-eyes');
 const eyeBytes=fs.readFileSync(ensureSafe(path.join(library,'standard/presets/gag-eyes-0000.json')));
 if(gag.version!==1||gag.eyeSet.id!==12||gag.eyeSet.fields[34]!=='cf_t_gageye_00'||
    gag.eyeSet.fields[117]!==gag.eyeSet.fields[34]||sha(eyeBytes)!==gag.sha256||
    !looks.heads.every(h=>gag.heads.some(row=>row.id===h.id&&row.head===h.asset)))
  throw Error('Invalid special eye registration');
 const eyes=JSON.parse(eyeBytes);
 const exp=catalog('expressions');
 if(exp.version!==1||exp.sha256!==gag.eyeSet.sha256||exp.textures.cf_t_gageye_00.asset!==gag.texture||
    sha(read('DefaultData/Expression/patterns.json')+'\n')!==exp.patterns||
    !looks.heads.every(h=>exp.heads[h.id]?.asset===h.asset)||exp.styles.length!==13||
    !exp.styles.every((s,i)=>s.id===12+i&&exp.textures[s.left]&&exp.textures[s.right]))
  throw Error('Invalid expression registration');
 looks.gagEyes={heads:Object.fromEntries(looks.heads.map(h=>[h.asset,eyes[h.id]])),
  styles:Object.fromEntries(exp.styles.map(s=>[s.id,s])),
  textures:Object.fromEntries(Object.entries(exp.textures).map(([name,layer])=>[name,pixelLayer(layer)]))};
 looks.previews=catalog('previews');
 const wardrobe=require('./Tools/Builtin/wardrobe-library.cjs').extend(looks);
 if(wardrobe){
  const cloth=JSON.parse(fs.readFileSync(ensureSafe(path.join(dest,'DefaultData/Character/0000/cloth-physics.json'))));
  if(cloth.version!==1||cloth.manifest!==catalog('wardrobe-svs').sha256||
    !Object.keys(cloth.rigs).every(id=>looks.files[id]?.kind==='model'))
   throw Error('Regenerate clothing physics for the selected wardrobe');
  looks.physics={...cloth,base:looks.base};
  const hems=JSON.parse(fs.readFileSync(ensureSafe(path.join(dest,'DefaultData/Character/0000/wardrobe-hems.json'))));
  if(hems.version!==1||hems.manifest!==catalog('wardrobe-svs').sha256||
    !Object.keys(hems.entries).every(id=>looks.files[id]?.kind==='model'))
   throw Error('Regenerate clothing hems for the selected wardrobe');
  looks.hems=hems.entries;
  const outfitsPath=ensureSafe(path.join(dest,'DefaultData/Character/0000/wardrobe-outfits.json'));
  const outfits=JSON.parse(fs.readFileSync(outfitsPath));
  if(outfits.version!==1||!Array.isArray(outfits.entries)||!outfits.entries.length||outfits.entries.length!==outfits.count)
   throw Error('Invalid wardrobe outfits');
  const {clothesSlots}=require('./Core/Engine/Clothes/wardrobe.mjs');
  const {checkSV,accessoryParents}=require('./Core/IO/Cards/Codec/sv.mjs');
  const ids=new Set(),codes=new Set(),combinations=new Set();
  for(const o of outfits.entries){
   if(!o.id||ids.has(o.id)||!/^[PFN]\d{2}$/.test(o.code)||codes.has(o.code)||
      o.variantOf!==undefined&&!outfits.entries.some(b=>!b.variantOf&&b.id===o.variantOf))
    throw Error('Invalid outfit identity: '+o.id);
   ids.add(o.id);codes.add(o.code);
   if(!['uniform','theme','casual','swim','inner'].includes(o.category))
    throw Error('Invalid outfit category: '+o.id+' '+o.category);
   if(typeof o.icon!=='string'||!o.icon.length)
    throw Error('Missing outfit icon: '+o.id);
   if(![0,1].includes(o.shirtType)||Object.keys(o.slots).length!==clothesSlots.length||
      !clothesSlots.every(k=>Number.isSafeInteger(o.slots[k]?.id)))
    throw Error('Invalid outfit slots: '+o.id);
   const signature=clothesSlots.map(k=>o.slots[k].id).join('/');
   if(combinations.has(signature))throw Error('Duplicate outfit: '+o.id);
   combinations.add(signature);
   for(const [slot,item] of Object.entries(o.slots)){
    if(!item?.id)continue;
    if(!looks.catalog.some(r=>r.slot===slot&&r.selection===item.id&&!r.male))
     throw Error('Outfit references missing garment: '+o.id+' '+slot+'/'+item.id)
   }
   const extras=o.accessories??[];
   if(!Array.isArray(extras)||extras.length>2||new Set(extras.map(a=>a.type+'/'+a.id)).size!==extras.length)
    throw Error('Invalid outfit accessories: '+o.id);
   for(const a of extras){
    checkSV({slots:{item0:a}});
    if(!a.visible||!accessoryParents[a.parentKeyType]||
       !looks.catalog.some(r=>r.slot==='item0'&&r.category===a.type&&r.selection===a.id&&r.socket))
     throw Error('Invalid outfit accessory: '+o.id+' '+a.type+'/'+a.id)
   }
  }
  looks.outfits=outfits.entries
 }
 looks.eyes=catalog('eyes');
 require('./Tools/Builtin/female-library.cjs').extend(looks,catalog);
 const {thumbnails,eyePresets}=catalog('maker-previews');
 looks.eyePresets=eyePresets;
 looks.makerThumbs=Object.fromEntries(Object.entries(thumbnails).map(([slot,rows])=>[slot,
  Object.fromEntries(Object.entries(rows).map(([id,{asset}])=>[id,'data:image/png;base64,'+standard('textures',asset).toString('base64')]))]));
 const scenes=catalog('backgrounds').images.map(({id,name,asset},i)=>{
  if(id!=='svs0'+i||!asset.endsWith('.png'))throw Error('Invalid backdrop: '+id);
  return {id,name,content:standard('textures',asset).toString('base64')}
 });
 const music=catalog('music');
 if(music.version!==1||music.id!=='sv_bgm_01'||!music.asset.endsWith('.mp3')||music.bytes>5*1024*1024)
  throw Error('Invalid character maker music registration');
 const audio=standard('audio',music.asset);
 if(music.bytes!==audio.length)throw Error('Invalid character maker audio length');
 start.music={id:music.id,content:audio.toString('base64')};
 const shaders=catalog('svs-shaders');
 if(shaders.version!==1||!/^[0-9a-f]{64}$/.test(shaders.sha256)||
    sha(fs.readFileSync(path.join(__dirname,'Shaders/SVS/Vendor/svs.mjs')))!==shaders.module)throw Error('Invalid SVS shader registration');
 const data=fs.readFileSync(ensureSafe(path.join(library,'material/shaders',shaders.sha256+'.json')));
 if(data.length!==shaders.bytes||sha(data)!==shaders.sha256)throw Error('Invalid SVS material package');
 const svsShaders=JSON.parse(data);
 require('./Tools/Builtin/wardrobe-shaders.cjs').extendCloth(svsShaders.cloth,looks,ensureSafe);
 looks.assetIndex=require('./Tools/Library/asset-index.cjs')(start.runtime,looks,wardrobe);
 const maker=require('./Tools/Builtin/sv-card.cjs').maker(bytes);
 return {...start,looks,scenes,svsShaders,maker,svCard:require('./Tools/Builtin/coordinates.cjs')()}
}
// Local developer artwork is optional and has no dependency on the model bundle.
const makerDecor=['badge','face','body','hair','clothes','items','layers'].map(key=>{
 const f=ensureSafe(path.join(__dirname,'Tools/Builtin/interface',key+'.png'));
 if(!fs.existsSync(f))return '';
 if(fs.statSync(f).size>8*1024*1024)throw Error('UI image too large: '+key);
 const bytes=fs.readFileSync(f);
 if(bytes.length<24||bytes.toString('hex',0,8)!=='89504e470d0a1a0a'||bytes.readUInt32BE(16)*bytes.readUInt32BE(20)>16777216)
  throw Error('Invalid UI image: '+key);
 const uri='url(data:image/png;base64,'+bytes.toString('base64')+')';
 const target=key==='badge'?'#maker-badge':'#maker-dock [data-maker-tab="'+key+'"] .maker-symbol';
 return target+'{background:'+uri+' center/contain no-repeat}'+target+'>svg{visibility:hidden}'
}).join('');
// Three resolves the entire multisampled buffer after every render(), even
// when several ordered draws share it and none samples it. Opt in only for
// the SVS intermediate passes. Keep the installed dependency untouched.
function deferMSAA(hasShaders){return {name:'svs-msaa',setup(build){
 // A build without the registered portrait must not embed the spare hems.
 build.onLoad({filter:/shirt-hems\.generated\.mjs$/},({path:file})=>{
  if(!hasShaders)return {contents:'export default {};',loader:'js'};
  const manifest=JSON.parse(fs.readFileSync(ensureSafe(path.join(dest,'abdata/source/manifests/shirt-hems-0000.json'))));
  const bytes=fs.readFileSync(ensureSafe(file));
  if(manifest.sha256!==sha(bytes))throw Error('Invalid shirt registration');
  return {contents:bytes,loader:'js'}
 });
 build.onLoad({filter:/[\\/]three[\\/]build[\\/]three\.module\.js$/},({path:file})=>{
  const source=fs.readFileSync(file,'utf8');
  const resolve='textures.updateMultisampleRenderTarget( _currentRenderTarget );';
  if(source.split(resolve).length!==2)throw Error('Review the MSAA integration for this Three.js version');
  return {contents:source.replace(resolve,'if ( !_currentRenderTarget.svsDeferResolve ) '+resolve),loader:'js'}
 })
}}}

function editorOptions(foundation){
 return {plugins:[deferMSAA(!!foundation?.svsShaders)],absWorkingDir:__dirname,entryPoints:['Core/App/main.mjs'],
  bundle:true,write:false,legalComments:'none',charset:'utf8',format:'iife',target:['chrome109','edge109','firefox115','safari16.4']}
}
function editorStyles(){
 return [read('Core/UI/Layout/style.css'),read('Core/UI/Layout/maker.css'),read('Core/UI/Reference/reference-panel.css'),
  read('Core/UI/Themes/themes.css'),read('Core/UI/Welcome/welcome.css'),makerDecor,read('Core/UI/Advanced/workspaces.css'),
  read('Core/UI/Components/texture-channels.css'),read('Core/UI/Advanced/validation-export.css'),
  read('Core/UI/Advanced/assembly.css'),read('Core/UI/Assets/assets.css')].join('\n')
}

const welcome={
 portrait:{file:'abdata/custom/welcome/guide-hd.png',url:'/art/welcome/guide-hd.png',type:'image/png'},
 voice:{file:'abdata/sound/voice/greeting.wav',url:'/art/welcome/greeting.wav',type:'audio/wav'}
};
function welcomePath(asset){
 return ensureSafe(path.join(__dirname,asset.file))
}
function editorTemplate(dev=false,emitPortrait){
 const logo=read('Core/UI/Layout/logo.svg');
 function guide(asset){
  const file=welcomePath(asset);
  if(!fs.statSync(file,{throwIfNoEntry:false})?.isFile())return '';
  if(asset===welcome.portrait&&emitPortrait)return emitPortrait(fs.readFileSync(file));
  return dev?asset.url:'data:'+asset.type+';base64,'+fs.readFileSync(file).toString('base64')
 }
 const early=read('Core/UI/Welcome/welcome.js');
 return read('Core/UI/Layout/layout.html').replace('<!--GUIDE-->',read('Core/UI/Welcome/welcome.html'))
  .replace('__SSS_VERSION__',JSON.parse(read('package.json')).version.split('.').slice(0,2).join('.'))
  .replace('__GUIDE_HASH__',sha(early,'base64')).replace('<!--GUIDE_SCRIPT-->',()=>'<script id="guide-start">'+early+'</script>')
  .replace('<!--MAKER-->',read('Core/UI/Layout/maker.html')).replaceAll('<!--LOGO-->',logo).replace('<!--DIAGRAM-->',read('Core/UI/Layout/diagram.svg'))
  .replace('__LOGO_URI__','data:image/svg+xml;base64,'+Buffer.from(logo).toString('base64'))
  .replaceAll('__GUIDE_PORTRAIT__',guide(welcome.portrait)).replaceAll('__GUIDE_VOICE__',guide(welcome.voice))
}
module.exports={dest,read,sha,ensureSafe,selectedFoundation,editorOptions,editorStyles,editorTemplate,welcome,welcomePath};
