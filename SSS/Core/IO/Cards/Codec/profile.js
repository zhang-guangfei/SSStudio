/* 人物卡姓名变长写出。仅替换两个字符串及其影响的长度、偏移字段。 */
import codec from './codec.js';
const MAX_NAME=12, fields=['firstname','lastname'];
const encode=new TextEncoder(), decode=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
function check(ok,message='姓名块结构与预期不符'){if(!ok)throw Error(message)}
function validate(text){
  check(typeof text==='string'&&text.trim().length>0,'姓和名不能留空或仅含空白');
  check(text.length<=MAX_NAME,'姓和名各限 12 个 UTF-16 码元，部分字符占两个码元');
  check(!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\uFFFD\uFDD0-\uFDEF]/u.test(text),'姓名不能包含控制符、格式符或无效字符');
  for(const c of text)check((c.codePointAt(0)&65535)<65534,'姓名中存在无效字符');
  return text
}
function equal(a,b){
  if(!a||!b||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true
}
function stringBytes(node,text){
  const value=encode.encode(text);
  // 12 个码元至多占 36 个 UTF-8 字节。宽于所需的原始字符串头尽量保留。
  const original=node.raw.length-node.v.length;
  const minimal=n=>n<32?1:n<256?2:n<65536?3:5;
  const header=original>minimal(node.v.length)?original:minimal(value.length);
  const bytes=new Uint8Array(header+value.length);
  bytes[0]=header===1?0xa0+value.length:header===2?0xd9:header===3?0xda:0xdb;
  if(header>1)bytes[header-1]=value.length;
  bytes.set(value,header);
  return bytes
}
export function integerBytes(node,value){
  check(node.tag==='int'&&Number.isSafeInteger(value)&&value>=0&&value<=0xffffffff);
  const signed=node.raw[0]>=0xd0;
  function width(n){
    if(!signed&&n<128)return 0;
    for(const w of [1,2,4,8])if(n<2**(8*w-(signed?1:0)))return w;
    throw Error('目录整数过大')
  }
  const old=node.raw.length-1;
  const size=Math.max(width(value),old>width(node.v)?old:0);
  if(!size)return Uint8Array.of(value);
  const bytes=new Uint8Array(size+1);
  bytes[0]=(signed?0xd0:0xcc)+Math.log2(size);
  for(let i=size;i>0;i--){bytes[i]=value%256;value=Math.floor(value/256)}
  return bytes
}
export function little(bytes,n){
  const result=new Uint8Array(bytes), view=new DataView(result.buffer);
  if(bytes===4)view.setUint32(0,n,true);
  else view.setBigUint64(0,BigInt(n),true);
  return result
}
export function replace(base,edits,max=codec.MAX){
  const size=base.length+edits.reduce((n,e)=>n+e.data.length-e.raw.length,0);
  check(size>=0&&size<=max,'修改后文件超过 8 MiB');
  const dest=new Uint8Array(size);
  let before=0,after=0;
  function copy(end){
    check(end>=before&&end<=base.length,'修改范围重叠或越界');
    dest.set(base.subarray(before,end),after);
    after+=end-before;
    before=end
  }
  edits.sort((a,b)=>a.raw.byteOffset-b.raw.byteOffset);
  for(const edit of edits){
    check(edit.raw.buffer===base.buffer);
    copy(edit.raw.byteOffset-base.byteOffset);
    dest.set(edit.data,after);
    before+=edit.raw.length;
    after+=edit.data.length
  }
  copy(base.length);
  check(after===size);
  return dest
}
// Recompute MessagePack directory entries with the original integer widths
// where possible. The directory itself has a little-endian 32-bit length,
// followed by a little-endian 64-bit payload size. The outer PNG is separate.
export function rebuildCard(card,blocks,portrait){
  const source=card.bytes,index=card.indexNode.raw,records=card.indexNode.v.get('lstInfo').v;
  const edits=[],dir=[];
  let shift=0;
  for(const record of records){
    const name=decode.decode(record.v.get('name').v),pos=record.v.get('pos'),size=record.v.get('size');
    if(shift)dir.push({raw:pos.raw,data:integerBytes(pos,pos.v+shift)});
    if(!blocks.has(name))continue;
    const raw=card.groups.get(name),data=blocks.get(name);
    edits.push({raw,data});
    if(raw.length!==data.length){
      dir.push({raw:size.raw,data:integerBytes(size,data.length)});
      shift+=data.length-raw.length
    }
  }
  check(edits.length===blocks.size,'未知卡片区块');
  if(portrait)edits.push({raw:card.groups.get('外层 PNG'),data:portrait});
  if(dir.length){
    const next=replace(index,dir),at=index.byteOffset-source.byteOffset,end=at+index.length;
    edits.push({raw:index,data:next});
    if(index.length!==next.length)edits.push({raw:source.subarray(at-4,at),data:little(4,next.length)});
    if(shift)edits.push({raw:source.subarray(end,end+8),data:little(8,source.length-end-8+shift)})
  }
  const result=codec.parse(replace(source,edits));
  for(const record of records){
    const name=decode.decode(record.v.get('name').v);
    check(equal(result.groups.get(name),blocks.get(name)??card.groups.get(name)),'写出后区块校验失败 · '+name)
  }
  for(const name of ['卡片前缀','外层 PNG']){
    const expected=name==='外层 PNG'&&portrait?portrait:card.groups.get(name);
    check(equal(result.groups.get(name),expected),'卡片前缀或预览图发生意外变化')
  }
  return result
}
function write(parsed,overrides={}){
  check(overrides!==null&&typeof overrides==='object'&&
    (Object.getPrototypeOf(overrides)===Object.prototype||Object.getPrototypeOf(overrides)===null),'姓名修改须为普通对象');
  const keys=Reflect.ownKeys(overrides);
  for(const k of keys){
    check(fields.includes(k),'未知姓名字段');
    check(Object.hasOwn(Object.getOwnPropertyDescriptor(overrides,k),'value'),'姓名修改须为直接赋值')
  }
  // 只使用固定宽度编解码器的受保护副本。重新取得节点，避免信任外部可变的 Map 或偏移。
  const copy=codec.write(parsed,{});
  if(!keys.length)return copy;
  const card=codec.parse(copy);
  check(card.profile&&card.profileNodes&&card.indexNode,'服装卡没有人物姓名');
  const expected={...card.profile},edits=[];
  for(const key of keys){
    if(overrides[key]===card.profile[key])continue;
    expected[key]=validate(overrides[key]);
    const node=card.profileNodes.get(key);
    edits.push({raw:node.raw,data:stringBytes(node,expected[key])})
  }
  if(!edits.length)return copy;
  const parameter=card.groups.get('Parameter');
  const newBlock=replace(parameter,edits,codec.MAX);
  const delta=newBlock.length-parameter.length;
  const reread=rebuildCard(card,new Map([['Parameter',newBlock]]));
  // 核对文件中所有未修改块及未修改姓名字段，含头像、搭配、预览图和未知字段。
  for(const [name,block] of card.groups){
    if(name==='块目录'&&delta)continue;
    check(equal(reread.groups.get(name),name==='Parameter'?newBlock:block),'姓名写出后有区块校验失败')
  }
  for(const key of fields){
    check(reread.profile[key]===expected[key],'姓名回读不一致');
    if(card.profile[key]===expected[key])check(equal(reread.profileNodes.get(key).raw,card.profileNodes.get(key).raw))
  }
  return reread.bytes
}
const api=Object.freeze({write,validate,MAX_NAME});
export default api;
