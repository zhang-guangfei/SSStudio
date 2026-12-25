import fs from 'node:fs'
import path from 'node:path'
import {parseArgs} from 'node:util'
import {analyze,projectRoot} from './project.mjs'
import {compareViews} from './compare.mjs'
import {selftest} from './selftest.mjs'
import {draftPlan} from './plan.mjs'
import {publish,selectRevision,repack} from './release.mjs'
import {demand} from '../../Core/Shared/document.mjs'
const usage=[
 'npm run unity:selftest',
 'npm run unity:analyze -- --project <项目目录> --out <分析.json>',
 'npm run unity:plan -- --project <项目目录> [--entry Assets/部件.prefab] --source-version <版本> --out <计划.json>',
 'npm run unity:build -- --project <项目目录> --plan <计划.json> --library <资料库>',
 'npm run unity:compare -- --library <资料库> --reference <对照图目录> --out <新目录> [--revision <完整版本号>]',
 'npm run unity:repack -- --library <资料库> --out <运行包.sss.zip> [--revision <完整版本号>]',
 'npm run unity:verify -- --library <资料库> [--revision <完整版本号>]',
 'npm run unity:activate -- --library <资料库> --revision <完整版本号>',
 'npm run unity:refs -- --library <资料库> --id <逻辑编号或内容编号> [--revision <完整版本号>]'
].map(command=>typeof __SSS_PACKAGED__!=='undefined'&&__SSS_PACKAGED__?
 command.replace('npm run unity:','node sss.mjs ').replace(' -- ',' '):command).join('\n')
const required=(value,name)=>{demand(typeof value==='string'&&value.length,'需要 --'+name+'\n'+usage);return value}
function writeAnalysis(file,project,data){
 const target=path.resolve(file)
 let existing=path.dirname(target)
 while(!fs.existsSync(existing))existing=path.dirname(existing)
 const canonical=path.join(fs.realpathSync(existing),path.relative(existing,target))
 const relative=path.relative(projectRoot(project),canonical)
 demand(path.isAbsolute(relative)||relative.startsWith('..'+path.sep),'报告和计划须保存在源工程外。')
 fs.mkdirSync(path.dirname(canonical),{recursive:true})
 fs.writeFileSync(canonical,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
}
async function main(){
 const [operation,...args]=process.argv.slice(2)
 const options=Object.fromEntries(['project','out','plan','library','revision','id','source-version','entry','reference'].map(k=>[k,{type:'string'}]))
 const {values:v}=parseArgs({args,options:{...options,help:{type:'boolean'}}})
 if(v.help||!operation||operation==='--help'||operation==='help')return console.log(usage)
 if(operation==='selftest')return console.log(JSON.stringify(await selftest(),null,2))
 const p=()=>required(v.project,'project')
 if(operation==='analyze'){
  const {report}=analyze(p())
  if(v.out)writeAnalysis(v.out,p(),report)
  console.log(JSON.stringify(v.out?{...report.summary,report:path.resolve(v.out)}:report,null,2))
  if(report.summary.errors)process.exitCode=2
  return
 }
 if(operation==='plan'){
  const result=await draftPlan(analyze(p()),{entry:v.entry,projectVersion:v['source-version']})
  if(v.out)writeAnalysis(v.out,p(),result.plan)
  console.log(JSON.stringify(v.out?{plan:path.resolve(v.out),review:result.review,notes:result.notes}:result.plan,null,2))
  return
 }
 const library=required(v.library,'library')
 if(operation==='compare')return console.log(JSON.stringify(await compareViews(library,v.revision,required(v.reference,'reference'),required(v.out,'out')),null,2))
 if(operation==='repack')return console.log(JSON.stringify(await repack(library,v.revision,required(v.out,'out')),null,2))
 if(operation==='build')return console.log(JSON.stringify(await publish({project:p(),planFile:required(v.plan,'plan'),library}),null,2))
 demand(['verify','activate','refs'].includes(operation),usage)
 if(operation==='activate')required(v.revision,'revision')
 const result=await selectRevision(library,v.revision,operation==='activate')
 if(operation!=='refs')return console.log(JSON.stringify(result,null,2))
 const key=required(v.id,'id')
 const graph=JSON.parse(fs.readFileSync(path.join(library,'registry/releases',result.revision,'dependencies.json'),'utf8'))
 demand(graph.nodes.includes(key),'在本版本中没有找到该编号。')
 const closure=direction=>{
  const seen=new Set(),todo=[key],found=new Set()
  while(todo.length){
   const id=todo.pop()
   if(seen.has(id))continue
   seen.add(id)
   for(const i of graph[direction][id]??[]){
    found.add(i);todo.push(graph.edges[i][direction==='forward'?'to':'from'])
   }
  }
  return [...found].map(i=>graph.edges[i])
 }
 console.log(JSON.stringify({revision:result.revision,id:key,forward:closure('forward'),reverse:closure('reverse')},null,2))
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
