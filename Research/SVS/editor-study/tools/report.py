# /// script
# requires-python = ">=3.10"
# dependencies = ["Markdown==3.11.4"]
# ///
"""将本专题四篇受信任的本地文档排成同一份中文网页报告。"""
import re, markdown
from pathlib import Path
from html import escape
base=Path(__file__).resolve().parents[1]
toc=[]
body=[]
for k,file,label in [('report','README','研究结论'),('scene','scene','场景与面板'),('api','api','接口与数据流'),('cards','cards','卡片读写')]:
    doc=(base/(file+'.md')).read_text('utf-8-sig')
    if k=='api':
        doc=re.sub(r'以下实线[^\n]*\n\n'+chr(96)*3+r'mermaid.*?'+chr(96)*3,
        '类型引用与继承关系还可在 [接口原文中的 Mermaid 图](api.md) 复查。UI 类型以 CharacterCreation 为根，执行与卡片类型以 Character 为根。',doc,flags=re.S)
    html=markdown.markdown(doc,extensions=['tables','fenced_code','sane_lists'])
    html=html.replace('<table>','<div class="scroll"><table>').replace('</table>','</table></div>')
    for target in ['scene','cards','api']:
        if target!=k:html=html.replace('href="'+target+'.md"','href="#'+target+'"')
    toc.append(f'<a class="major" href="#{k}">{label}</a>')
    for i,h in enumerate(re.findall('<h2>(.*?)</h2>',html)):
        mark=k+'-'+str(i)
        html=html.replace('<h2>'+h+'</h2>',f'<h2 id="{mark}">{h}</h2>',1)
        toc.append(f'<a href="#{mark}">{escape(re.sub("<.*?>","",h))}</a>')
    body.append(f'<article id="{k}"><div class="row"><span>{label}</span><a href="{file}.md">查看 Markdown 原文 ↗</a></div>{html}<a href="#top">↑ 回到顶部</a></article>')
s="""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SSStudio · 女性人物制作器技术报告</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f7fb;color:#17344b;font:16px/1.85 "Segoe UI","Microsoft YaHei",sans-serif}header{background:#112d42;color:#fff}a{color:#1558ad;text-decoration:none}a:hover{text-decoration:underline}header a{color:#a3f3dc}header div,main{max-width:1350px;padding:19px 3%;margin:auto;display:flex;gap:2%;justify-content:space-between}nav{width:20%;font-size:14px;line-height:1.5;position:sticky;top:10px;height:max-content;max-height:96vh;overflow:auto;padding:0 14px 14px 0}nav a{display:block;color:#405970;padding:5px 4px}.major{color:#07645d;font-weight:700;margin:12px 0 3px;border-top:1px solid #d6e1ed;padding-top:10px}section{width:78%;min-width:0}article{background:white;border:1px solid #dce6f2;padding:3.5% 4.5%;border-radius:12px;margin-bottom:25px;overflow-wrap:anywhere}.row{display:flex;justify-content:space-between;color:#006561;font-weight:600;font-size:14px}h1,h2,h3{line-height:1.45}h1{font-size:30px;margin:14px 0 20px}h2{font-size:24px;margin-top:42px;padding-top:22px;border-top:1px solid #dbe5ed}h3{font-size:19px;color:#09605c;margin:30px 0 12px}b,strong{color:#102e47}code{font:14px/1.65 Consolas,"Microsoft YaHei",monospace;background:#eff4fa;padding:1px 4px;border-radius:4px;color:#184982}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#eff4fa;padding:13px 16px;border-radius:8px}img{width:100%;height:auto}ol,ul{padding-left:22px}li{margin:10px 0}table{width:100%;border-collapse:collapse;font-size:14px;line-height:1.7;text-align:left}td,th{padding:10px 8px;border-bottom:1px solid #dce6f2;vertical-align:top}th{background:#edf4fa;color:#284967}td:first-child{min-width:95px;color:#173a5c}table code{font-size:13px}.scroll{overflow-x:auto}h2:target{border-top:3px solid #108877}article:target{border-color:#83bbbe}
@media(max-width:850px){nav{display:flex;gap:12px;flex-wrap:wrap;position:static;width:100%}nav a{display:none}.major{display:block;margin-top:0;font-size:13px}main{display:block;padding-top:10px}section{width:100%}h1{font-size:23px}h2{font-size:20px}body{font-size:15px}table{min-width:500px}}
@media print{body{background:#fff;font-size:11pt}header,nav,.row,article>a{display:none}main,section{padding:0;width:100%;display:block}article{border:0;padding:0;break-before:page}article:first-child{break-before:auto}.scroll{overflow:visible}img,tr,li{break-inside:avoid}h1,h2,h3{break-after:avoid}a{color:inherit}table{min-width:0}}
</style></head>
<body id="top"><header><div><b style="color:#fff">SSStudio　/　技术报告</b><a href="index.html">打开离线研究台 →</a></div></header><main><nav>"""+''.join(toc)+'</nav><section>'+''.join(body)+'</section></main></body></html>'
(base/'report.html').write_text(s,encoding='utf8')
print('report',len(toc),'sections')

