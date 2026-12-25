/* 仅面向本次验证的文件布局。按需标记范围，未知字符串与图像不作显示或导出。 */
(function(scope){
'use strict';
const utf8=new TextDecoder('utf-8',{fatal:true}),MAX=8*1024*1024;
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
  for(let i=0;i<5;i++){const b=this.num();n+=(b&127)*2**(7*i);if(b<128){const bytes=this.raw(n);if(skip)return;ok(n<=128,'标签过长');return utf8.decode(bytes)}}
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
   tag='str';v=this.raw(t<192?t-160:this.num(1<<(t-217)))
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
function png(r){
 ok(r.num(4)===0x89504e47&&r.num(4)===0x0d0a1a0a,'PNG 文件头无效');
 let data=false;
 for(let i=0;i<2048;i++){
  const n=r.num(4),start=r.p,t=r.num(4);
  r.take(n);
  let q=0xffffffff;
  for(let j=start;j<r.p;j++)q=crc[(q^r.bytes[j])&255]^(q>>>8);
  ok(((~q)>>>0)===r.num(4),'PNG 校验失败');
  if(i===0)ok(t===0x49484452&&n===13,'没有有效的 IHDR');
  if(t===0x49444154)data=true;
  if(t===0x49454e44){ok(n===0&&data,'PNG 结构不完整');return r.bytes.subarray(0,r.p)}
 }
 throw Error('PNG 块过多')
}
const names=['Custom','Coordinate','Parameter','Status','Graphic','About','GameParameter_SV','GameInfo_SV'];
const extra=[['eyebrowWidth','eyebrowHeight'],['bustSoftness','bustSoftness2','bustWeight','areolaSize']];
function parse(input){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 ok(bytes.length<=MAX,'单个文件最多 8 MiB');
 const r=new Reader(bytes),outer=png(r),head=r.p,code=r.num(4,true),kind=r.label(),version=r.label();
 ok([100,200].includes(code)&&version==='0.0.0','外层标志或版本不在样本内');
 const result={bytes,code,kind,groups:new Map(),shapes:new Map(),covers:new Map(),flags:new Map()};
 const add=(key,content)=>result.groups.set(key,content);
 add('外层 PNG',outer);
 function outfit(s,k){
  const ids=['衣物','饰物','面妆','发型','指甲与身体彩绘'];
  const sizes=[8,20,null,4,null];
  for(let j=0;j<5;j++){
   const e=s.part32().one();compatible(e,['0.0.0','0.0.1','0.0.0','0.0.1','0.0.1'][j]);
   if(sizes[j])ok(need(e,'parts','array').v.length===sizes[j],'槽位数量超出样本');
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
  s.end()
 }
 if(kind==='【SVClothes】'){
  result.family='服装卡';
  r.take(1);r.label(true);add('卡片前缀',bytes.subarray(head,r.p));
  const payload=r.part32();add('Coordinate',payload.bytes);outfit(payload,0);r.end();return result
 }
 ok(kind==='【SVChara】','无法识别卡片标记');result.family='人物卡';
 r.take(4);add('卡片前缀',bytes.subarray(head,r.p));
 const index=r.part32().one(),list=need(index,'lstInfo','array').v;
 ok(list.length===8,'人物卡应含 8 个块');add('块目录',index.raw);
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
   const q=b.one();ok(q.tag==='map','人物块类型不同');
   if(name==='GameParameter_SV'){
    const inner=new Reader(need(q,'imageData','bin').v,r.cap);
    add('内层 PNG',png(inner));inner.end()
   }
  }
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
 return {family:a.family,identical:same(a.bytes,b.bytes),changed,checkedAreas:a.groups.size,
         shapes:changes(a.shapes,b.shapes),covers:changes(a.covers,b.covers),switches:changes(a.flags,b.flags),
         faceLengths:a.faceCount?[a.faceCount,b.faceCount]:[],unknownFaceSlot:!same(a.trailing?.raw,b.trailing?.raw)}
}
const api={parse,compare,MAX};
if(typeof module==='object'&&module.exports)module.exports=api;else scope.SSCardCompare=api;
})(globalThis);
