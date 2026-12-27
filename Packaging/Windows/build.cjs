const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {fromApp,windows,empty,emptyZip,personalZip,outputPath,writeOutput}=require('../paths.cjs');
const {read,sha}=fromApp('./editor-inputs.cjs');
const {splitFiles,libraryEntries}=require('../Web/build.cjs');

function windowsBuild(editor,{blank=false,zip=false,check=false}={}){
 const root=blank?empty:windows;
 const file=name=>outputPath(path.join(root,name));
 const exe=file('charaAuto.exe');
 const scripts=(name,args)=>execFileSync('powershell.exe',
  ['-NoProfile','-NonInteractive','-File',path.join(__dirname,name),'-OutDir',root,...args],
  {stdio:'inherit',windowsHide:true});
 const layout=fromApp('./Tools/Library/layout.json');
 const metadata={
  'README.md':fs.readFileSync(path.join(__dirname,'QUICKSTART.md'),'utf8'),
  'abdata/README.md':read('Tools/Library/README.md')+'\n',
  'abdata/plans/layout.json':read('Tools/Library/layout.json')+'\n',
  'abdata/plans/requirements-0000.json':read('Tools/Library/requirements-0000.json')+'\n'
 };
 const folders=['UserData/library/sources','UserData/library/records','UserData/library/assemblies/0000',
  'UserData/library/characters/0000','UserData/chara/female'];
 for(const dir of layout.offlineFolders){
  if(!/^[a-z0-9_]+(\/[a-z0-9_]+)*$/.test(dir))throw Error('Invalid library directory '+dir);
  folders.push('abdata/'+dir);
 }
 for(const name of [...Object.keys(metadata),...folders,'app/index.html','app/charaAuto.js',
  'app/charaAuto.css','assets/manifest.json','assets/THIRD_PARTY.txt'])file(name);
 if(zip)outputPath(blank?emptyZip:personalZip);
 scripts('compile.ps1',check?['-CheckOnly']:[]);
 if(check)return;
 if(blank&&editor.files.size)throw Error('Empty build includes library assets');
 const library=[...libraryEntries(editor.files)];
 for(const {name} of library)file(name);
 const files=[];
 for(const [name,data] of Object.entries(splitFiles(editor,'/app/'))){
  const relative=name==='index.html'?'app/index.html':name;
  writeOutput(file(relative),data);
  files.push({path:relative,bytes:Buffer.byteLength(data),sha256:sha(data)});
 }
 for(const {name,data,id} of library){
  writeOutput(file(name),data);
  files.push({path:name,bytes:data.length,sha256:id})
 }
 for(const [name,data] of Object.entries(metadata))writeOutput(file(name),data);
 for(const dir of folders)fs.mkdirSync(file(dir),{recursive:true});
 writeOutput(file('assets/manifest.json'),JSON.stringify({format:'charaAuto.Library',version:1,files},null,2)+'\n');
 console.log(execFileSync(exe,['--verify'],{encoding:'utf8',windowsHide:true}).trim());
 if(zip)scripts('release.ps1',blank?[]:['-Personal']);
 console.log('Windows · '+root);
}
module.exports={windowsBuild};
