import {knownHead} from '../../../Core/Engine/Face/heads.mjs';
import {NAMES,splitEyes} from '../Vendor/svs.mjs';
import {bodySurface} from '../Skin/body-surface.mjs';

// Shader 113, scene "tri". Material maps, UVs and ink meshes are specific to
// these assets. A different haircut must keep its own materials and geometry.
const assets={
 head:'e0832d90dc3db12c801848396787ba65c673c66b772f688d242e466dfd9b3f0c.glb',
 base:'f08733fcd406451f068a3f9a57b657d26029c4ffc7859def428a543307f3b378.glb',
 front:'1c65d175f2a4cdb41c5dfe3af39f45ad5d690f44ebcd732e6487e451fc23c847.glb',
 back:'b0b2befc6f753f5e5932ebdd917ad90f91b71d5a0a98071acf20965143a52735.glb'
};
const supported=(slot,id,looks)=>assets[slot]===id||slot==='head'&&knownHead(looks,id);
export const hasPortraitAsset=(doc,looks)=>doc.parts.some(p=>(p.slot==='base'||p.slot==='head')&&supported(p.slot,p.asset,looks));
const names={
 ...NAMES,neck:'o_body',f_03:'hair_f_o_03_00',line_f_03:'hair_f_o_03_00_line',
 b_12:'hair_b_o_12_00',line_b_12:'hair_b_o_12_00_line'
};
const slots={neck:'base',f_03:'front',line_f_03:'front',b_12:'back',line_b_12:'back'};

function match(units,key,looks){
 const slot=slots[key]??'head',unit=units.get(slot);
 if(!unit||!supported(slot,unit.id,looks))return;
 const mesh=unit.meshes.find(m=>(m.userData.name||m.name)===names[key]);
 if(!mesh?.isSkinnedMesh)return;
 const a=mesh.geometry.attributes;
 if(!a.position||!a.normal||!a.uv||a.tangent?.itemSize!==4)return;
 if(slot==='base'&&(!a.uv1||a._unity_color?.itemSize!==4))return;
 if(key==='face'&&(!a.uv1||!a.uv2||!a.uv3))return;
 if((slot==='front'||slot==='back')&&!a.uv1)return;
 return mesh
}
function visible(mesh){
 for(let m=mesh;m;m=m.parent)if(!m.visible)return false;
 return true
}

// Undo the conversion for generic glTF viewers in builtin/hair.cjs. The
// original hair shader expands its own hull, so it expects the original
// winding, outward normals and positions. Host GLSL flips V for sampling.
function restoreHair(geometry,line){
 const {position:p,normal:n,tangent:t}=geometry.attributes;
 for(let i=0;i<t.count;i++)t.setW(i,-t.getW(i));
 if(!line)return;
 for(let i=0;i<p.array.length;i++){
  p.array[i]+=.00034*n.array[i];
  n.array[i]*=-1
 }
}

// Render proxies use the host's live pose and never enter the GLB.
function syncPose(source,proxy){
 source.updateWorldMatrix(true,false);
 proxy.matrix.copy(source.matrixWorld);proxy.matrixWorldNeedsUpdate=true;
 proxy.skeleton=source.skeleton;proxy.bindMode=source.bindMode;
 proxy.bindMatrix.copy(source.bindMatrix);proxy.bindMatrixInverse.copy(source.bindMatrixInverse);
 proxy.morphTargetInfluences=source.morphTargetInfluences;
 proxy.updateMatrixWorld(true)
}

// The lid (missing UV1) and converted hair need private geometry.
function adaptMesh(source,kind){
 const proxy=source.clone(false),geometry=source.geometry.clone();
 const hair=kind.startsWith('hair'),line=kind==='hairLine';
 if(!hair)geometry.setAttribute('uv1',geometry.attributes.uv);
 if(hair)restoreHair(geometry,line);
 if(line){
  const idx=geometry.index.array;
  for(let i=0;i<idx.length;i+=3){
   const b=idx[i+1];idx[i+1]=idx[i+2];idx[i+2]=b
  }
 }
 proxy.geometry=geometry;proxy.matrixAutoUpdate=false;
 let original=source.geometry;
 const tracked=['position','normal','tangent'];
 const versions=tracked.map(name=>original.attributes[name].version);
 return {
  proxy,
  sync(){
   syncPose(source,proxy);
   // A sculpt can update base positions and normals in place.
   if(original!==source.geometry||tracked.some((name,i)=>source.geometry.attributes[name].version!==versions[i])){
    for(const [i,name] of tracked.entries()){
     const src=source.geometry.attributes[name],dst=geometry.attributes[name];
     dst.array.set(src.array);dst.needsUpdate=true;versions[i]=src.version
    }
    if(hair)restoreHair(geometry,line);
    original=source.geometry
   }
  },
  dispose(){geometry.dispose()}
 }
}

// The pipeline clones these mesh instances into its render list. Keep the
// original skeletons, morph influences, live body coverage index and world
// transforms. Teeth, tongue and unmapped parts remain in the host draw list.
export function bindPortrait(assembly,frame,looks){
 const sources=new Map(),objects=new Map(),meshes=new Set(),allRows=[],rows=[];
 const shadow={...frame.shadow},front=shadow.source;
 const adapters=[];
 let closed=false;
 for(const row of splitEyes(frame.rows)){
  const source=match(assembly.units,row.name,looks);
  if(!source)continue;
  sources.set(row.name,source);meshes.add(source);
  if(row.kind.startsWith('hair')||row.kind==='lid'&&!source.geometry.hasAttribute('uv1')){
   const adapter=adaptMesh(source,row.kind);
   objects.set(row.name,adapter.proxy);adapters.push(adapter)
  }else objects.set(row.name,source);
  // Independent left/right iris colors and texture bindings.
  allRows.push(row.kind==='eye'?{...row,mat:row.mat.slice(),textures:row.textures.slice()}:row)
 }
 const body=sources.get('neck');
 let surface;
 function sync(closeBody=false){
  if(closed)return;
  for(const adapter of adapters)adapter.sync();
  if(body){
   if(closeBody&&body.geometry.index&&visible(body)){
    surface??=bodySurface(body);
    surface.sync();syncPose(body,surface.proxy);
    objects.set('neck',surface.proxy)
   }else objects.set('neck',body)
  }
  // MultiShadow builds its caster list directly from frame.rows. Merely
  // hiding a draw proxy leaves a ghost shadow from the removed hairstyle.
  rows.length=0;
  for(const row of allRows)if(row.visible!==false&&visible(sources.get(row.name)))rows.push(row);
  shadow.source=rows.find(r=>r.name===front)?.name??rows.find(r=>r.kind==='face')?.name??rows[0]?.name
 }
 sync();
 return {rows,allRows,shadow,meshes,sync,object:row=>objects.get(row.name),
  dispose(){
   if(closed)return;
   closed=true;
   surface?.dispose();
   for(const adapter of adapters)adapter.dispose();
   adapters.length=0;objects.clear();sources.clear();meshes.clear();rows.length=allRows.length=0
  }}
}
