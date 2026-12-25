// Keep only the eye controls. No thumbnails, author metadata or full cards.
const fs=require('node:fs'),path=require('node:path');
const {readCard}=require('../../Core/IO/Cards/cards.mjs');
const root=path.resolve(process.argv[2],'DefaultData');
const out=path.resolve(__dirname,'../../abdata/source/manifests/eyes-0000.json');
(async()=>{
 const presets={};
 for(let n=0;n<4;n++){
  const dir=path.join(root,String(n),'chara','female');
  for(const name of fs.readdirSync(dir).filter(k=>k.endsWith('.png')).sort()){
   const data=fs.readFileSync(path.join(dir,name));
   const {sv:{face}}=await readCard(new File([data],'source.png'));
   if(face.leftId!==face.rightId||face.leftId>=15)continue;
   presets[face.leftId]??=Object.fromEntries(Object.entries(face).filter(([k])=>/^left/.test(k)))
  }
 }
 fs.writeFileSync(out,JSON.stringify(presets,null,2)+'\n');
 console.log('eye combinations',Object.keys(presets))
})().catch(e=>{console.error(e);process.exitCode=1})
