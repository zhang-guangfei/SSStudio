const path = require('node:path')
const fs = require('node:fs')
const {buildSync} = require('esbuild')
const root = path.resolve(__dirname, '../../../..')
const out = path.join(root, 'Tests/Reports/sss/kitchen')
const model = fs.readFileSync(path.join(root,'Tests/Reports/sss/0000/charaAuto-0000.glb'))
const {outputFiles} = buildSync({
  entryPoints:[path.join(__dirname,'main.mjs')], bundle:true, write:false,
  minify:true, target:'es2022', format:'iife', legalComments:'inline'
})
const license=fs.readFileSync(path.join(root,'SSS/node_modules/three/LICENSE'),'utf8')
const html = fs.readFileSync(path.join(__dirname,'page.html'),'utf8')
  .replace('</title>',()=>'</title>\n<!-- '+license+' -->')
  .replace('/* MODEL */', () => model.toString('base64'))
  .replace('/* APP */', () => outputFiles[0].text.replaceAll('</script', '<\\/script'))
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'index.html'), html)
console.log('Built',path.join(out,'index.html'))
