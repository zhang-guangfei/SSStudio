'use strict';
const D=JSON.parse(document.getElementById('data').textContent),G=D.graph,F=D.flow,R=D.reach;
const $=id=>document.getElementById(id),main=$('main'),esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const num=x=>Number(x).toLocaleString('en-US'),part=x=>x==='body'?'身体':'面部',pk=x=>x.domain+x.id;
const P=Object.fromEntries(F.params.map(x=>[pk(x),{...x,...D.contracts.panels.find(y=>pk(y)===pk(x)),sample:D.sample.params.find(y=>pk(y)===pk(x)),reach:R.params.find(y=>pk(y)===pk(x)),rows:D.inputs.mappings.filter(y=>x.domain===y.domain&&x.id===y.index)}]));
const T=F.targets,byName={},from={},to={},N=G.names,ids=Object.keys(N);
ids.forEach(k=>{(byName[N[k]]??=[]).push(+k);from[k]=[];to[k]=[]});
G.edges.forEach(e=>{from[e[0]].push(e);to[e[1]].push(e)});
const src={},corr={};
for(const [k,t]of Object.entries(D.inputs.enums)){
 const v=k.endsWith('.SrcName')?src:k.endsWith('.CorrectKeyName')?corr:null;
 if(v)for(const [name,no]of Object.entries(t))v[no]=name;
}
const paths=new Set(D.life.paths.flatMap(x=>x.methods)),namedKey=(id)=>N[id].split('(')[0].split('.').slice(-2).join('.');
const tag=(s,kind='')=>`<span class="tag ${kind}">${esc(s)}</span>`;
const code=s=>`<code>${esc(s)}</code>`;
const chip=(href,label)=>`<a class="chip" href="#${href}">${esc(label)}</a>`;
function pc(k){const p=P[k];return chip('param/'+k,part(p.domain)+' '+p.id+'　'+p.label)}
const tc=i=>chip('target/'+i,T[i].name),ac=(i,short=false)=>`<a class="mono" href="#call/${i}">${esc(short?namedKey(i):N[i])}</a>`;
const method=n=>byName[n]?.length===1?ac(byName[n][0]):code(n);
const note=(s,w=false)=>`<div class="note ${w?'warn':''}">${s}</div>`;
const pills=a=>`<div class="pillbox">${a.join('')||'未见对应项'}</div>`;
const stats=items=>`<div class="statline">${items.map(([x,y])=>`<div><b>${x}</b>${y}</div>`).join('')}</div>`;
const table=(head,rows,cls='')=>`<div class="scroll ${cls}"><table>${head?.length?'<'+'thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead>':''}<tbody>${rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
const info=rows=>table([],rows,'pairs');
const more=(title,body,open=false)=>`<details ${open?'open':''}><summary>${title}</summary>${body}</details>`;
const title=(num,h,desc)=>`<div class="mast"><div><div class="eyebrow">${num}　/　SSSTUDIO</div><h1>${h}</h1></div><p>${desc}</p></div>`;
const header=(e,h,sub='')=>`<div class="eyebrow">${esc(e)}</div><h2>${esc(h)}</h2><p class="mono">${esc(sub)}</p>`;
const navCard=(path,label,hint,word)=>`<a class="route" href="${path}"><b>${tag(word,'green')}${label}</b><p>${hint}</p></a>`;
function home(){
 return title('01　研究总览','人物编辑器底层研究台','从面板编号追到卡片字段、方法分支与网格。所有数据来自本机构建的静态分析和离线实验，实际游戏表现仍待对照。')+
 `<div class="metrics">${[
 ['#param/body0','97','形状参数','91 个常规项与 6 个独立项'],
 ['#target/3','140','身体写入目标','138 个能关联启用源分量'],
 ['#matrix/22-23','320','候选网格有交集的参数对','共比较 780 对身体参数'],
 ['#call/6249','6,511','静态直接引用','8,872 个调用或跳转位置']
 ].map(([l,n,h,p])=>`<a class="tile" href="${l}"><b>${n}</b><strong>${h}　↗</strong><span>${p}</span></a>`).join('')}</div>
 <div class="hero"><section class="card diagram">
 <div class="line"><h2>从角色数据到显示</h2><div class="links"><a href="engine-flow.svg">矢量图</a><a href="engine-flow.png">PNG ↗</a></div></div>
 <a href="engine-flow.svg"><img src="engine-flow.svg" width="1600" height="1030" style="height:auto" alt="编辑入口、面部、身体和覆盖的四层关系图"></a>
 <p>实线表示直接方法引用或其组合，虚线表示跨表关联。点击图像放大。</p>
 </section><section class="card cards"><div class="line"><h2>从一个问题开始</h2></div>
 ${navCard('#param/body0','为什么只改蒙皮骨不够','身高在身体主网格中没有直接绑定路径。沿祖先节点能关联 10,597 个顶点。','层级')}
 ${navCard('#param/face19','眉毛为什么没有出现在脸上','主脸网格没有对应路径，独立眉毛网格能关联这 5 个参数。','网格')}
 ${navCard('#param/face33','眼睛角度还会影响哪里','形变调用外，编号 33 另有通向眼部材质旋转的分支。','材质')}
 ${navCard('#matrix/22-23','腰宽与厚度可以独立刷新吗','两项共用 8 个目标，身体主网格的候选顶点交集为 852。','交集')}
 ${navCard('#call/6248','切换搭配会覆盖基础值吗','带表更新与普通更新传入不同保存标志，完整生效次序仍待实测。','状态')}
 </section></div>
 <div class="duo"><section class="card"><div class="eyebrow">独立验证　/　WEB 3D</div><h2>用原创关节模型测试刷新与撤销</h2><p>切换护甲、拖动腰宽，核对基础值与预览值。模型、规则和曲线独立构造。</p><a href="lab/index.html">打开三维实验 →</a></section>
 <section class="card"><div class="eyebrow">另存对照　/　READ ONLY</div><h2>比较两份人物卡或服装卡</h2><p>在本机检查形状、搭配覆盖、状态和预览是否变化。只显示差异摘要，不写入原卡。</p><a href="compare/index.html">打开双卡对比页 →</a>　<a href="#evidence">查看全部数据表 →</a></section></div>`
}
function meshTable(key,p){
 if(!p.reach)return '';
 const entries=Object.entries(p.reach.meshes).filter(([n,v])=>v.any||n.startsWith(p.domain==='body'?'body':'head'));
 const rows=entries.map(([n,v])=>[code(n),num(v.direct),num(v.viaParentsOnly),'<b>'+num(v.any)+'</b> / '+num(R.summary.meshes[n].vertices)]);
 const aux=[];
 for(const [root,items]of Object.entries(R.auxiliary))for(const [name,x]of Object.entries(items).sort()){
  const y=x.params[key];if(y)aux.push([code(root),code(name),x.supportMode==='weights'?'权重':'单索引',y.direct,y.any+' / '+x.vertices]);
 }
 return '<h3>网格中的候选范围</h3>'+table(['主网格','直接绑定','通过祖先新增','合并去重 / 总数'],rows)+
 (aux.length?more('附属网格关联 · '+aux.length+' 条',table(['头模','网格','通道','直接','合计 / 总数'],aux,'wide'),p.domain==='face'&&p.id>=19&&p.id<=23):'')+
 '<p class="subtle">按非平坦分量选取身体目标或同名面部节点。统计权重大于 10⁻⁶ 的顶点及其祖先路径，单索引附属网格按绑定编号统计。未测位移与显隐。</p>';
}
function pathTable(rows,showP=false){
 return table([showP?'参数 / 行':'表行','来源','源分量','目标','写入分量'],rows.map(r=>[showP?pc('body'+r.param)+' / '+r.row:r.row,
 code(src[r.source]),esc(r.sourceAxis)+(r.flat?' '+tag('近恒定','warm'):''),tc(r.target),r.targetAxis]),'wide');
}
function samples(s){
 const h=s.thinning[0];
 return '<h3>采样点抽稀试验</h3>'+stats([[s.active,'有变化分量'],[s.wrap,'旋转跨界'],[s.sameEndpoint,'首尾近同仍变化'],[h.gt5pct,'两点时超 5%']])+
 more('比较 2 至 25 个采样点',table(['保留点数','超过 1%','超过 5%','超过 10%','最大相对误差'],s.thinning.map(r=>[r.keys,r.gt1pct,r.gt5pct,r.gt10pct,r.maxPct?.toFixed(3)+'%'])))+
 '<p class="subtle">每个有变化分量用 25 个参照点上的最大绝对误差除以自身极差，旋转按短弧处理。阈值列为分量数，不能推算画面误差。</p>';
}

function parameter(key){
 const p=P[key],b=p.domain==='body',negative=p.id<0,refs=b?F.refs.filter(r=>r.param===p.id):[],missing=b?F.unmatched.filter(v=>v.params.includes(p.id)):[];
 let s=header('参数　/　'+part(p.domain)+' '+p.id,p.label,p.name+(p.alternative.length?'　·　'+p.alternative.join(' / '):''))+
 `<div class="pillbox">${tag(negative?'独立字段':'普通数组','green')}${tag(p.caption)}${tag('40 张卡内存复读通过')}</div>`;
 if(key==='face33')s+=note('编号 33 在通用形变调用后还有单独分支。'+ac(6784,true)+' 引用 '+ac(28787,true)+'，应同步检查眼部材质。');
 if(key==='body0')s+=note('选定主网格中，身高的候选影响完全经祖先节点传递。可在 <a href="lab/index.html">原创关节实验</a> 中模拟根节点缩放。');
 if(key==='body1'||key==='body2')s+=note('这项身体参数能追到头部节点 '+tc(3)+'，头身拼接处应一起检查。');
 if(key==='body22'||key==='body23'||key==='body24'||key==='body25')s+=note('本项含与相邻参数重叠的来源分量。'+chip('matrix/'+(p.id<24?'22-23':'24-25'),'查看两项的目标与网格交集'));
 if(negative)s+=note('负编号对应独立字段。保留所属区域，禁止用负数访问数组。'+(b?'带表更新中的同编号另有通向同一方法的分支。':'眉毛宽高的存储与常规形变表分开。'),true);
 const risk=D.cards.integerPercent.params.find(x=>pk(x)===key);
 s+=info([['卡片路径',code(p.path)],['整数百分比',risk.changed+' / 40 次将改变原值，'+risk.aboveEpsilon+' 次绝对误差大于 10⁻⁶。仅为假设试验。'],['分组来源',esc(p.prefab||'独立配置')+'　'+esc(p.field)],['分组构造',method(p.factory)],
 ...(p.memberCandidate?[['成员候选',code(p.memberCandidate)+'　·　按字段与构造顺序推定']]:[]),
 ['同组编号',pills(p.groupIds.map(i=>pc(p.domain+i)))],['总面板回调',method(p.dispatcher)],['方法分支',method(p.method)]]);
 s+='<p class="subtle">同组按构造时的记录排列。具体控件显示次序和运行时委托仍需对照。</p>';
 if(negative)return s+'<h3>独立参数的复核范围</h3><p>共 6 个独立字段。每项均在 40 张人物卡上独立修改、复读并恢复，未启动游戏验证设置效果。</p>'+(b?'<p>覆盖表中检查 '+ac(6248)+'。</p>':'')+'<p><a href="data/card-validation.json">字段验证结果 ↗</a></p>';
 s+=meshTable(key,p);
 if(b){
  s+='<h3>身体目标与分量路径</h3>'+stats([[p.rowCount,'表行'],[p.sourceIds.length,'去重源名'],[refs.length,'候选路径'],[p.nonFlatTargets.length+'/'+p.targets.length,'非平坦目标 / 总数']])+
  pills(p.targets.map(q=>tc(q)+(p.nonFlatTargets.includes(q)?'':tag('仅近恒定','warm'))));
  if(missing.length)s+=note('该项有 '+missing.length+' 个启用分量未在 UpdateCorrect 闭合。'+missing.map(x=>code(x.name+'.'+x.axis)).join(' '),true);
  if(refs.length)s+=more('查看全部 '+refs.length+' 条候选路径',pathTable(refs),refs.length<9);
  s+='<div class="sources">'+chip('call/5695','身体校正方法')+chip('matrix/'+p.id+'-'+(p.id===23?22:23),'与另一项比较')+'</div>';
 }else s+='<h3>头部名称与查找证据</h3><p>按源名称与模型关联。'+ac(5723,true)+' 中的同号查找可以确认，具体写入分量仍有间接调用待核实。</p>';
 s+='<h3>源表记录</h3>'+table(['行','源名','启用','近恒定',b?'共享编号':'头部查找'],p.rows.map(m=>[
  m.row,code(m.node),m.axes.join(' ')||'无',m.flat.join(' ')||'—',
  b?(Object.entries(m.shared).map(([a,n])=>a+' '+n.map(k=>pc('body'+k)).join(' ')).join('<br>')||'—'):
  (F.head.names.find(y=>y.id===m.srcId)?.mode==='Get'?'直接 Get':'成对查找')]),'wide');
 s+='<p class="subtle">P / R / S 分别表示位移、旋转和缩放。近恒定指 25 个原始值极差不超过 10⁻⁶。行号按区域从 1 开始。</p>';
 return s+samples(p.sample)
}
const skin={direct:'直接绑定',ancestor:'祖先节点',rigOnly:'仅骨架包'};
function target(k){
 const t=T[k],record=D.inputs.targets.find(v=>v.id===t.id),refs=F.refs.filter(r=>r.target===t.id),mesh=R.nodes[t.name];
 return header('目标　/　'+k,t.name,t.mask+'　·　'+skin[t.skin])+
 stats([[t.params.length,'常规参数'],[t.sources.length,'读取源名'],[t.axes.length,'写入分量'],[refs.length,'候选路径']])+
 (t.params.length?pills(t.params.map(i=>pc('body'+i))):note('在本方法可观察到写入，但启用源分量未与其直接连接。请保留为独立观察目标。',true))+
 info([['模型关系',skin[t.skin]+'　·　'+record.roots.map(esc).join(' / ')],
 ['写入分量',code(t.axes.join(' '))],['仅常量分量',t.constantOnlyAxes.join(' ')||'—'],
 ['取值来源',t.sources.map(k=>code(src[k])).join(' ')],['校正键',t.corrections.map(k=>code(k+' '+corr[k])).join(' ')||'未见'],
 ['上下文量',t.context.map(code).join(' ')||'未见'],['方法入口',ac(5695)]])+
 '<h3>网格中的候选范围</h3>'+(Object.keys(mesh).length?table(['网格','直接','计入祖先'],Object.entries(mesh).map(([a,b])=>[code(a),num(b.direct),num(b.any)])):'<p>在本次三个主网格中未命中。可能涉及辅助节点或装配后的对象。</p>')+
 (refs.length?'<h3>反查来源</h3>'+pathTable(refs,true):'')+
 note('此处保留来源集合。分量之间的数值关系、校正系数和场景中的实际变化量均未验证。');
}
function chain(x){
 return `<div class="event"><b>${esc(x.label)}</b><div class="trail">${x.methods.map(k=>ac(k,true)).join(' → ')}</div></div>`
}
function call(k){
 const v=G.coverage[k],inbound=to[k],outbound=from[k],near=D.life.paths.filter(p=>p.methods.includes(+k));
 const group=Object.values(P).filter(p=>[p.method,p.dispatcher,p.factory].includes(N[k]));
 function tab(list,i){return list.length?table([i===1?'被引用的方法':'主调方法','形式','位置数'],list.map(e=>[ac(e[i]),tag(e[2],e[2]==='call'?'green':''),e[3]])):'<p>当前索引未收录该方向的直接引用。</p>'}
 return header('方法标签　/　'+k,namedKey(k),N[k])+
 stats([[inbound.length,'入向关系'],[outbound.length,'出向关系'],[v?v[1]:'—','间接位置'],[v?v[2]:'—','共享目标位置']])+
 note(v?((v[0]==='leaf'?'短叶候选':'展开表边界')+' · 两套解码器对该主调片段一致。另有 '+num(v[3])+' 个未唯一命名的外部位置。'):'本项在当前范围内仅作唯一入口匹配的目标，未分析其内部。',!v)+
 (near.length?'<h3>关联观察路径</h3>'+near.map(chain).join(''):'')+
 (group.length?more('关联 '+group.length+' 个参数',pills(group.map(p=>pc(pk(p)))),group.length<=8):'')+
 '<h3>从这里引用</h3>'+tab(outbound,1)+'<h3>哪些方法引用这里</h3>'+tab(inbound,0)+
 '<p class="subtle">call 表示直接调用，jmp 表示跨片段直接跳转候选。位置数是静态计数，不能换算为执行次数。方法标签仅供本构建检索。</p>';
}

const pairIndex=Object.fromEntries(R.pairs.map(q=>[q.a+'-'+q.b,q])),pair=(a,b)=>pairIndex[Math.min(a,b)+'-'+Math.max(a,b)]||{commonTargets:[],commonVertices:0};
function matrix(k){
 let [a,b]=k.split('-').map(Number);
 if(!/^\d{1,2}-\d{1,2}$/.test(k)||a>39||b>39||a===b)[a,b]=[22,23];
 const options=num=>Array.from({length:40},(_,i)=>`<option value="${i}" ${num===i?'selected':''}>${i}　${esc(P['body'+i].label)}</option>`).join('');
 const colors=['#edf1f1','#92d9c5','#087c70','#e6af77','#c6d5d9'];
 const q=pair(a,b),A=P['body'+a],B=P['body'+b];
 const v1=A.reach.meshes.body_00.any,v2=B.reach.meshes.body_00.any,union=v1+v2-q.commonVertices;
 let grid='';
 for(let i=0;i<40;i++){
  const x=28+15*i,y=38+15*i;
  grid+=`<g font-size="10.7" text-anchor="middle" font-family="Consolas, monospace" fill="#426170"><text x="${x+6}" y="17">${i}</text><text x="11" y="${y-1}">${i}</text></g>`;
  for(let j=0;j<40;j++){
   const z=pair(i,j),index=i===j?4:z.commonTargets.length?z.commonVertices?2:3:z.commonVertices?1:0;
   const active=i===a&&j===b||i===b&&j===a;
   grid+=`<rect ${i===j?'':'data-pair="'+i+'-'+j+'"'} x="${28+j*15}" y="${28+i*15}" width="13" height="13" rx="2" fill="${colors[index]}" ${active?'stroke="#d5420c" stroke-width="2.6"':''}/>`;
  }
 }
 const overlap=A.rows.flatMap(m=>Object.entries(m.shared).filter(([axis,ids])=>ids.includes(b)).map(([axis])=>code(m.node+'.'+axis)));
 const text=q.commonTargets.length?'两项都关联同一批目标中的一部分。建议对照正序、逆序和撤销后的结果。':q.commonVertices?'两项没有共用目标，仍可能经层级或不同骨骼的权重关联到同一批顶点。':'选定身体主网格中未发现静态交集。尚未排除装配、材质和物理联动。';
 main.innerHTML=title('04　组合对照','身体参数交集矩阵','行列均为身体参数 ID。点击格子或使用右侧选择框比较两项。两侧对称，下方计数只按无序对统计一次。')+
 `<div class="matrixGrid"><section class="card">
 <div class="legend">${['未观察到交集','仅网格交集 · 231','共同目标与网格 · 89','仅共同目标 · 0','同一参数'].map((n,i)=>`<span><i style="background:${colors[i]}"></i>${n}</span>`).join('')}</div>
 <svg id="matrix" viewBox="0 0 632 632" role="img" aria-label="40 个身体参数的对称交集矩阵，亦可从下拉菜单选择">${grid}</svg>
 <div id="hover" class="hover">当前参数　${a} × ${b}</div></section>
 <section class="card" id="compare">${header('选择两项　/　780 对','参数 '+a+' × '+b)}
 <div class="controls"><select id="a" aria-label="参数 A">${options(a)}</select><select id="b" aria-label="参数 B">${options(b)}</select></div>
 <div class="controls">${chip('matrix/22-23','腰上部')+chip('matrix/24-25','腰下部')+chip('matrix/0-39','身高 × 手掌')+chip('matrix/31-36','膝 × 肘')}</div>
 ${stats([[q.commonTargets.length,'共用目标'],[num(q.commonVertices),'网格顶点交集'],[(100*q.commonVertices/union).toFixed(1)+'%','交集 / 并集']])}
 ${table(['参数','非平坦目标','主网格候选顶点'],[[pc(pk(A)),A.nonFlatTargets.length,num(v1)],[pc(pk(B)),B.nonFlatTargets.length,num(v2)]])}
 ${note(text)}<h3 class="section">共同目标</h3>${pills(q.commonTargets.map(tc))}
 <h3 class="section">共享启用分量</h3>${overlap.join(' ')||'<p>没有相同的源名与分量组合。</p>'}
 <p class="subtle">共同目标剔除了极差不超过 10⁻⁶ 的来源。共享启用分量保留近恒定记录。交集按身体主网格顶点编号去重，未比较位移方向和大小。</p>
 <a href="data/overlap.csv">查看全部 780 对 CSV ↗</a></section></div>`;
 function change(id){
  const x=+$('a').value,y=+$('b').value;
  if(x===y){$(id).value=id==='a'?a:b;$('hover').textContent='请选择两个不同的参数';return}
  location.hash='matrix/'+x+'-'+y
 }
 $('a').onchange=()=>change('a');$('b').onchange=()=>change('b');
 $('matrix').onclick=e=>{if(e.target.dataset.pair)location.hash='matrix/'+e.target.dataset.pair};
 $('matrix').onpointermove=e=>{
  if(!e.target.dataset.pair)return;
  const [x,y]=e.target.dataset.pair.split('-').map(Number),q=pair(x,y);
  $('hover').textContent=`${x} ${P['body'+x].label} × ${y} ${P['body'+y].label}　·　${q.commonTargets.length} 目标 / ${num(q.commonVertices)} 顶点`;
 };
}
function evidence(){
 const s=D.build,v=D.verify,r=D.cards,life=D.life;
 const files=[
 ['parameters.csv','97 个参数','卡片路径、分支、目标列表'],['panels.csv','面板分组','构造顺序与字段候选'],['dispatch.csv','回调分支','按区域与有符号编号'],
 ['influence.csv','734 条来源路径','身体表行、来源与目标分量'],['targets.csv','140 个目标','写入、掩码、校正与上下文'],
 ['sampling.csv','抽稀误差','91 项普通参数'],['reach.csv','三个主网格','直接绑定与计入祖先的范围'],['auxiliary.csv','附属网格','两套头模各 12 个'],['overlap.csv','780 对身体参数','共同目标与身体网格交集'],
 ['catalog.csv','25 组同号物品','比较两个候选的层级和数据流'],['catalog.json','候选差异统计','去重搭配与结构相等性'],
 ['acceptance.csv','后续验收记录表','观察步骤与验收条件'],['compare-tests.json','双卡对比器自测','字段、覆盖与异常输入'],
 ['verified-calls.csv','正式方法引用','双解码后筛选的 6,511 条'],['lifecycle.csv','36 组观察路径','每行一个直接引用位置组'],['verification.json','解码交叉验证','32 个无法比较的片段'],
 ['card-validation.json','损坏样本与复读','13 类故障与字段复原'],['lab-tests.json','三维实验自测','历史、存储、插值与骨架'],
 ['inputs.json','输入摘要','构建指纹、枚举和表结构'],['flow.json','分量追踪','来源集合及缺口'],['contracts.json','方法参数检查','搭配、覆盖与加载保存'],['reach.json','网格汇总','不含顶点或权重列表'],
 ['sampling.json','分域与逐项误差','不含原始曲线'],['verified-calls.json','正式方法索引','含方法标签与片段边界类型']];
 return title('06　证据与复查','证据范围与数据文件','对安装目录只读检查，未启动游戏、加载插件或写入人物卡。脚本、数据口径与复查流程见完整报告。')+
 `<div class="duo"><section class="card"><h2>方法与目标分量</h2>
 ${info([['方法概况',s.images+' 模块 · '+num(s.types)+' 类型 · '+num(s.methods)+' 条方法记录'],['选取范围',num(s.editorScope)+' 条编辑相关方法记录'],['解码检查',num(v.decoders.agreed)+' / '+num(v.decoders.examined)+' 片段一致'],['正式关系',num(G.summary.edges)+' 条 · '+num(G.summary.sites)+' 个位置'],['两向来源分析',v.backward.componentSetsMatched+' 个目标分量 · '+v.backward.tagsMatched+' 个非字面来源标签'],['分歧',v.backward.disagreements+' 项']])}
 ${note('去掉 32 个无法完整比对的片段涉及的关系。两套方法仍共享元数据和入口定位，不能排除共同假设造成的误差。')}
 </section><section class="card"><h2>人物卡与保存</h2>
 ${info([['原厂样本',r.samples.chara+' 张人物卡与 '+r.samples.coordinate+' 张服装卡'],['内存复原',num(r.samples.ordinary)+' 个普通项试次 · '+r.samples.separate+' 个独立项试次'],['故障拒绝',Object.keys(r.rejected).length+' 类 · '+r.totalRejected+' 次'],['卡内数组','面部 51 或 52 项 · 身体 40 项'],['加载与保存','默认读 495 · 编辑读 511 · 指定保存入口 511'],['游戏回读','待验证']])}
 ${note('Status.Copy 受位 16 控制。原始尾部、未知字段、整数键和第 52 个面部元素均应保留。',true)}
 </section></div>
 <section class="card section"><h2>等待进一步验证的分量</h2><p>身体表有 447 个去重启用源分量，433 个已在所查方法内追到目标。下表仅指该方法中未连接的 14 个分量。</p>
 ${table(['来源','分量','采样表现','参数'],F.unmatched.map(q=>[code(q.name),q.axis,q.flat?tag('近恒定'):tag('有变化','warm'),q.params.map(i=>pc('body'+i)).join(' ')]))}
 <p>目标枚举还有 ${code('cf_s_hiplegroot')} 未在该校正方法中直接查找。${tc(17)} 和 ${tc(18)} 有写入，未关联启用分量。</p></section>
 <section class="card section"><div class="line"><h2>整数百分比会改写多少原值</h2><a href="compare/index.html">双卡差异检查 ↗</a></div><p>假设以最接近的整数百分比保存，再转回单精度。40 张卡都有变化。文本显示、用户输入和原始存储应分开。</p>
 ${table(['区域','观察次数','受影响参数','原值被改写','误差大于 10⁻⁶'],Object.entries(r.integerPercent.summary).map(([key,x])=>[({face:'面部常规',body:'身体常规',separate:'独立',all:'合计'})[key],num(x.samples),x.affectedParameters+' / '+x.parameters,num(x.changed),num(x.aboveEpsilon)]))}
 <p class="subtle">对照 ${ac(9146,true)} 与 ${ac(9485,true)} 的显示和输入信号。此试验没有模拟游戏实际舍入。</p></section>
 <section class="card section"><div class="line"><h2>同号物品的两个候选</h2><a href="data/catalog.csv">25 组比较 ↗</a></div>
 <p>原厂搭配用到的 9 组中，4 组顶点数据流不同，覆盖 45 套搭配。按五段内容去重后涉及 9 / 54 套。</p>
 ${table(['分类 / 条目','槽位命中','候选 A 引用顶点','候选 B 引用顶点','顶点流'],D.catalog.pairs.filter(x=>x.slots).map(x=>[code(x.category+' / '+x.id),x.slots,num(x.countsA.vertices),num(x.countsB.vertices),x.same.vertexBuffers?tag('相同'):tag('不同','warm')]))}
 <p class="subtle">按网格绑定累加顶点数。原始数据流差异不等于画面一定不同。材质内容和运行选择优先级尚未确认。</p></section>
 <section class="card section"><div class="line"><h2>36 组可跳转的静态引用</h2><a href="data/lifecycle.csv">CSV ↗</a></div>
 <p>每个箭头对应一个直接引用。相邻方法的分支条件未必同时成立。</p>${life.paths.map(chain).join('')}</section>
 <section class="card section"><div class="line"><h2>结构化数据</h2><a href="report.html">完整报告与复查流程 ↗</a></div>
 <div class="linksList">${files.map(([name,label,blurb])=>`<a href="data/${name}">${label}　↗<small>${name}　·　${blurb}</small></a>`).join('')}</div>
 <p class="subtle">原始 calls.json 与 calls.csv 仅作复核，含未完整解码的片段。研究台的直接引用采用 verified-calls 版本。</p></section>`
}

const kinds={
 param:['02　参数检索','从参数追到网格','可按中文、枚举、卡片字段、面板或来源名检索。选择任一项，查阅分支、采样和网格范围。','body0',['全部参数','面部','身体','独立项','近恒定分量','含未连接分量','两点误差超 5%']],
 target:['03　目标反查','从写入目标反查参数','这里列出身体校正方法中有设置器记录的 140 个目标。可检索目标名、源名、校正键、参数和更新掩码。','3',['全部目标','ETC','BUST_L','BUST_R','直接绑定','祖先节点','仅骨架包','无启用分量']],
 call:['05　方法关系','双向方法索引','按方法名、命名空间或标签搜索。编号是本构建中的方法标签。每条关系都可以继续正向或反向追查。','6249',['全部方法','观察路径','面部','身体','服装覆盖','卡片存取','材质','目录','面板','含间接调用','仅目标']]
};
const db={param:Object.entries(P).map(([k,p])=>({k,name:p.label,sub:p.name+' · '+p.caption,tag:part(p.domain)+' '+p.id,
 search:[k,p.id,p.label,...p.alternative,p.path,p.name,p.method,p.caption,p.prefab,p.memberCandidate,...p.rows.map(r=>r.node),...p.targets.map(t=>T[t].name),part(p.domain)+' '+p.id].join(' '),
 groups:[part(p.domain),p.id<0?'独立项':'',p.rows.some(r=>r.flat.length)?'近恒定分量':'',p.domain==='body'&&F.unmatched.some(r=>r.params.includes(p.id))?'含未连接分量':'',p.sample?.thinning[0].gt5pct?'两点误差超 5%':'']})),
 target:Object.entries(T).map(([k,t])=>({k,name:t.name,tag:k,sub:t.mask+' · '+skin[t.skin]+' · '+t.params.length+' 个参数',
 search:[k,t.name,t.mask,skin[t.skin],...t.context,...t.sources.map(i=>src[i]),...t.corrections.map(i=>corr[i]),...t.params.map(i=>P['body'+i].label)].join(' '),
 groups:[t.mask,skin[t.skin],t.params.length?'':'无启用分量']})),
 call:ids.map(k=>{
  const name=N[k],v=G.coverage[k],short=namedKey(k);
  const cats=[paths.has(+k)?'观察路径':'',!v?'仅目标':'',v&&v[1]?'含间接调用':'',
   ...Object.entries({'面部':/Face|Head|Eye/,'身体':/Body|Hand|Leg/,'服装覆盖':/Cloth|Cover/,'卡片存取':/HumanData|SaveFile|LoadFile|CharaFile/,'材质':/Texture|Material|Shader|Blit/,'目录':/ChaList|ListInfo|Bundle/,'面板':/CharacterCreation\.UI/}).filter(([,re])=>re.test(name)).map(([n])=>n)];
  return {k,name:short,sub:'入 '+to[k].length+' · 出 '+from[k].length+'　'+name.split('(')[1]?.slice(0,-1),tag:k,
    search:k+' '+name+' '+cats.join(' ')+' '+D.life.paths.filter(s=>s.methods.includes(+k)).map(s=>s.label).join(' '),groups:cats}
 }).sort((a,b)=>Number(paths.has(+b.k))-Number(paths.has(+a.k))||a.k-b.k)
};
const state={};let current='',selected='';
function drawList(focus=false){
 const s=state[current],query=s.query.toLowerCase().trim().split(/\s+/);
 const matches=db[current].filter(r=>(!s.group||r.groups.includes(s.group))&&query.every(q=>r.search.toLowerCase().includes(q)));
 const pos=matches.findIndex(r=>r.k===selected),hidden=pos<0;
 if(focus&&pos>=s.limit)s.limit=pos+60;
 $('count').textContent=`${num(matches.length)} / ${num(db[current].length)} 条${hidden?' · 当前详情在筛选外':''}`;
 const ul=$('list'),top=ul.scrollTop;
 ul.innerHTML=matches.slice(0,s.limit).map(r=>`<a class="item ${selected===r.k?'chosen':''}" href="#${current}/${r.k}" ${r.k===selected?'aria-current="true"':''}><b>${tag(r.tag)}${esc(r.name)}</b><small>${esc(r.sub)}</small></a>`).join('')+
 (matches.length>s.limit?'<button class="more" id="more">再显示 150 条</button>':'')+(matches.length?'':'<p class="empty">没有匹配项，请调整筛选。</p>');
 ul.scrollTop=top;
 if($('more'))$('more').onclick=()=>{s.limit+=150;drawList()};
 if(focus){
  const el=ul.querySelector('.chosen');
  if(el){const y=el.getBoundingClientRect().top-ul.getBoundingClientRect().top;if(y<0||y+el.offsetHeight>ul.clientHeight)ul.scrollTop+=y-ul.clientHeight*.35}
 }
}
function directory(type,key){
 const [no,h,desc,def,groups]=kinds[type];
 const same=type===current;
 current=type;
 selected=db[type].some(r=>r.k===key)?key:def;
 const s=state[type]??={query:'',group:'',limit:150};
 if(!same){
  main.innerHTML=title(no,h,desc)+`<div class="index"><aside class="side"><div class="filters">
  <input type="search" id="q" placeholder="${type==='param'?'试试 身高、眉毛、EyeY':type==='target'?'试试 neck、手腕、ETC':'试试 CoverState、重载'}" aria-label="搜索索引">
  <select id="filter" aria-label="筛选范围">${groups.map((g,i)=>`<option value="${i?g:''}">${g}</option>`).join('')}</select><button id="clear">清除</button>
  </div><div id="count" role="status"></div><div class="results" id="list"></div></aside><article class="detail" id="detail"></article></div>`;
  $('q').value=s.query;$('filter').value=s.group;
  function filter(){s.query=$('q').value;s.group=$('filter').value;s.limit=150;drawList();$('list').scrollTop=0}
  $('q').oninput=filter;$('filter').onchange=filter;
  $('q').onkeydown=e=>{if(e.key==='Enter')$('list').querySelector('a')?.click()};
  $('clear').onclick=()=>{$('q').value='';$('filter').value='';filter();$('q').focus()};
 }
 drawList(true);
 $('detail').innerHTML=({param:parameter,target,call})[type](selected);
 if(same&&innerWidth<=870)$('detail').scrollIntoView({block:'start'});
 else if(same&&main.getBoundingClientRect().top<0)window.scrollTo(0,0);
}
function route(){
 const [segment,id='']=location.hash.slice(1).split('/');
 const type=['overview','param','target','matrix','call','evidence'].includes(segment)?segment:'overview';
 const same=current===type;
 document.querySelectorAll('#tabs a').forEach(a=>{
  const chosen=a.hash.split('/')[0]==='#'+type;
  if(chosen){
   a.setAttribute('aria-current','page');
   if(!same){
    const n=$('tabs'),r=a.getBoundingClientRect(),r0=n.getBoundingClientRect();
    if(r.left<r0.left||r.right>r0.right)n.scrollLeft+=r.left-r0.left-(n.clientWidth-r.width)/2;
   }
  }
  else a.removeAttribute('aria-current')
 });
 if(!same)window.scrollTo(0,0);
 if(kinds[type])directory(type,id);
 else{
  current=type;selected=id;
  if(type==='matrix')matrix(id);
  else main.innerHTML=type==='overview'?home():evidence()
 }
 document.documentElement.dataset.page=type;
}
window.addEventListener('hashchange',route);route();
