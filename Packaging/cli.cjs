const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createInterface}=require('node:readline/promises');
const {version,release,web,site,outputPath}=require('./paths.cjs');

const options=[
 ['site','网页部署版'],
 ['web','单文件离线网页'],
 ['windows','Windows 便携版 + 个人单文件网页'],
 ['empty','Windows 空库版 + 空库单文件网页'],
 ['tools','离线资产转换工具'],
 ['all','全部发行目标，单文件网页保留内置人物'],
 ['--check','只检查依赖与编译条件']
];
async function menu(){
 const prompt=createInterface({input:process.stdin,output:process.stdout});
 try{
  console.log('\nSSStudio 打包向导  v'+version+'\n');
  options.forEach(([,name],i)=>console.log('  '+(i+1)+'. '+name));
  console.log('  0. 退出\n\n输出目录  '+release);
  const n=(await prompt.question('\n请选择编号  ')).trim();
  if(!n||n==='0')return [];
  if(!/^[1-7]$/.test(n))throw Error('请选择 0 至 7。');
  return [options[Number(n)-1][0]];
 }finally{prompt.close()}
}

async function run(args){
 if(!args.length)args=await menu();
 if(!args.length)return;
 if(args.includes('--help')){
  console.log('node Packaging/cli.cjs [site|web|windows|empty|tools|all|build|local] [--check] [--empty]');
  return;
 }
 const check=args.includes('--check');
 const targets=args.filter(a=>!['--check','--empty'].includes(a));
 const target=targets[0]||(check?'all':null);
 if(targets.length>1||![...options.map(([name])=>name),'build','local'].includes(target))
  throw Error('无效的打包参数，使用 --help 查看用法。');
 const blank=args.includes('--empty');
 if(blank&&!['site','web','build','local'].includes(target))
  throw Error('--empty 仅适用于 site、web、build 和 local。');
 const all=target==='all';
 if(target!=='tools'){
  const {compile,standalone,deploySite}=require('./Web/build.cjs');
  if(target==='site'||all){
   outputPath(site);
   const editor=await compile({empty:blank,deploy:true,check});
   if(!check)deploySite(editor);
  }
  const desktop=(data,empty,zip)=>require('./Windows/build.cjs').windowsBuild(data,{check,blank:empty,zip});
  if(all||target==='empty'){
   if(!all)outputPath(web);
   const editor=await compile({empty:true,check});
   desktop(editor,true,true);
   if(!all&&!check)standalone(editor);
  }
  if(all||['windows','build','local','web'].includes(target)){
   if(target!=='local')outputPath(web);
   const editor=await compile({empty:blank,check});
   if(target!=='web')desktop(editor,blank,all||target==='windows');
   if(target!=='local'&&!check)standalone(editor);
  }
 }
 if(all||target==='tools'){
  execFileSync(process.execPath,[path.join(__dirname,'Offline/package.mjs'),...(check?['--check']:[])],
   {stdio:'inherit',windowsHide:true});
 }
 console.log(check?'检查通过，未写入发行目录。':'打包完成 · '+release);
}
run(process.argv.slice(2)).catch(error=>{
 console.error('打包检查或构建失败\n'+error.message);
 if(error.code==='MODULE_NOT_FOUND')console.error('请在项目根目录执行 npm.cmd --prefix SSS ci。');
 process.exitCode=1;
});
