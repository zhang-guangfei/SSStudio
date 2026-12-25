"""Refresh the offline review ZIP only after checking it against the released binaries."""
from pathlib import Path
import os,json,hashlib,zipfile

root=Path(__file__).resolve().parents[2]
os.chdir(root)
import subprocess
paths=json.loads(subprocess.check_output(['node','-p',"JSON.stringify(require('./Packaging/paths.cjs'))"]))
web,windows,empty_zip=[Path(paths[k]).relative_to(root) for k in ('web','windows','emptyZip')]
out=Path('Tests/Reports/sss/0000')
manifests=Path('SSS/abdata/source/manifests')

def report(name):
    return json.loads((out/(name+'.json')).read_bytes())

def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def check(path,d):
    assert digest(path)==d,path

verify=report('verification')
assert verify['verified'] and not verify['errors']
check(web,verify['webpage'])
check(Path(paths['personalZip']),verify['packaged'])
for f,d in verify['screenshots'].items():
    check(out/f,d)
for ext,entry in verify['offline']['exports'].items():
    check(out/('charaAuto-0000.'+ext),entry['sha256'])
assert len(report('editor-p3')['parameters'])==97 and not report('editor-p3')['errors']
nav=report('editor-navigation')
assert not nav['errors'] and nav['categories']==['面部','身体','发型','服装','饰物']
assert nav['advanced'] and nav['developer'] and nav['history'] and nav['imports']
assert nav['styles']==['svs','mtoon'] and nav['physicalInspection'] and nav['previousProfile']
ui=report('editor-p6')
assert not ui['errors'] and ui['blankGameCardImport'] and ui['svOutfitRoundtrip']
assert ui['display']['distinct']==4 and ui['tracks']['clearanceToggle']
scenes=ui['sceneImages']
assert scenes['distinct']==scenes['count']==6 and scenes['undo'] and scenes['native'] and scenes['svs']
assert 'preview-scenes.png' in ui['shots']
backgrounds=json.loads((manifests/'backgrounds-0000.json').read_bytes())['images']
assert [bg['id'] for bg in backgrounds]==[f'svs{i:02}' for i in range(6)]
for bg in backgrounds:
    assert (bg['width'],bg['height'])==(1920,1080)
    check(manifests.parents[1]/'standard/textures'/bg['asset'],Path(bg['asset']).stem)
sv=report('sv-interchange')['coverage']
assert sv['cards']==sv['exactNoChange']==sv['preservedGameFields']==sv['preservedProfile']==sv['editedSVChara']==40
assert sv['shapeValuesReadBack']==40*97
game=report('sv-export')
check(out/game['file'],game['sha256'])
assert game['defaultProfile'] and game['defaultGameFieldsExceptImage'] and game['payloadByteExact']
assert game['coordinatesMatchTemplate']
outfits=report('outfits/verification')
assert outfits['webpage']==verify['webpage'] and not outfits['errors']
assert outfits['initial']==game['initial']==0 and outfits['sourceInitial']==game['sourceInitial']==1 and outfits['restored'] and outfits['reimported']
assert outfits['checkedSlots']==24 and outfits['shapes']==97
assert outfits['sourceCoordinateBlock']==outfits['startupSV']['coordinateBlock']
check(next((manifests.parent/'configurations/0000').glob('ill_Default_Female__*.bytes')),outfits['sourceSHA256'])
assert [o['coordinate'] for o in outfits['outfits']]==[0,1,2]
assert len({o['png'] for o in outfits['outfits']})==3
for row in outfits['outfits']:
    assert row['checkedSlots']==8 and row['card']['coordinateBlock']==outfits['sourceCoordinateBlock']
    ids={p['slot']:p['id'] for p in row['pieces']}
    assert [ids.get(k,0) for k in outfits['slots']]==game['coordinates'][row['coordinate']]
    check(out/'outfits'/(row['name']+'.png'),row['png'])
check(out/'preview.png',verify['screenshots']['svs-views.png'])
for variant in ('offline','local'):
    assert verify[variant]['scene']['light']['style']=='svs' and verify[variant]['mtoon']['light']['style']=='mtoon'
assert report('body-retarget')['samples']==303
assert len([r for r in report('parameter-coverage') if r['maxMm']>0])==97
assert report('body-calibration')['summary']['maxResetMm']==0
current=json.loads(Path('SSS/DefaultData/Character/0000/runtime.json').read_bytes())
assert current['sha256']==report('rig-seam')['sha256']==report('catalog-card')['sha256']
assert current['optionId']==report('catalog-card')['optionId']
assert len(report('catalog-card')['additions'])==24 and report('rig-seam')['ok']
assert report('cloth-source')['totals']['garments']==34
assert report('hair-motion-all')['counts']['cases']==22011
empty=report('empty-runtime')
assert not empty['failures'] and any('物理光照' in x for x in empty['checks'])
check(empty_zip,empty['details']['zip']['sha256'])
fit=report('automation/fit-reference')
assert fit['source']==current['sha256'] and fit['landmarks']==42 and fit['replay'] and fit['roundTrip']
assert {r['kind'] for r in fit['tests']}=={'front','multiview','measurements','calibrated'}
assert all(r['errorMm']<r['initialErrorMm']*.025 for r in fit['tests'])
delivery=json.loads((manifests/'svs-shaders-0000.json').read_bytes())
check(Path('SSS/Shaders/SVS/Vendor/svs.mjs'),delivery['module'])
check(manifests.parents[1]/'material/shaders'/(delivery['sha256']+'.json'),delivery['sha256'])
cloth=report('cloth-check/verification')
assert cloth['runtime']==current['sha256'] and not cloth['errors'] and len(set(cloth['tops']))==9
assert cloth['result']['initial']==cloth['result']['6']
assert cloth['shaders']==delivery['sha256']
assert cloth['result']['shadowCache']==dict(static=0,orbit=0,invalidated=4,light=4,shape=4,sample=4,exact=True)
tested=cloth['result']['garments']
assert set(tested)==set(delivery['garments']) and len(tested)==34
assert sum(p['meshes'] for p in tested.values())==39
binding=cloth['result']['skinBinding']
assert binding['meshes']==39 and binding['proxies']==117 and binding['vertexChecks']>0 and binding['maxErrorMm']<.001
for k,p in tested.items():
    assert p['family']==delivery['garments'][k]['family'] and p['pixels']>0
assert not any(cloth['result']['resources'].values())
controlled=report('svs/controlled')
assert controlled['shaders']==delivery['sha256'] and controlled['native']['mae']<.5
assert not controlled['error'] and controlled['reset']==controlled['recovered']['peak']==0
assert all(cloth['result'][k] for k in ('camera','depth','shadow','wetness','light','skin','visibility','tint','restore'))
svs=report('svs/verification')
assert svs['webpage']==verify['webpage'] and svs['card'] and not svs['errors']
assert svs['auto']['sweat'] and svs['auto']['changed'] and svs['auto']['restored']
assert not svs['exported']['errors'] and not svs['exported']['warnings']
shots=svs['screenshots']
camera_ref=report('camera/reference')
camera_reports=['reference','no-stencil-resolve','before','before-4k','after','after-4k','editor','editor-4k']
ref=report('editor-performance/reference')
previous_edit,edit=[report('editor-performance/'+k) for k in ('before','after')]
assert previous_edit['webpage']==ref['webpage'] and edit['webpage']==verify['webpage']
assert previous_edit['viewport']==edit['viewport'] and previous_edit['startup']['gpu']==edit['startup']['gpu']
assert previous_edit['browser']==edit['browser'] and not previous_edit['errors'] and not edit['errors']
for k in ('face','body','light'):
    result=edit['tests'][k]
    assert result['dt']['n']==previous_edit['tests'][k]['dt']['n']==45
    assert result['clone']['mean']==result['json']['mean']==0 and result['frames']['mean']==1
    assert result['inputMs']['p95']<previous_edit['tests'][k]['inputMs']['p95']
assert edit['tests']['outfitWarm']['dt']['mean']<previous_edit['tests']['outfitWarm']['dt']['mean']
shade=report('editor-performance/editor-shading')
assert shade['webpage']==verify['webpage'] and not shade['errors']
for k,d in shade['images'].items():
    check(out/'editor-performance'/k,d)
assert len(shade['shadow'])==6 and all(m['changed']>20 for m in shade['shadow'].values())
assert shade['hem']['raisedPixels']<3 and all(shade['lining'][k]['dark']==shade['lining'][k]['total']>0 for k in ('initial','0','1','3'))
for k in ('forearms','shirtEdges'):
    assert shade['outline']['3'][k]['changed']>shade['outline']['1'][k]['changed']>20
    assert shade['outline']['0'][k]['peak']==0
assert all(tested[k]['ink']['boundedAlpha'] and tested[k]['ink']['resetExact'] for k in ('top/52','bottom/33','shoes/1','shoes/2'))
for k in ('top/52','top/3','socks/5','legwear/1'):
    assert tested[k]['bands']['sameSharpBlur']['changed'] and tested[k]['bands']['zeroNone']['changed']==0
eyes=report('eyes/verification')
sliders=report('eyes/light-slider')
assert eyes['webpage']==sliders['webpage']==verify['webpage']
assert not eyes['errors'] and eyes['roundtrip'] and not sliders['errors'] and sliders['precisionSaved']
assert {(s['width'],s['key']) for s in sliders['samples']}=={(w,k) for w in (1920,900,390) for k in ('azimuth','elevation')}
assert eyes['triangles']==416 and all(eyes['blink'].values())
frames=eyes['frames']
assert frames['undo']==frames['natural']==frames['restored']!=frames['gag']==frames['redo']
assert frames['card-reload']!=frames['oblique']
for k,d in frames.items():
    check(out/'eyes'/(k+'.png'),d)
eye_data=json.loads((manifests/'gag-eyes-0000.json').read_bytes())
check(manifests.parents[1]/eye_data['file'],eye_data['sha256'])
check(manifests.parents[1]/'standard/textures'/eye_data['texture'],eye_data['texture'].split('.')[0])
for entry in eye_data['heads']:
    check(manifests.parents[1]/'standard/meshes'/entry['glb'],entry['glb'].split('.')[0])
hems=json.loads((manifests/'shirt-hems-0000.json').read_bytes())
check(Path(hems['module']),hems['sha256'])
for entry in hems['parts']:
    check(manifests.parents[1]/'standard/meshes'/entry['glb'],entry['glb'].split('.')[0])
shirt=report('editor-performance/shirt-fit')
assert shirt['module']==hems['sha256'] and shirt['source']==current['sha256']
assert {s['slot'] for s in shirt['results']}=={52,19}
assert all(s['minMM']>0 and s['shapes']==20 and s['clips']==9 for s in shirt['results'])
for tag in ['','-4k']:
    previous,current_run=[report('camera/'+name+tag) for name in ['before','after']]
    final_run=report('camera/editor'+tag)
    assert previous['webpage']==camera_ref['webpage'] and current_run['webpage']==ref['webpage']
    assert not final_run['errors'] and final_run['webpage']==verify['webpage']
    assert all(current_run[k]==final_run[k] for k in ['window','width','height','gpu','runs','frames','browser'])
    measured=final_run['measurements']['svs']
    assert measured['blits']['max']==1 and measured['uploads']['max']==0
    assert measured['cpu']['mean']<current_run['measurements']['svs']['cpu']['mean']
    assert all(row['extra']==0 and row['last']==row['final'] for row in measured['tests'])
    assert all(previous[k]==current_run[k] for k in ['window','width','height','gpu','runs','frames','browser'])
    before,after=[r['measurements']['svs'] for r in [previous,current_run]]
    assert not current_run['errors'] and after['draws']['mean']<before['draws']['mean']
    assert after['dt']['p95']<before['dt']['p95']
    assert all(row['extra']==0 and row['last']==row['final'] for row in after['tests'])
views={k for k in shots if not k.startswith('editor-') and k not in ('display','lighting')}
assert len(views)==22 and all(ref['screenshots'][k]==camera_ref['screenshots'][k] for k in views)
# Keep the optimisation and clothing baselines. The new plate and jaw ink
# intentionally change the full-frame hashes, so also check foreground pixels.
prior=report('editor-performance/svs-verification-before-ambience')
assert {k for k in views if prior['screenshots'][k]!=ref['screenshots'][k]}=={'shadow-sharp','shadow-blur','shadow-soft','shadow-none'}
ambience=report('ambience/verification')
px=report('ambience/pixels')
ink=report('ambience/mtoon')
assert px['baseline']==prior['webpage'] and prior['screenshots']['back']==shots['back']
assert px['webpage']==ambience['webpage']==verify['webpage'] and not ambience['errors']
assert set(px['views'])==views and sum(v['sceneImage'] for v in px['views'].values())==8
assert all(v['tested']>300000 and v['changed']/v['tested']<(.002 if v['sceneImage'] else .015) for v in px['views'].values())
for style in ['svs','mtoon']:
    assert all(px['edges'][style][k]>50 for k in ('arm','chin','shirt'))
for key in ['google','night','gemini']:
    a,b=[ambience['backdrops'][key+'-'+s] for s in ('svs','mtoon')]
    assert len(a)==len(b)==5 and max(abs(i-j) for u,v in zip(a,b) for i,j in zip(u,v))<=5
assert ink['sha256']==current['sha256'] and ink['result']['registered']==34 and not ink['errors']
assert all(ink['result'][k]['thick']>ink['result'][k]['thin']>5 for k in ['base','top','bottom','shoes','item0','front','back'])
for k,d in ambience['images'].items():
    check(out/'ambience'/(k+'.png'),d)
music=json.loads((manifests/'music-0000.json').read_bytes())
assert ambience['asset']==music['asset'] and ambience['track']==music['id']=='sv_bgm_01'
check(manifests.parents[1]/'standard/audio'/music['asset'],Path(music['asset']).stem)
assert abs(ambience['music']['duration']-music['frames']/music['sampleRate'])<.1
assert all(ambience['music'][k] for k in ('loop','embedded','wrap','persistent'))
assert len({shots['shadow-'+k] for k in ('sharp','blur','soft','none')})==4
assert shots['head']==shots['undo']!=shots['reshaped']
assert shots['casual']==shots['casual-return']
assert shots['calibrated']==shots['msaa']
assert len({shots[k] for k in ('msaa','sweat','wet','relit')})==4
assert svs['auto']['initialCoordinate']==0
presets=report('maker-presets')
assert presets['webpage']==verify['webpage'] and not presets['errors']
assert presets['api'] and presets['sv'] and presets['native'] and presets['diff']>500 and presets['isolated']>2000
assert len(set(presets['heads']))==2
assert presets['freshHead'] and presets['exportMeshes']>5 and presets['restoreDiff']<=4
for i,d in enumerate(presets['heads'],1):
    check(out/f'head-{i}.png',d)
for k,n in [('nipId',7),('underhairId',14)]:
    tested=presets['body'][k]
    assert tested['options']==n and tested['reset'] and tested['tint']>0
    assert len(tested['pixelChanges'])==n-1 and min(tested['pixelChanges'])>0
assert len({shots[k] for k in ('casual','office','swim')})==3
assert len({shots['shadow-'+k] for k in ('sharp','soft','blur','none')})==4
for name,sha in shots.items():
    check(out/'svs'/(name+'.png'),sha)
studio=report('studio/verification')
editor=report('studio/editor')
assert studio['webpage']==editor['webpage']==verify['webpage']
assert not studio['errors'] and not studio['exported']['errors'] and not studio['exported']['warnings']
assert not editor['errors'] and editor['undo'] and editor['markerRoundTrip'] and editor['style']=='svs'
assert studio['styles']==['svs','mtoon'] and studio['initialStyle']==svs['auto']['initialStyle']=='svs'
assert svs['auto']['legacy'] and svs['auto']['legacyCel']
assert all(abs(editor['result'][k]-v)<.001 for k,v in editor['hidden'].items())
for name,sha in {**studio['screenshots'],**editor['shots']}.items():
    check(out/'studio'/(name+'.png'),sha)
assert studio['screenshots']['mtoon-head']==studio['screenshots']['restored-head']
assert len({studio['screenshots']['svs-'+s] for s in ('soft','blur','none','sharp')})==4
for p in (web,windows/'app/charaAuto.js'):
    source=p.read_bytes()
    assert all(label.encode() not in source for label in ['timelineEdit','setTimeline','八拍','导出动画'])
    assert 'fit-reference'.encode() in source and b'svs' in source and b'<option value="studio">' not in source
    assert b'charaAuto.cel.' not in source and b'pbr-check' in source
    del source
for title,total,hits in [('outfit-motion',171,8),('outfit-cycles',495,49),('outfit-cycles-raw',495,207),
                         ('outfit-catalog',1235,484),('p6-regions',171,3),('p6-cycles',495,13),('p6-catalog',1235,429)]:
    rows=[r for r in report(title).values() if isinstance(r,dict) and 'alignedSamples' in r]
    assert sum(r['samples'] for r in rows)==total and sum(r['alignedSamples'] for r in rows)==hits,title
for key,d in report('svs-menus')['editorFiles'].items():
    check(Path(key),d)
items=[web,windows/'assets/THIRD_PARTY.txt',windows/'README.md']
items.extend(out/'camera'/(tag+'.json') for tag in camera_reports)
items.extend([manifests/'music-0000.json',out/'editor-performance/svs-verification-before-ambience.json'])
items.extend(out/'ambience'/file for file in ['verification.json','mtoon.json','pixels.json'])
items.extend(out/'ambience'/(k+'.png') for k in ambience['images'])
items.extend([manifests/'gag-eyes-0000.json',out/'eyes/verification.json',out/'eyes/light-slider.json'])
items.extend(out/'eyes'/(name+'.png') for name in frames)
items.extend(out/'editor-performance'/name for name in ['before.json','after.json','reference.json','editor-shading.json','shirt-fit.json',*shade['images']])
items.extend([manifests/'shirt-hems-0000.json',Path('Docs/Development/EDITOR-PERFORMANCE.md')])
items.extend(Path('Docs')/x for x in ['Development/CAMERA-PERFORMANCE.md','Engine/ENGINE.md','Roadmap/PLAN.md','UserGuide/SVS-MENUS.md','UserGuide/STUDIO.md','Shaders/SVS-RENDER.md','Assets/SVS-RESEARCH.md','Engine/REFERENCE-FIT.md'])
items.extend(manifests/(k+'-0000.json') for k in [
    'rig','hair','look','face','body','styles','wardrobe','eyes','previews','skin','gloss','poses','cloth-materials','backgrounds','svs-shaders','heads','body-layers'])
items.extend(out/f for f in [
    'maker-presets.json','head-1.png','head-2.png','0000.shape.json','foundation.json','parameter-coverage.json','parameter-coverage.md','preview.png',
    'source.json','verification.json','rig-seam.json','assembly.json','editor-navigation.json','advanced-tools.png','physical-materials.png','editor-p3.json','editor-p6.json',
    'charaAuto-0000.sss.zip','charaAuto-0000.glb','charaAuto-0000.chara.png','charaAuto-0000.obj',
    'charaAuto-0000-SVChara.png','blender-return.glb','README.md','body-retarget.json','wardrobe-check.json',
    'eye-picker.png','eyebrow-picker.png','wardrobe.png','accessories.png','inspection.png','sv-roundtrip.png',
    'svs-menus.json','sv-interchange.json','sv-export.json','svs-poses.json','outfit-motion.json','cloth-rig.json',
    'cloth-source.json','catalog-card.json','empty-runtime.json','body-calibration.json','hair-motion-all.json',
    'outfit-cycles.json','outfit-regions.json','outfit-cycles-raw.json','outfit-catalog.json','calibration-and-contact.md',
    'p6-cycles.json','p6-regions.json','p6-catalog.json'])
items.extend([out/'cloth-check/verification.json',out/'svs/controlled.json',out/'svs/verification.json',out/'outfits/verification.json'])
items.extend(out/'outfits'/(o['name']+'.png') for o in outfits['outfits'])
items.extend(out/'svs'/(name+'.png') for name in shots)
items.extend(out/f for f in [*verify['screenshots'],*ui['shots']])
items.extend(sorted(p for p in (out/'automation').iterdir() if p.is_file() and p.suffix in ['.glb','.png','.json']))
items.extend([out/'studio/verification.json',out/'studio/editor.json'])
items.extend(out/'studio'/(name+'.png') for name in sorted({*studio['screenshots'],*editor['shots']}))
assert not any(p.name in {'dance.glb','timeline.json','timeline.patch'} for p in items)
assert len(items)==len(set(items))
archive=Path(paths['release'])/'charaAuto-0000-review.zip'
def member(p):
    if p==web: return 'index.html'
    if p.is_relative_to(windows):return ('SSS'/p.relative_to(windows)).as_posix()
    return p.as_posix()
tmp=archive.with_suffix('.tmp')
guide="""charaAuto · 00 号制作器
解压后在 Chrome 或 Edge 中打开根目录的 index.html。新建 00 号默认穿常服。三套搭配保留原卡数据。
如果先前有个人存档，请先保存，再从导入菜单载入内置 00 号。
操作指南见 SSS/README.md。独立 Windows 包另行提供，无需安装原游戏。
内置 00 号默认使用 SVS。右上角可切换 MToon，在「设置 → 高级工具 → 材质编辑」可用物理光照检查外部模型。
在「导入 → 参考图拟合」可标注正面或侧面图片。
默认使用 SVS 校准光照，可在「预览设置 → 打光」恢复预设打光。
「面部 → 轮廓」可切换两套基础头型。在 SVS 模式下可在「身体」临时隐藏服装查看完整皮肤。详见 Docs/Assets/SVS-RESEARCH.md、Docs/Shaders/SVS-RENDER.md、Docs/UserGuide/STUDIO.md 与 Docs/Engine/REFERENCE-FIT.md。
滑块、换装、视角、服装阴影和下摆实测见 Docs/Development/EDITOR-PERFORMANCE.md。
默认背景为Google · 晴朗晨光。右上角 BGM 可播放 SVS 音乐，在「预览设置 → 音乐」调节音量，「预览设置 → 主题」同步切换摄影棚和界面配色。对比图在 Tests/Reports/sss/0000/ambience。
当前三套搭配的截图在 Tests/Reports/sss/0000/outfits。历史 P6 动作与面板截图保留旧西装组合。
模型、PNG 卡、移交包、预览和测试报告位于 Tests/Reports/sss/0000。
SVS 使用 -SVChara.png。请直接复制文件，图片编辑器重新保存可能损坏附加数据。
charaAuto 项目跨设备使用 .sss.zip。Blender 使用 .glb。
打开 Tests/Reports/sss/0000/calibration-and-contact.md 可查看身体五档位移和服装、发束测量。
本包包含离线应用和验收资料，文档中的开发源码、原件路径和 Windows 包指向原工作区。
"""
with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as z:
    for p in items:
        z.write(p,member(p))
    z.writestr('使用说明.txt',guide)
    z.writestr('SHA256SUMS', ''.join(f'{digest(p)}  {member(p)}\n' for p in items))
with zipfile.ZipFile(tmp) as z:
    assert z.testzip() is None
    for p in items:
        assert z.read(member(p))==p.read_bytes(),p
    print('Verified',len(z.namelist()),'entries')
tmp.replace(archive)
print(archive,archive.stat().st_size,digest(archive))

