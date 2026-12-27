// Convert an already verified foundation for delivery. No directory scans:
// both the preview server and static host expose only these content hashes.
const {deflateSync,inflateSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const {filterModel}=require('../../Core/IO/Packages/model-filter.mjs');
const {selectedStyleMasks}=require('../../Core/Engine/Character/styles.mjs');
const {defaultSV}=require('../../Core/IO/Cards/cards.mjs');
const defaults=require('../../DefaultData/Character/0000/character.json');
const startupFace=require('./startup-face.cjs');
const startupRuntime=require('./startup-runtime.cjs');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const decode=text=>Buffer.from(text,'base64');
const encode=bytes=>bytes.toString('base64');

function compressPixels(data){
 let best={bytes:decode(data)};
 const raw=inflateSync(best.bytes);
 if(raw.length%4||best.bytes.length<1024)return {data};
 function consider(bytes,filter){
  const result=deflateSync(bytes);
  // Avoid adding a decoding pass for noise-level savings.
  if(result.length<best.bytes.length*(filter?0.98:1))best={bytes:result,filter}
 }
 consider(raw);
 const temp=Buffer.allocUnsafe(raw.length),n=raw.length/4;
 for(let i=0,j=0;i<n;i++,j+=4){
  temp[i]=raw[j];temp[i+n]=raw[j+1];temp[i+n*2]=raw[j+2];temp[i+n*3]=raw[j+3]
 }
 consider(temp,'planes');
 raw.copy(temp,0,0,4);
 for(let i=4;i<raw.length;i++)temp[i]=raw[i]-raw[i-4];
 consider(temp,'delta');
 return {data:encode(best.bytes),filter:best.filter}
}

function packFoundation(source,{external=false,dev=false,portable=false}={}){
 const files=new Map();
 if(!source?.runtime)return {foundation:source,files};
 function publish(bytes,ext){
  const hash=digest(bytes),url='app/library/'+hash+'.'+ext;
  files.set(url,bytes);
  return {url,integrity:'sha256-'+encode(Buffer.from(hash,'hex'))}
 }
 function asset(text,ext,codec){
  if(!external&&!codec)return {content:text};
  let bytes=decode(text);
  if(codec){
   if(codec==='glb-delta-1')filterModel(bytes);
   bytes=deflateSync(bytes,{level:9});ext='bin'
  }
  if(!external)return {content:encode(bytes),codec};
  return {...publish(bytes,ext),codec}
 }
 const foundation={...source,startupFace:startupFace(source),
  runtime:asset(source.runtime,'zip',dev?undefined:'deflate')};
 if(!source.looks)return {foundation,files};
 const seed=external&&!portable&&!dev?startupRuntime(source):null;
 if(seed){
  foundation.startupRuntime={...publish(deflateSync(seed.bytes,{level:9}),'bin'),codec:'deflate'};
  foundation.startupClothes=seed.clothes
 }
 const looks=foundation.looks={...source.looks,files:{}};
 if(looks.physics){
  const rigs={};
  for(const [id,rig] of Object.entries(looks.physics.rigs)){
   const raw=Buffer.from(JSON.stringify(rig));
   rigs[id]={...publish(deflateSync(raw,{level:dev?1:9}),'bin'),codec:'deflate'}
  }
  looks.physics={...looks.physics,rigs}
 }
 if(looks.hems){
  const hems={};
  for(const [id,hem] of Object.entries(looks.hems)){
   const raw=Buffer.from(JSON.stringify(hem));
   hems[id]={...publish(deflateSync(raw,{level:dev?1:9}),'bin'),codec:'deflate'}
  }
  looks.hems=hems
 }
 const cloth=source.svsShaders?.cloth;
 if(external&&cloth?.images){
  const images=Object.fromEntries(Object.entries(cloth.images).map(([id,text])=>[id,publish(decode(text),'png').url]));
  foundation.svsShaders={...source.svsShaders,cloth:{...cloth,images}}
 }
 function texture(bytes){
  // Keep files shared with <img> directly addressable. Other textures
  // round-trip byte for byte (including metadata and transparent RGB).
  if(!files.has('app/library/'+digest(bytes)+'.png')){
   const packed=deflateSync(bytes);
   if(packed.length<bytes.length*.95)return {...publish(packed,'bin'),codec:'deflate'}
  }
  return publish(bytes,'png')
 }
 for(const [id,entry] of Object.entries({...source.looks.files,...seed?.files})){
  const {...record}=entry;
  delete record.content;
  const model=record.kind==='model';
  if(!dev&&external&&!model){
   looks.files[id]={...record,...texture(entry.readBytes?entry.readBytes():decode(entry.content))}
  }else if(entry.readBytes){
   // A pack can be larger than the JS parser's string limit. The standalone
   // writer streams these objects into separate inert HTML data blocks.
   if(dev){
    const url='app/library/'+id;
    files.set(url,entry.readBytes);
    looks.files[id]={...record,url,integrity:'sha256-'+encode(Buffer.from(id.slice(0,64),'hex'))}
   }else{
    const raw=entry.readBytes();
    const stored=model?deflateSync(filterModel(raw),{level:9}):raw;
    looks.files[id]={...record,...publish(stored,model?'bin':'png'),codec:model?'glb-delta-1':undefined}
   }
  }else looks.files[id]={...record,...asset(entry.content,model?'glb':'png',model&&!dev?'glb-delta-1':undefined)}
 }
 if(external){
  // Fetch only the thumbnails for the open editor. Standalone files keep data URLs.
  if(!portable&&looks.makerThumbs)looks.makerThumbs=Object.fromEntries(Object.entries(looks.makerThumbs).map(([slot,rows])=>[slot,
   Object.fromEntries(Object.entries(rows).map(([id,url])=>[id,publish(decode(url.split(',')[1]),'png').url]))]));
  foundation.scenes=source.scenes?.map(({content,...rest})=>({...rest,...asset(content,'png')}));
  if(!portable&&source.music)foundation.music={id:source.music.id,...asset(source.music.content,'mp3')};
  if(!dev){
   const thumb=row=>row.icon?{...row,icon:publish(decode(row.icon),'png').url}:row;
   if(looks.previews)looks.previews=Object.fromEntries(Object.entries(looks.previews).map(([k,row])=>[k,thumb(row)]));
   if(looks.outfits)looks.outfits=looks.outfits.map(thumb);
   // These layers are already deflated. Only the active body style and
   // selected stamps need to be decoded, even for a saved character.
   const block=text=>publish(decode(text),'bin');
   if(looks.skin){
    const {styles,layers}=looks.skin;
    looks.skin={...looks.skin,layers:block(layers),styles:styles.map(s=>s.mask?{...s,mask:block(s.mask)}:s)}
   }
   if(looks.female?.paint){
    const paint=Object.fromEntries(Object.entries(looks.female.paint).map(([k,row])=>
     [k,row.pixels?{...thumb(row),pixels:block(row.pixels)}:thumb(row)]));
    looks.female={...looks.female,paint}
   }
  }
 }
 // Precompute once per release. Preview starts without recompressing hundreds
 // of MiB of masks and uses the same unfiltered decode path as older bundles.
 if(!dev&&looks.masks){
  // The site starts with the maker's own masks. A different saved look
  // fetches only its selections, before either the canvas or SVS reads them.
  const active=external&&!portable&&source.maker&&selectedStyleMasks(looks,defaultSV(source.maker,defaults.coordinate));
  looks.masks=structuredClone(looks.masks);
  for(const catalog of Object.values(looks.masks))for(const row of Object.values(catalog)){
   const packed=compressPixels(row[0][2]);
   if(active&&row[1])row[1]=publish(decode(row[1]),'png').url;
   row[0][2]=active&&packed.data.length>256&&Object.keys(catalog).length>1&&!active.has(row[0][2])
    ?{...publish(decode(packed.data),'bin'),filter:packed.filter}
    :packed.filter?packed:packed.data
  }
  if(active){
   looks.deferredStyles=true;
   const layer=value=>value?.pixels&&!active.has(value.pixels)
    ?{...value,pixels:publish(decode(value.pixels),'bin')}:value;
   if(looks.female?.eyeShade)looks.female={...looks.female,eyeShade:layer(looks.female.eyeShade)};
   if(looks.heads)looks.heads=looks.heads.map(h=>h.detailMap?{...h,detailMap:layer(h.detailMap)}:h);
   if(looks.bodyLayers)looks.bodyLayers=Object.fromEntries(Object.entries(looks.bodyLayers).map(([key,rows])=>
    [key,Object.fromEntries(Object.entries(rows).map(([id,row])=>[id,layer(row)]))]))
  }
 }
 const portrait=source.svsShaders?.portrait;
 if(portrait){
  const images={},blocks=[];
  let offset=0;
  for(const [id,{data,...info}] of Object.entries(portrait.images)){
   const packed=dev||info.encoding==='f32'?{data}:compressPixels(data);
   if(external){
    // The SVS pass consumes the full set. Keep independent compressed
    // streams for bounded decoding but make a single cacheable request.
    const block=decode(packed.data);
    images[id]={...info,filter:packed.filter,offset,length:block.length};
    blocks.push(block);offset+=block.length
   }else images[id]={...info,...packed}
  }
  const imagePack=external?publish(Buffer.concat(blocks),'bin'):undefined;
  foundation.svsShaders={...foundation.svsShaders,portrait:{...portrait,images,imagePack}}
 }
 return {foundation,files}
}

// Keep large base64 literals single-byte in the JS parser, including files
// whose labels contain Chinese or Japanese text. Also escape HTML end tags.
function serializeFoundation(foundation){
 return JSON.stringify(foundation).replace(/[<\u0080-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
module.exports={packFoundation,serializeFoundation};
