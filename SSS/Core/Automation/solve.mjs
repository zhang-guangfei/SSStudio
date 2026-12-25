// Node CLI. Reads only plain JSON; no scene, canvas, texture or renderer.
import {readFile} from 'node:fs/promises';
import {parseProject,parseProfile,strictJSON,demand} from '../Shared/document.mjs';
import {mergeShape,solveParameters} from '../Engine/Parameters/parameters.mjs';

async function main([project,review,patch,...other]){
 demand(project&&review&&!other.length,'用法：node solve.mjs assembly.json foundation.json [edit.shape.json]');
 const doc=parseProject(await readFile(project,'utf8'));
 const report=strictJSON(await readFile(review,'utf8'));
 demand(report?.format==='charaAuto.FoundationReview'&&report.version===1&&report.rig,
  '需要当前版本导出的四层检查记录。');
 for(const {slot,asset,mode} of doc.parts){
  const u=report.rig[slot];
  demand(u?.asset===asset&&Array.isArray(u.joints)&&u.joints.every(n=>typeof n==='string')&&
   u.shared===(mode==='skin')&&Number.isSafeInteger(u.morphCount)&&u.morphCount>=0,
   '目标清单与装配不一致 · '+slot)
 }
 if(patch)doc.values=mergeShape(doc.values,parseProfile(await readFile(patch,'utf8')));
 const result=solveParameters(doc,report.rig);
 process.stdout.write(JSON.stringify({format:'charaAuto.ParameterPlan',version:1,
  library:doc.library,values:doc.values,...result},null,2)+'\n');
 if(result.issues.length)process.exitCode=2
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
