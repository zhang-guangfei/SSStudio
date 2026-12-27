import * as T from 'three';
import {installSocks} from './socks.mjs';
import {installTransparent} from './transparent.mjs';
import {installClothShadow} from '../Shadow/cloth-shadow.mjs';
import {surfaceGeometry} from '../Skin/body-surface.mjs';
import {ClothPass} from '../Vendor/svs.mjs';
import {pngSource} from '../../../Core/IO/Packages/assets.mjs';

const tintRows=[15,10,7,12],forwardRows=[14,11,6,12];
const alphaKeys=['colorAlpha','color2Alpha','color3Alpha','color4Alpha'];
const channels={map:'baseMap',layerMask:'zoneMask',normalMap:'clothNormal',
 clothDetail:'detail1',clothExtra:'detail2',clothCapMask:'capMask'};
const transparent=spec=>spec.family==='transparent'||spec.family==='socksAlpha';

// The ruffled stocking narrows at the seam under the trim. Leave room
// for the strap there, tapering to zero over 3 cm of the upper leg.
function easeStockingCuff(geometry){
 const {position}=geometry.attributes;
 const v=new T.Vector3();
 for(let i=0;i<position.count;i++){
  const w=T.MathUtils.smoothstep(position.getY(i),.69,.72);
  if(!w)continue;
  // Coincident UV seams have different normals. Expand radially so the
  // cuff stays welded even where it turns back on itself.
  const x=position.getX(i),z=position.getZ(i);
  v.set(x-Math.sign(x)*.081,0,z+.026).setLength(.00065*w);
  position.setXYZ(i,x+v.x,position.getY(i),z+v.z)
 }
}

// Reuse decoded pixels but never change the host texture, its sampler or
// the GLB material. The delivery module uses Unity UVs and linear colours.
function texture(image,key,spec){
 const tex=new T.Texture(image);
 tex.name='SVS '+spec.key+' '+key;
 tex.colorSpace=spec.linear.includes(key)?T.NoColorSpace:T.SRGBColorSpace;
 tex.flipY=true;tex.needsUpdate=true;
 return tex
}

// Phase 20 caster.transform adapted to a moving centre on the host skeleton.
// The atlas uses D3D reversed depth and top-down tiles. The *main* camera
// still uses Three's projection, allowing the body to occlude the garment.
function cascades(shadow,center,light){
 const x=new T.Vector3(0,1,0);
 if(Math.abs(light.y)>.999)x.set(1,0,0);
 x.cross(light).normalize();
 const y=new T.Vector3().crossVectors(light,x).normalize();
 const {cb,tiles,size}=shadow;
 shadow.axis=light.toArray();
 for(let i=0;i<4;i++){
  const radius=Math.sqrt(cb[96+i]),extent=1.13*radius;
  const right=x.clone().divideScalar(extent),up=y.clone().divideScalar(extent);
  const view=new T.Matrix4().set(
   right.x,right.y,right.z,-center.dot(right),
   up.x,up.y,up.z,-center.dot(up),
   .8*light.x,.8*light.y,.8*light.z,.5-.8*center.dot(light),
   0,0,0,1);
  tiles[i].vp=view.toArray();
  tiles[i].bias=[-2*extent/size,-3.3*extent/size];
  const atlas=new T.Matrix4().set(.25,0,0,.25+.5*(i%2), 0,-.25,0,.25+.5*(i>>1), 0,0,1,0, 0,0,0,1);
  atlas.multiply(view).toArray(cb,i*16);
  center.toArray(cb,80+i*4)
 }
}

function prepare(renderer,data,unit,spec,sources,images){
 const maps={};
 for(const [key,id] of Object.entries(spec.aux))maps[key]=texture(images[id],key,spec);
 for(const [key,tex] of sources)maps[key]=texture(tex.image,key,spec);
 if(spec.reference===97&&!maps.capMask){
  // Unity defaults an unbound _Matcap_mask to white, not black.
  const white=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);
  white.needsUpdate=true;maps.capMask=white
 }
 if(!maps.clothNormal){
  // shoes/1 has no normal map. The encoded neutral tangent normal is (.5,.5).
  const flat=new T.DataTexture(new Float32Array([.5,.5,1,1]),1,1,T.RGBAFormat,T.FloatType);
  flat.needsUpdate=true;maps.clothNormal=flat
 }
 const proxies=[];
 const control={...structuredClone(data.control),names:spec.names};
 const pass=new ClothPass(renderer,maps,control,{half:true});
 // Denim 00 uses the same RGB mask for dyes and MatCaps. Its material
 // leaves slots 1 and 3 unbound but keeps all strengths at .3. The generic
 // opaque-black fallback would subtract .3 in linear RGB from the fabric
 // and stitches. Zero alpha bypasses only the absent layers, preserving
 // the real middle MatCap on the button and the original card colours.
 if(spec.key==='bottom/12'||spec.index!=null){
  for(const key of ['cap1','cap2','cap3'])if(!maps[key])pass.uniforms[key].value=pass.empty
 }
 const dispose=()=>{pass.dispose();for(const g of proxies)g.dispose();for(const tex of Object.values(maps))tex.dispose()};
 try{
  // Keep the dynamic albedo in RGBA16F. Mipmaps avoid sparkling narrow
  // stripes and seams when the portrait editor is zoomed out.
  Object.assign(pass.created.texture,{type:T.HalfFloatType,generateMipmaps:true,
   minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter});
  // A swimsuit can have UV1 on one layer only. Bind temporary aliases,
  // then isolate missing layers without touching the geometry used by GLB export.
  const missing=unit.meshes.filter(m=>spec.names.includes(m.name)&&!m.geometry.hasAttribute('uv1'));
  const allMissing=missing.length===spec.names.length;
  try{
   for(const m of missing)m.geometry.setAttribute('uv1',m.geometry.getAttribute('uv'));
   // ClothPass supports stand-alone models with their own transform tree.
   // Here all layers read the live Assembly matrices, solved once per pose.
   // Resolve the actual meshes but leave world updates to the pose owner.
   pass.bind({getObjectByName:name=>unit.node.getObjectByName(name),updateMatrixWorld(){}})
  }finally{
   for(const m of missing)m.geometry.deleteAttribute('uv1')
  }
  // These fitted shells follow the body's thigh topology. The garter sits
  // only 0.7 mm above skin, less than the 1.2 mm close-up refinement.
  // Keep the trim and cuff on the same surface across material seams.
  for(const layer of pass.layers){
   const name=layer.source.name;
   const ruffled=spec.key==='socks/19';
   if((spec.slot==='legwear'&&(name==='o_garter00_a'||name==='o_panst_a'))||
      spec.key==='socks/13'||ruffled){
    layer.detail=surfaceGeometry(layer.source,ruffled?easeStockingCuff:undefined);
    proxies.push(layer.detail)
   }
  }
  if(!allMissing)for(const layer of pass.layers){
   if(!missing.includes(layer.source))continue;
   const g=layer.source.geometry.clone();proxies.push(g);
   g.setAttribute('uv1',g.getAttribute('uv'));
   for(const k of ['surface','caster','ink'])layer[k].geometry=g
  }
  for(const mat of Object.values(pass.materials)){
   if(allMissing)mat.vertexShader=mat.vertexShader.replace('st1=vec2(uv1.x,1.-uv1.y);','st1=st0;');
   // cloth-materials.py already packed R*A into R and inverted G. Both
   // the dry and wet normals need Unity's original green channel here.
   mat.fragmentShader=mat.fragmentShader.replaceAll('n.r*n.a,n.g','n.r,1.-n.g')
    .replaceAll('t.r*t.a,t.g','t.r,1.-t.g')
  }
  // The editor exposes wetness and sweat, not liquid-region paint. Keep
  // the dry base normal for this stage and free two samplers on WebGL2.
  const surface=pass.materials.surface;
  const start=surface.fragmentShader.indexOf('FilmData clothFilm(');
  const end=surface.fragmentShader.indexOf('vec3 filmColor(',start);
  if(start<0||end<start)throw Error('SVS · 布料程序不兼容');
  surface.fragmentShader=surface.fragmentShader.slice(0,start)+
   'FilmData clothFilm(vec2 u,vec2 q,mat3 tbn){return FilmData(0.,vec3(0.,0.,1.),clothNormalWS(q,tbn));}\n'+
   surface.fragmentShader.slice(end);
  // A thin cuff or lapel duplicates faces with opposite normals. Offsetting
  // each side along its own normal pushes one of them towards the sun. Keep
  // the double-sided caster, but bias both copies away from the sun.
  pass.materials.caster.vertexShader=pass.materials.caster.vertexShader
   .replace('dot(N,lightAxis)','abs(dot(N,lightAxis))')
   .replace('N*(bias.y*slope)','(dot(N,lightAxis)<0.?-N:N)*(bias.y*slope)');
  if(spec.family==='socks'||spec.family==='socksAlpha')installSocks(pass,spec);
  if(spec.family==='transparent'){
   installTransparent(pass,spec);
   // The editor composites a backdrop using target alpha as coverage.
   // Source-over RGB must not punch holes in an already opaque leg.
   if(spec.slot==='legwear')for(const mat of [surface,pass.materials.ink])mat.blendSrcAlpha=T.OneFactor
  }
  if(spec.doubleSided)surface.side=T.DoubleSide;
  if(spec.emission!=null){
   // COLORBASE uses the blue channel of Detail 01, after the dye and cap
   // stages, and takes the component-wise max with the shaded result.
   surface.uniforms.caEmission={value:spec.emission};
   surface.fragmentShader='uniform float caEmission;\n'+surface.fragmentShader.replaceAll(
    'return clamp(mix(lit,d.r*ink,d.r),0.,.95);',
    'float boost=clamp(1.+caEmission*(10.-6.*dot(C,vec3(.212673,.715152,.072175))),1.,99.);'+
    'return max(clamp(mix(lit,d.r*ink,d.r),0.,.95),C*boost*d.b);')
  }
  // PS10 uses ceil(width - .01) as an on/off gate. A floating-point HDR
  // target does not saturate alpha, so wide lines could write 2 and break
  // the final background composite. Keep full width for extrusion and UVs.
  const ink=pass.materials.ink;
  ink.fragmentShader=ink.fragmentShader.replace('float alpha=ceil(m[21].z-.01);',
   'float alpha=float(m[21].z>.01);');
  const updateShadow=installClothShadow(surface);
  const item={angle:0,ink:true,layers:spec.names.map(()=>true),c:[...data.create],m:[...spec.m]};
  // The editor never animates the Create pass. Avoid parsing four colours
  // and serialising all 88 constants for each material on every camera tick.
  const tintCache=[],dye=new T.Color(),multiply=new T.Color();
  const bake=pass.update.bind(pass);
  let previousColor,hasTints=false,dirty=true,lastBase=-1,lastMask=-1;
  pass.update=(c,revision)=>{
   if(!dirty&&lastBase===maps.baseMap.version&&lastMask===maps.zoneMask.version)return pass.created;
   const result=bake(c,revision);
   dirty=false;lastBase=maps.baseMap.version;lastMask=maps.zoneMask.version;
   return result
  };
  const meshes=new Set(pass.layers.map(layer=>layer.source));
  // Anchor the local cascade to the corresponding body region. The head
  // projector has a different frustum and cannot cover socks or shoes.
  const center=new T.Vector3(),eye=new T.Vector3();
  const anchor={top:1.15,bottom:.62,innerTop:1.13,innerBottom:.79,gloves:.76,
   legwear:.45,socks:.18,shoes:.06}[spec.slot];
  const spine=spec.slot==='top'&&pass.layers[0].source.skeleton.bones.find(b=>b.name==='cf_j_spine02');
  let shadowKey=null;
  function invalidate(){shadowKey=null;pass.last=null;dirty=true}
  function render(target,camera,doc,lightDirection,environment,poseRevision,lamp,refined=false){
   const part=doc.parts.find(p=>p.slot===spec.slot);
   if(!unit.node.visible||!part?.visible||part.asset!==unit.id)return;
   const mat=part.materials[spec.index??0],light=doc.light;
   for(const [i,layer] of pass.layers.entries()){
    const m=layer.source;
    item.layers[i]=m.visible&&!part.hidden.includes(unit.meshes.indexOf(m));
    if(layer.detail&&item.layers[i]){
     const geometry=refined?layer.detail.sync():m.geometry;
     if(layer.surface.geometry!==geometry){
      layer.surface.geometry=layer.ink.geometry=layer.caster.geometry=geometry;
      shadowKey=null
     }
    }
    // Assembly.sync can replace a shared skeleton. Three also recomputes
    // bindMatrixInverse on each world update, so a detached proxy of an
    // attached mesh would apply the character's root offset twice.
    for(const k of ['surface','caster','ink']){
     layer[k].skeleton=m.skeleton;
     layer[k].bindMode=m.bindMode
    }
   }
   if(!item.layers.some(Boolean))return;
   const current=doc.sv?.slots?.[spec.slot];
   const palette=spec.key===spec.slot+'/'+current?.id?current:null;
   for(let i=0;i<4;i++){
    const row=tintRows[i];
    const tint=i===3?palette?.color4:mat.tints?.[i];
    const alpha=palette?.[alphaKeys[i]]??spec.m[4*forwardRows[i]+3];
    if(hasTints&&tintCache[i]===tint&&previousColor===mat.color&&item.c[row*4+3]===alpha)continue;
    if(tint)dye.set(tint);else dye.fromArray(spec.m,4*forwardRows[i]);
    if(mat.color)dye.multiply(multiply.set(mat.color));
    dye.toArray(item.c,row*4);item.c[row*4+3]=alpha;
    tintCache[i]=tint;dirty=true
   }
   previousColor=mat.color;hasTints=true;
   item.m[64]=light.svsWet??0;
   item.m[65]=light.svsSweat??0;
   item.m[72]=mat.opacity??spec.m[72];
   item.m[82]=mat.normalScale??spec.m[82];
   item.m[86]=spec.m[86]*(1+(light.outline??0));
   item.ink=item.m[86]>.01;
   item.shadow=updateShadow(light,lamp);
   control.sun=lightDirection.toArray();
   control.energy=environment?.mainRGB?.slice(0,3)??new T.Color(light.keyColor).multiplyScalar(light.key/2.15).toArray();
   control.sh=environment?.sh??data.control.sh;
   // The four cascade cameras are anchored to the character, not the
   // viewport. Keep their atlas and projection uniforms together. Callers
   // without an explicit pose revision always start with fresh shadows.
   // PS107 reads opacity, the outline dilation radius and the four alphas
   // of the composite. RGB changes alone never affect this depth pass.
   // The three original parallax garments have opaque base textures.
   // Their projected coverage depends on the eye only if the zone alphas
   // differ. Transparent PS97 tests the composite directly at UV0.
   const {m,c}=item,cutout=spec.family!=='transparent';
   const parallax=cutout&&m[84]&&(spec.index!=null||c[63]!==c[43]||c[63]!==c[31]||c[63]!==c[51]);
   const view=parallax?camera.getWorldPosition(eye):null;
   const key=item.shadow&&poseRevision!=null?JSON.stringify([poseRevision,control.sun,item.layers,
    cutout&&m[72],cutout&&m[86],c[63],c[43],c[31],c[51],maps.baseMap.version,maps.zoneMask.version,
    parallax&&maps.detail1?.version,view]):null;
   const reuse=key!==null&&key===shadowKey;
   if(item.shadow&&!reuse){
    if(spine)spine.getWorldPosition(center);
    else center.set(0,anchor,0).applyMatrix4(unit.node.matrixWorld);
    cascades(control.shadow,center,lightDirection)
   }
   pass.render(item,{camera,target,clear:false,soft:light.shadowMode!=='sharp',
    atlas:reuse?pass.atlas.texture:null,strength:Math.min(1,environment?.power??1)});
   // Disabling reception does not overwrite a valid atlas.
   if(item.shadow)shadowKey=key
  }
  function compile(camera){
   if(!unit.meshes.some(m=>m.visible))return;
   renderer.compile(pass.scene,camera);
   renderer.compile(pass.projection,camera)
  }
  return {unit,meshes,sources,render,dispose,invalidate,spec,compile}
 }catch(error){dispose();throw error}
}

function bindings(assembly,part,group){
 const result=[];
 for(const spec of group.passes??[group]){
  const index=spec.index??0,mat=part.materials[index];
  if(mat?.role!=='clothes'||mat.unlit||!mat.tints)return;
  const sources=new Map();
  const bind=(channel,key)=>{
   const texture=assembly.textures.get(part.slot+'|'+index+'|'+channel)?.texture;
   if(texture)sources.set(key,texture)
  };
  for(const [channel,key] of Object.entries(channels))bind(channel,key);
  if(spec.index!=null&&spec.reference===97){
   if(spec.m[76])bind('clothCap','cap1');
   if(spec.m[75])bind('clothCap2','cap2')
  }
  if(!sources.has('baseMap')||!sources.has('zoneMask')||
     (spec.normal&&!sources.has('clothNormal'))||(spec.detail&&!sources.has('detail1'))||
     (spec.reference===97&&spec.capMask!==false&&!sources.has('capMask')))return;
  result.push({spec,sources})
 }
 return result
}

function buildGroup(renderer,data,unit,spec,inputs,images){
 const layers=[];
 const dispose=()=>layers.forEach(l=>l.dispose());
 try{
  for(const input of inputs)layers.push(prepare(renderer,data,unit,input.spec,input.sources,images))
 }catch(error){dispose();throw error}
 return {unit,spec,layers,dispose,
  invalidate:()=>layers.forEach(l=>l.invalidate()),
  compile:camera=>layers.forEach(l=>l.compile(camera)),
  matches:next=>next.length===layers.length&&next.every(({spec,sources},i)=>{
   const old=layers[i];
   return old.spec===spec&&old.sources.size===sources.size&&[...sources].every(([k,v])=>old.sources.get(k)===v)
  })}
}

function garment(data,part){
 const base=data?.garments?.[part.asset];
 return base?.alternatives?.[part.materials[0]?.map]??base
}

export async function createSVSCloth(renderer,data,doc){
 const images={},pending=new Map();
 async function load(id){
  if(images[id])return;
  if(pending.has(id))return pending.get(id);
  const image=new Image();
  image.src=pngSource(data.images[id]);
  const work=image.decode().then(()=>{images[id]=image});
  pending.set(id,work);
  try{await work}finally{pending.delete(id)}
 }
 async function prepareOutfit(current){
  // Standalone shader tools can bind arbitrary units without a document.
  if(!current)return Promise.all(Object.keys(data?.images??{}).map(load));
  const ids=new Set();
  for(const part of current.parts){
   const spec=garment(data,part);
   if(!spec||spec.slot!==part.slot)continue;
   for(const pass of spec.passes??[spec])for(const id of Object.values(pass.aux))ids.add(id)
  }
  await Promise.all([...ids].map(load))
 }
 await prepareOutfit(doc);
 const active=new Map(),parked=new Map(),meshes=new Set(),queue=[],byMesh=new Map();
 let closed=false;
 const refresh=()=>{
  meshes.clear();byMesh.clear();queue.length=0;
  for(const group of active.values())for(const layer of group.layers){
   queue.push(layer);
   for(const m of layer.meshes){meshes.add(m);byMesh.set(m,layer.spec)}
  }
  // Sort only on changes to the assembly. A single garment can have both
  // a solid panel and lace that must be blended after *all* opaque pieces.
  const rank=spec=>spec.queue??(transparent(spec)?3001:2000);
  queue.sort((a,b)=>rank(a.spec)-rank(b.spec))
 };
 return {
  meshes,byMesh,prepare:prepareOutfit,
  get visible(){
   return [...active.values()].filter(l=>l.unit.node.visible&&l.unit.meshes.some(m=>m.visible)).map(l=>l.spec)
  },
  bind(assembly){
   if(closed)return false;
   const next=new Set();
   const retire=layer=>{
    if(assembly.garments?.has(layer.unit))parked.set(layer.unit,layer);
    else layer.dispose()
   };
   for(const part of assembly.doc.parts){
    const {slot}=part,unit=assembly.units.get(slot),spec=unit&&garment(data,part);
    if(!spec||slot!==spec.slot||
       spec.names.length!==unit.meshes.length||!spec.names.every(n=>unit.node.getObjectByName(n)?.isSkinnedMesh))continue;
    const inputs=bindings(assembly,part,spec);
    if(!inputs)continue;
    next.add(slot);
    const old=active.get(slot),prior=old?.unit===unit?old:parked.get(unit);
    const match=prior?.matches(inputs);
    if(match&&prior===old)continue;
    const layer=match?prior:buildGroup(renderer,data,unit,spec,inputs,images);
    if(old)retire(old);
    if(parked.delete(unit)&&!match)prior.dispose();
    active.set(slot,layer)
   }
   for(const [slot,old] of active)if(!next.has(slot)){retire(old);active.delete(slot)}
   for(const [u,layer] of parked)if(!assembly.garments?.has(u)){layer.dispose();parked.delete(u)}
   refresh();return active.size>0
  },
  compile(camera){for(const layer of active.values())layer.compile(camera)},
  invalidate(){for(const layer of active.values())layer.invalidate();for(const layer of parked.values())layer.invalidate()},
  render(...args){for(const layer of queue)layer.render(...args)},
  dispose(){
   for(const old of active.values())old.dispose();
   for(const old of parked.values())old.dispose();
   parked.clear();active.clear();refresh();closed=true
  }
 }
}
