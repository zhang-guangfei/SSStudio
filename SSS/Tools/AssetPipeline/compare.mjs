import fs from 'node:fs'
import path from 'node:path'
import {PNG} from 'pngjs'
import {demand} from '../../Core/Shared/document.mjs'
import {imageSize} from '../../Core/IO/Models/models.mjs'
import {hash,MiB} from './project.mjs'
import {selectRevision} from './release.mjs'

function metric(a,b,width,height){
 const delta=new PNG({width,height})
 let absolute=0,squared=0,peak=0,changed=0,over8=0
 let left=width,right=-1,top=height,bottom=-1
 for(let i=0;i<a.length;i+=4){
  let max=0
  for(let j=0;j<3;j++){
   const d=Math.abs(a[i+j]-b[i+j])
   absolute+=d;squared+=d*d;max=Math.max(d,max)
   delta.data[i+j]=Math.min(255,d*4)
  }
  delta.data[i+3]=255
  if(!max)continue
  const x=i/4%width,y=Math.floor(i/(4*width))
  left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
  peak=Math.max(max,peak);changed++
  if(max>8)over8++
 }
 return {diff:PNG.sync.write(delta),changed,over8,peak,mae:absolute/(width*height*3),rmse:Math.sqrt(squared/(width*height*3)),
  bounds:changed?{left,top,right,bottom}:null}
}
function pixels(file,width,height){
 const stat=fs.lstatSync(file)
 demand(stat.isFile()&&stat.size<=16*MiB&&fs.realpathSync(file)===file,'参考图必须是本地独立文件。')
 const bytes=fs.readFileSync(file)
 const [w,h]=imageSize(bytes,'image/png')
 demand(w===width&&h===height&&bytes[24]===8,'参考图必须为同尺寸 8 位 PNG · '+file)
 const image=PNG.sync.read(bytes,{checkCRC:true})
 for(let i=3;i<image.data.length;i+=4)demand(image.data[i]===255,'请先使用相同背景的无透明参考图。')
 return {rgba:image.data,sha256:hash(bytes)}
}
export async function compareViews(directory,revision,reference,out){
 const root=fs.realpathSync(directory),input=fs.realpathSync(reference)
 const output=path.resolve(out)
 demand(!fs.existsSync(output),'对照结果需要新的空目录名。')
 const result=await selectRevision(root,revision)
 const folder=path.join(root,'reports/comparison'),id=result.revision
 const snapshot=JSON.parse(fs.readFileSync(path.join(folder,id+'.json'),'utf8'))
 demand(snapshot.revision===id&&snapshot.views?.length,'此版本没有固定机位的图像。')
 const [w,h]=snapshot.resolution
 const results=[],missing=[],diffs=[]
 for(const {id:name,sha256,...camera} of snapshot.views){
  demand(/^[a-z0-9][a-z0-9._-]{0,127}$/.test(name),'视图编号无效。')
  const filename=name+'.png',target=path.join(input,filename)
  if(!fs.existsSync(target)){missing.push(name);continue}
  const a=pixels(path.join(folder,id,filename),w,h),b=pixels(target,w,h)
  demand(a.sha256===sha256,'机位图片摘要不符 · '+name)
  const {diff,...stats}=metric(a.rgba,b.rgba,w,h)
  diffs.push([name+'.diff.png',diff])
  results.push({name,reference:b.sha256,rendered:a.sha256,camera,...stats})
 }
 demand(results.length,'请在参考目录放入与机位同名的 PNG，如 front.png。')
 const report={format:'SSS.VisualComparison',version:1,revision:id,resolution:[w,h],lighting:snapshot.light,
  measurement:'absolute 8-bit sRGB code differences, RGB channels; diff image gain 4x',
  compared:results.length,missing,results,review:'pending',characterMatch:null}
 fs.mkdirSync(path.dirname(output),{recursive:true})
 fs.mkdirSync(output)
 for(const [file,bytes] of diffs)fs.writeFileSync(path.join(output,file),bytes,{flag:'wx'})
 fs.writeFileSync(path.join(output,'comparison.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 return report
}
