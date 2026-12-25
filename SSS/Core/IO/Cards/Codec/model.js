/* Document model. The immutable source, command history and UI are separate. */
import fields from './fields.js';
import codec from './codec.js';
import profile from './profile.js';
const defs=new Map(fields.params.map(p=>[p.key,Object.freeze(p)]));
const labels=['上装','下装','内衣','内裤','手套','裤袜','袜子','鞋子'];
const same=Object.is;
const isName=k=>k==='firstname'||k==='lastname';
function ok(test,why){if(!test)throw Error(why)}
function title(k){
 if(defs.has(k))return defs.get(k).name;
 if(isName(k))return k==='firstname'?'名字':'姓氏';
 const [c,s,id]=k.split(':').pop().split('/').map(Number);
 return `搭配 ${c+1} · ${labels[s]} · ${k.startsWith('flag:')?'使用覆盖':defs.get('body'+id)?.name??'未知键 '+id}`
}
function initial(card){
 const init=new Map();
 if(!card){
  for(const [key,f]of defs)init.set(key,Math.fround(.5));
  return init
 }
 if(card.profile)for(const [k,v]of Object.entries(card.profile))init.set(k,v);
 for(const [key,node]of card.shapes)init.set(key,node.v);
 for(const [k,node]of card.covers)init.set('cover:'+k,node.v);
 for(const [k,node]of card.flags)init.set('flag:'+k,node.v);
 return init
}
function normalize(k,value,base){
 if(same(value,base))return value;
 if(isName(k))return profile.validate(value);
 if(k.startsWith('flag:')){ok(typeof value==='boolean','开关值错误');return value}
 if(k.startsWith('cover:'))ok(defs.has('body'+k.split('/').at(-1)),'未知覆盖键不能修改');
 ok(Number.isFinite(value)&&value>=0&&value<=1,'请输入 0 到 100 之间的百分比');
 return Math.fround(value)||0
}
function delta(before,after){
 const map=new Map();
 for(const [key,v] of after)if(!same(v,before.get(key)))map.set(key,v);
 return map
}
function compare(a,b){
 const c=codec.compare(a,b);
 c.profile=a.profile?Object.keys(a.profile).filter(k=>a.profile[k]!==b.profile[k]):[];
 c.fields=[...c.shapes.map(x=>x.key),...c.covers.map(x=>'cover:'+x.key),...c.switches.map(x=>'flag:'+x.key),...c.profile];
 return c
}
class Document {
 constructor(card=null,filename='示例参数'){
  this.card=card;this.filename=filename;
  this.person=!card||!!card.faceCount;
  this.base=initial(card);this.values=new Map(this.base);
  this.saved=new Map(this.base);this.past=[];this.future=[];
  this.revision=0;this.open=null;
  if(this.person)ok([...defs.keys()].every(k=>this.base.has(k)),'形状参数不足 97 项')
 }
 get pending(){return delta(this.saved,this.values)}
 get changed(){return delta(this.base,this.values)}
 get(k){return this.values.get(k)}
 dirty(k){return !same(this.get(k),this.base.get(k))}
 markSaved(){this.finish();this.saved=new Map(this.values)}
 // A gesture never changes committed history until it ends.
 start(key){
  ok(this.base.has(key),'未找到该参数');
  if(this.open?.key===key)return;
  this.finish();this.open={key,before:this.get(key)}
 }
 move(key,v){
  ok(this.base.has(key),'未找到该参数');
  const checked=normalize(key,v,this.base.get(key));
  this.start(key);
  this.values.set(key,checked)
 }
 // Both axes of a facial drag share a single undo boundary. Validate the whole
 // edit before changing either axis, preserving any existing redo history on Esc.
 moveFace(pairs,label){
  ok(this.person&&pairs.length>0&&pairs.length<=2,'需要人物面部参数');
  const next=new Map();
  for(const [key,value]of pairs){
   ok(defs.get(key)?.area==='face'&&!next.has(key),'捏脸参数无效');
   next.set(key,normalize(key,value,this.base.get(key)))
  }
  if(!this.open?.axes||this.open.axes.size!==next.size||[...next.keys()].some(k=>!this.open.axes.has(k))){
   this.finish();
   this.open={axes:new Map([...next.keys()].map(k=>[k,this.get(k)])),label}
  }
  for(const [key,value]of next)this.values.set(key,value)
 }
 finish(cancel=false){
  if(!this.open)return false;
  if(this.open.axes){
   const {axes,label}=this.open;this.open=null;
   const next=[...axes.keys()].map(k=>[k,this.get(k)]);
   for(const [k,v]of axes)this.values.set(k,v);
   return !cancel&&this.apply(next,label)
  }
  const {key,before}=this.open,after=this.get(key);
  this.open=null;this.values.set(key,before);
  if(cancel)return false;
  return this.apply([[key,after]],title(key))
 }
 apply(pairs,label){
  const edits=[],checked=new Set();
  for(const [key,value]of pairs){
   ok(this.base.has(key)&&!checked.has(key),'字段缺失或被重复指定');checked.add(key);
   const before=this.get(key),after=normalize(key,value,this.base.get(key));
   if(!same(before,after))edits.push({key,before,after})
  }
  this.finish();
  if(!edits.length)return false;
  const cmd={label:label||title(edits[0].key),edits};
  this.play(cmd,'after');
  this.past.push(cmd);if(this.past.length>300)this.past.shift();
  this.future.length=0;
  return true
 }
 set(k,v){return this.apply([[k,v]])}
 reset(keys=[...this.base.keys()],label='还原全部改动'){return this.apply(keys.map(k=>[k,this.base.get(k)]),label)}
 play(cmd,side){for(const item of cmd.edits)this.values.set(item.key,item[side]);this.revision++}
 undo(){this.finish();const cmd=this.past.pop();if(!cmd)return;this.play(cmd,'before');this.future.push(cmd);return cmd}
 redo(){this.finish();const cmd=this.future.pop();if(!cmd)return;this.play(cmd,'after');this.past.push(cmd);return cmd}
 coverInfo(id,set){
  const key='body'+id;
  const hits=[];
  for(let slot=0;slot<8;slot++){
   const prefix=set+'/'+slot,addr='cover:'+prefix+'/'+id;
   if(this.get('flag:'+prefix)&&this.values.has(addr))hits.push({slot,addr,v:this.get(addr)})
  }
  return {base:this.get(key),hits,value:hits.length===1?hits[0].v:hits.length?null:this.get(key)}
 }
 preset(changesOnly=false){
  this.finish();
  ok(this.person,'服装卡不包含人物形状参数');
  const entries=[...defs.keys()].filter(k=>!changesOnly||this.dirty(k)).map(k=>[k,this.get(k)]);
  ok(entries.length>0,'没有形状修改可导出');
  ok(entries.every(([k,v])=>v>=0&&v<=1&&!same(v,-0)),'原卡含标准范围外或负零的数值，请用副本保存以保留精度');
  return JSON.stringify({format:'SSStudio.Shape',version:1,mode:changesOnly?'changes':'all',values:Object.fromEntries(entries)},null,2)
 }
 importPreset(text){
  ok(this.person,'需要先打开人物卡');
  ok(typeof text==='string'&&text.length<=65536,'预设过大');
  let data;try{data=JSON.parse(text)}catch{throw Error('无法解析预设 JSON')}
  ok(data?.format==='SSStudio.Shape'&&data.version===1&&['all','changes'].includes(data.mode),'预设类型或版本不兼容');
  ok(data.values&&typeof data.values==='object'&&!Array.isArray(data.values),'预设缺少参数');
  const keys=Array.from(text.matchAll(/("(?:[^"\\]|\\.)*")\s*:/g),m=>JSON.parse(m[1]));
  ok(new Set(keys).size===keys.length,'预设含重复字段');
  ok(Object.keys(data).every(k=>['format','version','mode','values'].includes(k)),'预设含未知字段');
  const list=Object.entries(data.values);
  ok(list.length>0&&list.length<=97&&(data.mode==='changes'||list.length===97),'形状预设的字段数量无效');
  for(const [k,v]of list)ok(defs.has(k)&&Number.isFinite(v)&&v>=0&&v<=1,'预设包含未知字段或超范围值');
  return this.apply(list,'应用形状预设')
 }
 output(){
  this.finish();ok(this.card,'示例只能保存为预设，生成游戏副本前请先打开一张原卡');
  const patch={shapes:new Map(),covers:new Map(),flags:new Map()},names={};
  for(const [k,v]of this.changed){
   if(isName(k))names[k]=v;
   else if(defs.has(k))patch.shapes.set(k,v);
   else if(k.startsWith('flag:'))patch.flags.set(k.slice(5),v);
   else if(k.startsWith('cover:'))patch.covers.set(k.slice(6),v);
   else throw Error('出现未支持的修改')
  }
  const fixed=codec.write(this.card,patch);
  const bytes=Object.keys(names).length?profile.write(codec.parse(fixed),names):fixed;
  const loaded=codec.parse(bytes),diff=compare(this.card,loaded);
  ok(!diff.unknownFaceSlot&&loaded.faceCount===this.card.faceCount,'额外面部元素改变');
  ok(diff.fields.length===this.changed.size&&diff.fields.every(k=>this.dirty(k)),'回读后修改集合不符');
  const check=initial(loaded);
  ok(check.size===this.values.size&&[...this.values].every(([k,v])=>same(check.get(k),v)),'回读值与编辑值不同');
  const allowed=new Set();
  for(const k of this.changed.keys()){
   if(defs.has(k)){allowed.add('Custom');allowed.add('Custom · '+(k.startsWith('face')?'面部':'身体'))}
   else if(isName(k)){allowed.add('Parameter');allowed.add('块目录')}
   else {allowed.add('Coordinate');allowed.add('搭配 '+(+k.split(':')[1].split('/')[0]+1)+' · 衣物')}
  }
  ok(diff.changed.every(k=>allowed.has(k)),'未编辑区块发生改变，已中止写出');
  return {bytes,loaded,diff}
 }
 verify(input){
  ok(this.card,'请先打开一张原卡再进行验证');
  const candidate=codec.parse(input);
  // output 会提交当前手势，先排除无效卡片以保留取消和重做能力。
  ok(candidate.kind===this.card.kind,'请选择同一类型的卡片');
  const expected=this.output().loaded;
  return {expected:compare(expected,candidate),source:compare(this.card,candidate),size:candidate.bytes.length}
 }
}
const api=Object.freeze({Document,defs,labels,title,compare,fromBytes:(bytes,name)=>new Document(codec.parse(bytes),name)});
export default api;
