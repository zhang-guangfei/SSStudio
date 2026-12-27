import {esc,icon} from '../Components/icons.mjs';
import {roles,channels,renderStyles} from '../../Shared/document.mjs';
import {btn} from './panels.mjs';

const number=n=>n.toLocaleString('zh-CN');
const measure=n=>n===0?'0':Number(n.toPrecision(4)).toString();
function panel(symbol,title,value,content){
 return '<section><h3>'+icon(symbol,17)+title+'</h3><strong>'+esc(value)+'</strong>'+content+'</section>'
}
function displacement(b,symbol,title,part){
 const driven=b.channels.filter(c=>c.probes);
 const data=driven.length?'<details><summary>逐项位移与复位</summary><p>相对当前姿态的最大位移，单位为场景单位。复位最大误差 '+measure(b.resetError)+'</p>'+
  (driven.some(c=>c.extraLevelsOmitted)?'<p>部分参数的采样位置超过 65 个，仅检查五个等距位置。</p>':'')+
  driven.map(c=>'<div class="kv"><span>'+esc(c.name)+'</span><b>'+(c.material?'材质调节':c.probes.length+' 档 · '+measure(c.max))+'</b></div>').join('')+'</details>':'';
 const materials=driven.filter(c=>c.material).length;
 return panel(symbol,title,b.responding+' / '+b.channels.length+' 项有位移'+(materials?'，另有 '+materials+' 项材质调节':''),
  '<p>'+(b.samples?'测量'+part+'的 '+number(b.samples)+' / '+number(b.vertices)+' 个顶点。'+b.linked+' 项参数已绑定。':'等待可见的'+part+'。实例化网格不参与测量。')+'</p>'+data)
}
export function validationHTML(report){
 const {foundation:f,body:b,materials:m,render:r}=report;
 const current=r.pixels>0;
 const materials=m.roles.map(v=>'<div class="kv"><span>'+roles[v.role]+'</span><b>'+
   (v.count?v.count+' 项 · '+v.mapped+' 底图 · '+v.composite+' 合成':'未标记')+'</b></div>').join('');
 const alerts=m.issues.map(t=>'<p>'+esc(t.material)+' · '+channels[t.channel]+(!t.validUV?' 缺少 '+esc(t.uv):' 色彩空间异常')+'</p>').join('');
 const body=displacement(b,'Move3d','身体形变','基础模型');
 const face=report.face?.samples?displacement(report.face,'ScanFace','脸部形变','头部模型'):'';
 const maps=panel('Palette','材质合成',m.roles.filter(v=>v.count).length+' / 3 类已标记',materials+alerts);
 const render=panel('Monitor','实时渲染',current?number(r.pixels)+' 个前景像素':'未检测到模型像素',
   '<p>WebGL 2 · Three.js r'+r.three+' · '+renderStyles[report.light.style]+'</p><p>'+r.width+' × '+r.height+' px · '+
    number(r.triangles)+' 个三角面 · '+r.calls+' 次绘制</p>');
 const assembly=panel('Layers','当前装配',report.isDefault?'默认起点':report.parts.length?'当前编辑版本':'尚未装入人物',
   '<p>基础模型'+(f.body?'可见':'未就绪')+' · 独立头部'+(f.head?'可见':'未就绪')+'</p><p>'+f.values+' / 97 项参数已写入。未核验人物身份。</p>');
 const preview=current?'<div class="frame-pair"><figure id="validation-frame"><figcaption>当前帧</figcaption></figure>'+
  '<figure id="validation-diff"><figcaption>RGB 绝对差</figcaption><p>选择同尺寸、同机位的参考图</p></figure></div>'+
  '<p id="validation-metrics" role="status">全帧比较包含背景。姿态、光照和构图差异都会影响结果。</p>'+
  '<div class="row wrap">'+btn('save-frame','保存当前帧','ImageDown')+btn('compare-frame','选择参考图','ImagePlus')+
   '<input id="validation-file" type="file" accept=".png,.jpg,.jpeg,.webp" hidden></div>':
   '<p>装入可见模型后再运行验证，即可与同机位的参考图比对。相机辅助线和地面网格不计入画面。</p>';
 return '<div class="scene-validation stack"><div class="validation-grid">'+body+face+maps+render+assembly+'</div>'+
   report.warnings.map(w=>'<p class="err">'+esc(w)+'</p>').join('')+preview+
   '<div class="row wrap"><small class="grow">本次测量不写入角色存档。</small>'+btn('save-validation','导出验证记录','Download','','primary')+'</div></div>'
}

export function showComparison(result,canvas){
 const box=document.querySelector('#validation-diff');
 box.querySelector('canvas,p')?.remove();box.append(canvas);
 document.querySelector('#validation-metrics').textContent=result.file+' · RGB 0–255 · 平均绝对误差 '+measure(result.mae)+
  ' · 均方根误差 '+measure(result.rmse)+' · 有差异的像素 '+number(result.changed)+' / '+number(result.width*result.height)
}
