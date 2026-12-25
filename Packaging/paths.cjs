// Share the release layout with the test suite without starting a build.
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');

const app=path.resolve(__dirname,'../SSS');
const fromApp=createRequire(path.join(app,'package.json'));
const {version}=fromApp('./package.json');
if(!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version))throw Error('Invalid SSS release version');
const release=path.join(__dirname,'Releases','v'+version);
const web=path.join(release,'Web/index.html');
const site=path.join(release,'Site/index.html');
const windows=path.join(release,'Windows/SSS');
const empty=path.join(release,'Windows/Empty');
const emptyZip=path.join(release,'Windows/SSS.zip');
const personalZip=path.join(release,'Windows/charaAuto-0000-Windows.zip');
const toolsZip=path.join(release,'Tools/SSS-离线工具.zip');

function outputPath(target){
 const rel=path.relative(release,target);
 if(!rel||path.isAbsolute(rel)||rel.split(path.sep).includes('..'))throw Error('Invalid release path');
 let p=path.dirname(__dirname);
 for(const name of path.relative(p,target).split(path.sep)){
  p=path.join(p,name);
  if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('Linked output path: '+p);
 }
 return target;
}
function writeOutput(file,contents){
 outputPath(file);
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,contents);
}
module.exports={app,fromApp,version,release,web,site,windows,empty,emptyZip,personalZip,toolsZip,outputPath,writeOutput};
