// Offline design study. Export only rest geometry, weights and small dye masks.
// The content-addressed GLBs in abdata and the runtime archive stay untouched.
const path=require('node:path'),fs=require('node:fs'),zlib=require('node:zlib');
const use=require('node:module').createRequire(path.resolve(__dirname,'../../../SSS/package.json'));
const {PNG}=use('pngjs');
const {unzipSync}=use('three/addons/libs/fflate.module.js');
const {Matrix4,Vector3,Quaternion}=use('three');
const encode=a=>zlib.deflateRawSync(new Uint8Array(a.buffer,a.byteOffset,a.byteLength),{level:3}).toString('base64');

function tinyMask(bytes){
 const {data,width,height}=PNG.sync.read(bytes),n=256,out=new Uint8Array(n*n*3);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const from=(Math.floor((y+.5)*height/n)*width+Math.floor((x+.5)*width/n))*4,to=(y*n+x)*3;
  out[to]=data[from];out[to+1]=data[from+1];out[to+2]=data[from+2]
 }
 return encode(out)
}

// Keep the smallest rest-pose subtree spanning the joints with nonzero
// influences. Intervening parents provide real links, but aren't pick targets.
function skeleton(g,world,parents,influences,bind,cloth){
 const keep=new Set(),links=[];
 const xyz=m=>m.elements.slice(12,15).map(v=>Number(v.toFixed(7)));
 const first=influences.values().next().value;
 if(first===undefined)return links;
 // Hair uses a displaced root. Inverse binds locate the joints in precisely
 // the same rest space as the unposed geometry, independent of this offset.
 const offset=bind.get(first).clone().multiply(world[first].clone().invert());
 const matrix=i=>bind.get(i)??offset.clone().multiply(world[i]);
 for(let i of influences)while(i!=null&&!keep.has(i)){
  keep.add(i);i=parents[i]
 }
 for(const start of g.scenes[g.scene??0].nodes){
  let i=start;
  while(keep.has(i)&&!influences.has(i)){
   const children=(g.nodes[i].children||[]).filter(c=>keep.has(c));
   if(children.length!==1)break;
   keep.delete(i);i=children[0]
  }
 }
 const index=new Map();
 function append(i){
  if(!keep.has(i)||index.has(i))return index.get(i)??-1;
  const parent=append(parents[i]);
  index.set(i,links.length);
  links.push({name:g.nodes[i].name,parent,xyz:xyz(matrix(i)),kind:influences.has(i)?'joint':'link'});
  return index.get(i)
 }
 for(const i of keep)append(i);
 // Cloth simulation nodes live in the separate rig, not in the GLB skin.
 // Resolve the same local-to-parent matrices as Engine/Physics/cloth-rig.
 if(cloth){
  const poses=[];
  for(const [,parent,local] of cloth.nodes){
   const host=typeof parent==='string'?matrix(g.nodes.findIndex(n=>n.name===parent)):poses[parent];
   poses.push(new Matrix4().fromArray(local).premultiply(host))
  }
  for(const group of cloth.groups){
   const start=links.length;
   group.nodes.forEach((i,k)=>{
    const p=group.parents[k];
    links.push({name:cloth.nodes[i][0],parent:p<0?-1:start+p,xyz:xyz(poses[i]),kind:'cloth'})
   })
  }
 }
 return links
}

function parse(bytes,item,load,cloth){
 const end=20+bytes.readUInt32LE(12),g=JSON.parse(bytes.toString('utf8',20,end)),parts=[];
 const materialMasks={},masks={};
 const matrices=[],parents=[],influences=new Set(),bind=new Map();
 // All selected assets are canonical uncompressed GLBs with tightly packed accessors.
 function read(i){
  const a=g.accessors[i],v=g.bufferViews[a.bufferView];
  const Type=({5121:Uint8Array,5123:Uint16Array,5126:Float32Array})[a.componentType];
  if(!Type||v.byteStride||a.sparse)throw Error('Unsupported geometry accessor: '+item.id);
  return new Type(bytes.buffer,bytes.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),
   a.count*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16})[a.type])
 }
 function visit(i,parent,parentId){
  const node=g.nodes[i];
  const local=node.matrix?new Matrix4().fromArray(node.matrix):new Matrix4().compose(
   new Vector3(...(node.translation||[])),new Quaternion(...(node.rotation||[])),new Vector3(...(node.scale||[1,1,1])));
  const world=local.premultiply(parent);
  matrices[i]=world;parents[i]=parentId;
  if(node.mesh!==undefined)for(const p of g.meshes[node.mesh].primitives){
   const a=p.attributes,mat=p.material??0,setting=item.materials[mat]||{};
   const mask=setting.maps?.layerMask;
   const part={material:mat,name:node.name,matrix:world.toArray(),positions:encode(read(a.POSITION)),
    normals:encode(Int8Array.from(read(a.NORMAL),v=>Math.round(Math.min(1,Math.max(-1,v))*127))),
    triangles:encode(read(p.indices))};
   if(mask&&a.TEXCOORD_0!==undefined){
    materialMasks[mat]=mask;
    masks[mask]??=tinyMask(load(mask));
    part.uv=encode(read(a.TEXCOORD_0))
   }
   if(node.skin!==undefined){
    const skin=g.skins[node.skin],inv=read(skin.inverseBindMatrices);
    const joints=read(a.JOINTS_0),weights=read(a.WEIGHTS_0);
    skin.joints.forEach((id,k)=>bind.set(id,new Matrix4().fromArray(inv,k*16).invert()));
    for(let k=0;k<weights.length;k++)if(weights[k]>0)influences.add(skin.joints[joints[k]]);
    part.bones=skin.joints.map(j=>g.nodes[j].name);
    if(part.bones.length>255)throw Error('Joint index too large: '+item.id);
    part.joints=encode(Uint8Array.from(joints));
    part.weights=encode(weights)
   }
   parts.push(part)
  }
  for(const child of node.children||[])visit(child,world,i)
 }
 for(const root of g.scenes[g.scene??0].nodes)visit(root,new Matrix4());
 if(!parts.length)throw Error('Empty model: '+item.id);
 return {parts,materialMasks,masks,rig:skeleton(g,matrices,parents,influences,bind,cloth)}
}

module.exports=function geometry(source,items,outputDir){
 const dest=path.join(outputDir,'geometry');
 fs.mkdirSync(dest,{recursive:true});
 const baked=unzipSync(Buffer.from(source.runtime,'base64'),{filter:f=>/\.(glb|png)$/.test(f.name)});
 const fallback=new Map(Object.entries(baked).map(([name,b])=>[path.basename(name),Buffer.from(b)]));
 function load(id){
  const entry=source.looks.files[id];
  if(entry?.readBytes)return entry.readBytes();
  if(entry?.content)return Buffer.from(entry.content,'base64');
  if(!fallback.has(id))throw Error('Missing preview input: '+id);
  return fallback.get(id)
 }
 const done=new Set();
 for(const item of items){
  const id=item.model;
  if(!/^[a-f0-9]{64}\.glb$/.test(id))throw Error('Unexpected GLB ID');
  if(done.has(id))continue;
  const data=parse(load(id),item,load,source.looks.physics?.rigs?.[id]);
  // The script delivers data to its own script element. Late responses cannot
  // overwrite the current selection, and no permanent global cache is needed.
  fs.writeFileSync(path.join(dest,id+'.js'),'document.currentScript.assetData='+JSON.stringify(data)+';\n');
  done.add(id)
 }
 return done.size
}
