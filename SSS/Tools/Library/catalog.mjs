// Derive the user-facing catalog exclusively from the active preset and its
// registrations. Never scan stored assets, archived inputs or personal data.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import wardrobe from '../Builtin/wardrobe-library.cjs'

const root=fileURLToPath(new URL('../../abdata/',import.meta.url))
const check=process.argv.includes('--check')
assert.ok(process.argv.slice(2).every(a=>a==='--check'),'Usage: node Tools/Library/catalog.mjs [--check]')
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const pointer=json(new URL('../../DefaultData/Character/0000/runtime.json',import.meta.url))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const ordered=(a,b)=>a<b?-1:a>b?1:0
const labels={body:'身体',head:'头部与面部',eye:'眼睛与眉睫',hair:'发型',clothes:'服装',accessory:'饰物',thumb:'缩略图'}
const slots={front:'前发',back:'后发',side:'侧发',otherHair:'其他发束',top:'上装',bottom:'下装',
 innerTop:'内搭上装',innerBottom:'内搭下装',gloves:'手套',legwear:'裤袜',socks:'袜子',shoes:'鞋',item0:'饰物'}
const layers={eye:'虹膜',pupil:'瞳孔',white:'眼白',brow:'眉毛',lash:'上眼线',lower:'下眼线',
 lid:'眼睑',hiA:'眼部高光',grade:'虹膜渐变',lip:'唇色',line:'唇线',cheek:'腮红',nose:'鼻部',shadow:'眼影'}
const eyeSlots=new Set(['eye','pupil','white','brow','lash','lower','lid','hiA','grade'])
const hairSlots=new Set(['front','back','side','otherHair'])
const localized={なし:'无',ハート:'爱心',バツ:'叉号',アイドル:'偶像'}
const extensions={glb:'meshes',mp3:'audio',png:'textures',deflate:'textures',json:'presets'}
const entries=Object.entries
const assets=new Map(), items=new Map(), manifests=new Map()

function location(relative){
 assert.ok(relative && !/[\\:\0]/.test(relative))
 let full=root
 for(const part of relative.split('/')){
  assert.ok(part && part!=='.' && part!=='..')
  full=path.join(full,part)
  assert.ok(!fs.lstatSync(full,{throwIfNoEntry:false})?.isSymbolicLink(),'Linked path: '+relative)
 }
 return full
}
function file(relative,hash,use){
 assert.match(hash,/^[a-f0-9]{64}$/)
 let record=assets.get(relative)
 if(!record){
  const raw=fs.readFileSync(location(relative))
  assert.equal(digest(raw),hash,'Asset digest mismatch: '+relative)
  record={path:relative,sha256:hash,bytes:raw.length,uses:new Set()}
  assets.set(relative,record)
 }
 assert.equal(record.sha256,hash)
 record.uses.add(use)
 return relative
}
function standard(id,use){
 assert.match(id,/^[a-f0-9]{64}\.(?:glb|png|deflate|mp3|json)$/)
 return file('standard/'+extensions[id.slice(65)]+'/'+id,id.slice(0,64),use)
}
function manifest(name){
 if(!manifests.has(name))manifests.set(name,json(location('source/manifests/'+name+'-0000.json')))
 return manifests.get(name)
}
function add(group,id,name,source,{asset,thumbnail,original,root:prefab,detail,textures}={}){
 assert.ok(labels[group] && !items.has(id) && name,'Invalid catalog entry: '+id)
 const row={group,id,name,source:'source/manifests/'+source+'-0000.json'}
 const use=id+' '+name
 if(asset)row.asset=standard(asset,use)
 if(original && original!==asset)row.original=standard(original,use+' · 装配前')
 if(prefab)row.prefab=prefab
 if(thumbnail)row.thumbnail=standard(thumbnail,use+' · 缩略图')
 if(textures){
  const ids=new Set(JSON.stringify(textures).match(/\b[a-f0-9]{64}\.(?:png|deflate)\b/g))
  ids.delete(asset)
  if(ids.size)row.textures=[...ids].sort().map(value=>standard(value,use+' · 材质'))
 }
 if(detail)row.detail=detail
 items.set(id,row)
}

const runtime=file('bundles/'+pointer.sha256+'.sss.zip',pointer.sha256,'00 号运行包')
const preset=standard(pointer.optionId+'.json','00 号部件与配色')
const options=json(location(preset))
const shader=manifest('svs-shaders')
const material=file('material/shaders/'+shader.sha256+'.json',shader.sha256,'SVS 渲染输入')
const styles=manifest('styles'),poses=manifest('poses'),gag=manifest('gag-eyes')
const maker=manifest('maker-previews')
function makerStyle(group,slot,id,name,source,entry){
 const key=slot+'/'+id,thumbnail=maker.thumbnails[slot][id].asset
 add(group,key,name,source,{...entry,thumbnail})
 add('thumb','thumb/'+key,name,'maker-previews',{asset:thumbnail})
}
standard(styles.digest+'.json','面部图层')
standard(poses.digest+'.json','动作数据')
file(gag.file,gag.sha256,'特殊眼型')
add('body','body/0','女性基础身体','rig',{asset:options.base,textures:[options.skin.map,manifest('skin').layers]})
for(const head of manifest('heads').heads)
 add('head','head/'+head.id,head.name,'heads',{asset:head.asset,root:head.source.root,
  textures:[head.detailMap,head.asset===options.head?options.headMaps:null]})
for(const style of manifest('skin').styles)
 makerStyle('body','skin',style.id,'身体细节 · '+style.name,'skin',{asset:style.normal,textures:style})
for(const [slot,choices] of entries(manifest('body-layers').slots)){
 for(const [id,entry] of entries(choices))
  makerStyle('body',slot,id,(slot==='nipId'?'乳头':'阴毛')+' · '+entry.name,'body-layers',entry)
}
for(const [slot,choices] of entries(styles.catalog)){
 for(const [id,entry] of entries(choices)){
  const variant=localized[entry.name]??entry.name.normalize('NFKC').replace(/^タイプ/,'类型 ')
  const name=(layers[slot]||slot)+' · '+variant
  const key=slot+'/'+id,thumbnail=entry.thumbnail?.[1]
  add(eyeSlots.has(slot)?'eye':'head',key,name,'styles',{asset:entry.mask?.[1],thumbnail})
  if(thumbnail)add('thumb','thumb/'+key,name,'styles',{asset:thumbnail})
 }
}
for(const [id,entry] of entries(manifest('eyes')))
 add('eye','color/'+id,'眼色预设 '+id,'eyes',{detail:entry.leftBaseColor})
for(const [id,entry] of entries(maker.eyePresets))
 makerStyle('eye','eyePreset',id,'SVS 眼睛预设 '+(+id+1),'maker-previews',{detail:entry.leftEye01Color})
const expressions=manifest('expressions')
for(const {id,name,left,right} of expressions.styles)
 add('eye','eyeSet/'+id,'特殊眼型 · '+name,'expressions',
  {asset:expressions.textures[left].asset,textures:[expressions.textures[right]]})
for(const style of manifest('gloss'))
 makerStyle('hair','gloss',style.selection,'发丝高光 · '+style.name,'gloss',{asset:style.id})
const previews=manifest('previews')
const clothes=new Map(manifest('wardrobe').parts.map(p=>[p.slot+'/'+p.selection,p]))
const cloth=manifest('cloth-materials')
const partCount={}
for(const {slot,selection,name,p} of options.catalog){
 const id=slot+'/'+selection,part=clothes.get(id),source=part??manifest('hair').parts[slot]
 assert.equal(source?.selection,selection,'Missing source: '+id)
 const group=hairSlots.has(slot)?'hair':slot==='item0'?'accessory':'clothes'
 const thumbnail=previews[id]?.source[1],title=(slots[slot]||slot)+' · '+name
 const detail=cloth.coordinates.map((o,i)=>o[slot]===selection?['常服','职业装','泳装'][i]:null).filter(Boolean).join('、')
 add(group,id,title,part?'wardrobe':'hair',{asset:p.asset,thumbnail,original:source.glb,root:source.root,detail,
  textures:[p.materials,source.textures,cloth.parts[id]?.textures]})
 if(thumbnail)add('thumb','thumb/'+id,title,'previews',{asset:thumbnail})
 partCount[group]=(partCount[group]??0)+1
}
const expanded={...options,catalog:[...options.catalog],files:{...options.files},previews:{}}
const expansion=wardrobe.extend(expanded)
if(expansion){
 const source='standard/wardrobe/manifest.json'
 const registry=json(location('source/manifests/wardrobe-svs-0000.json'))
 file(source,registry.sha256,'SVS 服装扩展库')
 const register=(id,use)=>{
  assert.match(id,/^[0-9a-f]{64}\.(glb|png)$/)
  return file('standard/wardrobe/'+(id.endsWith('.glb')?'meshes/':'textures/')+id,id.slice(0,64),use)
 }
 const recipes=new Map(expanded.catalog.map(recipe=>[recipe.slot+'/'+recipe.selection,recipe]))
 for(const part of expansion.parts){
  const id=part.slot+'/'+part.selection,recipe=recipes.get(id)
  const name=slots[part.slot]+' · '+recipe.name,use=id+' '+name
  assert.ok(!items.has(id)&&recipe.p.asset===part.glb)
  const asset=register(part.glb,use)
  const textures=[...new Set([part.textures,...part.materials.map(m=>m.textures)]
   .flatMap(t=>Object.values(t).map(o=>o.id)))].sort().map(t=>register(t,use+' · 材质'))
  const detail=[part.sourceName,part.coversBottom?'连体':'',part.meshes.some(m=>m.auxiliaryBones?.length)?'附加骨已重映射':''].filter(Boolean).join(' · ')
  items.set(id,{id,name,source,group:'clothes',asset,textures,prefab:part.root,detail})
  partCount.clothes++
 }
 assert.equal(partCount.clothes,registry.count)
}
const backgrounds=manifest('backgrounds').images.map(b=>({id:b.id,name:b.name,asset:standard(b.asset,b.name)}))
const music=manifest('music'),song=standard(music.asset,'背景音乐 · '+music.id)
// Some texture inputs only occur in material records. Include those as well
// as the files linked directly from the human-readable part tables.
for(const name of ['look','shirt-hems'])manifest(name)
for(const [name,data] of [...manifests,['0000',options]]){
 const use=name==='0000'?'00 号装配配置':name+'-0000.json'
 for(const id of new Set(JSON.stringify(data).match(/\b[a-f0-9]{64}\.(?:png|mp3|glb|deflate)\b/g)??[]))
  standard(id,use)
}
const files=[...assets.values()].sort((a,b)=>ordered(a.path,b.path)).map(r=>({...r,uses:[...r.uses].sort()}))
const standardCount=files.filter(r=>r.path.startsWith('standard/')).length
const rows=[...items.values()].sort((a,b)=>ordered(a.id.split('/').slice(0,-1).join('/'),b.id.split('/').slice(0,-1).join('/'))||
 Number(a.id.split('/').at(-1))-Number(b.id.split('/').at(-1)))
const outputs=new Map()
const escape=text=>String(text).replaceAll('|','\\|').replace(/[\r\n]+/g,' ')
const link=(name,asset)=>asset?'['+name+'](../../'+asset+')':''
const index=['# 00 号资产目录','',
 '按部位打开下方分类表，或使用 Excel 打开[全部款式表](parts.csv)，搜索编号、名称或 Unity 根对象。编号由槽位和款式组成，例如 `front/3` 是 3 号前发。','',
 '当前装配有 '+partCount.hair+' 款发件、'+partCount.clothes+' 件衣物鞋袜、'+partCount.accessory+' 件饰物。分类表还列出颜色、贴图、预设和关闭选项。多条记录可以复用同一文件。','',
 '| 分类 | 条目 |','| --- | ---: |']
for(const [group,label] of entries(labels)){
 const subset=rows.filter(r=>r.group===group)
 if(!subset.length)continue
 const dir='chara/'+group+'/README.md'
 index.push('| ['+label+'](../'+dir+') | '+subset.length+' |')
 const content=['# '+label+' · 00 号','',
  '[全部分类](../../list/README.md) · [按文件查用途](../../list/files.csv)','',
  '主文件列指向运行时模型或贴图。纯参数和关闭选项通过登记表查看。同一款式如有装配调整，另列原始转换模型。在[文件清单](../../list/files.csv)中搜索款式编号，可查关联贴图。','',
  '| 编号 | 名称 | 主文件 | 缩略图 | Unity 根对象或备注 | 来源 |','| --- | --- | --- | --- | --- | --- |']
 for(const row of subset){
  const main=[link(row.asset?.endsWith('.glb')?'模型':'贴图',row.asset),link('装配前',row.original)].filter(Boolean)
  content.push('| '+[row.id,escape(row.name),main.join(' · ')||'—',link('预览',row.thumbnail)||'—',
   escape([row.prefab,row.detail].filter(Boolean).join(' · '))||'—',link('登记表',row.source)].join(' | ')+' |')
 }
 outputs.set(dir,content.join('\n')+'\n')
}
index.push('','## 其他资源','',
 '[角色运行包](../'+runtime+') · [部件与配色](../'+preset+') · [材质包](../'+material+') · [动作登记](../source/manifests/poses-0000.json) · [音乐](../'+song+')','',
 '背景图包括 '+backgrounds.map(b=>'['+escape(b.name)+'](../'+b.asset+')').join('、')+'。','',
 '本表引用 '+standardCount+' 个标准化文件，另有角色运行包和材质包各一份。打开[文件清单](files.csv)按 SHA-256 或用途筛选，程序可直接读取 [catalog.json](catalog.json)。所有数据路径都相对于 abdata。','',
 '目录由当前登记表生成。在 SSS 目录运行 `node Tools/Library/catalog.mjs --check` 进行只读检查，去掉 `--check` 可重新生成。请勿直接修改生成结果。')
outputs.set('list/README.md',index.join('\n')+'\n')
outputs.set('list/catalog.json',JSON.stringify({version:1,character:'0000',runtime,preset,material,backgrounds,song,items:rows},null,2)+'\n')
const names=['分类','编号','名称','主文件','缩略图','Unity 根对象','备注','来源登记']
const csv=v=>'"'+String(v).replaceAll('"','""')+'"'
const partRows=rows.map(r=>[labels[r.group],r.id,r.name,r.asset||'',r.thumbnail||'',r.prefab||'',r.detail||'',r.source])
outputs.set('list/parts.csv','\uFEFF'+[names,...partRows].map(r=>r.map(csv).join(',')).join('\n')+'\n')
outputs.set('list/files.csv','\uFEFF相对路径,SHA-256,字节数,用途\n'+files.map(r=>[r.path,r.sha256,r.bytes,r.uses.join('、')].map(csv).join(',')).join('\n')+'\n')
for(const [key,content] of outputs){
 const target=location(key)
 if(check)assert.ok(fs.readFileSync(target,'utf8').replaceAll('\r\n','\n')===content,'Index out of date: '+key)
 else{
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.writeFileSync(target,content)
 }
}
console.log(check?'Verified':'Indexed',{...partCount,standardCount,files:files.length,entries:rows.length})
