# /// script
# requires-python = ">=3.10"
# dependencies = ["msgpack==1.2.4"]
# ///
"""角色字段验证。自写只读 MessagePack 游标定位浮点槽，独立库复读。故障注入及替换仅在内存进行。"""
import argparse,struct,json,math,zlib
from pathlib import Path
from collections import Counter
import msgpack
BASE=Path(__file__).resolve().parents[1]
def require(ok,why):
    if not ok:raise ValueError(why)
def unpack(b):return msgpack.unpackb(b,strict_map_key=False)
class Scan:
    def __init__(self,data,base=0,stop=None):
        self.buf=data
        self.p=base
        self.end=len(data) if stop is None else stop
        self.slots={}
        self.locations={}
        self.nodes=0
        require(0<=base<=self.end<=len(data),'bounds')
    def take(self,n):
        require(0<=n<=self.end-self.p,'truncated')
        a=self.p
        self.p+=n
        return self.buf[a:self.p]
    def num(self,n,order='big',signed=False):return int.from_bytes(self.take(n),order,signed=signed)
    def length(self):return self.num(4,'little')
    def text(self):
        n=0
        for shift in range(0,32,7):
            b=self.num(1)
            n|=(b&127)<<shift
            if b<128:return self.take(n).decode('utf8')
        raise ValueError('text length')
    def done(self):require(self.p==self.end,'trailing bytes')
    def png(self):
        require(self.take(8)==b'\x89PNG\r\n\x1a\n','signature')
        kinds=[]
        while True:
            n=self.num(4)
            kind=self.take(4)
            data=self.take(n)
            require(self.num(4)==zlib.crc32(data,zlib.crc32(kind)),'PNG CRC')
            kinds.append(kind)
            require(len(kinds)<2048,'unexpected PNG')
            if kind==b'IEND':
                require(n==0 and kinds[0]==b'IHDR' and b'IDAT'in kinds,'PNG structure')
                break
    def value(self,path=()):
        self.nodes+=1
        require(len(path)<35 and self.nodes<150000,'limits')
        self.locations[path]=self.p
        tag=self.num(1)
        if tag<128:return tag
        if tag>=224:return tag-256
        if 128<=tag<=143 or tag in (222,223):
            n=tag-128 if tag<144 else self.num(2 if tag==222 else 4)
            require(n<8192,'map')
            result={}
            for j in range(n):
                key=self.value(path+(None,))
                require(type(key)in (int,str) and key not in result,'duplicate or unsupported key')
                result[key]=self.value(path+(key,))
            return result
        if 144<=tag<=159 or tag in (220,221):
            n=tag-144 if tag<160 else self.num(2 if tag==220 else 4)
            require(n<32768,'array')
            return [self.value(path+(j,))for j in range(n)]
        if 160<=tag<=191 or tag in (217,218,219):
            n=tag-160 if tag<192 else self.num(1<<(tag-217))
            return self.take(n).decode('utf8')
        if tag==192:return None
        if tag in (194,195):return tag==195
        if tag in (196,197,198):return self.take(self.num(1<<(tag-196)))
        if tag in (202,203):
            if tag==202:self.slots[path]=self.p
            f=struct.unpack('>f' if tag==202 else '>d',self.take(4 if tag==202 else 8))[0]
            require(math.isfinite(f),'nonfinite')
            return f
        if 204<=tag<=211:return self.num(1<<((tag-204)%4),signed=tag>=208)
        raise ValueError('outside checked MessagePack subset')
    def msg(self,n):
        pos=self.p
        self.take(n)
        parser=Scan(self.buf,pos,self.p)
        data=parser.value()
        parser.done()
        require(data==unpack(self.buf[pos:self.p]),'decoders differ')
        return parser,data

def outfit(r):
    sections=[]
    for v in ['0.0.0','0.0.1','0.0.0','0.0.1','0.0.1']:
        _,d=r.msg(r.length())
        require(d['version']==v,'outfit version')
        sections.append(d)
    r.done()
    return sections
def parse(b):
    require(len(b)<=32*1024*1024,'file size')
    r=Scan(b)
    r.png()
    tail=r.p
    require(r.length() in (100,200),'file prefix')
    kind=r.text()
    versionAt=r.p+1
    require(r.text()=='0.0.0','file version')
    result={'kind':kind,'versionAt':versionAt,'tail':tail}
    if kind=='【SVClothes】':
        r.take(1)
        r.text()
        n=r.length()
        result['sets']=[outfit(Scan(r.take(n)))]
        r.done()
        return result
    require(kind=='【SVChara】','marker')
    r.take(4)
    sizeAt=r.p
    direct,header=r.msg(r.length())
    totalAt=r.p
    total=r.num(8,'little')
    require(r.p+total==len(b),'payload size')
    start=r.p
    names=['Custom','Coordinate','Parameter','Status','Graphic','About','GameParameter_SV','GameInfo_SV']
    require([x['name']for x in header['lstInfo']]==names,'directory shape')
    result.update(directory=direct,sizeAt=sizeAt,totalAt=totalAt,header=header,start=start,fragments=[])
    for key,entry in zip(names,header['lstInfo']):
        require(entry['version']=='0.0.0','block version')
        require(entry['pos']==r.p-start,'block position')
        stop=r.p+entry['size']
        if key=='Custom':
            for v in ['0.0.2','0.0.5']:
                size=r.length()
                origin=r.p
                sc,x=r.msg(size)
                require(x['version']==v,'custom version')
                result['fragments'].append((origin,r.p,sc,x))
            face,body=[x[3]for x in result['fragments']]
            require(len(face['shapeValueFace'])in (51,52)and len(body['shapeValueBody'])==40,'shape lengths')
        else:
            _,x=r.msg(entry['size'])
            if key=='Coordinate':
                require(len(x)==3,'outfit count')
                result['sets']=[outfit(Scan(w))for w in x]
            if key=='GameParameter_SV':
                inner=Scan(x['imageData'])
                inner.png()
                inner.done()
        require(stop==r.p,'block size')
    r.done()
    return result

def fault(buf,at,value):
    return buf[:at]+value+buf[at+len(value):]
def test_faults(buf,meta,bad):
    def invalid(name,data,why):
        try:parse(data)
        except ValueError as e:
            require(str(e)==why,name+' failed for unrelated reason '+str(e))
            bad[name]+=1
        else:raise ValueError('accepted '+name)
    invalid('PNG checksum',fault(buf,29,bytes([buf[29]^1])),'PNG CRC')
    invalid('outer version',fault(buf,meta['versionAt'],b'9'),'file version')
    invalid('missing tail',buf[:meta['tail']],'truncated')
    if 'fragments'not in meta:
        invalid('outfit truncated',buf[:-1],'truncated')
        return
    tag=meta['directory'].locations
    invalid('truncated file',buf[:-1],'payload size')
    invalid('trailing bytes',buf+b'\x00','payload size')
    pos=tag['lstInfo',1,'pos']
    require(buf[pos]==205,'expected uint16 second offset')
    invalid('block overlap',fault(buf,pos+1,struct.pack('>H',meta['header']['lstInfo'][1]['pos']-1)),'block position')
    invalid('future block',fault(buf,tag['lstInfo',0,'version']+1,b'9'),'block version')
    invalid('wrong total',fault(buf,meta['totalAt'],bytes(8)),'payload size')
    sizepos=tag['lstInfo',0,'size']
    invalid('wrong block size',fault(buf,sizepos+2,bytes([buf[sizepos+2]^1])),'block size')
    start,end,scan,x=meta['fragments'][0]
    invalid('future custom',fault(buf,scan.locations[('version',)]+1,b'9'),'custom version')
    invalid('invalid scalar',fault(buf,scan.slots['shapeValueFace',0],b'\x7f\xc0\x00\x00'),'nonfinite')
    invalid('bad section length',fault(buf,start-4,b'\xff\xff\xff\x7f'),'truncated')


def check_shapes(buf,meta,params,counts,cases,precision):
    offsets=set()
    card_changed=False
    for p in params:
        part=0 if p['domain']=='face' else 1
        start,end,scan,custom=meta['fragments'][part]
        label='shapeValue'+p['domain'].title()
        path=(label,p['id']) if p['id']>=0 else (p['path'].split('.')[-1],)
        require(path in scan.slots,'unknown shape field')
        pos=scan.slots[path]
        require(pos not in offsets,'aliased parameter')
        offsets.add(pos)
        old=struct.unpack_from('>f',buf,pos)[0]
        # 仅对照假想的整数百分比保存方案，未模拟原有应用的舍入实现。
        score=precision[p['domain'],p['id']]
        test=struct.pack('>f',round(old*100)/100)
        lost=test!=buf[pos:pos+4]
        score['samples']+=1
        score['outside01']+=int(old<0 or old>1)
        score['changed']+=int(lost)
        score['aboveEpsilon']+=int(abs(old-struct.unpack('>f',test)[0])>1e-6)
        card_changed|=lost
        alt=0.375 if old!=0.375 else 0.625
        # 仅更新本次试验所需的临时视图。逐字节检查未触碰范围，独立库复读整段。
        sample=bytearray(buf)
        struct.pack_into('>f',sample,pos,alt)
        changed=unpack(sample[start:end])
        node=changed[path[0]] if len(path)==2 else changed
        slot=path[-1]
        require(node[slot]==alt and type(node[slot])==float,'changed scalar')
        node[slot]=old
        require(changed==custom,'other field differs')
        struct.pack_into('>f',sample,pos,old)
        require(sample==buf,'file restoration')
        counts['ordinary'if len(path)==2 else 'separate']+=1
        cases[(p['domain'],p['id'])]+=1
    require(len(offsets)==97,'97 unique slots')
    counts['cardsChangedByIntegerPercent']+=int(card_changed)

def run(root,out):
    configs=json.loads((BASE/'data'/'inputs.json').read_text('utf8'))['params']
    counts,bad,lengths,cases=Counter(),Counter(),Counter(),Counter()
    precision={(p['domain'],p['id']):Counter() for p in configs}
    for family,marker in [('chara','【SVChara】'),('coordinate','【SVClothes】')]:
        for f in sorted(root.glob('DefaultData/[0-3]/'+family+'/female/*.png')):
            require(f.resolve().is_relative_to((root/'DefaultData').resolve()) and f.stat().st_size<32*1024*1024,'scope')
            b=f.read_bytes()
            v=parse(b)
            require(v['kind']==marker,'wrong folder')
            counts[family]+=1
            test_faults(b,v,bad)
            for s in v['sets']:
                counts['outfits']+=1
                for cover in s[0]['coverInfos']:
                    table=cover['infoTable']
                    require(all(type(k)is int for k in table),'map key')
                    counts['nonempty']+=int(bool(table))
                    counts['negativeKeys']+=sum(k<0 for k in table)
            if family=='chara':
                lengths[len(v['fragments'][0][3]['shapeValueFace'])]+=1
                check_shapes(b,v,configs,counts,cases,precision)
    require(counts['chara']==40 and counts['coordinate']==125 and min(cases.values())==max(cases.values())==40,'sample coverage')
    # 合成的未知键和重复键不与任何出厂数据混写。
    mock=msgpack.packb({'x':0.5,'futureField':{-2:b'opaque'}},use_single_float=True)
    s=Scan(mock)
    value=s.value()
    s.done()
    require(unpack(fault(mock,s.slots['x',],struct.pack('>f',0.25)))['futureField']==value['futureField'],'synthetic unknown')
    try:Scan(b'\x82\xa1x\x01\xa1x\x02').value()
    except ValueError as e:require('duplicate'in str(e),'duplicate')
    else:raise ValueError('accepted duplicate')
    groups={}
    for group in ['face','body','separate','all']:
        rows=[x for (domain,i),x in precision.items()if group=='all'or group==domain and i>=0 or group=='separate'and i<0]
        groups[group]=dict(parameters=len(rows),affectedParameters=sum(bool(x['changed'])for x in rows),
                           **{k:sum(x[k]for x in rows)for k in ('samples','outside01','changed','aboveEpsilon')})
    report=dict(samples=counts,faceLengths=lengths,perParameter=len(cases),casesPerParameter=min(cases.values()),
        integerPercent=dict(summary=groups,params=[dict(domain=d,id=i,**q)for (d,i),q in precision.items()]),
        rejected=bad,totalRejected=sum(bad.values()),synthetic={'unknownIntMapKept':True,'duplicateKeyRejected':True})
    content=json.dumps(report,ensure_ascii=False,indent=1)
    (out/'card-validation.json').write_text(content+'\n','utf8')
    print(json.dumps({**report,'integerPercent':groups},indent=1))
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('game',nargs='?',type=Path,default=Path(r'E:\ILLGAMES\SamabakeScramble'))
    parser.add_argument('--out',type=Path,default=BASE/'data')
    args=parser.parse_args()
    require(not args.out.resolve().is_relative_to(args.game.resolve()),'write outside installation')
    args.out.mkdir(parents=True,exist_ok=True)
    run(args.game,args.out)
