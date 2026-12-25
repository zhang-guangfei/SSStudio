# /// script
# requires-python = ">=3.10"
# dependencies = ["Markdown==3.11.4"]
# ///
"""Render the notes offline, reusing SSStudio's report typography."""
from pathlib import Path
import re,markdown
base=Path(__file__).resolve().parents[1]
doc=markdown.markdown((base/'README.md').read_text('utf-8-sig'),extensions=['tables','sane_lists','fenced_code'])
template=(base.parent/'engine-study/report.html').read_text('utf8')
heads=re.findall('<h2>(.*?)</h2>',doc)
titles=['三种包关系','物品与纹理','换装与复用','图像预算','验证样本','复核范围']
anchors=['graph','catalog','transfer','budget','cases','evidence']
if len(heads)!=len(titles):raise ValueError('heading mismatch')
nav=[]
for i,(h,t,anchor)in enumerate(zip(heads,titles,anchors),1):
    doc=doc.replace('<h2>'+h+'</h2>',f'<h2 id="{anchor}">{h}</h2>',1)
    nav.append(f'<a href="#{anchor}"><small>{i:02}</small>{t}</a>')
doc=doc.replace('<table>','<div class="scroll"><table>').replace('</table>','</table></div>')
doc=doc.replace('<h1>','<div class="label">资源研究　/　SamabakeScramble　·　2026.12.22</div><h1>')
start=template.split('<nav>')[0]
start=re.sub(r'<title>.*?</title>','<title>SSStudio | 资源依赖与换装成本</title>',start)
start=start.replace('打开离线研究台','打开资源研究页').replace('repeat(5,1fr)','repeat(3,1fr)')
end=template[template.index('<div class="end">'):]
end=end.replace('#evidence','#data')
nav='<nav><strong>本页目录</strong>'+''.join(nav)+'<hr><a href="index.html#budget">预算工具 ↗</a><a href="../engine-study/report.html">底层报告 ↗</a><a href="README.md">Markdown 原文 ↗</a></nav>'
page=start+nav+'<article>'+doc+end
(base/'report.html').write_text(page,encoding='utf8',newline='\n')
print(len(heads),'sections',page.count('<table>'),'tables')
