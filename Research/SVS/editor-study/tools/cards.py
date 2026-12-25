# /// script
# requires-python = ">=3.10"
# dependencies = ["msgpack==1.2.4"]
# ///
"""Read only DefaultData. Aggregate schema & test one in-memory field at a time."""
import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
sys.dont_write_bytecode = True
import audit_cards as a

BASE = Path(__file__).resolve().parents[1]
GROUPS = ["服装", "饰品", "面妆", "头发", "指甲与身体彩绘"]
CUSTOM = ["脸部", "身体"]
OTHER = dict(Parameter="人物属性", Status="显示状态", Graphic="渲染", About="元数据",
             GameParameter_SV="游戏参数", GameInfo_SV="游戏信息")
KEYS = ("shapeValueFace", "shapeValueBody")
MATRICES = {"addMove", "disableBustShapeMask", "shapeHandPtn"}
TYPES = {str:"str", int:"int", float:"float", list:"array", dict:"map", bytes:"bin", bool:"bool", type(None):"nil"}
NOTES = dict(shapeValueFace="检查实际长度，保留索引 51（若存在）", shapeValueBody="独立于面部数组",
             pupil="双侧数据应分别保留", addMove="维数与向量数据分开存储",
             disableBustShapeMask="维数与数据分开存储", shapeHandPtn="维数与数据分开存储",
             bones="即使 use 为 false 也可能保留数据", dictBundle="整型键，保留稀疏映射",
             infoTable="整型键，不能假设总为空", dictOption="未观察到非空样本",
             imageData="内层 PNG，与外层封面分开处理", clothesState="二进制，保留原类型",
             version="保留分段版本", userID="避免在诊断日志中输出", dataID="避免在诊断日志中输出",
             headId="单一 ID 样本不足以验证跨头型兼容")
# Deliberately cross an integer width boundary. These synthetic IDs have no game meaning.
TEST_KEYS = [("parts",0,"id"), ("parts",0,"id"), ("eyeshadowId",),
             ("parts",0,"id"), ("nailInfo","ID")]


class Stat:
    def __init__(self,group):
        self.group=group
        self.files=defaultdict(set)
        self.types=Counter()
        self.lengths=Counter()
        self.values=set()

    def record(self,x,file):
        self.files[file[0]].add(file[1])
        self.types[TYPES[type(x)]]+=1
        if isinstance(x,(list,dict,str,bytes)):
            self.lengths[len(x)]+=1
        if type(x) in (int,float,bool):
            self.values.add(x)

    def row(self,path):
        vals=self.values
        lo,hi=(min(vals),max(vals)) if vals else (None,None)
        def fmt(n):
            return str(n).lower() if type(n) is bool else format(n,'.8g')
        span="" if not vals else fmt(lo) if lo==hi else f"{fmt(lo)} … {fmt(hi)}"
        lengths=", ".join(map(str,sorted(self.lengths)))
        if len(self.lengths)>10:
            lengths=f"{min(self.lengths)} … {max(self.lengths)}（{len(self.lengths)} 种）"
        return dict(path=path,group=self.group,type=" | ".join(self.types),
                    chara=len(self.files["chara"]),coordinate=len(self.files["coordinate"]),
                    count=sum(self.types.values()),range=span,lengths=lengths,
                    distinct=len(vals) if vals else None,note=NOTES.get(path.split(".")[-1],""),
                    lengthCounts=dict(sorted(self.lengths.items())),types=self.types)


def visit(fields,file,group,path,x):
    if path not in fields:
        fields[path]=Stat(group)
    fields[path].record(x,file)
    if isinstance(x,dict):
        for k,v in x.items():
            visit(fields,file,group,path+("."+k if type(k)==str else "{*}"),v)
    elif isinstance(x,list):
        matrix=path.split(".")[-1] in MATRICES
        if matrix:
            a.require(len(x)==3 and type(x[0]) is int and type(x[1]) is int
                      and x[0]*x[1]==len(x[2]))
        for i,v in enumerate(x):
            visit(fields,file,group,path+(f"[{i}]" if matrix else "[*]"),v)


def probe(sample,tail,route,shape):
    """Change one scalar in memory. Reread, revert in the parsed sample, check the whole tail."""
    def node(s):
        d=s.blocks
        for key in route[:-1]:
            d=d[key]
        return d
    dest,key=node(sample),route[-1]
    old=dest[key]
    a.require(type(old) is (float if shape else int))
    test=(0.5 if old!=0.5 else 0.625) if shape else (65536 if old<65536 else 1)
    dest[key]=test
    try:
        changed=a.rebuild(sample)
    finally:
        dest[key]=old
    a.require((len(changed)==len(tail))==shape)
    check=a.parse(changed)
    d=node(check)
    a.require(d[key]==test and type(d[key]) is type(test))
    d[key]=old
    a.require(a.rebuild(check)==tail)
    return len(changed)-len(tail)


def audit(root,run):
    fields={}
    shapes=defaultdict(list)
    summary=Counter()
    lengths=Counter()
    variants=Counter()
    probes=Counter()
    deltas=Counter()
    versions=defaultdict(Counter)
    distributions=defaultdict(Counter)
    tails=defaultdict(set)
    sets=defaultdict(set)
    differ=Counter()
    covers=Counter()
    distinct_covers=set()
    number=0
    for kind in ("chara","coordinate"):
        for g in "0123":
            for path in sorted((root/"DefaultData"/g/kind/"female").glob("*.png")):
                number+=1
                a.require(path.stat().st_size<=32*1024*1024)
                with path.open("rb") as f:
                    a.png_header(f)
                    tail=f.read()
                sample=a.parse(tail)
                a.require(sample.marker==(a.CHARA if kind=="chara" else a.CLOTHES))
                a.require(a.rebuild(sample)==tail)
                tails[kind].add(tail)
                summary[kind]+=1
                summary["roundtrips"]+=1
                file=(kind,number)
                blocks=sample.blocks
                coords=blocks["Coordinate"]
                a.require(len(coords)==(3 if kind=="chara" else 1))
                summary["outfits"]+=len(coords)
                if kind=="chara":
                    face,body=blocks["Custom"]
                    n,m=len(face[KEYS[0]]),len(body[KEYS[1]])
                    a.require(n>=51 and m>=40)
                    lengths[f"{n}/{m}"]+=1
                    variants[(g,sample.code,face["version"],n,m)]+=1
                    sets["custom"].add(a.pack(blocks["Custom"]))
                    for i,x in enumerate((face,body)):
                        p=f"Custom[{i}]"
                        visit(fields,file,CUSTOM[i],p,x)
                        versions[p][x["version"]]+=1
                        for j,v in enumerate(x[KEYS[i]]):
                            shapes[i,j].append(v)
                            if run and j<(51,40)[i]:
                                probe(sample,tail,("Custom",i,KEYS[i],j),True)
                                probes[("face","body")[i]]+=1
                    for k,v in blocks.items():
                        if k not in ("Coordinate","Custom"):
                            visit(fields,file,OTHER.get(k,k),k,v)
                            versions[k][v["version"]]+=1
                    for i,name in enumerate(GROUPS):
                        differ[name]+=int(len({a.pack(c[i]) for c in coords})>1)
                for ci,c in enumerate(coords):
                    a.require(len(c)==5)
                    sets["outfits"].add(a.encode_sections(c))
                    for i,x in enumerate(c):
                        p=f"Coordinate[*][{i}]"
                        visit(fields,file,GROUPS[i],p,x)
                        versions[p][x["version"]]+=1
                        if run:
                            d=probe(sample,tail,("Coordinate",ci,i)+TEST_KEYS[i],False)
                            probes[GROUPS[i]]+=1
                            deltas[d]+=1
                    for x in c[1]["parts"]:
                        fk=x["fkInfo"]
                        summary["accessorySlots"]+=1
                        summary["fkDisabledWithBones"]+=int(not fk["use"] and bool(fk["bones"]))
                        summary["fkDisabled"]+=int(not fk["use"])
                        summary["fkVectors"]+=len(fk["bones"])
                        mv=x["addMove"]
                        distributions["addMove"][f"{mv[0]}×{mv[1]} / {len(mv[2])}"]+=1
                    for slot,x in enumerate(c[0]["coverInfos"]):
                        table=x["infoTable"]
                        if not table:
                            continue
                        summary["nonemptyCoverTables"]+=1
                        distinct_covers.add(a.pack(table))
                        keys=tuple(sorted(table))
                        mismatch=matches=None
                        if kind=="chara":
                            vals=body[KEYS[1]]
                            mismatch=tuple(k for k in keys if 0<=k<len(vals) and vals[k]!=table[k])
                            matches=tuple((k,name) for k in keys if k<0
                                          for name in ("bustSoftness","bustSoftness2","bustWeight")
                                          if table[k]==body[name])
                        covers[kind,ci,slot,x["use"],keys,mismatch,matches]+=1
                a.require(a.rebuild(sample)==tail)
    a.require(summary["chara"]>0 and summary["coordinate"]>0)
    rows=[v.row(k) for k,v in fields.items()]
    summary.update(fields=len(rows),customDistinct=len(sets["custom"]),outfitsDistinct=len(sets["outfits"]),
                   distinctNonemptyCoverTables=len(distinct_covers),
                   charaTails=len(tails["chara"]),coordinateTails=len(tails["coordinate"]))
    return dict(summary=summary,fields=rows,
                coverTables=[dict(kind=kind,outfit=ci,slot=slot,use=use,keys=keys,
                                  differingBodyIndices=mismatch,negativeMatchesToThreeScalars=matches,count=count)
                             for (kind,ci,slot,use,keys,mismatch,matches),count in covers.items()],
                shapes=[dict(domain=("face","body")[i],index=j,path=f"Custom[{i}].{KEYS[i]}[{j}]",
                             count=len(v),min=min(v),max=max(v),distinct=len(set(v)),
                             standard=j<(51,40)[i]) for (i,j),v in sorted(shapes.items())],
                lengths=lengths,variants=[dict(folder=g,code=c,version=v,face=n,body=m,count=count)
                    for (g,c,v,n,m),count in sorted(variants.items())],
                versions=versions,distributions=distributions,changedAcrossOutfits=differ,
                probes=probes,coordinateByteDeltas=deltas)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("root",nargs="?",type=Path,default=a.ROOT)
    parser.add_argument("--out",type=Path,default=BASE/"data")
    parser.add_argument("--skip-probes",action="store_true")
    args=parser.parse_args()
    if args.out.resolve().is_relative_to(args.root.resolve()):
        parser.error("Keep outputs outside the game installation.")
    data=audit(args.root,not args.skip_probes)
    args.out.mkdir(parents=True,exist_ok=True)
    (args.out/"cards.json").write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf-8")
    with (args.out/"cards.csv").open("w",newline="",encoding="utf-8-sig") as f:
        writer=csv.DictWriter(f,fieldnames=list(data["fields"][0])[:10],extrasaction="ignore")
        writer.writeheader()
        writer.writerows(data["fields"])
    print(json.dumps({k:v for k,v in data.items() if k not in ("fields","shapes")},ensure_ascii=False,indent=2))
