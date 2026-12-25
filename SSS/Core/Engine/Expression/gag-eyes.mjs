import * as T from 'three';
import {unzlibSync} from 'three/addons/libs/fflate.module.js';

// cha_eyeset 12 uses the same static texture for both eyes. The source UVs
// already mirror the two halves. Share the live head skeleton, never create
// a second rig or change its blend-shape indices.
function create(head,spec){
 const face=head.meshes.find(m=>m.name==='cf_O_face');
 if(!face?.isSkinnedMesh)return null;
 const {mesh:data,texture}=spec;
 const joints=data.joints.map(name=>face.skeleton.bones.findIndex(b=>b.name===name));
 if(joints.some(i=>i<0))return null;
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(data.position,3));
 geometry.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));
 geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(data.skinIndex.map(i=>joints[i]),4));
 geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(data.skinWeight,4));
 geometry.setIndex(data.index);geometry.computeVertexNormals();
 const rgba=unzlibSync(Uint8Array.from(atob(texture.pixels),c=>c.charCodeAt(0)));
 const map=new T.DataTexture(rgba,texture.width,texture.height);
 map.name=texture.name;map.colorSpace=T.SRGBColorSpace;map.generateMipmaps=true;
 map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.needsUpdate=true;
 const material=new T.MeshBasicMaterial({name:'cf_m_gageye_00',map,toneMapped:false,
  transparent:true,depthWrite:false,alphaTest:.01});
 const mesh=new T.SkinnedMesh(geometry,material);
 mesh.name='cf_O_gag_eye_00';mesh.frustumCulled=false;
 mesh.bindMode=face.bindMode;mesh.bind(face.skeleton,face.bindMatrix);
 const normal=head.meshes.filter(m=>/^cf_O_(?:hitomi_[LR]|eyelid|eyelash_up|namida_[SML])$/.test(m.name));
 return {mesh,face,normal,dispose(){
  mesh.removeFromParent();geometry.dispose();map.dispose();material.dispose()
 }}
}

// Called after applying the document's per-mesh visibility. Returning to a
// regular expression therefore respects the user's hidden mesh selection.
export function updateGagEyes(head,catalog,requested,wireframe){
 if(!head)return;
 if(requested&&!head.gag&&catalog?.heads[head.id]){
  head.gag=create(head,{mesh:catalog.heads[head.id],texture:catalog.texture})
 }
 const gag=head.gag;
 head.gagActive=!!(requested&&gag);
 if(!gag)return;
 if(head.gagActive){
  for(const m of gag.normal)m.visible=false;
  gag.mesh.material.wireframe=wireframe;
  if(!gag.mesh.parent)gag.face.add(gag.mesh)
 }else gag.mesh.removeFromParent()
}
