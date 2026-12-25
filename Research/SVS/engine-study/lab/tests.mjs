import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {makeRig} from './rig.mjs';
import {keys,initial,History,command,effective,validate,solve,sample,interp,angleDiff,parse,copy,journal} from './model.mjs';
const tests=[];
function test(label,fn){fn();tests.push(label)}
function near(a,b,e=1e-6){assert(Math.abs(a-b)<e)}
const a=initial(),h=new History();
test('100 次滑动合成一次撤销',()=>{
 for(let q=0;q<100;q++)h.step({type:'base',key:'height',value:q/100},true);
 h.finish();assert.equal(h.undoList.length,1);h.undo();assert.deepEqual(h.now,a);h.redo();assert.equal(h.now.base.height,.99);h.undo();
});
test('覆盖隔离与装备切换',()=>{
 const q=command(a,{type:'base',key:'width',value:.02});
 assert.equal(effective(q).width,a.covers.guard.width);
 const b=command(q,{type:'switch',value:'plain'});assert.equal(effective(b).width,.02);
 const c=command(q,{type:'clear',key:'width'});assert.equal(effective(c).width,.02);assert.deepEqual(c.covers.light,a.covers.light);
});
test('前后顺序收敛且撤销分支清空',()=>{
 const p={type:'base',key:'height',value:.35},r={type:'base',key:'tilt',value:.8};
 assert.deepEqual(solve(command(command(a,p),r)),solve(command(command(a,r),p)));
 h.step(p);h.undo();h.step(r);assert.equal(h.redoList.length,0);
});
test('历史上限为 80 条',()=>{
 const h=new History();for(let i=0;i<110;i++)h.step({type:'base',key:'height',value:i%2});
 assert.equal(h.undoList.length,80);
});
test('150 个控制点与插值端点',()=>{
 for(const k of keys){
  for(let n=0;n<=24;n++)near(interp(k,n/24),sample(k,n/24));
  near(interp(k,-5),sample(k,0));near(interp(k,8),sample(k,1));
 }
});
test('跨零度与中间键',()=>{
 near(angleDiff(350,10),20);near(angleDiff(10,350),-20);
 near(angleDiff(0,interp('tilt',.5,2,true)),0);
 near(Math.abs(angleDiff(0,interp('tilt',.5,2,false))),180);
 assert(Math.abs(interp('width',.5,2)-interp('width',.5))>.15);
});
test('拒绝版本、越界、注入字段和非法值',()=>{
 for(const op of [{version:2},{active:'toString'},{format:'game-card'},{base:{}},{extra:true},{extensions:'s'}])assert.throws(()=>validate({...a,...op}));
 for(const value of [NaN,Infinity,-.1,1.01,true,null])assert.throws(()=>command(a,{type:'base',key:'height',value}));
 for(const t of ['','{','false','x'.repeat(65537)])assert.throws(()=>parse(t));
 const old=copy(h.now);assert.throws(()=>h.replace({...a,version:22}));assert.deepEqual(old,h.now);
});
test('扩展数据原样保存',()=>{
 const future={...a,extensions:{vendor:{flag:false,any:['光',.5,-8]}}};
 assert.deepEqual(parse(JSON.stringify(future)),future);
});
test('快照半写与容量失败保住前版',()=>{
 const memory=new Map(),driver={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)};
 const q=journal(driver);assert.equal(q.latest(),undefined);
 q.commit(a);q.commit(h.now);assert.deepEqual(q.latest().state,h.now);
 memory.set([...memory.keys()][1],'{"rev":');assert.deepEqual(q.latest().state,a);
 driver.setItem=()=>{throw Error('quota')};assert.throws(()=>q.commit(h.now));
 assert.deepEqual(q.latest().state,a);
});
const rig=makeRig(),neutral=solve(a),world=b=>b.getWorldPosition(new Vector3());
function pose(v){rig.set({...neutral,...v},'guard')}
test('蒙皮权重守恒与绑定姿态',()=>{
 pose({h:1,width:1,depth:1});
 const g=rig.source.geometry.attributes;
 assert.equal(g.position.count,364);
 for(let i=0;i<g.position.count;i++){
  near(g.skinWeight.getX(i)+g.skinWeight.getY(i)+g.skinWeight.getZ(i),1);
  for(let k=0;k<3;k++)near(g.position.array[3*i+k],rig.geometry.attributes.position.array[3*i+k]);
 }
});
test('高度继承与局部宽度隔离',()=>{
 pose({h:1});const h0=world(rig.hands[0]),s0=world(rig.shoulders[0]);
 const old=rig.geometry.attributes.position.getX(168);
 pose({h:1.12,width:1.31});near(world(rig.hands[0]).y,h0.y*1.12);near(world(rig.shoulders[0]).x,s0.x);
 assert(Math.abs(old-rig.geometry.attributes.position.getX(168))>.02);
});
test('信号灯继承头盔旋转，手部不变',()=>{
 pose({tilt:0});const x=world(rig.antenna),y=world(rig.hands[1]);
 pose({tilt:20});assert(x.distanceTo(world(rig.antenna))>.1);near(y.distanceTo(world(rig.hands[1])),0);
});
test('64 组极限姿态无非有限几何或关节坐标',()=>{
 for(let mask=0;mask<64;mask++){
  const s=initial();s.active='plain';keys.forEach((k,j)=>s.base[k]=(mask>>j)&1);
  rig.set(solve(s),'plain');
  for(const o of rig.points)assert(world(o).toArray().every(Number.isFinite));
  assert(rig.geometry.attributes.position.array.every(Number.isFinite));
  assert(rig.geometry.attributes.normal.array.every(Number.isFinite));
 }
});
console.log(JSON.stringify({passed:tests.length,tests,joints:rig.points.length,links:rig.links.length,skinVertices:rig.geometry.attributes.position.count,cornerCases:64},null,1));
