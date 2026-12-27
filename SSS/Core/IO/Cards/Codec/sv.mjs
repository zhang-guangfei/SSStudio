// A bounded, serializable view of the active SVChara coordinate. The original
// PNG remains the source for every unedited field and the two other outfits.
import codec,{readBlock} from './codec.js';
import {integerBytes,little,replace,rebuildCard} from './profile.js';

const hairSlots=['back','front','side','otherHair'];
const clothesSlots=['top','bottom','innerTop','innerBottom','gloves','legwear','socks','shoes'];
const face='Custom · 面部',body='Custom · 身体';
const schemas=new Map();
const unit=v=>Number.isFinite(v)&&v>=0&&v<=1;
const shirtType=v=>v===0||v===1;
const id=v=>Number.isInteger(v)&&v>=0&&v<=0x7fffffff;
const offset=v=>Number.isFinite(v)&&Math.abs(v)<=1e4;
const scale=v=>offset(v)&&v>=Math.fround(.0001);
const floatField=kind=>kind===unit||kind===offset||kind===scale;
const bool=v=>typeof v==='boolean';
const color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const coordinate=v=>Number.isInteger(v)&&v>=0&&v<3;
const record=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const ensure=(v,message)=>{if(!v)throw Error(message)};
const hex=rgba=>'#'+rgba.slice(0,3).map(x=>Math.round(x.v*255).toString(16).padStart(2,'0')).join('');
const capital=s=>s[0].toUpperCase()+s.slice(1);

// ChaAccessoryDefine.AccessoryParentKey. Names are the original identifiers,
// including the spelling of headflont and elbo. Index 0 defers to the item.
export const accessoryParents=Object.freeze([
 'none','RootBone','a_n_hair_pony','a_n_hair_twin_L','a_n_hair_twin_R','a_n_hair_pin','a_n_hair_pin_R',
 'a_n_headtop','a_n_head','a_n_headflont','a_n_headside','a_n_earrings_L','a_n_earrings_R','a_n_megane',
 'a_n_nose','a_n_mouth','a_n_neck','a_n_bust_f','a_n_bust','a_n_nip_L','a_n_nip_R','a_n_back',
 'a_n_back_L','a_n_back_R','a_n_waist','a_n_waist_f','a_n_waist_b','a_n_waist_L','a_n_waist_R',
 'a_n_leg_L','a_n_knee_L','a_n_ankle_L','a_n_heel_L','a_n_leg_R','a_n_knee_R','a_n_ankle_R','a_n_heel_R',
 'a_n_shoulder_L','a_n_arm_L','a_n_elbo_L','a_n_wrist_L','a_n_shoulder_R','a_n_arm_R','a_n_elbo_R','a_n_wrist_R',
 'a_n_hand_L','a_n_ind_L','a_n_mid_L','a_n_ring_L','a_n_hand_R','a_n_ind_R','a_n_mid_R','a_n_ring_R',
 'a_n_dan','a_n_kokan','a_n_ana'
]);
export function accessoryParentId(name){
 const i=typeof name==='string'?accessoryParents.indexOf(name.trim()):-1;
 return i<0?null:i
}
const axes=['X','Y','Z'],vectors=['position','rotation','scale'];
const component=(key,layer,axis)=>key+(layer?'2':'')+axis;
export function accessoryPose(slot,layer=0){
 ensure(record(slot)&&(layer===0||layer===1),'饰物变换层无效');
 const result={anchor:accessoryParents[slot.parentKeyType??0]??null};
 for(const vector of vectors){
  const value=axes.map(axis=>slot[component(vector,layer,axis)]??(vector==='scale'?1:0));
  ensure(value.every(vector==='scale'?scale:offset),'饰物变换值无效 · '+vector);
  result[vector]=value
 }
 return result
}

// A single schema controls decoding, project validation and targeted writing.
function group(name,section,path=[],prefix=''){
 if(!schemas.has(name))schemas.set(name,new Map());
 const fields=schemas.get(name);
 function field(key,kind,...parts){
  const external=prefix?prefix+capital(key):key;
  const route=path.concat(parts.length?parts:[key]);
  fields.set(external,{section,path:route,kind});
  if(kind===color)fields.set(external+'Alpha',{section,path:route.concat(3),kind:unit})
 }
 function add(kind,keys){for(const key of keys.split(' '))field(key,kind)}
 return {field,add}
}
{
 const f=group('face',face);
 f.add(id,'headId skinId detailId eyebrowId noseId eyelidId whiteId eyelineUpId eyelineDownId lipLineId foregroundEyes foregroundEyebrow pupilEditType');
 f.add(unit,'detailPower eyelidRotation eyelidSize eyeX eyeY eyeWidth eyeHeight pupilWidth pupilHeight eyelineUpWeight');
 f.add(color,'detailColor eyebrowColor eyebrowColor2 eyelidColor whiteBaseColor whiteSubColor eyelineColor eyelineColor2 eyelineColor3');
 f.add(bool,'doubleTooth');
 f.field('eyelidX',unit,'eyelidPos',0);
 f.field('eyelidY',unit,'eyelidPos',1);
 f.field('moleId',id,'moleInfo','ID');
 f.field('moleColor',color,'moleInfo','color');
 for(const [i,side] of ['left','right'].entries()){
  const eye=group('face',face,['pupil',i],side);
  eye.add(id,'id overId gradMaskId');
  eye.add(unit,'gradBlend gradOffsetY gradScale eyeGradPosition eyeGradSize');
  eye.add(color,'baseColor subColor eyeGradColor eye01Color eye02Color eye03Color pupil01Color pupil02Color pupil03Color');
  for(let j=0;j<3;j++){
   const h=group('face',face,['pupil',i,'highlightInfos',j],side+'Highlight'+(j+1));
   h.add(id,'id');h.add(unit,'x y width height rotation');h.add(color,'color')
  }
 }
 const m=group('face','面妆');
 m.add(id,'eyeshadowId cheekId lipId');
 m.add(color,'eyeshadowColor cheekColor cheekHighlightColor lipColor lipHighlightColor');
 m.add(unit,'cheekRotation cheekSize');
 m.field('cheekX',unit,'cheekPos',0);
 m.field('cheekY',unit,'cheekPos',1);
 const b=group('body',body);
 b.add(id,'skinId detailId nipId underhairId');
 b.add(unit,'detailPower nipGlossPower');
 b.add(color,'skinMainColor skinHighlightColor skinShadowColor nipColor nipColor2 underhairColor');
 b.add(bool,'drawAddLine drawBustShadow');
 for(let i=0;i<3;i++)b.field('skinDetailColor'+(i+1),color,'skinDetailColors',i);
 const makeup=group('body','指甲与身体彩绘');
 for(const [name,key] of [['hand','nailInfo'],['foot','nailLegInfo']]){
  makeup.field(name+'NailId',id,key,'ID');
  makeup.field(name+'NailGloss',unit,key,'glossPower');
  for(let i=0;i<3;i++)makeup.field(name+'NailColor'+(i+1),color,key,'colors',i)
 }
 for(let i=0;i<3;i++){
  const prefix='paint'+(i+1);
  makeup.field(prefix+'Id',id,'paintInfos',i,'ID');
  makeup.field(prefix+'LayoutId',id,'paintInfos',i,'layoutID');
  makeup.field(prefix+'Color',color,'paintInfos',i,'color');
  for(const [j,key] of ['X','Y','Rotation','Size'].entries())makeup.field(prefix+key,unit,'paintInfos',i,'layout',j)
 }
 const hair=group('hair','发型');
 hair.add(id,'kind glossId');hair.add(unit,'glossSize');
 for(const [i,slot] of hairSlots.entries()){
  const h=group(slot,'发型',['parts',i]);
  h.add(id,'id');h.field('color',color,'baseColor');
  h.add(color,'startColor endColor outlineColor glossColor meshColor innerColor shadowColor');
  h.add(bool,'useMesh useInner')
  for(let j=0;j<4;j++)h.field('accessoryColor'+(j+1),color,'acsColor',j)
 }
 for(const [i,slot] of clothesSlots.entries()){
  const c=group(slot,'衣物',['parts',i]);
  c.add(id,'id emblemeId emblemeId2 sleevesType');
  for(let j=0;j<2;j++)c.field('hideOpt'+(j+1),bool,'hideOpt',j);
  for(let j=0;j<4;j++)c.field('color'+(j?j+1:''),color,'colorInfo',j,'baseColor');
  group(slot,'Status').field('visible',bool,'clothesState',i)
 }
 group('top','衣物').field('shirtType',shirtType,'shirtType');
 for(let i=0;i<20;i++){
  const slot='item'+i,a=group(slot,'饰物',['parts',i]);
  a.add(id,'type id parentKeyType hideCategory');a.add(bool,'noShake');
  for(const layer of [0,1])for(const [v,vector] of vectors.entries())for(const [j,axis] of axes.entries()){
   a.field(component(vector,layer,axis),vector==='scale'?scale:offset,'addMove',2,layer*3+v,j)
  }
  for(let j=0;j<4;j++)a.field('color'+(j?j+1:''),color,'color',j);
  group(slot,'Status').field('visible',bool,'showAccessory',i)
 }
}
const areas=['face','body','hair'];
const local=name=>areas.includes(name);
const getGroup=(sv,name)=>local(name)?sv[name]:sv.slots?.[name];
// Signed shape IDs include the four independent body fields. Other keys
// and unclamped extension values survive in the original MessagePack.
const coverKey=key=>/^body(?:-[1-4]|[0-9]|[1-3][0-9])$/.test(key);
function readCovers(card,index){
 const covers={};
 for(const [path,node] of card.covers){
  const [coordinate,i,id]=path.split('/'),slot=clothesSlots[i],key='body'+id;
  if(+coordinate!==index||!card.flags.get(coordinate+'/'+i)?.v||!coverKey(key)||!unit(node.v))continue;
  const garment=card.outfits[index].clothes[i];
  if(garment>0)(covers[slot]??={id:garment,values:{}}).values[key]=node.v
 }
 return covers
}
export function checkSV(sv){
 ensure(record(sv)&&Object.keys(sv).every(k=>local(k)||k==='slots'||k==='coordinate'||k==='bodyCovers'),'SVS 外观数据无效');
 if(Object.hasOwn(sv,'coordinate'))ensure(coordinate(sv.coordinate),'SVS 搭配序号必须为 0、1 或 2');
 if(Object.hasOwn(sv,'bodyCovers')){
  ensure(coordinate(sv.coordinate)&&record(sv.bodyCovers),'衣物体型修正表无效');
  for(const [slot,entry] of Object.entries(sv.bodyCovers)){
   ensure(clothesSlots.includes(slot)&&record(entry)&&Object.keys(entry).every(k=>['id','asset','values'].includes(k))&&
    id(entry.id)&&entry.id>0&&(!Object.hasOwn(entry,'asset')||typeof entry.asset==='string'&&/^[0-9a-f]{64}\.glb$/.test(entry.asset))&&
    record(entry.values)&&Object.entries(entry.values).every(([key,value])=>coverKey(key)&&unit(value)),'衣物体型修正无效 · '+slot)
  }
 }
 if(Object.hasOwn(sv,'slots'))ensure(record(sv.slots)&&Object.keys(sv.slots).every(k=>!local(k)&&schemas.has(k)),'未知 SVS 槽位');
 for(const name of [...areas,...Object.keys(sv.slots??{})]){
  const group=getGroup(sv,name);
  if(group===undefined&&local(name)&&!Object.hasOwn(sv,name))continue;
  ensure(record(group),'SVS 外观分组无效 · '+name);
  const fields=schemas.get(name);
  for(const [key,value] of Object.entries(group))
   ensure(fields.get(key)?.kind(value),'SVS 外观字段无效 · '+name+'.'+key)
 }
 return sv
}
const sectionName=(section,index)=>[face,body,'Status'].includes(section)?section:'搭配 '+(index+1)+' · '+section;
function checkAccessoryVectors(section){
 // addMove is a serialized 2 x 3 matrix of vectors. Missing optional data
 // on older cards is left absent. Wrong dimensions must never shift edits
 // onto another layer, transform, component or item.
 for(const part of section.v.get('parts').v){
  const move=part.v.get('addMove');
  if(!move)continue;
  const a=move.v;
  ensure(move.tag==='array'&&a.length===3&&a[0].tag==='int'&&a[0].v===2&&a[1].tag==='int'&&a[1].v===3
   &&a[2].tag==='array'&&a[2].v.length===6&&a[2].v.every(row=>row.tag==='array'&&row.v.length===3&&
    row.v.every(n=>n.tag==='f32')),'原卡的饰物变换矩阵格式有误')
 }
}
function descriptors(card,index){
 ensure(card.faceCount&&coordinate(index),'需要有效的 SVS 女性人物卡与搭配');
 const sections=new Map();
 return (spec)=>{
  const key=sectionName(spec.section,index);
  if(!sections.has(key)){
   const section=readBlock(card,key);
   if(spec.section==='饰物')checkAccessoryVectors(section);
   sections.set(key,section)
  }
  let node=sections.get(key);
  if(spec.section==='Status'&&spec.path[0]==='clothesState'){
   // ChaFileDefine.ClothesState uses one byte per slot. 0 = dressed,
   // 1 = partial, 2 = hidden. Preserve partial and unrecognised states
   // exactly when the binary visibility control is left unchanged.
   const i=spec.path[1],raw=node.v.get('clothesState').v.subarray(i,i+1);
   return {node:{tag:'clothesState',raw},value:raw[0]!==2}
  }
  for(const part of spec.path)node=node?.tag==='map'?node.v.get(part):node?.tag==='array'?node.v[part]:null;
  const kind=spec.kind;
  if(kind===color){
   if(node?.tag==='array'&&node.v.length===4&&node.v.every(n=>n.tag==='f32'&&unit(n.v)))
    return {node,value:hex(node.v)}
  }else if(node?.tag===(floatField(kind)?'f32':kind===bool?'bool':'int')&&kind(node.v))return {node,value:node.v};
  // Optional or extended fields remain in the source verbatim.
  return null
 }
}
export function readSV(card,index=card.status.coordinateType){
 const find=descriptors(card,index),sv={coordinate:index,slots:{}};
 for(const [name,fields] of schemas){
  const values={};
  for(const [key,spec] of fields){
   const match=find(spec);
   if(match)values[key]=match.value
  }
  (local(name)?sv:sv.slots)[name]=values
 }
 const covers=readCovers(card,index);
 if(Object.keys(covers).length)sv.bodyCovers=covers;
 return sv
}
function scalar(node,value){
 if(node.tag==='clothesState')return Uint8Array.of(value?0:2);
 if(node.tag==='int')return integerBytes(node,value);
 if(node.tag==='bool')return Uint8Array.of(value?0xc3:0xc2);
 const data=node.raw.slice();
 new DataView(data.buffer).setFloat32(1,value,false);
 return data
}
function binary(node,payload){
 ensure(node.tag==='bin'&&payload.length<=codec.MAX,'人物卡二进制块无效或过大');
 const minimum=n=>n<256?1:n<65536?2:4;
 const width=node.raw.length-node.v.length-1;
 const size=Math.max(minimum(payload.length),width>minimum(node.v.length)?width:1);
 const bytes=new Uint8Array(size+1+payload.length);
 bytes[0]=0xc4+Math.log2(size);
 new DataView(bytes.buffer)['setUint'+8*size](1,payload.length,false);
 bytes.set(payload,1+size);
 return bytes
}
// Both Custom and each coordinate contain little-endian length-prefixed
// MessagePack sections. Integers can cross fixint/uint8/uint16 boundaries.
function sections(base,card,updates){
 const edits=[];
 for(const [name,changes] of updates){
  const raw=card.groups.get(name),data=replace(raw,changes);
  edits.push({raw,data});
  if(raw.length!==data.length){
   const at=raw.byteOffset-base.byteOffset;
   edits.push({raw:base.subarray(at-4,at),data:little(4,data.length)})
  }
 }
 return replace(base,edits)
}
export function writeSV(parsed,sv={},portraits){
 checkSV(sv);
 // Resolve all byte offsets from a separate parsed copy after the shape and
 // name updates. Never use offsets, tags or byte ranges supplied by a project.
 const card=codec.parse(codec.write(parsed)),index=sv.coordinate??card.status.coordinateType;
 const find=descriptors(card,index),custom=new Map(),outfit=new Map(),status=[],blocks=new Map();
 const expected=[];
 for(const [name,fields] of schemas){
  for(const [key,value] of Object.entries(getGroup(sv,name)??{})){
   const spec=fields.get(key),hit=find(spec);
   ensure(hit,'底卡中缺少可写字段 · '+name+'.'+key);
   const normalized=floatField(spec.kind)?Math.fround(value):spec.kind===color?value.toLowerCase():value;
   if(hit.value===normalized)continue;
   if(key==='parentKeyType')ensure(normalized<accessoryParents.length,'饰物挂点编号超出范围');
   expected.push([name,key,normalized]);
   let changes=status;
   if(spec.section!=='Status'){
    const group=[face,body].includes(spec.section)?custom:outfit;
    const section=sectionName(spec.section,index);
    if(!group.has(section))group.set(section,[]);
    changes=group.get(section)
   }
   if(spec.kind===color){
    // Unchanged 8-bit channels keep their original f32 precision. Alpha has
    // its own field and is never reset by an RGB edit.
    for(let i=0;i<3;i++){
     const start=1+2*i,channel=normalized.slice(start,start+2);
     if(hit.value.slice(start,start+2)===channel)continue;
     const node=hit.node.v[i];
     changes.push({raw:node.raw,data:scalar(node,parseInt(channel,16)/255)})
    }
   }else changes.push({raw:hit.node.raw,data:scalar(hit.node,normalized)})
  }
 }
 // An enabled correction belongs to the garment that supplied it. If that
 // garment was replaced, keep the table bytes but deactivate its use flag.
 // Read the original coordinates again instead of trusting project metadata.
 const disabled=[];
 for(const [slot,cover] of Object.entries(readCovers(card,index))){
  const selected=sv.slots?.[slot]?.id;
  if(selected===undefined||selected===cover.id)continue;
  const flag=index+'/'+clothesSlots.indexOf(slot),node=card.flags.get(flag);
  const key=sectionName('衣物',index);
  outfit.get(key).push({raw:node.raw,data:scalar(node,false)});
  disabled.push(flag)
 }
 if(card.status.coordinateType!==index){
  const node=readBlock(card,'Status').v.get('coordinateType');
  status.push({raw:node.raw,data:scalar(node,index)})
 }
 if(status.length)blocks.set('Status',replace(card.groups.get('Status'),status));
 if(custom.size)blocks.set('Custom',sections(card.groups.get('Custom'),card,custom));
 if(outfit.size){
  const node=readBlock(card,'Coordinate').v[index],payload=sections(node.v,card,outfit);
  blocks.set('Coordinate',replace(card.groups.get('Coordinate'),[{raw:node.raw,data:binary(node,payload)}]))
 }
 if(portraits){
  const node=readBlock(card,'GameParameter_SV').v.get('imageData');
  blocks.set('GameParameter_SV',replace(card.groups.get('GameParameter_SV'),[{raw:node.raw,data:binary(node,portraits.inner)}]))
 }
 const result=rebuildCard(card,blocks,portraits?.outer);
 const actual=readSV(result);
 ensure(actual.coordinate===index,'搭配序号写出校验失败');
 for(const key of disabled)ensure(result.flags.get(key)?.v===false,'衣物体型修正开关写出校验失败');
 for(const [name,key,value] of expected)
  ensure(getGroup(actual,name)[key]===value,'外观写出校验失败 · '+name+'.'+key);
 return result.bytes
}

const outfitSections={hair:'发型',clothes:'衣物',accessories:'饰物',makeup:'面妆',bodyMakeup:'指甲与身体彩绘'};
const listOf=value=>Array.isArray(value)?value:[value];
// Copy the original serialized group, including its unexposed fields (e.g.
// hair bundle offsets, clothing covers and accessory FK), never UI defaults.
export function copyCoordinateGroups(parsed,groups='hair',targets){
 const card=codec.parse(codec.write(parsed));
 ensure(card.faceCount&&coordinate(card.status?.coordinateType),'搭配复制需要有效的人物卡');
 const source=card.status.coordinateType;
 const selected=listOf(groups);
 ensure(selected.length>0&&selected.every(key=>typeof key==='string'&&
  (key==='all'||Object.hasOwn(outfitSections,key))),'未知的搭配复制分组');
 const ids=targets===undefined?[0,1,2]:listOf(targets);
 ensure(ids.every(coordinate),'搭配序号必须为 0、1 或 2');
 const dest=[...new Set(ids)].filter(i=>i!==source);
 ensure(dest.length,'请至少选择一个不同的目标搭配');
 const sections=new Set(selected.includes('all')?Object.values(outfitSections):selected.map(key=>outfitSections[key]));
 const nodes=readBlock(card,'Coordinate').v,edits=[];
 const expected=new Map();
 for(const i of dest){
  const target=nodes[i],updates=[];
  for(const label of sections){
   const from=card.groups.get(sectionName(label,source)),key=sectionName(label,i);
   const raw=card.groups.get(key),at=raw.byteOffset-target.v.byteOffset;
   updates.push({raw,data:from});
   if(raw.length!==from.length)updates.push({raw:target.v.subarray(at-4,at),data:little(4,from.length)});
   expected.set(key,from)
  }
  edits.push({raw:target.raw,data:binary(target,replace(target.v,updates))})
 }
 const updated=replace(card.groups.get('Coordinate'),edits);
 const result=rebuildCard(card,new Map([['Coordinate',updated]]));
 for(const [key,raw] of card.groups){
  if(!key.startsWith('搭配 '))continue;
  const desired=expected.get(key)??raw,stored=result.groups.get(key);
  ensure(stored.length===desired.length&&stored.every((v,i)=>v===desired[i]),'搭配复制回读校验失败 · '+key)
 }
 return result
}
