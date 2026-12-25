"""Create the offline data script from public aggregate tables using Python 3.10+."""
from pathlib import Path
import csv,json
BASE=Path(__file__).resolve().parents[1]
DATA=BASE/'data'
SCHEMA={
    'packages':'path registry size blocks packed nodes objects entries preload scene inner textures meshes m e h p mn en mb eb mc ec',
    'edges':'src dst scene m e h p ind',
    'items':'cat id variant table manifest bundle dummy roots lows textures hits objects main extra extraSize high low image',
    'outfits':'ref group slots options primary active mdisk edisk full main extra high highB minimum maximum low lowB lowMin lowMax objects textures images mesh repeated hiA hiB loA loB',
    'switches':'src dst left right options start end retain add remove both more newpkgs everyAdd noNew minimum maximum addB lowAdd hiA hiB loA loB',
    'fixtures':'ref path core extended tags',
    'budgets':'scope root choice cap format mip n min p50 p95 max'
}
def load():
    data={}
    for key,schema in SCHEMA.items():
        labels=schema.split()
        def as_value(field,v):
            if not v:return None
            if field in ('table','src','dst','ref','path','inner','registry','tags','manifest','bundle','choice','scope','variant','group','left','right','root','format'):return v
            return int(v)
        with (DATA/(key+'.csv')).open(encoding='utf-8-sig',newline='') as f:
            header,*rows=csv.reader(f)
            if len(set(labels))!=len(header) or any(len(r)!=len(header)for r in rows):raise ValueError(key)
            data[key]=[{k:as_value(k,v)for k,v in zip(labels,r)} for r in rows]
    for k in ('summary','dimensions','cross-check'):
        data[k]=json.loads((DATA/(k+'.json')).read_text('utf8'))
    return data
def output(data):
    return 'const DB='+json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+';\n'
if __name__=='__main__':
    text=output(load())
    (BASE/'data.js').write_text(text,encoding='utf8',newline='\n')
    print('Data script',len(text))
