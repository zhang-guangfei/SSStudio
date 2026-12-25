const deps=require('../Shared/deps.cjs');
// Lay out real, unmodified captures at equal magnification for comparison.
const fs=require('node:fs'),path=require('node:path'),{chromium}=deps('playwright');
const dir=path.resolve(__dirname,'../../Tests/Reports/sss/0000/ambience');
const fsImage=file=>'data:image/png;base64,'+fs.readFileSync(path.join(dir,file+'.png')).toString('base64');
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const file=path.join(dir,'verification.json');
  const report=JSON.parse(fs.readFileSync(file));
  for(const [name,list] of [
   ['palettes',[['studio-google','Google · 晴朗晨光','默认'],['studio-night','Discord · 柔夜靛灰',''],['studio-gemini','Google Gemini · 星辉极光','']]],
   ['outlines',[['svs-3','SVS','轮廓线 3'],['mtoon-3','MToon','轮廓线 3']]]
  ]){
   const w=list.length===3?420:600,h=list.length===3?520:665;
   const p=await browser.newPage({offline:true,viewport:{width:list.length*w,height:h}});
   await p.setContent('<style>*{box-sizing:border-box}body{display:flex;margin:0;color:#273344;background-color:#fbfcff;font:600 20px "Segoe UI","Microsoft YaHei UI",sans-serif}article{flex:1;min-width:0}img{width:100%;display:block;object-fit:cover;height:calc(100vh - 62px)}footer{display:flex;justify-content:center;gap:12px;height:62px;align-items:center}span{font-size:14px;color:#47566b;background:#e7ecf4;padding:4px 11px;border-radius:10px}</style>'+
    list.map(([file,title,tag])=>'<article><img src="'+fsImage(file)+'"><footer>'+title+(tag?'<span>'+tag+'</span>':'')+'</footer></article>').join(''));
   await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
   const bytes=await p.screenshot({path:path.join(dir,name+'.png')});
   report.images[name]=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
   await p.close()
  }
  fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
