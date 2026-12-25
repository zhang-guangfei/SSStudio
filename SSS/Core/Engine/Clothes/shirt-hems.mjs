import {BufferAttribute} from 'three';
import {unzlibSync} from 'three/addons/libs/fflate.module.js';
import hems from './shirt-hems.generated.mjs';

const states=new WeakMap();
function decode(spec,original){
 const bytes=unzlibSync(Uint8Array.from(atob(spec.data),c=>c.charCodeAt(0)));
 const result={};
 for(const [name,[offset,size]] of Object.entries(spec.layout)){
  const source=original[name],Type=source.array.constructor;
  const array=new Type(bytes.buffer,bytes.byteOffset+offset,size/Type.BYTES_PER_ELEMENT);
  result[name]=new BufferAttribute(array,source.itemSize,source.normalized)
 }
 return result
}

// Keep the mesh name and geometry identity used by the SVS material, ink
// and shadow passes. The loader remains the owner of this one geometry.
// The actual renderer and source mesh ID travel with the exported GLB.
export function looseHem(mesh,asset,loose){
 const spec=hems[asset];
 if(!spec||mesh.name!==spec.replaces)return false;
 const g=mesh.geometry;
 let state=states.get(mesh);
 if(!state){
  state={original:{...g.attributes,index:g.index},id:mesh.userData.sourceMeshID,loose:false};
  states.set(mesh,state)
 }
 if(state.loose===loose)return loose;
 if(loose)state.outer??=decode(spec,state.original);
 const streams=loose?state.outer:state.original;
 g.dispose();
 for(const [key,attr] of Object.entries(streams)){
  if(key==='index')g.setIndex(attr);
  else g.setAttribute(key,attr)
 }
 mesh.userData.sourceMeshID=loose?spec.pathID:state.id;
 if(loose)mesh.userData.hemRenderer=spec.renderer;
 else delete mesh.userData.hemRenderer;
 state.loose=loose;
 g.computeBoundingBox();g.computeBoundingSphere();
 return loose
}
