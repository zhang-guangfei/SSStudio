import {slotName} from '../../Core/Shared/document.mjs'

const esc=s=>String(s??'').replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[v]))
const size=n=>n>=1024*1024?(n/(1024*1024)).toFixed(2)+' MiB':(n/1024).toFixed(1)+' KiB'
const exact=(n,unit='')=>Number(n).toLocaleString('zh-CN',{maximumSignificantDigits:5})+unit
const token=(s,n=14)=>'<code title="'+esc(s)+'">'+esc(String(s).slice(0,n))+'</code>'
const tag=(s,type='')=>'<span class="tag '+type+'">'+esc(s)+'</span>'
const figure=(name,n)=>'<div><dt>'+esc(name)+'</dt><dd>'+esc(n)+'</dd></div>'
const names={front:'正面',right:'右侧',back:'背面',angle:'斜面',head:'头部'}
const viewName=(id,c)=>names[id]||c.doc.expressions?.find(e=>'expression-'+e.id===id)?.name||id

function renderer(c,part,r,materials){
 const {info}=c.models.get(part.slot)
 const draw=r.meshes.map(i=>info.meshes[i])
 const count=k=>draw.reduce((s,v)=>s+v[k],0)
 const slots=r.materials.map(({id,slot,index,source})=>{
  const mat=materials.get(id)
  if(!mat)return '<div class="mat"><b>槽 '+slot+' · '+esc(info.materials[index]||'内嵌材质')+'</b>　沿用模型材质 '+esc(source?.status||'')+'</div>'
  const table=mat.properties.slots.map(({slot,texture})=>{
   const used=mat.origins.filter(o=>o.inputs.some(i=>i.property===slot))
   const origin=texture.file??({null:'空引用',builtin:'引擎内置'}[texture.status]||texture.status)
   const result=used.map(o=>o.inputs.find(i=>i.property===slot))
   const formats=[...new Set(result.map(s=>s.width+' × '+s.height+' · '+s.colorSpace+' · UV'+s.sampler.uv))]
   const stamps=used.map(o=>token(o.id,10)).join(' ')
   return '<tr><td data-heading="属性"><code>'+esc(slot)+'</code></td><td data-heading="源纹理">'+esc(origin)+
    (texture.file?'<small><code>'+esc(texture.fileID)+'</code></small>':'')+'</td><td data-heading="尺寸与采样">'+
    esc(formats.join(' / ')||(texture.file?'未映射':'—'))+'</td><td data-heading="摘要">'+(stamps||'—')+'</td></tr>'
  }).join('')
  return '<div class="mat"><h4>槽 '+slot+' · '+esc(mat.name)+' '+tag(mat.edit.role)+'</h4><p>'+esc(mat.source.key)+' · '+token(id,35)+'</p>'+
   (table?'<div class="scroll"><table><thead><tr><th>材质属性</th><th>源纹理</th><th>尺寸与采样</th><th>内容摘要</th></tr></thead><tbody>'+table+'</tbody></table></div>':'')+'</div>'
 }).join('')
 const status=r.enabled?(c.doc.parts.find(p=>p.slot===part.slot).visible?'显示':'部件隐藏'):'节点关闭'
 return '<details class="part" data-slot="'+esc(part.slot)+'"><summary><span class="arr">›</span><span><b>'+esc(slotName(part.slot))+'　'+esc(r.path)+'</b><small>'+esc(part.id)+' · '+esc(r.mesh.file)+'</small></span>'+
  tag(status,status==='显示'?'good':'')+'</summary><div class="part-body"><p>入口　'+esc(part.entry)+'　组件　<code>'+esc(r.id)+'</code></p>'+
  '<p>网格　'+esc(r.mesh.name||r.mesh.file)+'　<code>'+esc(r.mesh.fileID)+'</code>　GLB 节点 '+r.node+'　'+token(part.model,16)+'</p>'+
  '<div class="facts">'+[tag(part.attachment.type),tag(exact(count('vertices'))+' 顶点'),tag(exact(count('triangles'))+' 三角面'),
   tag((r.binding?.joints?.length??0)+' 关节'),tag(Math.max(...draw.map(m=>m.uv.length))+' 套 UV')].join('')+'</div>'+slots+'</div></details>'
}

export function reviewHTML(c,qa,views,bytes){
 const title=c.doc.name
 const rev=c.revision,base='../../registry/releases/'+rev+'/',images='../comparison/'+rev+'/'
 const materials=new Map(c.materials.map(m=>[m.id,m]))
 const rows=c.instances.flatMap(p=>p.renderers.map(r=>renderer(c,p,r,materials)))
 const models=[...c.models.values()]
 const links=[['来源清单','../../source/manifests/'+rev+'.json'],['部件索引',base+'assets.json'],
  ['映射',base+'mappings.json'],['依赖',base+'dependencies.json'],['技术校验',rev+'.json'],
  ['机位与接缝','../comparison/'+rev+'.json']]
 const controls=views.map(({id},i)=>'<button type="button" data-background="'+esc(views[i].background)+'" data-image="'+images+esc(id)+'.png" aria-pressed="'+(!i)+'">'+esc(viewName(id,c))+'</button>').join('')
 const count=kind=>[...c.assets.values()].filter(a=>a.kind===kind).length
 const facts=[['源文件',c.manifest.files.length],['逻辑部件',c.instances.length],['独立模型',count('model')],['独立贴图',count('texture')],
  ['渲染器',rows.length],['三角面',qa.content.triangles],['运行骨骼',qa.content.bones],['形态通道',qa.content.morphs]]
 const checks=[
  ['L0 – L2','来源和文件',c.manifest.files.length+' 个来源已登记，运行包校验通过。'],
  ['L3','几何与蒙皮','最大静置偏差 '+exact(Math.max(...models.map(m=>m.validation.maximumSourceErrorMeters))*1000,' 毫米')+
   '。权重总和与 1 的最大差为 '+exact(Math.max(...models.map(m=>m.validation.maxWeightError)))+'。'],
  ['L4','骨架与接缝',qa.seams.length?qa.seams.length+' 组指定顶点对通过。最大间距增量 '+
    exact(Math.max(...qa.seams.map(s=>s.maximumIncreaseMeters))*1000,' 毫米')+'。':'已装配。没有指定接缝测量点。'],
  ['L5','参数与动作',qa.parameters+' 个参数，'+qa.bindings+' 条联动，'+qa.expressions+' 个表情，已抽查 '+qa.clips+' / '+qa.clipCount+' 段动作。'],
  ['L6','画面对照','已保存 '+views.length+' 个视图。仍需匹配的参考图和人工评价。'],
  ['L7','格式回读','PNG 卡片一致，GLB 校验 '+qa.exchange.errors+' 错误、'+qa.exchange.warnings+' 警告。'+(qa.exchange.objBytes?'OBJ 回读通过。':'已跳过大模型 OBJ 检查。')]
 ]
 const template=page()
 const inserts={title:esc(title),background:views[0].background,rev:token(rev,16),project:esc(c.manifest.projectVersion),bytes:size(bytes),front:images+'front.png',
  controls,facts:facts.map(([s,n])=>figure(s,exact(n))).join(''),rows:rows.join(''),total:rows.length,
  links:links.map(([label,url])=>'<a href="'+url+'">'+label+' ↗</a>').join(''),
  checks:checks.map(([num,name,detail])=>'<li><span>'+num+'</span><b>'+name+'</b><span>'+detail+'</span></li>').join(''),
  warnings:c.warnings.length?'<details class="notes"><summary>'+c.warnings.length+' 条转换提示</summary><ul>'+c.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul></details>':''}
 return template.replace(/@@([a-z]+)@@/g,(_,key)=>String(inserts[key]))
}
function page(){return `<!DOCTYPE html>
<html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'">
<title>@@title@@ · SSS 转换检查</title>
<style>
:root{font:15px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;color:#19354c;background:#f0f5f9;--muted:#63798c;--edge:#dae5ed;--teal:#007b73}
*{box-sizing:border-box}body,h1,h2,h3,h4,p,figure,dd,dl,ol{margin:0}body{overflow-wrap:anywhere}
header{background:white;border-bottom:1px solid var(--edge)}
nav,main{width:min(1120px,92%);margin:auto}
nav,.line,summary,.facts,.links,.views{display:flex;align-items:center;gap:10px}
nav{min-height:62px;font-size:14px}nav strong{font-size:20px;letter-spacing:-.8px}nav i{font-style:normal;color:var(--teal)}nav .sect{padding-left:18px;margin-left:10px;border-left:1px solid var(--edge)}
nav code,.grow{margin-left:auto}main{padding:28px 0 56px}section,figure,article{border:1px solid var(--edge);background:white;border-radius:16px;min-width:0}
section,article{padding:25px 28px}section{margin-top:22px}
h1{font-size:clamp(25px,4vw,36px);letter-spacing:-.7px;line-height:1.18;margin:10px 0}h2{font-size:19px}h4{font-size:15px}
.hero{display:grid;grid-template-columns:minmax(315px,40%) 1fr;gap:20px}figure{display:flex;flex-direction:column;overflow:hidden}
.viewer{background:@@background@@;position:relative;min-height:260px;flex:1}img{width:100%;height:100%;object-fit:contain;position:absolute;display:block}
.views{justify-content:center;flex-wrap:wrap;gap:3px;padding:9px}
button,input{font:inherit;color:inherit;border:1px solid var(--edge);border-radius:8px;background:white;padding:8px 13px;min-width:0}
button{cursor:pointer;font-size:14px;line-height:1.35}button:hover,button[aria-pressed=true]{background:#e6f8f5;color:var(--teal);border-color:#abe2db}
input:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
.views button{border-color:transparent;padding:7px 10px;font-size:13px}
p,dt,small,.line span,nav .sect{color:var(--muted)}small{display:block}dt,p,small,.line span{font-size:13px}code{font:13px/1.6 Consolas,monospace}
.tag{display:inline-block;border-radius:6px;padding:3px 8px;background:#edf3f7;color:#466178;font-size:12px;white-space:nowrap}.good{background:#def5ee;color:#007265}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:16px 12px;border-block:1px solid var(--edge);padding:20px 0;margin:20px 0}
dd{font-weight:600;font-size:23px;line-height:1.25;font-variant-numeric:tabular-nums}a{color:var(--teal);text-decoration:none;font-size:13px}a:hover{text-decoration:underline}
.links,.facts,.line{flex-wrap:wrap}.links{gap:6px 18px;margin-top:10px}
.search{display:flex;gap:10px;margin:15px 0}.search input{flex:1}
.part{border-top:1px solid var(--edge)}summary{cursor:pointer;list-style:none;padding:14px 0}summary::-webkit-details-marker{display:none}
summary span:nth-child(2){flex:1;min-width:0}.arr{font-size:22px;color:var(--teal)}details[open] summary .arr{transform:rotate(90deg)}
.part-body{padding:0 0 20px 20px}.part-body p{margin:4px 0}
.facts{margin:10px 0}.mat{background:#f6f9fc;border-radius:10px;padding:14px 16px;margin-top:10px}
.scroll{overflow:auto}table{border-collapse:collapse;text-align:left;width:100%;font-size:13px;margin-top:10px}td,th{padding:8px 10px 8px 0;border-top:1px solid #dce5ed;vertical-align:top}th{color:var(--muted);font-weight:500}
ol{padding:0;list-style:none;margin-top:15px}ol li{display:grid;grid-template-columns:79px 142px 1fr;border-top:1px solid var(--edge);padding:12px 0;font-size:14px}li span:first-child{color:var(--teal);font-weight:600}
.notes{padding:0 14px;background:#fff6e2;border-radius:10px;margin-top:8px;color:#845908;font-size:14px}.notes summary{padding:10px 0}.notes ul{margin:0;padding:0 6px 10px 20px}
footer{text-align:center;padding-top:20px;color:var(--muted);font-size:13px}
@media(max-width:860px){.hero{grid-template-columns:1fr}.viewer{height:340px;flex:none}.hero article{order:-1}main{padding-top:16px}.hero{gap:12px}section,article{padding:18px}section{margin-top:12px}}
@media(max-width:540px){.stats{grid-template-columns:repeat(2,1fr);gap:10px;margin:14px 0;padding:14px 0}dd{font-size:19px}nav code{display:none}.search{flex-wrap:wrap}.search input{flex-basis:100%}.part-body{padding-left:0}.mat{padding:10px}.viewer{height:290px}ol li{grid-template-columns:80px 1fr}ol li span:last-child{grid-column:1/-1}table,tbody,tr{display:block}thead{display:none}tr{padding:9px 0;border-top:1px solid var(--edge)}
td{display:grid;grid-template-columns:76px minmax(0,1fr);border:0;padding:1px 0}td small{grid-column:2}
td::before{content:attr(data-heading);color:var(--muted)}.views button{padding-inline:7px}summary{gap:6px}}
</style>
<header><nav><svg width="28" height="28" viewBox="0 0 28 28" fill="#00867d"><path d="M14 1 27 8 14 15 1 8Z"/><path d="M1 11 13 17 13 27 1 20Z" fill="#22bcae"/><path d="M27 11 15 17 15 27 27 20Z" fill="#146179"/></svg><strong>chara<i>Auto</i></strong><span class="sect">资产转换检查</span>@@rev@@</nav></header>
<main>
<div class="hero">
<figure><div class="viewer"><img id="preview" src="@@front@@" alt="正面"><div></div></div><div class="views">@@controls@@</div></figure>
<article><span class="tag good">技术校验通过</span> <span class="tag">画面对照待确认</span>
<h1>@@title@@</h1><p>来源版本　@@project@@　 ·　运行包　@@bytes@@</p>
<dl class="stats">@@facts@@</dl><p>查看本版登记文件</p><div class="links">@@links@@</div>
</article></div>
<section><div class="line"><h2>部件与来源</h2><span id="count" aria-live="polite">@@total@@ 个渲染器</span></div>
<div class="search"><input type="search" id="query" placeholder="搜索部件、模型、材质、贴图或 fileID" aria-label="查找引用"><button id="expand">展开全部</button><button id="clear">重置</button></div>
<div id="parts">@@rows@@</div><p id="empty" hidden>当前版本没有匹配的渲染器。</p></section>
<section><h2>技术校验</h2><ol>@@checks@@</ol>@@warnings@@</section>
<footer>SSS · 本页显示当前版本的装配和数值检查，角色身份与画面还原仍需单独核对。</footer>
</main>
<script>
const query=document.querySelector('#query'),items=[...document.querySelectorAll('.part')];
const texts=items.map(i=>(i.textContent+' '+[...i.querySelectorAll('[title]')].map(e=>e.title).join(' ')).toLowerCase()),expand=document.querySelector('#expand');
function filter(){
 const q=query.value.toLowerCase().trim();
 let found=0;
 items.forEach((item,i)=>{
  item.hidden=!texts[i].includes(q);
  if(!item.hidden){item.open=!!q||!found;found++}
 });
 document.querySelector('#count').textContent=found+' / '+items.length+' 个渲染器';
 document.querySelector('#empty').hidden=!!found;
 expand.textContent=items.some(i=>!i.hidden&&!i.open)?'展开全部':'收起全部'
}
query.addEventListener('input',filter);
document.querySelector('#clear').onclick=()=>{query.value='';filter();query.focus()};
expand.onclick=()=>{const open=items.some(i=>!i.hidden&&!i.open);for(const i of items)if(!i.hidden)i.open=open;expand.textContent=open?'收起全部':'展开全部'};
for(const d of items)d.addEventListener('toggle',()=>{expand.textContent=items.some(i=>!i.hidden&&!i.open)?'展开全部':'收起全部'});
const preview=document.querySelector('#preview'),buttons=document.querySelectorAll('.views button');
for(const b of buttons)b.onclick=()=>{
 preview.src=b.dataset.image;preview.alt=b.textContent;preview.parentElement.style.backgroundColor=b.dataset.background;
 for(const item of buttons)item.setAttribute('aria-pressed',String(b===item))
};
filter();
</script>
</html>`}
