import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readRuntime} from '../../SSS/Core/IO/Packages/runtime-package.mjs';
import {Assembly} from '../../SSS/Core/Engine/Assembly/assembly.mjs';

// Keep the complete project for CLI and PNG checks. The geometry copy
// skips texture edits only, since Node has no browser image decoder.
export async function runtimeRig(){
 const pointer=new URL('../../SSS/DefaultData/Character/0000/runtime.json',import.meta.url);
 const {sha256}=JSON.parse(await readFile(pointer,'utf8'));
 assert.match(sha256,/^[a-f0-9]{64}$/);
 const bundle=new URL('../../SSS/abdata/bundles/'+sha256+'.sss.zip',import.meta.url);
 const {doc,pending}=await readRuntime(await readFile(bundle));
 const lib={assets:new Map([...pending].map(([id,p])=>[id,p.record])),check(){},file:id=>pending.get(id).file};
 const assembly=new Assembly(lib);
 try{
  await assembly.sync({...doc,parts:doc.parts.map(p=>({...p,materials:{}}))});
  assert.deepEqual(assembly.warnings,[]);
  return {doc,assembly,lib,sha256}
 }catch(error){assembly.dispose();throw error}
}
