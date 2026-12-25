/* SSStudio 独立实验。所有参数及曲线均为自拟示例，不解析游戏文件。 */
export const FIELDS=[
 ['height','整机高度','根节点与足底'],
 ['span','肩轴间距','左右臂与末端'],
 ['width','腰部宽度','腰段与护板'],
 ['depth','腰部厚度','腰段与护板'],
 ['grip','手掌宽度','双手与指端'],
 ['tilt','头部侧倾','头盔与天线']
];
export const keys=FIELDS.map(x=>x[0]);
export const outfits={plain:'基础机体',guard:'巡检护甲',light:'轻装外壳'};
export const presets={plain:{},guard:{span:.76,width:.74},light:{width:.26,depth:.32}};
export const initial=()=>({format:'SSStudio-joint-lab',version:1,active:'guard',base:{height:.5,span:.42,width:.38,depth:.51,grip:.55,tilt:.47},covers:copy(presets),extensions:{}});
export const copy=v=>JSON.parse(JSON.stringify(v));
export const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
export const clamp=x=>Math.min(1,Math.max(0,x));
function check(test,why){if(!test)throw Error(why)}
function record(x){return x!==null&&typeof x==='object'&&!Array.isArray(x)}
function allow(x,keys,complete=true){
 check(record(x)&&Object.keys(x).every(k=>keys.includes(k))&&(!complete||keys.every(k=>own(x,k))),'字段不符合实验格式');
}
function validField(v){return typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1}
export function validate(s){
 check(record(s)&&s.format==='SSStudio-joint-lab','请选择本实验导出的 JSON 文件');
 check(s.version===1,'无法编辑此版本，当前场景已保留');
 allow(s,['format','version','active','base','covers','extensions']);
 check(own(outfits,s.active),'未知装备');
 allow(s.base,keys);allow(s.covers,Object.keys(outfits));
 for(const k of Object.keys(outfits))allow(s.covers[k],k==='plain'?[]:keys,false);
 for(const layer of [s.base,...Object.values(s.covers)])check(Object.values(layer).every(validField),'参数须在 0 到 1 之间');
 check(record(s.extensions),'扩展字段应为对象');
 function safe(obj,depth){
  check(depth<20,'嵌套过深');
  if(typeof obj==='number')check(Number.isFinite(obj)&&(!Number.isInteger(obj)||Number.isSafeInteger(obj)),'扩展数值无效');
  if(obj&&typeof obj==='object')for(const v of Object.values(obj))safe(v,depth+1);
 }
 safe(s.extensions,0);
 check(JSON.stringify(s).length<=65536,'实验文件过大');
 return s;
}
export function parse(text){
 check(typeof text==='string' && text.length<=65536,'实验文件过大');
 let state;try{state=JSON.parse(text)}catch{throw Error('JSON 读取失败，当前场景已保留')}
 return validate(state);
}
export function effective(state){return {...state.base,...state.covers[state.active]}}
export function command(s,op){
 const next=copy(s),overlay=next.covers[next.active];
 if(op.type==='switch')next.active=op.value;
 else if(op.type==='reset')return initial();
 else {
  check(keys.includes(op.key),'未知参数');
  if(op.type==='clear')delete overlay[op.key];
  else if(op.type==='cover'){
   check(next.active!=='plain','基础机体没有覆盖层');
   if(op.value===undefined)overlay[op.key]=next.base[op.key];
   else overlay[op.key]=op.value;
  }
  else if(op.type==='base')next.base[op.key]=op.value;
  else throw Error('未知操作');
 }
 return validate(next);
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export class History{
 constructor(state=initial()){this.now=copy(validate(state));this.undoList=[];this.redoList=[];this.pending=null;this.revision=0}
 keep(before){
  if(equal(before,this.now))return false;
  this.undoList.push(before);
  if(this.undoList.length>80)this.undoList.shift();
  this.redoList=[];this.revision++;return true;
 }
 finish(){if(!this.pending)return false;const old=this.pending;this.pending=null;return this.keep(old)}
 step(op,drag=false){
  if(!drag)this.finish();
  const before=this.now,after=command(before,op);
  if(drag&&!this.pending)this.pending=before;
  this.now=after;
  if(!drag)this.keep(before);
 }
 replace(s){validate(s);this.finish();const old=this.now;this.now=copy(s);this.keep(old)}
 undo(){this.finish();if(this.undoList.length){this.redoList.push(this.now);this.now=this.undoList.pop();this.revision++}}
 redo(){this.finish();if(this.redoList.length){this.undoList.push(this.now);this.now=this.redoList.pop();this.revision++}}
}
// 单个记录包含序号和内容，用交替槽保留上份有效快照，存储故障时源槽不动。
export function journal(store){
 const prefix='ssstudio.lab.v1.slot.';
 function read(i){
  try{
   const t=JSON.parse(store.getItem(prefix+i));
   if(!t||!Number.isSafeInteger(t.rev)||t.rev<=0||typeof t.payload!=='string')return null;
   return {i,rev:t.rev,state:parse(t.payload)};
  }catch{return null}
 }
 const latest=()=>[read(0),read(1)].filter(Boolean).sort((a,b)=>b.rev-a.rev)[0];
 function commit(state){
  const payload=JSON.stringify(validate(state)),last=latest(),i=last?1-last.i:0,rev=(last?.rev||0)+1;
  store.setItem(prefix+i,JSON.stringify({rev,payload}));
  const got=read(i);
  check(got&&got.rev===rev&&equal(got.state,state),'本地快照校验失败');
  return rev;
 }
 return {latest,commit};
}
// 人工设计的测试函数。肩宽与腰宽有弯曲响应，头盔角度横跨 0°。
export function angleDiff(a,b){return ((b-a+540)%360+360)%360-180}
export const sample=(k,x)=>k==='tilt'?(335+50*x+2*Math.sin(2*Math.PI*x))%360:
 k==='width'?x+.19*Math.sin(Math.PI*x):k==='span'?x+.115*Math.sin(2*Math.PI*x):
 k==='height'?.5-.5*Math.cos(Math.PI*x):k==='depth'?x**1.55:x;
export function interp(k,x,count=25,short=true){
 check(keys.includes(k)&&[2,3,5,9,13,25].includes(count)&&Number.isFinite(x),'采样配置无效');
 const t=clamp(x)*(count-1),n=Math.min(count-2,Math.floor(t)),a=sample(k,n/(count-1)),b=sample(k,(n+1)/(count-1));
 const result=a+(k==='tilt'&&short?angleDiff(a,b):b-a)*(t-n);
 return k==='tilt'?(result+360)%360:result;
}
export function solve(s,count=25,short=true){
 const m=effective(s);
 const v=Object.fromEntries(keys.map(k=>[k,interp(k,m[k],count,short)]));
 return {h:.85+.30*v.height,shoulder:.61+.43*v.span,width:.77+.47*v.width,depth:.74+.60*v.depth,hand:.7+.55*v.grip,tilt:angleDiff(0,v.tilt)};
}
