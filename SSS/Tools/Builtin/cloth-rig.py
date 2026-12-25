"""Check actual component ownership and joint budgets of all worn renderers."""
from pathlib import Path
import hashlib, json, sys
src=Path(sys.argv[1])
repo=Path(__file__).resolve().parents[3]
catalog=json.loads((repo/'SSS/abdata/source/manifests/wardrobe-0000.json').read_bytes())
looks=[{'top':3,'bottom':12,'socks':4,'shoes':5},{'top':6,'bottom':17,'socks':5,'shoes':7},{'innerTop':3,'innerBottom':2,'shoes':26}]
parts=[p for p in catalog['parts'] if any(o.get(p['slot'])==p['selection'] for o in looks)]
assert len(parts)==11
output=[]
for b in sorted(set(p['bundle']for p in parts)):
 path=src/('08_Structure/abdata/'+b+'.jsonl')
 D={i:(k,o)for c,k,i,o in map(json.loads,path.open('r',encoding='utf-8-sig'))}
 G={i:o['m_Name']for i,(k,o) in D.items() if k=='GameObject'}
 T={i:(o['m_GameObject']['m_PathID'],o['m_Father']['m_PathID']) for i,(k,o)in D.items()if k in ['RectTransform','Transform']}
 def tree(i):
  g,p=T[i]
  return (tree(p)+'/' if p else '')+G[g]
 paths={g:tree(i)for i,(g,_)in T.items()}
 scripts={i:o['m_Name']for i,(k,o) in D.items() if k=='MonoScript'}
 for p in parts:
  if p['bundle']!=b:continue
  root=p['root']
  scriptsFound=[]
  for i,(k,o)in D.items():
   if k!='MonoBehaviour' or not o.get('m_GameObject'):continue
   ref=paths.get(o['m_GameObject']['m_PathID'],'')
   if ref.split('/')[0]!=root:continue
   name=scripts.get(o['m_Script']['m_PathID'],'unresolved')
   scriptsFound.append({'path':ref,'class':name,'enabled':bool(o['m_Enabled'])})
  assert scriptsFound,root
  renderers=[]
  for mesh in p['meshes']:
   kind,obj=D[int(mesh['rendererID'])]
   assert kind=='SkinnedMeshRenderer' and str(obj['m_Mesh']['m_PathID'])==mesh['pathID']
   assert len(obj['m_Bones'])==mesh['sourceJoints']
   renderers.append(dict(mesh=mesh['renderer'],sourceJoints=mesh['sourceJoints'],used=mesh['usedSlots'],vertices=mesh['vertices'],triangles=mesh['triangles'],weightSumError=mesh['weightSumError'],path=paths[obj['m_GameObject']['m_PathID']]))
  output.append(dict(slot=p['slot'],selection=p['selection'],name=p['name'],root=root,glb=p['glb'],scripts=scriptsFound,renderers=renderers))
  print(root, [x['class']for x in scriptsFound])
report=repo/'Tests/Reports/sss/0000/cloth-rig.json'
report.parent.mkdir(parents=True, exist_ok=True)
report.write_text(json.dumps(output,ensure_ascii=False,indent=2),encoding='utf-8')

