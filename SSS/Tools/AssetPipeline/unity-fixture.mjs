// A synthetic Unity authoring project. All objects are non-character calibration geometry.
import fs from 'node:fs'
import path from 'node:path'
import {PNG} from 'pngjs'
import fixtureData from './fixtures.cjs'

const {fixture,triangle,png}=fixtureData
export const ids={base:'-1122334455667788001',shared:'-1122334455667788002',prop:'-1122334455667788003'}
const guid=n=>String(n).padStart(32,'0')
const ptr=(n,id)=>'{fileID: '+id+', guid: '+guid(n)+', type: 3}'
const header='%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n'
const block=(type,id,kind,props)=>'--- !u!'+type+' &'+id+'\n'+kind+':\n'+props.trimEnd()+'\n'
const go=(id,name,parent=0,y=0)=>block(1,id,'GameObject','  m_Name: '+name+'\n  m_IsActive: 1')+
 block(4,id+1,'Transform','  m_GameObject: {fileID: '+id+'}\n  m_Father: {fileID: '+parent+'}\n  m_LocalPosition: {x: 0, y: '+y+', z: 0}\n  m_LocalRotation: {x: 0, y: 0, z: 0, w: 1}\n  m_LocalScale: {x: 1, y: 1, z: 1}')
function skinned(goID,id,mesh){
 return block(137,id,'SkinnedMeshRenderer',[
  '  m_GameObject: {fileID: '+goID+'}','  m_Enabled: 1','  m_Mesh: '+ptr(mesh,'-7733112211008877330'),
  '  m_Materials:','  - '+ptr(3,2100000),'  m_Bones:','  - {fileID: 101}','  - {fileID: 111}',
  '  m_RootBone: {fileID: 101}','  m_BlendShapeWeights: [15]'
 ].join('\n'))
}
export function makeProject(dir,{blender=false}={}){
 const root=path.join(dir,'test-unity'),assets=path.join(root,'Assets')
 fs.mkdirSync(assets,{recursive:true})
 const file=(name,content,n,meta='')=>{
  fs.writeFileSync(path.join(assets,name),content)
  fs.writeFileSync(path.join(assets,name+'.meta'),'fileFormatVersion: 2\nguid: '+guid(n)+'\n'+meta)
 }
 const importer='ModelImporter:\n  internalIDToNameTable:\n  - first:\n      43: -7733112211008877330\n    second: Gauge\n'
 file('Gauge.glb',fixture({uvSets:5}),1,importer)
 file('Second.gltf',fixture({binary:false,uvSets:5}),2,importer)
 const textureMeta='TextureImporter:\n  mipmaps:\n    sRGBTexture: 0\n    enableMipMap: 1\n  textureType: 0\n  textureSettings:\n    wrapU: 2\n    wrapV: 1\n    filterMode: 2\n'
 file('Grid.png',png,4,textureMeta.replace('sRGBTexture: 0','sRGBTexture: 1'))
 function img(pixel){
  const v=new PNG({width:16,height:16})
  for(let i=0;i<256;i++)v.data.set(pixel(i),i*4)
  return PNG.sync.write(v)
 }
 file('Composite.png',img(()=>[70,33,240,128]),5,textureMeta)
 file('Mask.png',img(i=>i%16<8?[255,0,0,255]:[0,255,0,255]),6,textureMeta)
 file('Normal.png',img(()=>[128,127,255,255]),7,textureMeta)
 const pairs=[['_BaseMap',4],['_MetallicGlossMap',5],['_TintMask',6],['_BumpMap',7],['_OcclusionMap',5],['_Unused',0]]
 const slots=pairs.map(([name,n])=>'    - '+name+':\n        m_Texture: '+(n?ptr(n,2800000):'{fileID: 0}')+
  ([4,6].includes(n)?'\n        m_Scale: {x: 1.25, y: 0.5}\n        m_Offset: {x: -0.125, y: 0.125}':'\n        m_Scale: {x: 1, y: 1}\n        m_Offset: {x: 0, y: 0}')).join('\n')
 file('Test.mat',header+block(21,2100000,'Material',[
  '  m_Name: Coated','  m_Shader: {fileID: 46, guid: 0000000000000000f000000000000000, type: 0}',
  '  m_SavedProperties:','    m_TexEnvs:',slots,'    m_Floats:','    - _Smoothness: 0.75','    - _OcclusionStrength: 0.5',
  '    m_Colors:','    - _BaseColor: {r: 0.95, g: 0.95, b: 1, a: 1}'
 ].join('\n')),3)
 let prefab=header+go(100,'Origin')+go(110,'Pivot',101,.4)+go(120,'Gauge',101)+go(130,'Linked',101)+
  skinned(120,ids.base,1)+skinned(130,ids.shared,2)+go(140,'Sun')+
  block(108,142,'Light','  m_GameObject: {fileID: 140}\n  m_Enabled: 1\n  m_Type: 1\n  m_Intensity: 2\n  m_Color: {r: 1, g: 0.9, b: 0.8, a: 1}')
 if(blender){
  file('Marker.obj',triangle,9)
  prefab+=go(150,'Marker',101,1.1)+block(33,152,'MeshFilter','  m_GameObject: {fileID: 150}\n  m_Mesh: '+ptr(9,4300000))+
   block(23,ids.prop,'MeshRenderer','  m_GameObject: {fileID: 150}\n  m_Enabled: 1\n  m_Materials:\n  - '+ptr(3,2100000))
 }
 file('Studio.prefab',prefab,8)
 const plan={format:'SSS.UnityPlan',version:1,projectVersion:'qa-1.0',name:'Calibration',entry:'Assets/Studio.prefab',parts:[
  {id:'test.gauge',slot:'base',renderer:ids.base},
  {id:'test.layer',slot:'top',renderer:ids.shared,mode:'skin',visible:false},
  ...(blender?[{id:'test.marker',slot:'item0',renderer:ids.prop,placement:'prefab'}]:[])
 ],materials:{'Assets/Test.mat':{role:'clothes',flipGreen:true,palette:{slot:'_TintMask',colors:['#67cdb2','#7084bb','#ffffff'],dynamic:true}}},
 seams:[{id:'gauge.lower',a:{slot:'base',mesh:0},b:{slot:'top',mesh:0},pairs:[[2,2,0],[3,3,0]],maxIncreaseMeters:.00001}],
 lightId:'142',light:{style:'cel',azimuth:30,elevation:42},parameters:[
  {id:'face.width',label:'宽度校准',default:.5,bindings:[
   {slot:'base',type:'morph',target:'Taper',curve:[[0,0],[.25,.05],[.5,.25],[.75,.6],[1,.95]]},
   {slot:'base',type:'boneScale',target:'Pivot',axis:'x',curve:[[0,.8],[.5,1],[1,1.2]]}
  ]}],expressions:[{id:'rise',name:'升起',targets:[{slot:'base',target:'Taper',value:1}]}]}
 const planFile=path.join(dir,'plan.json')
 fs.writeFileSync(planFile,JSON.stringify(plan,null,2))
 return {root,assets,plan,planFile}
}
export function fbxProject(dir,generate){
 const p=makeProject(dir)
 const asset=name=>path.join(p.assets,name)
 generate(asset('Prism.fbx'))
 const file=(name,bytes,n,meta='')=>{
  fs.writeFileSync(asset(name),bytes,{flag:'wx'})
  fs.writeFileSync(asset(name+'.meta'),'fileFormatVersion: 2\nguid: '+guid(n)+'\n'+meta,{flag:'wx'})
 }
 fs.writeFileSync(asset('Prism.fbx.meta'),'fileFormatVersion: 2\nguid: '+guid(10)+'\nModelImporter:\n  internalIDToNameTable:\n  - first:\n      43: 4300000\n    second: Prism\n',{flag:'wx'})
 file('Upper.mat',header+block(21,2100000,'Material',[
  '  m_Name: Copper','  m_Shader: {fileID: 46, guid: 0000000000000000f000000000000000, type: 0}',
  '  m_SavedProperties:','    m_Floats:','    - _Metallic: 0.4','    - _Glossiness: 0.28',
  '    m_Colors:','    - _Color: {r: 1, g: 0.53, b: 0.4, a: 1}'
 ].join('\n')),11)
 file('Prism.prefab',header+go(100,'Axis')+go(110,'Cap',101,.6)+go(120,'Prism',101)+
  skinned(120,ids.base,10).replace('-7733112211008877330','4300000')
   .replace('  m_Bones:', '  - '+ptr(11,2100000)+'\n  m_Bones:').replace('[15]','[0]'),12)
 p.plan={format:'SSS.UnityPlan',version:1,projectVersion:'qa-fbx-1.0',name:'FBX Calibration',entry:'Assets/Prism.prefab',
  parts:[{id:'test.prism',slot:'base',renderer:ids.base}],materials:p.plan.materials,
  parameters:[{id:'body.scale',default:.5,bindings:[{slot:'base',type:'morph',target:'Expand',low:0,center:.2,high:1}]}],
  expressions:[{id:'expanded',name:'测试展开',targets:[{slot:'base',target:'Expand',value:1}]}]}
 fs.writeFileSync(p.planFile,JSON.stringify(p.plan,null,2))
 return p
}
