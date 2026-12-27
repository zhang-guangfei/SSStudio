import {esc,icon} from '../Components/icons.mjs';
import {btn} from './panels.mjs';
import {visibleSize} from '../../Automation/Validation/inspection.mjs';
import {params} from '../../IO/Cards/cards.mjs';
import {checkWorkspace} from '../../Automation/Validation/workspace-check.mjs';

const status={pass:'通过',fail:'异常',skip:'跳过'};
const symbols={pass:'CircleCheck',fail:'TriangleAlert',skip:'Minus'};
const date=report=>new Date(report.generated).toLocaleString('zh-CN',{hour12:false});
const total=(report,key)=>report.rows.filter(r=>r.status===key).length;
function reportFile(report){
 const entries=report.rows.map(row=>'<tr><td>'+status[row.status]+'</td><td>'+esc(row.name)+'</td><td>'+esc(row.summary)+
  row.issues.map(p=>'<p>'+esc([p.slot,p.message].filter(Boolean).join(' · '))+'</p>').join('')+'</td></tr>').join('');
 return new Blob(['<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>角色验证 · '+esc(report.name)+'</title><style>body{font:15px/1.6 system-ui;color:#234;max-width:960px;margin:4% auto;padding:15px;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:12px;border-bottom:1px solid #dee5eb}td p{color:#a43}th{background:#edf6f5}small{color:#456}</style>'+
  '<h1>'+esc(report.name)+' · 角色验证</h1><p>'+date(report)+' · '+Object.entries(status).map(([k,v])=>v+' '+total(report,k)).join(' · ')+'</p>'+
  '<table><thead><tr><th>结果</th><th>检查项</th><th>实际数据</th></tr></thead><tbody>'+entries+'</tbody></table>'+
  '<p>'+esc(report.scope)+'</p><small>装配摘要 '+esc(report.digest||'无')+'</small>'+
  '<details><summary>检查数据与原件清单</summary><pre style="white-space:pre-wrap">'+esc(JSON.stringify(report,null,2))+'</pre></details></html>'],{type:'text/html;charset=utf-8'})
}

function exportsHTML(state,start,receipt){
 const {doc,assembly}=state,ok=assembly.visible;
 const card=!!doc.card||doc.library?.id==='samples-0000'&&!!start?.svCard;
 const shape=params.every(({key})=>doc.values[key]>=0&&doc.values[key]<=1);
 const opt=(action,symbol,name,desc,enabled=ok,ref='')=>'<button class="ve-option" data-act="'+action+'" data-ref="'+ref+'"'+
  (enabled?'':' disabled')+'>'+icon(symbol,19)+'<span><b>'+name+'</b><small>'+desc+'</small></span>'+icon('ChevronRight',15)+'</button>';
 return '<section class="ve-surface"><h2>'+icon('Box',18)+'通用模型 <small>GLB 2.0 · 单文件，无需安装 charaAuto</small></h2>'+
  '<div class="ve-models"><article><h3>'+icon('Workflow')+'完整版</h3>'+
  '<p>保留当前着装、骨架、蒙皮、形态键和标准材质。可用表情和内嵌动作写成独立片段。</p>'+
  '<small>'+(assembly.motionLayer?.period&&!assembly.playing?'当前循环会烘焙为关键帧，包含已启用的衣物动态。':'需要衣物动态时，先到角色装配选择循环动作。')+'</small>'+
  btn('share-model','导出完整版','Download','full','primary wide',!ok)+'</article>'+
  '<article><h3>'+icon('Shrink')+'极简版</h3>'+
  '<p>固定当前姿势和表情，保留可见网格与基础色，去掉骨架、形态键和动画。</p>'+
  '<small>贴图最长边 512 像素。保留原面数，适合快速分享外观。</small>'+
  btn('share-model','导出极简版','Download','lite','wide',!ok)+'</article></div>'+
  '<p class="ve-hint">'+icon('Info',15)+'两档均使用通用材质。实时布料解算和专用着色器需由接收端另行实现。</p>'+
  (receipt?'<div class="ve-receipt">'+icon('CircleCheck')+'<span>'+esc(receipt.title)+
   '<small>'+esc(receipt.summary)+'</small>'+(receipt.clips.length?'<details><summary>动画片段 · '+receipt.clips.length+'</summary>'+
    receipt.clips.map(c=>'<code>'+esc(c)+'</code>').join('')+'</details>':'')+'</span></div>':'')+'</section>'+
  '<section class="ve-surface"><h2>'+icon('FileStack',18)+'人物卡与图像</h2><div class="ve-list">'+
  opt('save-original','FileImage','SVS 人物卡',card?'SVChara PNG · 参数和游戏款式编号':'先导入 SVS 底卡或使用内置角色',ok&&card)+
  opt('save-card','Copy','charaAuto 人物卡','PNG · 恢复装配，需对应资产')+
  opt('showcase','LayoutGrid','人物三视图','预览并保存正面、右侧、背面')+
  opt('capture','Camera','视口截图','PNG · 当前位置与视角')+'</div></section>'+
  '<section class="ve-surface"><h2>'+icon('Archive',18)+'工程与数据</h2><div class="ve-list">'+
  opt('save-pack','Package','完整移交包','ZIP · 含原件与人物卡')+
  opt('save-project','FileJson','装配单','JSON · 参数与资源编号',true)+
  opt('save-profile','SlidersHorizontal','参数与灯光','JSON · 可复用的联动配置',true)+
  opt('save-shape','ScanFace','形态参数',shape?'JSON · 97 项形态值':'缺少完整的 97 项形态值',shape)+
  opt('save-model','Triangle','静态 OBJ','当前变形与 UV，不含材质',ok,'obj')+
  opt('save-model','Box','基础 GLB','沿用原导出方式，不烘焙动作',ok,'glb')+
  '</div></section>'
}

function validationHTML(report,stale,issueOnly){
 const filter=report&&!stale&&report.rows.some(r=>r.issues.length);
 const rows=report?.rows.map((row,i)=>{
  if(issueOnly&&filter&&row.status!=='fail')return '';
  return '<li data-status="'+row.status+'">'+icon(symbols[row.status],16)+'<div><b>'+esc(row.name)+'</b>'+
   '<small>'+esc(row.summary)+'</small>'+row.issues.map((p,j)=>'<div class="ve-issue">'+esc(p.message)+
    btn('check-target','定位','',i+'-'+j,'link',stale)+'</div>').join('')+'</div><span>'+status[row.status]+'</span></li>'
 }).join('');
 const outcome=report?'<div class="ve-summary">'+Object.entries(status).map(([k,v])=>'<span data-status="'+k+'">'+v+' <b>'+total(report,k)+'</b></span>').join('')+
  (filter?btn('filter-results',issueOnly?'查看全部':'只看异常','','','link'):'')+'</div>'+
  '<small>'+date(report)+(stale?' · 输入已更改，报告已过期':' · '+esc(report.digest?.slice(0,10)||'无装配摘要'))+'</small>'+
  '<ul class="ve-results">'+rows+'</ul><div class="row wrap">'+btn('check-report','HTML 报告','FileDown','html','small',stale)+
  btn('check-report','JSON 报告','FileJson','json','small',stale)+'</div>':
  '<div class="ve-intro"><h3>检查范围</h3>'+[
   ['Database','资产与原件','配方、套装引用、文件摘要'],
   ['Bone','装配与运动','网格、蒙皮、形态、动作与物理'],
   ['Palette','外观与渲染','纹理绑定、UV、灯光与着色器']
  ].map(([symbol,title,desc])=>'<div>'+icon(symbol,19)+'<span><b>'+title+'</b><small>'+desc+'</small></span></div>').join('')+'</div>';
 return '<section class="ve-surface"><h2>'+icon('ShieldCheck',19)+'自动验证 <small>9 组检查</small></h2>'+
  btn('check-workspace',report?'重新验证':'一键验证','ListChecks','','primary wide')+outcome+
  '<p class="ve-hint">核对内置索引、草稿引用和当前装配。导出只包含已应用的更改。穿模、遮罩边缘和闪烁需在角色装配中复核。</p>'+
  '<div class="row wrap">'+btn('workspace','查看装配','Layers','assembly','small')+btn('validate-scene','实测画面','ScanEye','','small')+
  btn('audit','核对来源','ClipboardList','','small')+btn('maker-report','四层记录','FileJson','','small')+'</div></section>'
}

export function createDelivery({root,stage,state,start,download,nameFor,getRevision,progress,navigate,drafts}){
 let report,checkedDoc,checkedRevision,checkedDrafts,receipt,exportedDoc,issueOnly=false,url,previewDoc,serial=0;
 const stale=()=>state.doc!==checkedDoc||getRevision()!==checkedRevision||JSON.stringify(drafts())!==checkedDrafts;
 function close(){
  serial++;previewDoc=null;
  if(url)URL.revokeObjectURL(url);
  url=null;root.replaceChildren()
 }
 async function preview(){
  const token=++serial;
  try{
   const blob=await stage.capture(true);
   if(serial!==token||!root.isConnected)return;
   if(url)URL.revokeObjectURL(url);
   url=URL.createObjectURL(blob);
   root.querySelector('.ve-photo').innerHTML='<img src="'+url+'" alt="当前角色预览">'
  }catch{if(serial===token)root.querySelector('.ve-photo').textContent='无预览'}
 }
 function render(){
  const {doc,assembly}=state,stats=assembly.stats,y=root.scrollTop;
  const fresh=previewDoc!==doc;
  if(fresh){close();previewDoc=doc}
  root.innerHTML='<div class="ve-wrap"><div class="ve-heading"><div class="ve-photo">'+(url?'<img src="'+url+'" alt="当前角色预览">':icon('ScanFace',26))+'</div>'+
   '<div><small>导出对象 · 当前装配</small><h1>'+esc(doc.name)+'</h1><p>'+(assembly.visible?
    doc.parts.length+' 个部件　'+stats.meshes+' 个可见网格　'+stats.triangles.toLocaleString()+' 面':'暂无可见模型，请先装入或显示部件')+
   '</p></div></div><div class="ve-columns"><div class="ve-formats">'+exportsHTML(state,start,exportedDoc===doc?receipt:null)+'</div>'+
   '<aside>'+validationHTML(report,stale(),issueOnly)+'</aside></div></div>';
  root.scrollTop=y;
  if(fresh&&assembly.visible)preview()
 }
 async function handle(action,ref){
  if(action==='check-workspace'){
   const current=state.doc,revision=getRevision(),pending=drafts();
   report=await checkWorkspace(state,start?.looks,revision,stage,progress,pending);
   checkedDoc=current;checkedRevision=revision;checkedDrafts=JSON.stringify(pending);issueOnly=false;render()
  }else if(action==='filter-results'){issueOnly=!issueOnly;render()}
  else if(action==='check-report'&&report&&!stale()){
   const file=ref==='html'?reportFile(report):new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
   download(file,nameFor()+'-验证报告.'+ref)
  }else if(action==='check-target'&&report&&!stale()){
   const [i,j]=ref.split('-'),row=report.rows[i];
   await navigate(row.tab,row.issues[j].slot,row.issues[j].asset)
  }
 }
 function received(preset,blob,info){
  receipt={title:'已回读 '+(preset==='full'?'完整版':'极简版')+' · '+visibleSize(blob.size),
   summary:info.meshes+' 个网格 · '+info.triangles.toLocaleString()+' 面 · '+info.images+' 张贴图 · '+
    (preset==='lite'?'静态模型':info.skins+' 份蒙皮 · '+info.morphs+' 个形态键 · '+info.cloth+' 份衣物物理配置'),clips:info.clips};
  exportedDoc=state.doc;render()
 }
 return {render,close,handle,received}
}
