import * as T from 'three';
import {assetBytes,maskPixels,portraitPixels} from '../../../Core/IO/Packages/assets.mjs';
import {adapt,fromStudio,unpack,dataTexture,programs,sources} from '../Vendor/svs.mjs';
import {svsNeutral} from '../../../Core/Renderer/Lighting/light.mjs';
import {lampSet} from '../Shared/lamps.mjs';
import {bodyStamps} from '../../../Core/Engine/Body/makeup.mjs';
import {usesSVSBodySize} from '../../../Core/Engine/Parameters/parameters.mjs';
import {effectiveBodyValues} from '../../../Core/Engine/Parameters/wear-values.mjs';

// Stage 25 uses bottom-up RGBA. Keep the lossless source bytes on the CPU
// and use WebGL2 SRGB8_ALPHA8 to decode RGB (never alpha) at sample time.
// Single-pixel constants and probes retain their float precision.
function bytesTexture(bytes,w,h,kind,tile){
 const tex=new T.DataTexture(bytes,w,h,T.RGBAFormat,T.UnsignedByteType);
 tex.colorSpace=kind==='srgb'?T.SRGBColorSpace:T.NoColorSpace;
 tex.minFilter=tex.magFilter=T.LinearFilter;
 tex.wrapS=tile[0]?T.RepeatWrapping:T.ClampToEdgeWrapping;
 tex.wrapT=tile[1]?T.RepeatWrapping:T.ClampToEdgeWrapping;
 tex.generateMipmaps=false;tex.flipY=false;tex.needsUpdate=true;
 return tex
}
const mapKey=(k,t)=>k+(t?'/repeat':'/clamp');
async function loadMaps(data,owned){
 const cache=new Map(),pixels=new Map(),inputs={face:[],body:[]},maps=new Map();
 // Each descriptor can have several samplers. Inflate each image once, with
 // bounded parallelism so 4K maps don't all allocate scratch space at once.
 const pack=data.imagePack?await assetBytes(data.imagePack):null;
 const entries=Object.entries(data.images);
 async function decode([id,blob]){
  pixels.set(id,await portraitPixels(blob,pack))
 }
 for(let i=0;i<entries.length;i+=4)await Promise.all(entries.slice(i,i+4).map(decode));
 function load(k,tile){
  const {id,cube}=data.textures[k],key=[id,cube,...tile].join('/');
  if(cache.has(key))return cache.get(key);
  const blob=data.images[id],{encoding,shape:[h,w]}=blob;
  const px=pixels.get(id);
  const tex=encoding==='f32'?dataTexture(px,w,h,{repeat:tile,cube,nearest:true}):bytesTexture(px,w,h,encoding,tile);
  tex.name=k;owned.add(tex);cache.set(key,tex);
  return tex
 }
 for(const k of ['face','body'])for(const d of data.inputs[k])inputs[k].push(load(d.key,d.repeat));
 for(const row of data.frame.rows){
  const slots=programs[row.kind]??sources[row.kind];
  for(const [i,k] of row.textures.entries())if(!k.startsWith('@')){
   const tile=slots.repeat.includes(i);
   maps.set(mapKey(k,tile),load(k,[tile,tile]))
  }
 }
 return {inputs,maps}
}

// For other catalogue IDs use the same per-channel PNG masks as the editor.
// These are top-down and may have lower resolution than the 00 reference.
const styles={brow:'eyebrowId',lash:'eyelineUpId',lower:'eyelineDownId',lid:'eyelidId',
 white:'whiteId',eye:'Id',grade:'GradMaskId',pupil:'OverId',hiA:'Highlight1Id',hiB:'Highlight2Id',
 hiC:'Highlight3Id',nose:'noseId',shadow:'eyeshadowId',lip:'lipId',cheek:'cheekId',line:'lipLineId'};
const textureKeys={face9:'cheek',face10:'lip',face11:'nose',face12:'line',inface7:'shadow'};
function catalogMasks(looks,reference,data,inputs){
 const cache=new Map(),original=inputs.face[7],originalBody=inputs.body.slice();
 function texture(name,w,h,str,encoding,tile){
  if(!cache.has(name)){
   const px=maskPixels(str);
   if(px.length!==w*h*4)throw Error('SVS 贴图尺寸异常 · '+name);
   const step=w*4,tmp=new Uint8Array(step);
   for(let i=0;i<(h>>1);i++){
    const a=i*step,b=(h-i-1)*step;
    tmp.set(px.subarray(a,a+step));px.copyWithin(a,b,b+step);px.set(tmp,b)
   }
   const tex=bytesTexture(px,w,h,encoding,tile);
   tex.name=name;cache.set(name,tex)
  }
  return cache.get(name)
 }
 function choose(f,side,k,tile){
  const mask=textureKeys[k]??k,key=styles[mask];
  if(!key)return;
  const field=/^[A-Z]/.test(key)?side+key:key,id=f[field];
  if(id==null||id===reference[field])return;
  const record=looks?.masks?.[mask.startsWith('hi')?'hiA':mask]?.[id]?.[0];
  if(!record)return;
  const [w,h,str]=record;
  return texture([mask,id,...tile].join('/'),w,h,str,data.images[data.textures[k].id].encoding,tile)
 }
 let overrides=new Map();
 return {
  update(f,body,stamps){
   if(!looks?.masks&&!looks?.bodyLayers)return;
   overrides=new Map();
   inputs.face[7]=choose(f,'','inface7',data.inputs.face[7].repeat)??original;
   const used=new Set([inputs.face[7]]);
   for(const j of [1,3,4])inputs.body[j]=originalBody[j];
   for(const {i,id,row} of stamps){
    const tex=texture('bodyPaint/'+id,row.width,row.height,row.pixels,'srgb',[false,false]);
    used.add(tex);inputs.body[[1,3,4][i]]=tex
   }
   const mask=f.detailId===1&&looks.female?.eyeShade;
   if(mask){
    const tex=texture('eyeShade',mask.width,mask.height,mask.pixels,'unorm',[false,false]);
    used.add(tex);
    for(const repeat of [true,false])overrides.set(mapKey('face7',repeat),tex)
   }
   const detail=looks?.heads?.find(h=>h.id===f.headId&&h.id!==0)?.detailMap;
   if(detail?.pixels){
    const tex=texture('head/'+f.headId,detail.width,detail.height,detail.pixels,detail.encoding,[false,false]);
    used.add(tex);overrides.set(mapKey('face3',false),tex)
   }
   // Body 0418 samples both overlays in UV1, gated by the red vertex
   // channel. Preserve the original transparent inputs for unknown IDs.
   for(const [k,field] of [['neck6','nipId'],['neck7','underhairId']]){
    const id=body?.[field],layer=looks.bodyLayers?.[field]?.[id];
    if(!layer?.pixels)continue;
    const tex=texture(field+'/'+id,layer.width,layer.height,layer.pixels,layer.encoding,[false,false]);
    used.add(tex);overrides.set(mapKey(k,false),tex)
   }
   for(const r of data.frame.rows){
    const slots=programs[r.kind]??sources[r.kind];
    for(const [i,k] of r.textures.entries()){
     if(!styles[textureKeys[k]??k])continue;
     const t=slots.repeat.includes(i);
     for(const side of r.kind==='eye'?['left','right']:['']){
      const v=choose(f,side,k,[t,t]);
      if(v){used.add(v);overrides.set(side+mapKey(k,t),v)}
     }
    }
   }
   for(const [name,tex] of cache)if(!used.has(tex)){tex.dispose();cache.delete(name)}
  },
  get(k,t,row){
   const side=row?.kind==='eye'?row.name==='eyeR'?'right':'left':'';
   return overrides.get(side+mapKey(k,t))
  },
  dispose(){for(const tex of cache.values())tex.dispose();cache.clear();overrides.clear()}
 }
}

const rgb=h=>new T.Color(h).toArray();
const hexColor=c=>'#'+c.slice(0,3).map(x=>Math.round(255*x).toString(16).padStart(2,'0')).join('');
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(v,b));
// Body 0418 scales the local UV1 sample about its centre using _Nip_size.
// The controller curve is unknown. Approximate it with two linear segments
// through the unedited 00 card and its distinct calibrated material value.
function localSize(value,reference,baseline){
 if(value===reference)return baseline;
 return value<reference?baseline*value/reference:
  baseline+(1-baseline)*(value-reference)/(1-reference)
}
// The absolute coefficients in the research preset were tuned independently
// of the card swatches. Keep them exact when the corresponding field is reset.
function swatch(m,i,source,ref,key){
 if(source[key]&&source[key]!==ref[key])m.splice(i,3,...rgb(source[key]));
 const a=source[key+'Alpha'];if(Number.isFinite(a)&&a!==ref[key+'Alpha'])m[i+3]=a
}
function eye(m,f,ref,side){
 for(const [index,k] of [[44,'Eye01Color'],[40,'Eye02Color'],[68,'Eye03Color'],[48,'Pupil01Color'],
   [36,'Pupil02Color'],[32,'Pupil03Color'],[64,'EyeGradColor']])swatch(m,index,f,ref,side+k);
 swatch(m,0,f,ref,'whiteBaseColor');swatch(m,56,f,ref,'whiteSubColor');
 const shift=k=>(f[k]??ref[k])-ref[k];
 m[72]*=(.55+.5*ref.eyeWidth)/(.55+.5*(f.eyeWidth??ref.eyeWidth));
 m[73]*=(.55+.49*ref.eyeHeight)/(.55+.49*(f.eyeHeight??ref.eyeHeight));
 m[74]-=(side==='left'?1:-1)*.04*shift('eyeX');m[75]+=.08*shift('eyeY');
 m[76]*=(.54+ref.pupilWidth)/(.54+(f.pupilWidth??ref.pupilWidth));
 m[77]*=(.61+ref.pupilHeight)/(.61+(f.pupilHeight??ref.pupilHeight));
 m[67]=clamp(m[67]+shift(side+'GradBlend'));
 m[84]+=shift(side+'GradOffsetY');m[85]+=shift(side+'GradScale');
 for(let i=0;i<3;i++){
  const prefix=side+'Highlight'+(i+1),j=20-i*8;
  swatch(m,j+4,f,ref,prefix+'Color');
  for(const [n,attr] of ['Width','Height'].entries()){
   const k=prefix+attr;
   m[j+n]*=(.18+.73*ref[k])/(.18+.73*(f[k]??ref[k]))
  }
  m[j+2]+=.76*shift(prefix+'X');m[j+3]-=.92*shift(prefix+'Y');
  m[82-i]+=shift(prefix+'Rotation')
 }
}
function hair(row,sv,ref,wet,sweat,scale){
 const line=row.kind==='hairLine',m=row.mat,slot=row.name.endsWith('f_03')?'front':'back';
 const v=sv.slots?.[slot]??{},base=ref[slot];
 for(const [i,k] of (line?[[16,'color'],[28,'endColor'],[32,'startColor'],[40,'glossColor'],[8,'outlineColor']]:
   [[40,'color'],[28,'endColor'],[36,'startColor'],[8,'glossColor'],[32,'meshColor'],[16,'innerColor'],[4,'shadowColor']]))swatch(m,i,v,base,k);
 if(line)m[53]*=scale;
 else {
  m[58]=sv.hair?.glossSize??m[58];m[62]=wet;m[56]=sweat;
  for(const [key,j] of [['useMesh',63],['useInner',64]])if(v[key]!=null&&v[key]!==base[key])m[j]=Number(v[key])
 }
}

const fixedLight=new T.Matrix3(),fillDelta=new T.Vector3();
function lighting(frame,source,l,dir,basis){
 const e=frame.environment,base=source.environment;
 e.mainDir=dir.toArray();
 const key=rgb(l.keyColor),fill=rgb(l.fillColor),rim=rgb(l.rimColor);
 const keyRef=rgb(svsNeutral.keyColor),fillRef=rgb(svsNeutral.fillColor),rimRef=rgb(svsNeutral.rimColor);
 e.mainRGB=base.mainRGB.map((v,i)=>v*(l.key/svsNeutral.key)*(key[i]/keyRef[i]));
 e.sh=base.sh.map((v,i)=>i===27?v:v*(l.environment/svsNeutral.environment));
 for(let i=0;i<3;i++){
  // The sky probe stays in world space. Only additions from the two
  // directional fill lights rotate with the camera in the first SH band.
  const a=(l.fill*fill[i]-svsNeutral.fill*fillRef[i])*.12;
  const b=(l.rim*rim[i]-svsNeutral.rim*rimRef[i])*.12;
  fillDelta.set(.8*a+.24*b,.24*a+.71*b,.55*a-b).applyMatrix3(basis);
  e.sh[4*i]+=fillDelta.x;e.sh[4*i+1]+=fillDelta.y;e.sh[4*i+2]+=fillDelta.z;
  e.sh[4*i+3]+=a+b
 }
 const strength=l.shadowMode==='none'?0:clamp(l.stylize/svsNeutral.stylize,0,1.15);
 e.power=base.power*strength;
 e.shadowParams=[clamp(strength),Number(l.shadowMode!=='sharp')];
 return strength
}
// 00 body variants already exist in the local library. The editor converted
// the source DXT5nm A/G pair to the R/G pair of a standard tangent map.
// Put X back in A here, preserving the runtime decoder (R * A, G).
function alternateMaps(looks){
 const owned=new Set();
 let detail,normal,gloss,prevNormal,prevDetail,prevGloss,prevImage;
 const free=t=>{if(t){owned.delete(t);t.dispose()}};
 const own=t=>{owned.add(t);return t};
 const repeat=[true,true];
 function fillBody(style,image){
  free(detail);free(normal);detail=normal=null;
  if(style?.id===0){
   normal=own(dataTexture(new Float32Array([.5,.5,1,1]),1,1,{nearest:true}));
   detail=own(dataTexture(new Float32Array(4),1,1,{nearest:true}));
   return
  }
  if(!style?.mask||style.id===1||!image)return;
  const canvas=document.createElement('canvas');
  const w=canvas.width=image.width,h=canvas.height=image.height;
  const context=canvas.getContext('2d');
  context.translate(0,h);context.scale(1,-1);context.drawImage(image,0,0);
  const rgba=context.getImageData(0,0,w,h).data;
  for(let i=0;i<rgba.length;i+=4){rgba[i+3]=rgba[i];rgba[i]=rgba[i+2]=255}
  normal=own(bytesTexture(new Uint8Array(rgba.buffer),w,h,'unorm',repeat));
  const bytes=maskPixels(style.mask),n=2048;
  if(bytes.length!==2*n*n)throw Error('SVS 身体细节通道无效');
  // Body 0418 reads only the first two channels of the detail texture.
  const pixels=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++){
   let i=y*n*2,j=(n-1-y)*n*4;
   for(let x=0;x<n;x++,j+=4){pixels[j]=bytes[i++];pixels[j+1]=bytes[i++]}
  }
  detail=own(bytesTexture(pixels,n,n,'srgb',repeat))
 }
 return {
  update(sv,assembly){
   const id=sv.body?.detailId,style=looks?.skin?.styles?.[id];
   const normalMap=assembly?.textures?.get('base|0|normalMap');
   const image=normalMap?.id===style?.normal?normalMap?.texture?.image:null;
   if(id!==prevDetail||image!==prevNormal){
    fillBody(style,image);prevDetail=id;prevNormal=image
   }
   const glossId=sv.hair?.glossId;
   const tex=assembly?.textures?.get('front|0|hairGloss')??assembly?.textures?.get('back|0|hairGloss');
   const src=tex?.texture?.image;
   if(prevGloss===glossId&&prevImage===src)return;
   free(gloss);gloss=null;
   if(glossId===0)gloss=own(bytesTexture(new Uint8Array(4),1,1,'unorm',[false,false]));
   else if(glossId!==1&&src&&looks?.gloss?.[glossId]?.id===tex.id){
    gloss=own(new T.Texture(src));gloss.flipY=true;gloss.colorSpace=T.SRGBColorSpace;
    gloss.magFilter=gloss.minFilter=T.LinearFilter;gloss.generateMipmaps=false;gloss.needsUpdate=true
   }
   prevGloss=glossId;prevImage=src
  },
  get(k){if(k==='neck0')return normal;if(k==='neck1')return detail;if(gloss&&k.includes('/hair_highlight_'))return gloss},
  dispose(){for(const t of owned)t.dispose();owned.clear()}
 }
}

export async function createPortraitInputs(renderer,data,looks){
 if(data?.schema!==1||!renderer?.isWebGLRenderer)throw Error('SVS 材质输入不完整');
 const owned=new Set(),frame=structuredClone(data.frame),ref=data.reference;
 const ink=new T.Color();
 const sourcesByLabel=new Map(data.frame.rows.map(r=>[r.label,r]));
 // The shared eye surface moves its sampling UVs for all renderers. SVS
 // has a separate sclera sampler, so counter-shift it to keep the shading
 // fixed under the lids. svsUV already inverted the V coordinate.
 const eyeSource=sourcesByLabel.get('eye')?.mat;
 function anchorSclera(rows,assembly){
  if(!eyeSource)return;
  const offsets=assembly?.motionLayer?.eyeOffsets;
  for(const row of rows)if(row.kind==='eye'){
   const p=offsets?.[row.name],m=row.mat;
   m[54]=eyeSource[54]+(p?.x??0)*m[52];
   m[55]=eyeSource[55]+(p?.y??0)*m[53]
  }
 }
 let closed=false,catalog;
 const other=alternateMaps(looks);
 function dispose(){
  if(closed)return;
  closed=true;catalog?.dispose();other.dispose();
  for(const tex of owned){tex.dispose();if(tex.isCubeTexture)tex.images[0].dispose()}
  owned.clear()
 }
 try{
  const {inputs,maps}=await loadMaps(data,owned);
  catalog=catalogMasks(looks,ref.face,data,inputs);
  const lamps=lampSet(maps,owned);
  const resources={inputs,lamp:null,resolve(k,t,row,i){
   if(resources.lamp&&row&&(programs[row.kind]??sources[row.kind])?.slots[i]==='lamp')return resources.lamp;
   return other.get(k)??catalog.get(k,t,row)??maps.get(mapKey(k,t))
  }};
  const cells=await unpack(data.cells);
  let previousCard,previousState,previousRows,skin;
  const previousBasis=new T.Matrix3();
  function update(doc,lightDirection,rows=frame.rows,assembly,basis=fixedLight){
   if(closed)throw Error('SVS 材质已释放');
   const l=doc.light,sv=doc.sv??{},f=sv.face??{},values=doc.values??{};
   // Only the skin/makeup blocks are needed. The selected outfit is already
   // reflected in the document, so keep the current coordinate when adapting.
   other.update(sv,assembly);
   // Reuse the live solver's decision and the active garment's values.
   // Standalone material checks may have no assembly or spring simulation.
   const materialSize=assembly?.plan?.materialSize??usesSVSBodySize(doc);
   const bodyValues=materialSize?(assembly?.bodyValues??effectiveBodyValues(doc)):null;
   const size=materialSize?clamp(bodyValues?.['body-4']??data.skin.body.areolaSize):undefined;
   const card=JSON.stringify([sv.coordinate,sv.body,f,size]);
   const state=JSON.stringify([l,sv.slots?.front,sv.slots?.back,sv.hair,values['face-1'],values['face-2']]);
   // An orbit can move the irises without changing any card fields.
   if(previousCard===card&&previousState===state&&previousRows===rows){
    anchorSclera(rows,assembly);
    if(!previousBasis.equals(basis)){
     lighting(frame,data.frame,l,lightDirection,basis);
     previousBasis.copy(basis)
    }
    return
   }
   if(card!==previousCard){
    const raw={...data.skin,coordinate:sv.coordinate??data.skin.coordinate};
    const active=fromStudio(data.controls,raw,sv,size===undefined?{}:{'body-4':size});
    // Opt into just the body highlight binding. The research adapter leaves
    // it at the asset's dim static tint unless every candidate is enabled.
    // Keep the card's raw RGBA and the independent wet/sweat controls.
    const override={'bf._Highlight_color':active.body.skinHighlightColor};
    if(size!==undefined)
     override['bf._Nip_size']=localSize(active.body.areolaSize,raw.body.areolaSize,data.controls.stages.bf.slots._Nip_size.static);
    if(sv.body?.nipColor2&&sv.body.nipColor2!==hexColor(raw.body.nipColor2))
     override['bf._Nip_color_02']=active.body.nipColor2;
    if(sv.body?.skinShadowColor&&sv.body.skinShadowColor!==hexColor(raw.body.skinShadowColor))
     override['hf._Shadow_color']=active.body.skinShadowColor;
    const stamps=bodyStamps(sv.body,looks?.female);
    for(const {i,tint,position} of stamps){
     override['bc._Paint_position_0'+(i+1)]=position;
     override['bc._Paint_color_0'+(i+1)]=tint
    }
    const {stages}=adapt(data.controls,active,{override});
    frame.create.face=stages.hc.rows.flat();frame.create.body=stages.bc.rows.flat();
    skin={face:stages.hf.rows.flat(),body:stages.bf.rows.flat()};
    catalog.update(f,sv.body,stamps)
   }
   const strength=lighting(frame,data.frame,l,lightDirection,basis);
   previousBasis.copy(basis);
   resources.lamp=lamps[l.shadowMode]??null;
   const shade=skin.face.slice(76,80);
   if(l.shade&&l.shade.toLowerCase()!==svsNeutral.shade){
    const change=rgb(l.shade),neutral=rgb(svsNeutral.shade);
    for(let i=0;i<3;i++)shade[i]=clamp(shade[i]+change[i]-neutral[i])
   }
   // Stage 25 has distinct droplet and wet-reflection registers.
   const wet=clamp(l.svsWet??0),sweat=clamp(l.svsSweat??0),lineScale=1+(l.outline??0);
   for(const row of rows){
    const k=row.kind,src=sourcesByLabel.get(k==='eye'?'eye':row.label);
    if(!src)continue;
    // Lamp sharpness and cast-shadow filtering are independent. Keep the
    // authored tent kernel on the face for clean fringe shadows at 1:1.
    row.shadowParams=[src.shadowParams[0]*clamp(strength),l.shadowMode==='sharp'&&k!=='face'?0:src.shadowParams[1]];
    const m=row.mat=(skin[k]??src.mat).slice();
    if(['eye','lash','brow'].includes(k)){
     const mode=k==='brow'?f.foregroundEyebrow:f.foregroundEyes;
     row.stencil=mode===0?'none':src.stencil;row.ref=mode===2?2:src.ref
    }
    if(k==='face'||k==='faceLine'){
     if(k==='faceLine'){
      // Unity _Line_color is stored in sRGB. The shared HDR target is linear.
      ink.fromArray(m,12).convertSRGBToLinear().toArray(m,12);
      m[114]*=lineScale
     }
     m.splice(76,4,...shade);m[104]=wet;m[103]=sweat
    }else if(k==='body'){
     resources.localGloss=(sv.body?.nipGlossPower??data.skin.body.nipGlossPower)-data.skin.body.nipGlossPower;
     // Stage 23 seam calibration. Keep head and body shadow color/power
     // synchronized even when light changes without rebaking the skin.
     m.splice(8,4,...shade);m[93]=frame.environment.power;m[98]=wet;m[97]=sweat
    }else if(k.startsWith('hair'))hair(row,sv,ref,wet,sweat,lineScale);
    else if(k==='eye')eye(m,f,ref.face,row.name==='eyeR'?'right':'left');
    else if(k==='brow'){
     swatch(m,0,f,ref.face,'eyebrowColor');swatch(m,4,f,ref.face,'eyebrowColor2');
     m[16]=values['face-1']??m[16];m[17]=values['face-2']??m[17]
    }else if(k==='lash'){
     swatch(m,0,f,ref.face,'eyelineColor');swatch(m,4,f,ref.face,'eyelineColor2');swatch(m,16,f,ref.face,'eyelineColor3')
    }else if(k==='lid'){
     swatch(m,4,f,ref.face,'eyelidColor');
     for(const [i,a] of ['eyelidSize','eyelidX','eyelidY','eyelidRotation'].entries())m[8+i]+=(f[a]??ref.face[a])-ref.face[a]
    }
   }
   anchorSclera(rows,assembly);
   previousRows=rows;previousState=state;previousCard=card
  }
  return {frame,resources,effect:structuredClone(data.effect),cells,noise:null,update,dispose}
 }catch(err){dispose();throw err}
}

