"""离线研究台静态打包。只读本地 JSON，将样式、前端与检索数据合并到 index.html。"""
from pathlib import Path
import json
BASE=Path(__file__).resolve().parents[1]
TOOLS=BASE/'tools'
def read(p):return p.read_text('utf-8-sig')
def data(n):return json.loads(read(BASE/'data'/(n+'.json')))
def build():
    d={k:data(v)for k,v in dict(graph='verified-calls',flow='flow',contracts='contracts',life='lifecycle',
         reach='reach',sample='sampling',verify='verification',cards='card-validation',inputs='inputs',lab='lab-tests',
         catalog='catalog').items()}
    labels={x['domain']+str(x['id']):x['label'] for x in d['flow']['params']}
    (BASE/'compare'/'labels.js').write_text('const SSLabels='+json.dumps(labels,ensure_ascii=False,indent=1)+';\n',encoding='utf8')
    d['build']=data('calls')['summary']
    d['signals']=data('calls')['sampling']
    d['graph']['coverage']={k:[v['state'],v['indirect'],v['sharedDest'],v['unnamed']]for k,v in d['graph']['coverage'].items()}
    info=json.dumps(d,ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('<',r'\u003c').replace('>',r'\u003e')
    page=read(TOOLS/'page.html').replace('/*STYLES*/',read(TOOLS/'page.css')).replace('/*APP*/',read(TOOLS/'page.js')).replace('__DATA__',info)
    (BASE/'index.html').write_text(page,encoding='utf8')
    print('index.html',len(page.encode('utf8')))
if __name__=='__main__':build()
