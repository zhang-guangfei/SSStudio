/* 本地卡片编解码器。根据已核验的布局定位定宽字段。
 * 输出副本只替换单精度数值的 4 字节或布尔标记，不重编码其余字段。
 * PNG 仅做容器级验证，不解码图像。 */
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),MAX=8*1024*1024;
const originals=new WeakMap();
const stateFields=new WeakMap();
const paletteNodes=new WeakMap();
function ok(v,why='长度越界或数据截断'){if(!v)throw new Error(why)}
class Reader{
 constructor(bytes,cap={n:180000}){
  this.bytes=bytes;this.view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  this.p=0;this.cap=cap;
 }
 take(n){ok(Number.isSafeInteger(n)&&n>=0&&n<=this.bytes.length-this.p);const b=this.p;this.p+=n;return b}
 raw(n){const b=this.take(n);return this.bytes.subarray(b,this.p)}
 part(n){return new Reader(this.raw(n),this.cap)}
 part32(){return this.part(this.num(4,true))}
 num(n=1,le=false,signed=false){
  const p=this.take(n);
  if(n===8){const v=Number(this.view[signed?'getBigInt64':'getBigUint64'](p,le));ok(Number.isSafeInteger(v),'整数超出精确范围');return v}
  return this.view[(signed?'getInt':'getUint')+(n*8)](p,le)
 }
 end(){ok(this.p===this.bytes.length,'有未识别的额外内容')}
 label(skip=false){
  let n=0;
  for(let i=0;i<5;i++){
   const b=this.num();
   n+=(b&127)*2**(7*i);
   if(b<128){
    ok(i===0||b!==0,'字符串长度编码异常');
    ok(skip||n<=128,'标签过长');
    const value=utf8.decode(this.raw(n));
    if(!skip)return value;
    return
   }
  }
  throw Error('字符串长度异常')
 }
 read(depth=0){
  ok(depth<30&&--this.cap.n>=0,'嵌套或字段数量超限');
  const at=this.p,t=this.num();let tag='int',v;
  if(t<128)v=t;
  else if(t>=224)v=t-256;
  else if(t>=128&&t<=143||t===222||t===223){
   tag='map';v=new Map();
   const n=t<144?t-128:this.num(t===222?2:4);ok(n<=4096,'映射过大');
   for(let i=0;i<n;i++){
    const a=this.read(depth+1);
    ok(a.tag==='str'||a.tag==='int','不支持的键类型');
    const k=a.tag==='str'?text(a):a.v;
    ok(!v.has(k),'映射含重复字段');
    v.set(k,this.read(depth+1))
   }
  }else if(t>=144&&t<=159||t===220||t===221){
   tag='array';v=[];
   const n=t<160?t-144:this.num(t===220?2:4);ok(n<=8192,'数组过大');
   for(let i=0;i<n;i++)v.push(this.read(depth+1))
  }else if(t>=160&&t<=191||t>=217&&t<=219){
   tag='str';v=this.raw(t<192?t-160:this.num(1<<(t-217)));
   // UTF-8 坏字节使结构不可信。即使不是可编辑字段也进行验证。
   utf8.decode(v)
  }else if(t>=196&&t<=198){tag='bin';v=this.raw(this.num(1<<(t-196)))}
  else if(t===192){tag='null';v=null}
  else if(t===194||t===195){tag='bool';v=t===195}
  else if(t===202||t===203){tag=t===202?'f32':'f64';v=t===202?this.view.getFloat32(this.take(4)):this.view.getFloat64(this.take(8));ok(Number.isFinite(v),'存在非有限数值')}
  else if(t>=204&&t<=211)v=this.num(1<<((t-204)%4),false,t>=208);
  else throw Error('超出已核验的 MessagePack 范围');
  return {tag,v,raw:this.bytes.subarray(at,this.p)}
 }
 one(){const item=this.read();this.end();return item}
}
function text(item){ok(item?.tag==='str'&&item.v.length<=160,'字段名或版本不匹配');return utf8.decode(item.v)}
function need(obj,k,tag){
 ok(obj?.tag==='map','缺少预期映射');
 const item=obj.v.get(k);
 ok(item?.tag===tag,'字段类型与当前样本不符');return item
}
function compatible(q,v='0.0.0'){ok(text(need(q,'version','str'))===v,'版本超出已核验范围')}
const crc=Uint32Array.from({length:256},(_,x)=>{for(let i=0;i<8;i++)x=(x>>>1)^((x&1)?0xedb88320:0);return x>>>0});
function checksum(bytes,start=0,end=bytes.length){
 let q=0xffffffff;
 for(let j=start;j<end;j++)q=crc[(q^bytes[j])&255]^(q>>>8);
 return (~q)>>>0
}
function inspectPNG(bytes,visit){
 return png(new Reader(bytes),visit).length
}
function png(r,visit){
 ok(r.num(4)===0x89504e47&&r.num(4)===0x0d0a1a0a,'PNG 文件头无效');
 let started=false,closed=false,data=0,palette=false,color,depth;
 for(let i=0;i<2048;i++){
  const n=r.num(4),start=r.p,t=r.num(4);
  r.take(n);
  ok(checksum(r.bytes,start,r.p)===r.num(4),'PNG 校验失败');
  for(let j=start;j<start+4;j++){
   const c=r.bytes[j]|32;
   ok(c>=97&&c<=122,'PNG 块名无效')
  }
  visit?.(t,r.bytes.subarray(start+4,start+4+n));
  if(i===0){
   ok(t===0x49484452&&n===13,'没有有效的 IHDR');
   const p=start+4;
   ok(r.view.getInt32(p)>0&&r.view.getInt32(p+4)>0,'PNG 尺寸无效');
   depth=r.bytes[p+8];color=r.bytes[p+9];
   const valid={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
   ok(valid[color]?.includes(depth)&&!r.bytes[p+10]&&!r.bytes[p+11]&&r.bytes[p+12]<=1,'PNG 色深或编码方式无效');
   continue
  }
  if(t===0x49444154){
   ok(!closed&&(color!==3||palette),'PNG 图像块顺序无效');
   started=true;data+=n;continue
  }
  if(t===0x49454e44){ok(n===0&&data>0,'PNG 结构不完整');return r.bytes.subarray(0,r.p)}
  if(t===0x504c5445){
   ok(!started&&!palette&&color!==0&&color!==4&&n>0&&n<=768&&n%3===0&&(color!==3||n<=3*2**depth),'PNG 调色板无效');
   palette=true;continue
  }
  ok(r.bytes[start]&32,'PNG 重复或未识别的关键块');
  if(started)closed=true
 }
 throw Error('PNG 块过多')
}
const names=['Custom','Coordinate','Parameter','Status','Graphic','About','GameParameter_SV','GameInfo_SV'];
const extra=[['eyebrowWidth','eyebrowHeight'],['bustSoftness','bustSoftness2','bustWeight','areolaSize']];
// Optional palette metadata. A missing or unrecognised colour never makes an
// otherwise valid character unreadable. Retain the four floats for inspection.
function rememberRGBA(palette,key,section,...path){
 let node=section;
 for(const k of path){
  node=node?.tag==='map'?node.v.get(k):node?.tag==='array'?node.v[k]:null
 }
 if(node?.tag!=='array'||node.v.length!==4||
    !node.v.every(x=>x.tag==='f32'&&x.v>=0&&x.v<=1))return;
 palette[key]=node.v.map(x=>x.v);
 // Keep writable float nodes separate from the UI-facing RGBA array.
 // Alpha is always read-only, as are all unselected colour layers.
 if(!paletteNodes.has(palette))paletteNodes.set(palette,new Map());
 const channels=paletteNodes.get(palette);
 for(let i=0;i<3;i++)channels.set(key+i,node.v[i])
}
function decode(bytes){
 const r=new Reader(bytes),outer=png(r),head=r.p,code=r.num(4,true),kind=r.label(),version=r.label();
 ok([100,200].includes(code)&&version==='0.0.0','外层标志或版本不在样本内');
 const result={bytes,code,kind,groups:new Map(),shapes:new Map(),covers:new Map(),flags:new Map(),outfits:[],palette:{},rgb:new Map()};
 const add=(key,content)=>result.groups.set(key,content);
 add('外层 PNG',outer);
 function outfit(s,k){
  const ids=['衣物','饰物','面妆','发型','指甲与身体彩绘'];
  const sizes=[8,20,null,4,null];
  const record={palette:{}};
  for(let j=0;j<5;j++){
   const e=s.part32().one();compatible(e,['0.0.0','0.0.1','0.0.0','0.0.1','0.0.1'][j]);
   if(j===2)rememberRGBA(record.palette,'lip',e,'lipColor');
   if(j===3)rememberRGBA(record.palette,'hair',e,'parts',0,'baseColor');
   if(sizes[j]){
    const items=need(e,'parts','array').v;
    ok(items.length===sizes[j],'槽位数量超出样本');
    const field=j===0?'clothes':j===1?'accessories':'hair';
    record[field]=items.map(part=>{
     const id=need(part,'id','int').v;
     return j===1?{type:need(part,'type','int').v,id}:id
    })
   }
   add('搭配 '+(k+1)+' · '+ids[j],e.raw);
   if(j!==0)continue;
   const all=need(e,'coverInfos','array').v;ok(all.length===8,'覆盖表数量不匹配');
   all.forEach((rec,index)=>{
    const entries=need(rec,'infoTable','map').v;
    result.flags.set(k+'/'+index,need(rec,'use','bool'));
    for(const [id,num]of entries){
     ok(Number.isSafeInteger(id)&&num.tag==='f32','覆盖键或值类型不同');
     result.covers.set(k+'/'+index+'/'+id,num);
    }
   });
  }
  s.end();
  result.outfits.push(record)
 }
 if(kind==='【SVClothes】'){
  result.family='服装卡';
  ok(r.num()===1,'仅支持已核验的女性服装卡');
  r.label(true);add('卡片前缀',bytes.subarray(head,r.p));
  const payload=r.part32();add('Coordinate',payload.bytes);outfit(payload,0);r.end();return result
 }
 ok(kind==='【SVChara】','无法识别卡片标记');result.family='人物卡';
 r.take(4);add('卡片前缀',bytes.subarray(head,r.p));
 const index=r.part32().one(),list=need(index,'lstInfo','array').v;
 ok(list.length===8,'人物卡应含 8 个块');add('块目录',index.raw);result.indexNode=index;
 const size=r.num(8,true),start=r.p;
 ok(size===bytes.length-start,'总长度错误');
 for(let j=0;j<8;j++){
  const entry=list[j],name=text(need(entry,'name','str'));compatible(entry);
  ok(name===names[j]&&need(entry,'pos','int').v===r.p-start,'块名、顺序或偏移不同');
  const b=r.part(need(entry,'size','int').v);
  add(name,b.bytes);
  if(name==='Custom'){
   for(let d=0;d<2;d++){
    const section=b.part32().one();compatible(section,d?'0.0.5':'0.0.2');
    if(d)rememberRGBA(result.palette,'skin',section,'skinMainColor');
    else rememberRGBA(result.palette,'eye',section,'pupil',0,'eye01Color');
    const area=d?'body':'face',array=need(section,d?'shapeValueBody':'shapeValueFace','array').v;
    ok(d?array.length===40:[51,52].includes(array.length),'形状数组长度超出样本');
    if(!d){result.faceCount=array.length;result.trailing=array[51]}
    add(d?'Custom · 身体':'Custom · 面部',section.raw);
    array.forEach((item,i)=>{ok(item.tag==='f32','形状值应为单精度');if(i<(d?40:51))result.shapes.set(area+i,item)});
    extra[d].forEach((k,i)=>result.shapes.set(area+(-1-i),need(section,k,'f32')))
   }
   b.end();ok(result.shapes.size===97,'参数数量不符')
  }else if(name==='Coordinate'){
   const q=b.one();ok(q.tag==='array'&&q.v.length===3,'套数与样本不同');
   q.v.forEach((o,i)=>{ok(o.tag==='bin','搭配载荷异常');outfit(new Reader(o.v,r.cap),i)})
  }else{
   const q=b.one();ok(q.tag==='map','人物块类型不同');compatible(q);
   if(name==='Parameter'){
    ok(need(q,'sex','int').v===1,'仅支持已核验的女性人物卡');
    result.profile={};result.profileNodes=new Map();
    for(const key of ['firstname','lastname']){
     const node=need(q,key,'str');
     result.profileNodes.set(key,node);result.profile[key]=utf8.decode(node.v)
    }
   }
   if(name==='Status'){
    stateFields.set(result,new Map([...q.v].map(([key,item])=>[key,{raw:item.raw}])));
    const clothesState=need(q,'clothesState','bin').v;
    ok(clothesState.length===8,'服装状态数量不匹配');
    const show=need(q,'showAccessory','array').v;
    ok(show.length===20&&show.every(item=>item.tag==='bool'),'饰物显示状态不匹配');
    result.status={coordinateType:need(q,'coordinateType','int').v,
                   showAccessory:show.map(x=>x.v),clothesState:Array.from(clothesState)}
   }
   if(name==='GameParameter_SV'){
    const inner=new Reader(need(q,'imageData','bin').v,r.cap);
    add('内层 PNG',png(inner));inner.end()
   }
  }
 }
 // Status occurs after Coordinate, so only now is the active outfit known.
 const current=result.outfits[result.status.coordinateType];
 for(const palette of [result.palette,current?.palette]){
  for(const [channel,node] of paletteNodes.get(palette)??[])result.rgb.set(channel,node)
 }
 r.end();return result;
}

function same(a,b){
 if(a===b)return true;
 if(a===undefined||b===undefined||a.byteLength!==b.byteLength)return false;
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
 return true
}
function changes(a,b){
 const items=[];
 for(const k of new Set([...a.keys(),...b.keys()])){
  const first=a.get(k),last=b.get(k);
  if(!same(first?.raw,last?.raw))items.push({key:k,kind:!first?'新增':!last?'移除':'变化'});
 }
 return items
}
function compare(a,b){
 ok(a.kind===b.kind,'请选择同一类型的卡片');
 const changed=[...a.groups.keys()].filter(k=>!same(a.groups.get(k),b.groups.get(k)));
 const statusChanges=changed.includes('Status')&&stateFields.has(a)&&stateFields.has(b)
   ?changes(stateFields.get(a),stateFields.get(b)).map(item=>item.key):[];
 return {family:a.family,identical:same(a.bytes,b.bytes),changed,checkedAreas:a.groups.size,
         codes:[a.code,b.code],statusChanges,
         shapes:changes(a.shapes,b.shapes),covers:changes(a.covers,b.covers),switches:changes(a.flags,b.flags),
         faceLengths:a.faceCount?[a.faceCount,b.faceCount]:[],unknownFaceSlot:!same(a.trailing?.raw,b.trailing?.raw)}
}
const fields=['shapes','covers','flags','rgb'];

function parse(input){
 ok(input instanceof Uint8Array||input instanceof ArrayBuffer,'请输入卡片字节');
 ok(input.byteLength<=MAX,'单个文件最多 8 MiB');
 // Node Buffer.slice() 可能与输入共用内存。这里强制生成独立、零偏移的普通视图。
 const bytes=new Uint8Array(input.byteLength);
 bytes.set(input instanceof Uint8Array?input:new Uint8Array(input));
 const card=decode(bytes);
 const snapshot={bytes:bytes.slice()};
 // 写出只信任这份未暴露的原始位置表，编辑器不直接持有其中的引用。
 for(const field of fields){
  const positions=snapshot[field]=new Map();
  for(const [key,node] of card[field]){
   const boolean=field==='flags';
   ok(node.raw.buffer===bytes.buffer&&node.raw.byteLength===(boolean?1:5),'字段定位失败');
   positions.set(key,{start:node.raw.byteOffset+(boolean?0:1),value:node.v})
  }
 }
 originals.set(card,snapshot);
 return card
}

function write(card,patch={}){
 const source=originals.get(card);
 ok(source,'请先用本工具读取原卡');
 ok(patch!==null&&typeof patch==='object'&&!Array.isArray(patch)&&
    (Object.getPrototypeOf(patch)===Object.prototype||Object.getPrototypeOf(patch)===null),'修改参数须为对象');
 for(const k of Reflect.ownKeys(patch))ok(fields.includes(k),'未知修改分组');
 const intervals=[];
 for(const field of fields){
  if(!Object.hasOwn(patch,field))continue;
  const changes=patch[field],slots=source[field],boolean=field==='flags';
  ok(changes instanceof Map&&changes.size<=slots.size,'修改表类型或数量错误');
  for(const [key,requested] of Map.prototype.entries.call(changes)){
   const slot=slots.get(key);
   ok(slot,'原卡没有这个字段，不能新增或替换槽位');
   if(Object.is(requested,slot.value))continue;
   if(field==='covers'){
    const id=Number(key.split('/')[2]);
    ok(id>=-4&&id<=39,'未识别的覆盖键仅可原样保留')
   }
   if(boolean)ok(typeof requested==='boolean','覆盖开关必须为布尔值');
   else ok(Number.isFinite(requested)&&requested>=0&&requested<=1,'修改值必须是 0 至 1 的有限数');
   const value=boolean?requested:Math.fround(requested);
   if(Object.is(value,slot.value))continue;
   intervals.push({field,key,start:slot.start,end:slot.start+(boolean?1:4),boolean,value})
  }
 }
 ok(card.bytes instanceof Uint8Array&&same(card.bytes,source.bytes),'原卡字节已变动，请重新读取');
 const copy=source.bytes.slice(),view=new DataView(copy.buffer);
 intervals.sort((a,b)=>a.start-b.start);
 let cursor=0;
 for(const edit of intervals){
  ok(cursor<=edit.start&&edit.end<=copy.length,'字段重叠或越界');
  if(edit.boolean)view.setUint8(edit.start,edit.value?0xc3:0xc2);
  else view.setFloat32(edit.start,edit.value,false);
  cursor=edit.end
 }
 // 回读整个输出，并逐字节核对所有非目标区间，包括浮点类型标记、PNG、其他块。
 const check=decode(copy);
 function unchanged(lo,hi){
  for(let i=lo;i<hi;i++)if(copy[i]!==source.bytes[i])throw Error('非目标区域出现变化')
 }
 cursor=0;
 for(const edit of intervals){
  unchanged(cursor,edit.start);
  const node=check[edit.field].get(edit.key);
  ok(node&&Object.is(node.v,edit.value)&&node.raw.byteOffset+node.raw.length===edit.end,'字段回读不一致');
  cursor=edit.end
 }
 unchanged(cursor,copy.length);
 return copy
}

// The active coordinate is an index in Status, separate from the three
// Coordinate payloads. Switch only the observed one-byte MessagePack fixint.
// Returning a freshly parsed copy also retargets the private RGB offsets.
function selectCoordinate(card,index){
 const source=originals.get(card);
 const raw=stateFields.get(card)?.get('coordinateType')?.raw;
 ok(source&&raw,'缺少人物卡搭配状态');
 ok(Number.isInteger(index)&&index>=0&&index<3,'搭配序号必须为 0、1 或 2');
 ok(card.bytes instanceof Uint8Array&&same(card.bytes,source.bytes),'原卡字节已变动，请重新读取');
 const pos=raw.byteOffset;
 ok(raw.buffer===card.bytes.buffer&&raw.byteLength===1&&pos<source.bytes.length&&source.bytes[pos]<3,
    '搭配状态编码超出已核验的范围');
 const copy=source.bytes.slice();
 copy[pos]=index;
 const loaded=parse(copy);
 ok(loaded.status.coordinateType===index&&same(copy.subarray(0,pos),source.bytes.subarray(0,pos))
    &&same(copy.subarray(pos+1),source.bytes.subarray(pos+1)),'搭配状态写出校验失败');
 const diff=compare(card,loaded);
 if(index===source.bytes[pos])ok(diff.identical,'未切换的搭配发生变化');
 else ok(diff.changed.length===1&&diff.changed[0]==='Status'&&diff.statusChanges.length===1
    &&diff.statusChanges[0]==='coordinateType','修改了搭配序号以外的字段');
 return {bytes:copy,loaded}
}

// Return nodes into a verified source section, preserving byte spans so the
// game-card writer can splice only edited values without repacking maps.
export function readBlock(parsed,key){
 const raw=parsed.groups.get(key);
 ok(raw instanceof Uint8Array,'找不到卡片分段 · '+key);
 return new Reader(raw).one()
}

// Offline material compilation only. Keep the card reader's bounds checks
// and decode only the three groups that affect the face and hair.
export function presetLook(parsed){
 const outfit='搭配 '+(parsed.status.coordinateType+1)+' · ';
 function plain(t){
  if(t.tag==='map')return Object.fromEntries(Array.from(t.v,([k,v])=>[k,plain(v)]));
  if(t.tag==='array')return t.v.map(plain);
  return t.v
 }
 const decode=key=>plain(readBlock(parsed,key));
 return {face:decode('Custom · 面部'),makeup:decode(outfit+'面妆'),hair:decode(outfit+'发型')}
}
const api=Object.freeze({parse,compare,write,MAX,inspectPNG,checksum,selectCoordinate});
export default api;
