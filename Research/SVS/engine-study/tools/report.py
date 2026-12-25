# /// script
# requires-python = ">=3.10"
# dependencies = ["Markdown==3.11.4"]
# ///
"""从本次受信任的 Markdown 技术笔记构建可离线阅读的中文报告。"""
from pathlib import Path
from html import escape
import markdown,re
BASE=Path(__file__).resolve().parents[1]
source=(BASE/'README.md').read_text('utf-8-sig')
doc=markdown.markdown(source,extensions=['tables','sane_lists','fenced_code'])
anchors=['summary','ui','shape','rig','outfit','cards','proof','lab','plan','verify']
hd=re.findall('<h2>(.*?)</h2>',doc)
if len(hd)!=len(anchors):raise ValueError('heading mismatch')
toc=[]
for i,(h,a)in enumerate(zip(hd,anchors),1):
    doc=doc.replace('<h2>'+h+'</h2>',f'<h2 id="{a}">{h}</h2>',1)
    name=['工程决策','面板与输入','采样与变形','蒙皮与交集','换装与材质','卡片与保存','证据核验','三维实验','实施与验收','复查方法'][i-1]
    toc.append(f'<a href="#{a}"><small>{i:02d}</small>{name}</a>')
doc=doc.replace('<table>', '<div class="scroll"><table>').replace('</table>','</table></div>')
doc=doc.replace('src="engine-flow.png"','src="engine-flow.svg"')
doc=doc.replace('<h1>','<div class="label">技术研究　/　SamabakeScramble　·　2026.12.22</div><h1>')
if '<h1>'not in doc or '§' in doc:raise ValueError('invalid document')
page='''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SSStudio | 女性人物编辑器底层研究与 Web 迁移判断</title>
<style>
:root{--ink:#163745;--green:#007366;--line:#d9e3e3}
*{box-sizing:border-box}html{scroll-padding-top:15px}body{margin:0;background:#f3f6f5;font:16px/1.86 "Segoe UI","Microsoft YaHei",sans-serif;color:var(--ink)}
a{text-decoration:none;color:var(--green)}a:hover{text-decoration:underline}header{background:#123545;color:white}header a{font-size:15px;color:#a0f2db}header div,main{width:94%;max-width:1340px;margin:auto;display:flex;align-items:flex-start;gap:3%;padding:22px 0}header div{justify-content:space-between;align-items:center;padding:15px 0}
nav{flex:0 0 188px;position:sticky;top:15px;height:max-content;max-height:95vh;overflow:auto;font-size:14px}nav a,nav strong{display:block;padding:7px 13px;color:#435d68;border-radius:6px}nav strong{font-size:13px;color:var(--green);padding-top:0}
nav a:hover,nav a.active{background:#dcefe9;color:#00695e;text-decoration:none}nav small{padding-right:14px;color:var(--green);font:13px Consolas,monospace}
nav hr{border:0;border-top:1px solid #cfdddc}
article{min-width:0;flex:1;background:white;border:1px solid var(--line);border-radius:16px;padding:38px 4.2%;overflow-wrap:anywhere}
.label{font-size:13px;letter-spacing:1px;color:var(--green);font-weight:600}
h1,h2,h3{line-height:1.43;margin:0;color:#143340;font-weight:680}
h1{font-size:clamp(25px,2.65vw,35px);margin:9px 0 19px}h2{font-size:25px;border-top:1px solid var(--line);margin:44px 0 17px;padding-top:21px}h3{font-size:19px;color:#126456;margin:29px 0 10px}
h2:target{border-color:var(--green)}p{margin:14px 0}h1+p{background:#e7f5f0;color:#174c45;border-left:4px solid var(--green);padding:14px 18px;border-radius:0 9px 9px 0}
code{font:14px/1.65 Consolas,"Microsoft YaHei",monospace;color:#1c4961;padding:2px 5px;background:#eef4f6;border-radius:5px}pre{background:#eef4f6;padding:15px 18px;white-space:pre-wrap;overflow-wrap:anywhere;border-radius:10px}pre code{padding:0}
img{display:block;width:100%;height:auto;border-radius:10px}.scroll{overflow-x:auto;max-width:100%;margin:16px 0 19px}table{width:100%;border-collapse:collapse;font-size:14px;text-align:left;line-height:1.65}
td,th{vertical-align:top;padding:10px;border-bottom:1px solid var(--line)}td:first-child{min-width:106px}th{color:#2c535c;background:#eef5f4}tr:nth-child(even) td{background:#fbfcfc}table code{font-size:13px}
li{margin:10px 0}ol,ul{padding-left:24px}.end{display:flex;justify-content:space-between;border-top:1px solid var(--line);margin-top:27px;padding-top:15px;font-size:14px}
@media(max-width:900px){body{font-size:15px}main{display:block;padding-top:12px}nav{position:static;width:100%;display:grid;grid-template-columns:repeat(5,1fr);margin-bottom:12px}nav strong,nav hr,nav hr~a{display:none}nav a{padding:5px;font-size:13px}nav small{padding-right:6px}article{padding:24px 4%}h2{font-size:21px}table{min-width:560px}}
@media(max-width:620px){.label{font-size:12px}nav{grid-template-columns:repeat(2,1fr)}header div{font-size:13px}header a{font-size:13px}h3{font-size:17px}article{padding:20px 15px}h2{margin-top:30px}pre{padding:10px}}
@page{size:A4;margin:16mm 15mm}
@media print{header,nav,.end{display:none}body{background:white;font-size:10.5pt;line-height:1.62}main{display:block;width:100%;padding:0}article{border:0;padding:0}h1{font-size:20pt}h2{font-size:16pt;margin:17px 0 10px;padding-top:9px}h3{font-size:13pt;margin-top:18px}h1,h2,h3{break-after:avoid}img,tr,li,pre{break-inside:avoid}img{max-width:100%;max-height:175mm}.scroll{overflow:visible}table{min-width:0;font-size:9pt}td,th{padding:5px}code,table code{font-size:9pt}a{color:inherit}p{orphans:2;widows:2}}
</style></head><body id="top"><header><div><b>SSStudio　/　研究报告</b><a href="index.html">打开离线研究台　→</a></div></header>
<main><nav><strong>本页目录</strong>'''+''.join(toc)+'''<hr><a href="lab/index.html">三维关节实验 ↗</a><a href="compare/index.html">双卡检查 ↗</a><a href="README.md">Markdown 原文 ↗</a></nav><article>'''+doc+'''<div class="end"><a href="#top">↑ 返回页首</a><a href="index.html#evidence">查阅数据文件 →</a></div></article></main>
<script>const links=[...document.querySelectorAll('nav a[href^="#"]')];function mark(){let n=0;links.forEach((a,i)=>{if(document.querySelector(a.hash).getBoundingClientRect().top<145)n=i});links.forEach((a,i)=>a.classList.toggle('active',i===n))}addEventListener('scroll',mark,{passive:true});mark()</script></body></html>'''
(BASE/'report.html').write_text(page,'utf8')
print('report',len(hd),'sections',page.count('<table>'),'tables')
