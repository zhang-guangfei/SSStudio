import {BufferAttribute,BufferGeometry,Vector3} from 'three';

// One adaptive Phong subdivision of the body or a fitted shell in bind space.
// Keep all source vertices. Only split shared, curved edges: the neck,
// split UV islands and the active clothing cutouts stay exactly as authored.
function refine(source){
 const {position,normal,tangent,skinIndex,skinWeight}=source.attributes;
 const idx=source.index.array,n=position.count,edges=new Map();
 const key=(a,b)=>a<b?a*n+b:b*n+a;
 const origin=new Vector3(),ab=new Vector3(),ac=new Vector3();
 function visit(a,b,thin){
  const k=key(a,b);
  edges.set(k,thin?Infinity:(edges.get(k)??0)+1)
 }
 for(let i=0;i<idx.length;i+=3){
  const a=idx[i],b=idx[i+1],c=idx[i+2];
  // Leave narrow slivers untouched: even a small projected offset can
  // reverse a child triangle when the altitude is far below the edge length.
  origin.fromBufferAttribute(position,a);
  ab.fromBufferAttribute(position,b).sub(origin);
  ac.fromBufferAttribute(position,c).sub(origin);
  const longestSq=Math.max(ab.lengthSq(),ac.lengthSq(),ab.distanceToSquared(ac));
  const thin=ab.cross(ac).lengthSq()<.14**2*longestSq*longestSq;
  visit(a,b,thin);visit(b,c,thin);visit(c,a,thin)
 }
 const max=idx.length>>1;
 const ends=new Uint32Array(max*2),offsets=new Float32Array(max*3);
 const joints=new Uint16Array(max*4),weights=new Float32Array(max*4);
 // Do not discard influences at a joint or bridge a large skinning change.
 // In either case the original animated edge is safer than a new midpoint.
 function blend(a,b,out,length){
  let count=0,overlap=0;
  for(let j=0;j<8;j++){
   const i=(j<4?a:b)*4+(j%4),w=skinWeight.array[i];
   if(!w)continue;
   const bone=skinIndex.array[i];
   let k=0;
   while(k<count&&joints[out+k]!==bone)k++;
   if(k===4)return false;
   if(k===count){count++;joints[out+k]=bone;weights[out+k]=w*.5}
   else{overlap+=Math.min(weights[out+k]*2,w);weights[out+k]+=w*.5}
  }
  for(let k=count;k<4;k++)joints[out+k]=weights[out+k]=0;
  return (1-overlap)*length<=.005
 }
 const delta=new Vector3(),aNormal=new Vector3(),bNormal=new Vector3(),offset=new Vector3();
 let extra=0;
 for(const [k,uses] of edges){
  edges.set(k,0);
  if(uses!==2)continue;
  const a=Math.floor(k/n),b=k%n;
  aNormal.fromBufferAttribute(normal,a);bNormal.fromBufferAttribute(normal,b);
  if(aNormal.dot(bNormal)<.65||tangent.getW(a)!==tangent.getW(b))continue;
  delta.fromBufferAttribute(position,b).sub(offset.fromBufferAttribute(position,a));
  // Half the average tangent-plane projection fits the arc of a cylinder.
  // Ignore sub-pixel changes and cap the correction at 1.2 mm.
  offset.copy(bNormal).multiplyScalar(delta.dot(bNormal)).addScaledVector(aNormal,-delta.dot(aNormal)).multiplyScalar(.125);
  if(offset.lengthSq()<.0001**2||!blend(a,b,extra*4,delta.length()))continue;
  offset.clampLength(0,.0012).toArray(offsets,extra*3);
  ends[extra*2]=a;ends[extra*2+1]=b;
  edges.set(k,n+extra++)
 }
 const result=new BufferGeometry();
 function extend(attr,name){
  const {array,itemSize:size,normalized}=attr;
  const values=new array.constructor((n+extra)*size);
  values.set(array);
  const out=new BufferAttribute(values,size,normalized);
  out.name=attr.name;
  if(name==='skinIndex'||name==='skinWeight'){
   values.set((name==='skinIndex'?joints:weights).subarray(0,extra*4),n*4);
   return out
  }
  for(let k=0;k<extra;k++){
   const a=ends[k*2]*size,b=ends[k*2+1]*size,i=(n+k)*size;
   for(let j=0;j<size;j++){
    const value=(array[a+j]+array[b+j])*.5;
    values[i+j]=normalized?Math.round(value):value
   }
   if(name==='position'){
    for(let j=0;j<3;j++)values[i+j]+=offsets[k*3+j]
   }else if(name==='normal'||name==='tangent'){
    delta.fromArray(values,i).normalize().toArray(values,i)
   }
  }
  return out
 }
 for(const [name,attr] of Object.entries(source.attributes))result.setAttribute(name,extend(attr,name));
 result.morphTargetsRelative=source.morphTargetsRelative;
 for(const [name,list] of Object.entries(source.morphAttributes))result.morphAttributes[name]=list.map(attr=>extend(attr));

 // Each shared edge adds two triangles, one in each incident face. Rotate
 // corners cyclically for the one- and two-edge templates to keep winding.
 const Index=n+extra<65535?Uint16Array:Uint32Array;
 const index=new Index(idx.length+extra*6);
 let cursor=0;
 function tri(a,b,c){index[cursor++]=a;index[cursor++]=b;index[cursor++]=c}
 function one(a,b,c,ab){tri(a,ab,c);tri(ab,b,c)}
 function two(a,b,c,ab,bc){tri(a,ab,c);tri(ab,bc,c);tri(ab,b,bc)}
 for(let i=0;i<idx.length;i+=3){
  const a=idx[i],b=idx[i+1],c=idx[i+2];
  const ab=edges.get(key(a,b)),bc=edges.get(key(b,c)),ca=edges.get(key(c,a));
  if(ab&&bc&&ca){tri(a,ab,ca);tri(ab,b,bc);tri(ca,bc,c);tri(ab,bc,ca)}
  else if(ab&&bc)two(a,b,c,ab,bc);
  else if(bc&&ca)two(b,c,a,bc,ca);
  else if(ca&&ab)two(c,a,b,ca,ab);
  else if(ab)one(a,b,c,ab);
  else if(bc)one(b,c,a,bc);
  else if(ca)one(c,a,b,ca);
  else tri(a,b,c)
 }
 result.setIndex(new BufferAttribute(index,1));
 return result
}

// A change of pose uses the same buffers. Clothing may replace just the
// index while a sculpt can change the attributes in place.
export function surfaceGeometry(source,adjust){
 let original,index,version,tracked,geometry;
 return {
  sync(){
   const g=source.geometry;
   if(geometry&&original===g&&index===g.index&&version===index.version&&
    tracked.every(({list,key,attr,v})=>list[key]===attr&&attr.version===v))return geometry;
   geometry?.dispose();
   original=g;index=g.index;version=index.version;
   tracked=[];
   for(const list of [g.attributes,...Object.values(g.morphAttributes)])
    for(const [key,attr] of Object.entries(list))tracked.push({list,key,attr,v:attr.version});
   geometry=refine(g);
   adjust?.(geometry);
   return geometry
  },
  dispose(){geometry?.dispose();geometry=null}
 }
}

export function bodySurface(source){
 const proxy=source.clone(false),surface=surfaceGeometry(source);
 proxy.matrixAutoUpdate=false;
 return {proxy,sync(){proxy.geometry=surface.sync()},dispose:surface.dispose}
}
