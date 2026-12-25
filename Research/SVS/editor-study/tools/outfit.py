# /// script
# requires-python = ">=3.10"
# dependencies = ["UnityPy==1.25.4", "msgpack==1.2.4"]
# ///
"""索引物品冲突、挂点和候选资源。只统计名称和引用，不写出模型和图像。"""
from collections import Counter,defaultdict
from pathlib import Path
import argparse,csv,gc,json
import UnityPy
import audit_cards as cards
from audit_catalog import parse,check

def analyse(root,out):
    ab=root/'abdata'
    types={t['name']:t for t in json.loads((out/'api.json').read_text('utf-8-sig'))['types']}
    def lookup(name):
        return {k['value']:k['name'] for k in types[name]['fields'] if 'value' in k}
    keys=lookup('ChaListDefine.KeyType')
    kinds=lookup('ChaListDefine.CategoryNo')
    parents=lookup('ChaAccessoryDefine.AccessoryParentKey')
    check([keys[k] for k in [26,31,32,33,57,61,67,138]]==
          ['ID','MainAB','MainData','MainManifest','Parent','ShapeAnime','ThumbAB','ShapeAnimeAB'])
    db=defaultdict(list)
    paths=defaultdict(Counter)
    pathUse=defaultdict(Counter)
    cats=Counter()
    pairs=defaultdict(set)
    defaults=Counter()
    sources=Counter()
    for p in sorted((ab/'list/characustom').glob('*.unity3d')):
        for o in UnityPy.load(str(p)).objects:
            if o.type.name!='TextAsset':continue
            t=o.read()
            cat,grp,rows=parse(t.m_Script.encode('utf8','surrogateescape'))
            sources[cat]+=1
            for i,r in rows.items():
                db[cat,i].append((p.stem,grp,r))
                cats[cat]+=1
                if 121<=cat<=130:defaults[r[57]]+=1
                for j,val in r.items():
                    if val and val.lower().endswith('.unity3d'):
                        paths[val.lower()][keys[j]]+=1
                        pathUse[keys[j]][val.lower()]+=1
                if 99<=cat<=130 and r.get(31,'').lower().endswith('.unity3d') and r.get(32):
                    pairs[r[31].lower()].add(r[32])
    existing={p.relative_to(ab).as_posix().lower() for p in ab.rglob('*.unity3d')}
    check(set(paths)<=existing)
    def root_names(path):
        objs=UnityPy.load(str(ab/path)).objects
        go={o.path_id:o.read().m_Name for o in objs if o.type.name=='GameObject'}
        return {t.m_GameObject.path_id:go[t.m_GameObject.path_id] for o in objs if o.type.name in ('Transform','RectTransform')
                and (t:=o.read()).m_Father.path_id==0}
    resolved={}
    for path in sorted(pairs):
        roots=set(root_names(path).values())
        for tag in pairs[path]:resolved[path,tag]=tag in roots
        gc.collect()
    def bone_names(part):
        return {o.read().m_Name for o in UnityPy.load(str(ab/f'chara/{part}/bone/000.unity3d')).objects if o.type.name=='GameObject'}
    heads=bone_names('head')
    bodies=bone_names('body')
    anchor=Counter()
    statuses=Counter()
    hits=Counter()
    outfits=Counter()
    totals=Counter()
    for f in sorted(root.glob('DefaultData/[0-3]/*/female/*.png')):
        with f.open('rb') as stream:
            cards.png_header(stream)
            sample=cards.parse(stream.read())
        for clothes,acc,_,hair,_ in sample.blocks['Coordinate']:
            totals['outfits']+=1
            found=set()
            for group,start,blocks in [('衣物',105,clothes),('发型',101,hair),('饰物',None,acc)]:
                for slot,item in enumerate(blocks['parts']):
                    cat=slot+start if start else item['type']
                    pair=(cat,item['id'])
                    matches=db.get(pair,[])
                    totals['slots']+=1
                    hits[pair]+=1
                    if not matches:totals['missingSlots']+=1
                    if len(matches)>1:
                        totals['multiSlots']+=1
                        found.add(pair)
                    if group=='饰物' and cat!=120:
                        key=item['parentKeyType']
                        anchor[key]+=1
                        names={r.get(57) for _,_,r in matches}
                        statuses['matchAfterTrim']+=int(parents.get(key) in {v.strip() for v in names})
                        statuses['unknown']+=int(key not in parents)
                        statuses['match' if parents.get(key) in names else 'different']+=1
            if found:totals['multiOutfits']+=1
            outfits.update(found)
    conflicts=[]
    for (cat,id_),items in sorted(db.items()):
        if len(items)==1:continue
        cols=set().union(*(r.keys() for _,_,r in items))
        diff=[keys[j] for j in sorted(cols) if len({r.get(j) for _,_,r in items})>1]
        conflicts.append(dict(category=cat,kind=kinds[cat],id=id_,different=diff,slots=hits[cat,id_],outfits=outfits[cat,id_],
            sources=[dict(table=table,group=g,bundle=r.get(31),asset=r.get(32),manifest=r.get(33),
                          rootMatch=resolved.get((r.get(31,'').lower(),r.get(32)))) for table,g,r in sorted(items)]))
    graph=[dict(category=c,id=i,name=kinds[c],asset=r.get(32),bundle=r[31],shape=r[61],shapeBundle=r[138],
                rootMatch=resolved[r[31].lower(),r[32]]) for (c,i),items in sorted(db.items()) if c in (99,100) for _,_,r in items]
    anchors=[dict(id=i,name=name,head=name in heads,body=name in bodies,observed=anchor[i],catalog=defaults[name]) for i,name in sorted(parents.items())]
    summary=dict(rows=sum(cats.values()),distinct=len(db),tables=sum(sources.values()),conflicts=len(conflicts),
                 usedConflicts=sum(bool(k['slots']) for k in conflicts),paths=len(paths),rootBundles=len(pairs),
                 pairsChecked=len(resolved),rootsMatched=sum(resolved.values()),accessoryNodes=len(anchor),
                 anchorComparison=statuses,knownAnchors=sum(x['head'] or x['body'] for x in anchors),
                 namedDefaultMissing=sorted(set(defaults)-set(parents.values())),**totals)
    space=[dict(cat=c,id=i,raw=r[57],slots=hits[c,i]) for (c,i),items in sorted(db.items()) for _,_,r in items if r.get(57) and r[57].strip()!=r[57]]
    return dict(summary=summary,whitespace=space,models=graph,conflicts=conflicts,anchors=anchors,
        columns={k:dict(occurrences=sum(v.values()),bundles=len(v)) for k,v in sorted(pathUse.items())},
        unconfirmedRoots=[dict(file=p,root=t) for (p,t),v in sorted(resolved.items()) if not v],
        categories=[dict(id=c,kind=kinds.get(c),tables=sources[c],rows=cats[c],unique=sum(cc==c for cc,i in db),
                         slots=sum(v for (cc,i),v in hits.items() if cc==c)) for c in sorted(cats)])

if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('game',type=Path,nargs='?',default=cards.ROOT)
    cli.add_argument('--out',type=Path,default=Path(__file__).resolve().parents[1]/'data')
    args=cli.parse_args()
    if args.out.resolve().is_relative_to(args.game.resolve()):cli.error('Keep outputs outside game directory')
    data=analyse(args.game,args.out)
    print(json.dumps(data['summary'],ensure_ascii=False))
    (args.out/'outfit.json').write_text(json.dumps(data,indent=2,ensure_ascii=False),encoding='utf8')
    with (args.out/'conflicts.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f)
        w.writerow('分类 类名 条目ID 差异列 槽位命中 搭配命中 来源表 分组 MainAB MainData MainManifest 根同名'.split())
        for d in data['conflicts']:
            for s in d['sources']:
                w.writerow([d['category'],d['kind'],d['id'],' '.join(d['different']),d['slots'],d['outfits'],
                            s['table'],s['group'],s['bundle'],s['asset'],s['manifest'],s['rootMatch']])

