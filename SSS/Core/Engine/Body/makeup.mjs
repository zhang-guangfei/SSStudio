import * as T from 'three';
import {maskPixels,preparePixels} from '../../IO/Packages/assets.mjs';

export async function prepareStamps(body,library){
 if(!library?.paint||!body)return;
 const ids=new Set([body.paint1Id,body.paint2Id,body.paint3Id]);
 await Promise.all([...ids].filter(Boolean).map(id=>preparePixels(library.paint[id]?.pixels)))
}

// Both shaders consume the layout center and limits from the native table.
export function bodyStamps(body,library){
 const visible=[];
 if(!library||!body)return visible;
 for(let i=0;i<3;i++){
  const k='paint'+(i+1),id=body[k+'Id'],row=library.paint[id];
  const p=library.layouts[body[k+'LayoutId']??0]?.parameters;
  if(!id||!row?.pixels||!p)continue;
  const axis=name=>2*(body[k+name]??.5)-1;
  const position=[p[4]+axis('X')*p[5],p[6]+axis('Y')*p[7],
   p[2]+axis('Rotation')*.5,p[8]+axis('Size')*p[9]];
  const tint=new T.Color(body[k+'Color']??'#ffffff').toArray().concat(body[k+'ColorAlpha']??1);
  visible.push({i,id,row,position,tint})
 }
 return visible
}

export function paintStamps(ctx,stamps,skin){
 const size=ctx.canvas.width,base=new T.Color(skin).toArray();
 for(const {row,tint,position:[x,y,turn,scale]} of stamps){
  const src=document.createElement('canvas');
  src.width=row.width;src.height=row.height;
  const data=new Uint8ClampedArray(maskPixels(row.pixels));
  for(let i=0;i<data.length;i+=4)for(let c=0;c<3;c++)
   data[i+c]*=Math.pow(tint[c]/Math.max(.005,base[c]),1/2.2);
  src.getContext('2d').putImageData(new ImageData(data,row.width,row.height),0,0);
  const width=size/Math.max(.02,4*(1-scale));
  ctx.save();ctx.translate(size*(.5-x),size*(.5+y));ctx.rotate(-2*Math.PI*turn);
  ctx.globalAlpha=tint[3];ctx.drawImage(src,-width/2,-width/2,width,width);ctx.restore()
 }
}

// The two native nail textures mark the pale edge and lunula on a black
// background. They are not diffuse RGB. Apply the polish over the natural
// nail, baking the result so both preview modes and GLB see the same colour.
function nailSurface(layer){
 const data=maskPixels(layer.pixels),detail=new Uint8Array(data.length/4);
 for(let i=0;i<detail.length;i++)detail[i]=data[4*i];
 const map=new T.DataTexture(data,layer.width,layer.height);
 map.name='Nail';map.colorSpace=T.SRGBColorSpace;map.generateMipmaps=true;
 map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
 const pixels=new Uint32Array(data.buffer,data.byteOffset,detail.length);
 let previous;
 function tint(skin,polish,alpha){
  if(previous&&previous.skin===skin&&previous.polish===polish&&previous.alpha===alpha)return;
  previous={skin,polish,alpha};
  const base=new T.Color(skin),coat=new T.Color(polish),color=new T.Color();
  const ramp=new Uint32Array(256),rgba=new Uint8Array(ramp.buffer);
  for(let i=0;i<256;i++){
   color.copy(base).lerp(white,i/255).lerp(coat,alpha).convertLinearToSRGB();
   rgba[4*i]=Math.round(color.r*255);rgba[4*i+1]=Math.round(color.g*255);
   rgba[4*i+2]=Math.round(color.b*255);rgba[4*i+3]=255
  }
  for(let i=0;i<detail.length;i++)pixels[i]=ramp[detail[i]];
  map.needsUpdate=true
 }
 return {map,tint}
}
const white=new T.Color(0xffffff);

function attach(target,part,layer){
 const joints=part.joints.map(name=>target.skeleton.bones.findIndex(b=>(b.userData.name||b.name)===name));
 if(joints.includes(-1))throw Error('指甲缺少骨骼绑定');
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(part.position,3));
 g.setAttribute('uv',new T.Float32BufferAttribute(part.uv,2));
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(part.skinIndex.map(i=>joints[i]),4));
 g.setAttribute('skinWeight',new T.Float32BufferAttribute(part.skinWeight,4));
 g.setIndex(part.index);g.computeVertexNormals();
 const {map,tint}=nailSurface(layer);
 const mesh=new T.SkinnedMesh(g,new T.MeshStandardMaterial({side:T.DoubleSide,map}));
 mesh.name=part.mesh;mesh.frustumCulled=false;
 mesh.bindMode=target.bindMode;mesh.bind(target.skeleton,target.bindMatrix);
 target.add(mesh);
 return {part,mesh,tint,dispose(){mesh.removeFromParent();g.dispose();map.dispose();mesh.material.dispose()}}
}

export function syncNails(assembly,doc){
 const unit=assembly.units.get('base'),catalog=assembly.looks?.female?.nails;
 if(!unit||!catalog||unit.id!==assembly.looks.base)return;
 const target=unit.meshes.find(m=>m.isSkinnedMesh);
 if(!target)return;
 const nails=unit.nails??=new Map(),b=doc.sv?.body;
 for(const [key,covers] of [['hand',['gloves']],['foot',['shoes','socks','legwear']]]){
  const prefix=key+'Nail',part=catalog[key][b?.[prefix+'Id']];
  let entry=nails.get(key);
  if(entry&&entry.part!==part){entry.dispose();nails.delete(key);entry=null}
  if(!part)continue;
  if(!entry){entry=attach(target,part,assembly.looks.female.nailMaps[part.map]);nails.set(key,entry)}
  const {mesh}=entry;
  mesh.visible=!covers.some(k=>assembly.units.get(k)?.meshes.some(m=>m.visible));
  entry.tint(b.skinMainColor??'#ffffff',b[prefix+'Color1']??'#ffffff',b[prefix+'Color1Alpha']??1);
  mesh.material.roughness=.85-.75*(b[prefix+'Gloss']??.2);
  mesh.material.wireframe=assembly.wireframe
 }
}
