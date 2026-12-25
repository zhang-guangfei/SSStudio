'use strict';
const $=id=>document.getElementById(id);
const enc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt=n=>Number(n).toLocaleString('en-US'), mib=n=>n/1048576, M=n=>mib(n).toFixed(1), units=n=>M(n)+' MiB';
const amount=n=>n<104858?fmt(n)+' B':units(n);
const pill=(txt,c='')=>`<span class="pill ${c}">${enc(txt)}</span>`;
const note=t=>`<div class="note">${t}</div>`;
const metrics=a=>`<div class="numbers">${a.map(([x,t])=>`<div><b class="big">${x}</b><span>${t}</span></div>`).join('')}</div>`;
const chart=(list,format=units,peak=Math.max(...list.map(x=>x[1]),1))=>`<figure>${list.map(([txt,val,kind=''])=>`<div class="chartlabel"><span>${txt}</span><b>${format(val)}</b></div><div class="track"><span class="${kind}" style="width:${100*val/peak}%"></span></div>`).join('')}</figure>`;
const tbl=(labels,rows)=>`<div class="scroll"><table><thead><tr>${labels.map(t=>'<th>'+t+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
const select=(id,title,choices,v)=>`<label class="field">${title}<select id="${id}">${choices.map(([val,t])=>`<option value="${enc(val)}" ${String(val)===String(v)?'selected':''}>${enc(t)}</option>`).join('')}</select></label>`;
const link=(kind,key,t)=>`<a href="#${kind}/${encodeURIComponent(key)}">${enc(t??key)}</a>`;
const pkg=path=>link('package',path), item=key=>link('item',key), test=card=>link('tests',card);
const packs=new Map(DB.packages.map(x=>[x.path,x])), looks=new Map(DB.outfits.map(x=>[x.ref,x]));
const types=new Map();
for(const r of DB.items){const key=r.cat+'/'+r.id;if(!types.has(key))types.set(key,[]);types.get(key).push(r)}
const cards=new Map(DB.fixtures.map(x=>[x.ref,x]));
const quick=DB.summary,first='chara/co_top_000_00.unity3d';
function home(){
 return `<div class="grid"><section class="hero"><div class="kicker">01　/　原厂女性样本</div><h2>换装时，包已打开也可能要加载新对象</h2><p>同一人物在三套搭配间切换，共有 36 次没有新增直接包，却需要新的候选对象。缓存应记录所需对象、纹理和使用它们的预览实例。</p>
 ${metrics([['245','搭配记录'],['54','去重搭配'],['240','有向切换'],['36','无新包仍增对象']])}
 <div class="links">${link('swap','C001-1~C001-3','查看一组切换 →')}<a href="#tests">查看 8 份基础样本 →</a></div></section>
 <section><div class="row"><h2>同一安装的三种关系</h2>${pill('跨包 · 按路径去重')}</div>
 ${chart([['根清单列出的依赖',304,'blue'],['序列化文件的外部引用',208],['预加载表引用',81,'gold']],n=>n+' 条')}
 <p class="sub">本机三组关系逐层包含。208 与 81 的差额全部来自流式场景。81 条预加载关系与包内依赖声明逐对相同。</p><div class="links">${link('package',first,'查看上下装循环 →')}</div></section></div>
 <div class="grid three"><section class="tile"><div class="meta">02　/　目录关联</div><span class="big">60 个槽位</span><p>编号 0 指向实际模型，出现在发型和三类饰物中。另有 5,432 个槽位指向占位根。判空需要同时核对分类和条目。</p>${link('item','101/0','检查零编号 ↗')}</section>
 <section class="tile"><div class="meta">03　/　纹理依赖</div><span class="big">158 / 245 行</span><p>带有关联纹理的目录行中，158 行还需补入普通根预加载表之外的纹理。这里统计目录行，与左上搭配记录分别计数。</p>${link('item','105/44','查看新增 4 张纹理的条目 ↗')}</section>
 <section class="tile"><div class="meta">04　/　浏览器估算</div><span class="big">95.6%</span><p>按选表方案 A 汇总 245 套普通根，图像占候选对象及纹理流总字节的比例。可对比分辨率上限、像素格式及换装时的双套驻留。</p><a href="#budget">调整预算假设 ↗</a></section></div>
 <section><div class="row"><h2>先分清文件长度、对象和图像预算</h2>${pill('54 套去重 · 方案 A · 普通根')}</div>
 ${tbl(['指标','P50','P95','怎样使用'],[
 ['根清单关联的完整包长和','3,354.6 MiB','3,853.7 MiB','定位大包与循环依赖，不能折算成每次换装的加载量'],
 ['去重候选对象与纹理流','129.7 MiB','208.8 MiB','按对象比较换装前后要保留、新增、退出的集合'],
 ['理论 RGBA8 图像存储','249.7 MiB','393.3 MiB','长边至多 1024，完整多级纹理。仅为一种浏览器容量模型']])}
 <p>后两项口径重叠，不能相加。表中未计基础头身、面妆、动态图案、渲染目标、物理和浏览器开销。原游戏的加载、实际显存和视觉效果均需另行测量。</p>
 <div class="links"><a href="#data">假设与数据表 →</a><a href="../engine-study/report.html#outfit">人物装配与材质更新 →</a><a href="../engine-study/compare/index.html">双卡差异检查 →</a></div></section>`
}
function packagePage(path){
 const r=packs.get(path);
 const outgoing=DB.edges.filter(e=>e.src===path), incoming=DB.edges.filter(e=>e.dst===path);
 function refs(title,edges,field){
  if(!edges.length)return `<h3>${title}</h3><p class="sub">这三份记录中没有对应关系。</p>`;
  return `<h3>${title}　${edges.length}</h3>`+tbl(['包路径','根清单','外部表','预加载'],edges.map(e=>[pkg(e[field]),'有',e.e?'直接':e.ind?'仅间接':'未见',e.p?'有':'未见']))
 }
 const used=DB.items.filter(x=>x.bundle===path);
 return `<div class="row"><div class="meta">ABDATA　/　内容包</div>${r.scene?pill('流式场景'):r.mc?pill('清单成环','warn'):pill('普通包','steel')}</div>
 <h2 class="code" style="margin-top:10px">${enc(path)}</h2>
 <p class="sub">根清单　${enc(r.registry||'未登记')}　·　序列化文件 ${r.nodes}　·　数据块 ${fmt(r.blocks)}　·　压缩块 ${fmt(r.packed)}</p>
 ${metrics([[M(r.size),'磁盘长度 MiB'],[fmt(r.objects),'对象记录'],[fmt(r.meshes),'Mesh'],[fmt(r.textures),'Texture2D']])}
 ${r.mc?note('根清单里上装和下装互相引用。序列化外部表与预加载表只出现上装到下装的方向。遍历清单需记录已访问的包。'):''}
 ${r.scene?note('流式场景要查看多个序列化文件的外部引用。预加载表为空不代表场景不需要其他包。'):''}
 ${r.inner&&r.inner!==path?note('包内登记名称与磁盘路径不同。包内名称为 <code>'+enc(r.inner)+'</code>。'):''}
 <h3>沿引用递归汇总的完整包长度</h3>
 ${chart([['根清单　'+r.mn+' 包',r.mb,'blue'],['外部表　'+r.en+' 包',r.eb],['仅本包',r.size,'gold']])}
 <p class="sub">均包含本包并按路径去重。条形只表示磁盘文件大小，不说明读入内存的数量。</p>
 ${refs('引用其他包',outgoing,'dst')}${refs('被其他包引用',incoming,'src')}
 ${used.length?`<h3>目录中以此为主包的条目</h3><div class="links">${used.map(x=>item(x.cat+'/'+x.id)).join('')}</div>`:''}
 <div class="links"><a href="data/packages.csv">全部 1,205 包 CSV ↗</a><a href="data/edges.csv">304 条关系 CSV ↗</a></div>`
}

function itemPage(key){
 const rows=types.get(key),one=rows[0];
 const body=rows.map(r=>{
  const title=`<div class="preview"><div class="row"><b>${r.variant==='—'?'单条目录记录':'候选 '+r.variant}　·　表 ${r.table}</b>${pill(r.manifest,'steel')}</div><p>${pkg(r.bundle)}</p>`;
  if(r.dummy)return title+note('指向 p_dummy 占位根。估算时跳过该槽。其他分类的相同编号仍需检查。')+'</div>';
  if(r.roots!==1||r.lows!==1)return title+note('普通根和 low 根都各有两个同名对象，容器路径不同。此键在本批搭配中未出现，未任选其中一个计量。')+'</div>';
  return title+metrics([[fmt(r.objects),'普通根候选对象'],[r.textures,'目录关联纹理'],[r.extra,'额外纹理'],[M(r.image),'图像 MiB']])+
  chart([['普通根预加载',r.main,'blue'],['普通根加目录纹理',r.high],['low 根加目录纹理',r.low,'gold']],amount)+
  `<p class="sub">目录在普通根之外补入 ${amount(r.extraSize)}。${r.low>r.high?'本行 low 比普通根大 '+amount(r.low-r.high)+'，切换前须确认。':'本行 low 比普通根小 '+amount(r.high-r.low)+'。'}</p></div>`
 }).join('');
 const tagged=DB.fixtures.filter(f=>(f.tags||'').split(' | ').some(t=>t.split('@')[0].endsWith('-'+key)));
 return `<div class="row"><h2>分类 ${one.cat}　/　条目 ${one.id}</h2>${pill('命中 '+one.hits+' 个槽位')}</div>
 <p>${one.cat>=120?'饰物':one.cat>=105?'衣物':'发型'}　·　${rows.length} 个目录候选　·　按分类与编号统计命中</p>
 ${rows.length>1?note('两个候选共享同一组命中数。A 取按来源表名排序的首项，B 取末项。实际选表顺序仍待对照。'):''}
 ${one.id===0&&!one.dummy?note('此处编号 0 指向模型。以编号为零作为判空条件会漏掉这类条目。'):''}
 ${body}
 ${tagged.length?`<h3>具有这个测试特征的原厂样本</h3><div class="links">${tagged.map(x=>test(x.ref)).join('')}</div>`:''}
 <h3>字节统计的边界</h3><p class="sub">按容器里的普通或 low 根预加载范围，加目录关联纹理，去重后累加对象记录和 Texture2D 的外置图像流。图像已包含在合计中。未计游戏运行时生成的对象与其他部件。</p>
 <div class="links"><a href="data/items.csv">641 行目录核对 CSV →</a><a href="../engine-study/data/catalog.csv">同号候选差异 →</a></div>`
}
function browse(kind,requested){
 const isPack=kind==='package', data=isPack?[...packs.keys()]:[...types.keys()],current=data.includes(requested)?requested:(isPack?first:'101/0');
 const filters=isPack?[['all','全部内容包'],['diff','清单出边多于外部表'],['cycle','清单成环'],['scene','流式场景'],['char','角色资源'],['nom','未被根清单登记']]:[['all','全部分类与编号'],['zero','编号 0 指向模型'],['dup','目录有多个候选'],['add','需补入目录纹理'],['bigger','low 体积较大'],['double','同包同名根'],['dummy','占位根']];
 const prev=window.browseState?.kind===kind?window.browseState:{kind,q:'',f:'all'};
 const matches=k=>{
  const q=prev.q.trim().toLowerCase().replaceAll('\\','/').split(/\s+/),p=packs.get(k),items=types.get(k);
  const text=isPack?k+' '+p.registry:k+' '+items.map(x=>x.bundle+' '+x.table+' '+x.manifest).join(' ');
  if(!q.every(t=>text.toLowerCase().includes(t)))return false;
  if(prev.f==='all')return true;
  if(isPack)return {diff:p.m>p.e,cycle:p.mc,scene:p.scene,char:k.startsWith('chara/'),nom:!p.registry}[prev.f];
  return items.some(x=>({zero:x.id===0&&!x.dummy,dup:items.length>1,add:x.extra>0,bigger:x.low>x.high,double:x.roots>1,dummy:x.dummy}[prev.f]));
 };
 if(!matches(current)){prev.q='';prev.f='all'}
 window.browseState=prev;
 $('view').innerHTML=`<div class="page"><section class="searchpane"><h2>${isPack?'查找资源包':'查找物品'}</h2><label class="field">${isPack?'包名、路径或清单名':'分类 / 编号、包名或来源表'}<input id="query" type="search" autocomplete="off" placeholder="${isPack?'例如 co_top':'例如 101/0'}" value="${enc(prev.q)}"></label><div style="margin:10px 0">${select('filter','筛选条件',filters,prev.f)}</div><div class="navrow"><span id="count" role="status"></span><button id="earlier">上一页</button><button id="later">下一页</button></div><div id="matches"></div></section><section id="detail"></section></div>`;
 const chunk=24;
 let page=0,selected=current;
 function details(){
  $('detail').innerHTML=selected?(isPack?packagePage(selected):itemPage(selected)):'<h2>没有匹配项</h2><p>可清空搜索框或切换筛选条件。</p>';
 }
 function fill(start=false){
  let list=data.filter(matches);
  if(start)page=Math.max(0,Math.floor(list.indexOf(selected)/chunk));
  const n=Math.max(1,Math.ceil(list.length/chunk));page=Math.min(n-1,Math.max(0,page));
  $('count').textContent=list.length+' 项　'+(page+1)+' / '+n;
  $('earlier').disabled=!page;$('later').disabled=page+1>=n;
  if(!list.includes(selected)){selected=list[0];details()}
  $('matches').innerHTML=list.slice(page*chunk,page*chunk+chunk).map(k=>{
    const p=packs.get(k),rs=types.get(k);
    const sub=isPack?`${units(p.size)} · ${p.m} 条清单出边 · ${p.e} 条外部引用`:`${rs[0].hits} 槽 · ${rs.length} 候选 · ${rs[0].dummy?'占位':rs[0].roots>1?'同包同名':units(rs[0].high)}`;
    return `<a class="choice" ${selected===k?'aria-current="true"':''} href="#${kind}/${encodeURIComponent(k)}"><span>${enc(k)}</span><small>${sub}</small></a>`
  }).join('');
  const box=$('matches');box.scrollTop=0;
  const active=box.querySelector('[aria-current]');
  if(active)box.scrollTop=Math.max(0,active.getBoundingClientRect().top-box.getBoundingClientRect().top-50);
 }
 $('query').oninput=e=>{prev.q=e.target.value;page=0;fill()};
 $('filter').onchange=e=>{prev.f=e.target.value;page=0;fill()};
 $('earlier').onclick=()=>{page--;fill()};$('later').onclick=()=>{page++;fill()};
 $('matches').onclick=e=>{
  let a=e.target.closest('a');if(a&&a.hash===location.hash){e.preventDefault();browse(kind,requested)}
 };
 details();fill(true)
}


function swap(requested){
 const keys=DB.switches.map(v=>v.src+'~'+v.dst),cur=DB.switches[Math.max(0,keys.indexOf(requested))];
 const ref=cur.src.split('-')[0],id=cur.src.slice(-1)+cur.dst.slice(-1);
 const pick=DB.fixtures.filter(x=>x.ref.startsWith('C')).map(x=>[x.ref,x.ref+'  ·  组 '+x.path.split('/')[1]+'  /  '+x.path.split('/').pop()]);
 const dirs=['12','13','21','23','31','32'].map(s=>[s,'第 '+s[0]+' 套　→　第 '+s[1]+' 套']);
 const l=looks.get(cur.src),r=looks.get(cur.dst);
 const length=Math.max(cur.start,cur.end),frac=cur.retain/cur.end;
 const band=(name,total,a,b,tone)=>`<div class="chartlabel"><span>${name}</span><b>${units(total)}</b></div><div class="track tall"><span style="width:${100*a/length}%"></span><span class="${tone}" style="width:${100*b/length}%"></span></div>`;
 const col=x=>`<div class="preview"><div class="row"><h3>${x.ref}　·　${x.group}</h3>${pill(x.options+' 种选择')}</div>${chart([['预加载',x.main,'blue'],['补齐目录纹理',x.high],['low 与目录纹理',x.low,'gold']],units,Math.max(l.high,r.high,l.low,r.low))}<p class="sub">普通根所有选表组合的区间为 ${units(x.minimum)} 至 ${units(x.maximum)}。</p></div>`;
 $('view').innerHTML=`<section><div class="row"><h2>同一人物的两套搭配</h2>${pill('40 张人物卡 · 240 个方向')}</div><div class="controls search">${select('person','原厂样本',pick,ref)}${select('direction','切换方向',dirs,id)}</div>
 <div class="links">${link('swap',cur.dst+'~'+cur.src,'反向检查 ⇄')}${test(ref)}<a href="data/switches.csv">全部切换 CSV ↗</a></div></section>
 <div class="grid"><section><div class="row"><h2>${cur.src} → ${cur.dst}</h2>${pill('普通根 · 方案 A')}</div>
 ${metrics([[cur.newpkgs,'新增直接包'],[fmt(cur.more),'新增候选对象'],[(100*frac).toFixed(1)+'%','目标字节复用率']])}
 ${band('切换前　·　共用与退出',cur.start,cur.retain,cur.remove,'blue')}${band('切换后　·　共用与新增',cur.end,cur.retain,cur.add,'gold')}
 <div class="links">${pill('共用 '+units(cur.retain))}${pill('退出 '+units(cur.remove),'steel')}${pill('新增 '+units(cur.add),'warn')}</div>
 ${note(cur.noNew&&cur.everyAdd?'所有选表组合都没有新增直接包，但都需要新增对象。应当按对象比对前后差集。':'在所有 '+cur.options+' 种选表组合中，新增量的最小值和最大值分别为 '+units(cur.minimum)+' 和 '+units(cur.maximum)+'。')}
 <p>两套同时保留时，对象和纹理流并集为 <strong>${units(cur.both)}</strong>。释放旧搭配时，共用对象仍被新搭配引用。仅依据包的开关状态无法判断对象是否已经就绪。</p>
 <h3>按方案 A 分解</h3>
 ${tbl(['指标',cur.src,cur.dst],[['非占位槽',l.slots,r.slots],['直接包数',l.primary,r.primary],['纹理数',l.textures,r.textures],['图像数据',units(l.images),units(r.images)],['网格对象',units(l.mesh),units(r.mesh)],['逐槽累加会多计',units(l.repeated),units(r.repeated)]])}</section>
 <section><h2>目录纹理增加了多少</h2><p class="sub">按普通根或 low 根取预加载范围，两者都并入同一组目录纹理。根名称不能单独证明运行时质量档位。</p>${col(l)}${col(r)}
 <div class="links">${link('budget',cur.src+'~'+cur.dst,'估算这次换装的图像存储 →')}</div>
 </section></div>
 <section><h2>如何解读</h2><p>统计衣物、发型和饰物。主包与目录列引用的纹理包构成直接包。A 取每个同号键按来源表排序的首项，B 取末项。枚举区间允许不同键分别选择，同一键跨搭配始终一致。</p><p>没有模拟人物基础、面妆、物理、贴图合成与延后释放，表中没有真实读盘量或运行峰值。</p></section>`;
 const change=()=>{const c=$('person').value,s=$('direction').value;location.hash='swap/'+c+'-'+s[0]+'~'+c+'-'+s[1]};
 $('person').onchange=change;$('direction').onchange=change
}


function gpuBytes(hist,cap,block,mip){
 let total=0;
 for(let [w,h,n]of hist){
  while(Math.max(w,h)>cap){w=Math.max(1,w>>1);h=Math.max(1,h>>1)}
  for(;;){
   total+=n*(block?16*Math.ceil(w/4)*Math.ceil(h/4):4*w*h);
   if(!mip||w===1&&h===1)break;
   w=Math.max(1,w>>1);h=Math.max(1,h>>1)
  }
 }
 return total
}
const uniqueBy=(arr,f)=>[...new Map(arr.map(x=>[f(x),x])).values()];
const sets=uniqueBy(DB.outfits,x=>x.group),pairs=uniqueBy(DB.switches,x=>x.left+'~'+x.right);
const swapKey=x=>x.src+'~'+x.dst;
function budgets(requested){
 const special=DB.switches.find(x=>swapKey(x)===requested);
 const groupOptions=[['set','54 套去重搭配'],['switch','60 个去重切换并集'],['all','245 套原始记录']];
 if(special)groupOptions.unshift(['specific',special.src+' → '+special.dst]);
 $('view').innerHTML=`<section><div class="row"><h2>浏览器的纹理预算</h2>${pill('容量模型 · 不含 GPU 实测')}</div>
 <p>用衣物、发型、饰物涉及的纹理数量与尺寸试算。比较换装时旧搭配暂留的影响，按设备能力选择需要验证的设置。</p>
 <div class="controls">
 ${select('scope','统计范围',groupOptions,special?'specific':'set')}
 ${select('base','候选根与来源',[['hiA','普通根 · A'],['hiB','普通根 · B'],['loA','low 根 · A'],['loB','low 根 · B']],'hiA')}
 ${select('cap','长边上限',[512,1024,2048,4096].map(n=>[n,n+' px']),1024)}
 ${select('pixel','容量模型',[['rgba','RGBA8'],['block','4×4 块 · 16 字节']],'rgba')}
 ${select('mip','多级纹理',[['1','完整层级'],['0','仅第 0 层']],'1')}
 <label class="field">假设图像预算 MiB<input id="limit" type="number" min="1" step="1" max="65536" value="256"></label>
 </div></section><div id="summary" aria-live="polite" style="margin-top:15px"></div>
 <section><h2>模型假设</h2><p>先在每套或每对搭配内部去重，按长边上限逐级将宽高减半，向下取整，最小 1 像素。RGBA8 每像素 4 字节。块格式每个 4×4 像素块占 16 字节，宽高分别向上取整。完整层级计算到 1×1。统计使用升序第 ⌈比例 × 样本数⌉ 项。</p>
 <p>256 MiB 是可调整的测试输入。选表 A 或 B 采用来源表名排序的首项或末项。基础头身、合成目标、其他纹理、解码缓存、几何、驱动开销与显存对齐均未计入。块格式能否使用取决于设备与制作流程。不能把这里的数值当成整个人物的实测显存。</p>
 <div class="links"><a href="data/budgets.csv">192 个统计方案 CSV →</a><a href="data/dimensions.json">尺寸频数 JSON →</a>${special?link('swap',swapKey(special),'返回这次切换 →'):''}</div></section>`;
 function refresh(){
  const cap=+$('cap').value,base=$('base').value,block=$('pixel').value==='block',mip=$('mip').value==='1',scope=$('scope').value;
  const limit=Number($('limit').value);
  if(!Number.isInteger(limit)||limit<1||limit>65536){$('summary').innerHTML='<section>图像预算须为 1 至 65,536 MiB 的整数。</section>';return}
  const src={set:sets,switch:pairs,all:DB.outfits,specific:[special]}[scope],one=src.length===1;
  const sizing=(c,b=block)=>src.map(sample=>({sample,val:gpuBytes(DB.dimensions[sample[base]],c,b,mip)})).sort((a,b)=>a.val-b.val);
  const pick=(items,p)=>items[Math.ceil(p*items.length)-1].val;
  const ordered=sizing(cap),over=ordered.filter(x=>x.val>limit*1048576).length;
  const data=[512,1024,2048,4096].map(c=>[c,pick(sizing(c),.95),sizing(c).filter(x=>x.val>limit*1048576).length]);
  const cost=x=>M(pick(ordered,x));
  const metricsList=one?[[cost(1),'图像存储 MiB'],[limit,'预算 MiB'],[over?'超出':'未超出','模型判断']]:[[cost(.5),'P50 MiB'],[cost(.95),'P95 MiB'],[cost(1),'最大 MiB'],[over+' / '+src.length,'超过假设预算']];
  const line=one?'本次切换并集':'P95';
  $('summary').innerHTML=`<div class="grid"><section><div class="row"><h2>${one?'两套同时驻留':'理论图像存储'}</h2>${pill(cap+' px · '+(block?'块格式':'RGBA8'))}</div>
  ${metrics(metricsList)}<h3>长边上限与${line}</h3>
  ${chart(data.map(([c,n])=>[c+' px',n,c===cap?'':'blue']))}
  <p class="sub">若原始长边已小于上限，保持原尺寸。上限加倍时，存储量与图像原始尺寸分布有关。</p></section>
  <section><h2>相同尺寸下的格式比较</h2>${chart([['RGBA8 · '+line,pick(sizing(cap,false),.95),'blue'],['块格式 · '+line,pick(sizing(cap,true),.95)]])}
  <h3>各分辨率下的预算检查</h3>
  ${tbl(['上限',line,'超预算数'],data.map(([c,n,x])=>[c+' px',units(n),x+' / '+src.length]))}
  <p class="sub">${one?'单次选择独立计算，不使用分位数。':'仅统计所选范围，P50、P95 使用最近秩法。'}</p></section></div>`
 }
 for(const id of ['scope','base','cap','pixel','mip','limit'])$(id).oninput=refresh;
 refresh()
}


function label(token,card){
 const [tag,at]=token.split('@');
 if(tag==='face51'||tag==='face52')return '面部数组 '+tag.slice(4)+' 项，检查未编辑另存';
 if(tag.startsWith('cover-'))return '搭配 '+at+' 的覆盖表非空，检查切回后基础值';
 if(tag==='fk-off')return '搭配 '+at+' 中 FK 已关闭但骨骼列表非空，检查数据保留';
 if(tag==='object-change')return '无新增直接包仍需新对象　'+at.split(',').map(q=>link('swap',card+'-'+q[0]+'~'+card+'-'+q[2],q[0]+' → '+q[2])).join('、');
 const [type,key]=tag.split('-');
 return {zero:'有效零编号',dup:'重复目录键',low:'low 字节数更大',diff:'重复键且顶点流不同'}[type]+'　'+item(key)+'　·　搭配 '+at
}
function tests(ref){
 const state=cards.has(ref)?ref:'';
 const choices=[['core','基础集 · 8 份'],['extended','扩展集 · 14 份'],['all','所有样本 · 165 份']];
 if(state)choices.unshift(['single','指定样本 · '+ref]);
 $('view').innerHTML=`<section><div class="row"><h2>从原厂样本开始验收</h2>${pill('只列路径 · 不含原卡')}</div>
 <p>基础集覆盖 14 个指定条件，扩展集覆盖 26 个。两组分别按最少文件数计算。有多种同样少的选法，两组成员不完全相同。进入游戏前可先在独立副本上完成空白另存和单项变化对照。</p>
 <div class="links"><a href="../engine-study/compare/index.html">双卡差异检查 →</a><a href="../engine-study/data/acceptance.csv">22 项验收清单 →</a><a href="data/fixtures.csv">所有样本索引 →</a></div>
 <div class="controls search"><label class="field">按编号、原厂文件名或特征筛选<input id="findcase" type="search" placeholder="例如 C001、101/0、face51"></label>${select('group','样本范围',choices,state?'single':'core')}</div>
 <p id="result" class="sub" aria-live="polite"></p><div id="cases"></div></section>`;
 function refresh(){
  const q=$('findcase').value.toLowerCase().trim(),g=$('group').value;
  const rows=DB.fixtures.filter(r=>(g==='single'?r.ref===state:g==='all'||r[g])&&[r.ref,r.tags,r.path].join(' ').toLowerCase().includes(q));
  $('result').textContent=rows.length+' 份文件。路径相对于游戏根目录。搭配从 1 起计，槽与参数保留原编号。';
  $('cases').innerHTML=rows.map(r=>`<div class="testrow"><div class="row"><h3>${r.ref}　·　${r.ref[0]==='C'?'人物卡':'服装卡'}</h3><div>${r.core?pill('基础集'):''} ${r.extended?pill('扩展集','steel'):''}</div></div><code>${enc(r.path)}</code>
  ${r.tags?'<ul>'+r.tags.split(' | ').map(t=>'<li>'+label(t,r.ref)+'</li>').join('')+'</ul>':'<p>本次未标记特征。</p>'}
  ${r.ref[0]==='C'?'<div class="links">'+link('swap',r.ref+'-1~'+r.ref+'-2','分析同卡切换 →')+'</div>':''}</div>`).join('')
 }
 $('findcase').oninput=refresh;$('group').onchange=refresh;refresh()
}


function evidence(){
 const list=[['summary.json','汇总与分位数','依赖、条目、样本和最少测试集'],['packages.csv','内容包','1,205 行 · Path 相对 abdata'],['edges.csv','依赖关系','304 对 · 四处记录逐项核对'],['items.csv','物品候选','641 行 · 同号键保留来源表'],['outfits.csv','搭配','245 条 · A / B 与枚举区间'],['switches.csv','切换','240 条 · 旧套与新套的交集和差集'],['budgets.csv','图像预算','192 组 · 容量按字节保存'],['dimensions.json','尺寸频数','各行依次为宽、高、数量'],['fixtures.csv','验证样本','165 份 · 仅记录原厂相对路径与特征'],['cross-check.json','第二读取器核对','10 个包 · 对象、预加载与纹理元数据']];
 $('view').innerHTML=`<section><h2>从哪里开始核验</h2><p>这里的计量只覆盖本机 Windows x64 安装中的 abdata 和 DefaultData 女性样本。查单个物品时，先按分类和编号找到所有候选，再检查主包与纹理来源。方法登记以底层研究的正式索引为准。</p>
 <div class="data-list">${list.map(([f,t,d])=>`<a href="data/${f}"><b>${t}　↗</b><small>${d}</small><small class="mono">${f}</small></a>`).join('')}</div></section>
 <div class="grid"><section><h2>可以确认什么</h2><ul><li>46 份清单、1,205 个包、1,233 份序列化文件和 843,973 条对象记录，已与先前安装索引核对。</li><li>348 个角色包中发现 4,695 份 Texture2D 记录，其中 4,694 份图像使用外置流，一份内嵌。每份的长度和边界均已检查。</li><li>目录的 641 行中，12 行指向占位对象，1 行同包重名，628 行可对比普通与 low 根。共 8 行 low 更大。合计包含对象表指向的序列化数据与外置图像流。</li></ul>
 <h3>加载管理的静态入口</h3><p>部件装配、材质和贴图相关方法引用 <a href="../engine-study/index.html#call/7147">登记资源包</a>。<a href="../engine-study/index.html#call/7148">批次收尾</a> 同时引用卸载入口与 Release。条件、时序和实际释放范围仍须另测。</p></section>
 <section><h2>仍需运行验证</h2><ul><li>根清单 304 对中，有 96 对不在序列化外部表直接出现，其中 6 对可沿外部表间接到达。</li><li>身体包有一个本地对象编号未命中对象表，共出现四次，其中一次在女性身体根的预加载范围内。搭配估算使用的目录根没有命中这一缺口。</li><li>同包同名的 ${item('123/4')} 未进入本批搭配。实际选择可能依赖完整路径、来源表或其他运行条件。</li><li>体积不能说明画面质量。还需核对贴图混合、延后加载、停用对象、物理、插件与显存回收。</li></ul>
 <div class="links"><a href="README.md">复核流程 →</a><a href="tools/atlas.py">统计脚本 →</a></div></section></div>`;
}
function route(){
 const [kind,id='']=location.hash.slice(1).split(/\/(.*)/);
 let key='';try{key=decodeURIComponent(id)}catch{}
 const pages={overview:home,package:k=>browse('package',k),item:k=>browse('item',k),swap,budget:budgets,tests,data:evidence};
 const name=Object.hasOwn(pages,kind)?kind:'overview';
 const current=document.body.dataset.panel,top=window.scrollY;
 if(name!==current)window.browseState=null;
 $('view').innerHTML='';
 if(name==='overview')$('view').innerHTML=home();else pages[name](key);
 document.body.dataset.panel=name;
 document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+name)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
 if(name===current&&innerWidth>960)window.scrollTo(0,Math.min(top,$('view').offsetTop));
 else if(name===current&&['package','item'].includes(name)&&$('detail'))$('detail').scrollIntoView();
 else window.scrollTo(0,0)
}
addEventListener('hashchange',route);route();

