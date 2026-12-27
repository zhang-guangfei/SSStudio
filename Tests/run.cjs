const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const report = require('./Shared/report.cjs');
const app = path.resolve(__dirname, '../SSS');
const reports = path.resolve(__dirname, 'Reports');
const page = path.join(reports, 'index.html');
const suite = process.argv[2] || 'quick';
if (suite==='report') {
  const file = path.join(reports,'latest.json');
  if (!fs.existsSync(file)) {
    console.log('还没有测试记录，请先运行快速测试。');
    process.exit(1);
  }
  report.write(reports,JSON.parse(fs.readFileSync(file,'utf8')));
  console.log(page);
  process.exit(0);
}
if (!['quick','full'].includes(suite)) {
  console.error('node Tests/run.cjs quick | full | report');
  process.exit(2);
}
const quick = [
  ['参数计算和复位','Parameters/parameters.mjs'],
  ['97 项参数定义','Parameters/definitions.mjs'],
  ['骨架与几何测量','Engine/geometry.mjs'],
  ['SVS 角色卡与三套搭配','Cards/sv-cards.mjs'],
  ['旧短脸工程和 PNG 卡兼容','Cards/legacy-short-head.mjs'],
  ['套装搭配、配饰与缩略图','Assembly/outfit-collection.cjs'],
  ['00 号骨骼装配和接缝','Assembly/rig-seam.cjs'],
  ['资产校验、开发版启动与默认人物','UI/startup.cjs'],
];
const extra = [
  ['身体曲线与运行包核对','../SSS/Tools/Builtin/body-curves.cjs','--check'],
  ['运行包和命令行参数一致性','Parameters/parameters.mjs','--0000'],
  ['97 项参数实测和工程卡回读','Parameters/parameter-coverage.mjs'],
  ['身体参数与穿着修正','Cards/wear-values.cjs'],
  ['胸部侧面轮廓、原版轨道和四十四项调节','Parameters/body-shape.cjs'],
  ['胸部与臀部六点物理','Engine/body-physics.cjs'],
  ['SVS 身体局部材质尺寸','Shaders/body-size.cjs'],
  ['方向跟随边界与复位','Engine/look-boundaries.mjs'],
  ['工程、角色卡与移交包','Unit/documents.mjs'],
  ['基础人物与形态绑定','Engine/foundation.mjs'],
  ['动作和表情采样','Engine/pose.mjs'],
  ['服装缓存与绑定','Collision/garment-cache.mjs'],
  ['内置模型校验','Assets/builtin.cjs'],
  ['内置 00 和 02 底卡与配置索引','Assets/asset-session.mjs'],
  ['服装材质和运行包','Assets/cloth-materials.cjs','--runtime'],
  ['身体参数重定向','Parameters/body-retarget.cjs'],
  ['模型读写','ImportExport/model-io.cjs'],
  ['完整版与极简版 GLB 回读','ImportExport/share-glb.cjs'],
  ['全部资产与独立预览','UI/asset-workspace.cjs'],
  ['角色装配与检查图层','UI/assembly-view.cjs'],
  ['验证、导出与报告时效','UI/validation-export.cjs'],
  ['FBX 转换','ImportExport/fbx.mjs'],
  ['SVS 袜子材质','Shaders/svs-socks.cjs'],
  ['透明服装','Shaders/svs-transparent.cjs'],
  ['身体投影','Shaders/svs-body-shadow.cjs'],
  ['身体描边','Shaders/svs-body-outline.cjs'],
  ['运动、头发与姿势','Engine/motion.mjs'],
  ['角色制作动作源帧、循环与落地','Assembly/svs-poses.cjs'],
  ['预览设置全部动作与眉眼口','UI/preview-library.cjs'],
  ['视线与头部独立跟随镜头','UI/look-direction.cjs'],
  ['手脚指甲颜色与浓度','Rendering/nails.cjs'],
  ['换装与动作接触检查','Collision/outfit-motion.cjs'],
  ['身体校准后的服装接触检查','Collision/outfit-motion.cjs','--calibrated'],
  ['独立人物接口和模型导出','Engine/automation.cjs'],
  ['摄影机操作与材质切换','UI/camera-controls.cjs'],
  ['款式缩略图、SVS 色样与角色卡恢复','UI/maker-choices.cjs'],
  ['按当前子页重置参数、颜色与款式','UI/maker-reset.cjs'],
  ['开发版欢迎页和语音','UI/welcome.cjs'],
  ['灯光、阴影及近景','Rendering/studio-light.cjs'],
];
const checks = suite==='quick' ? quick : quick.concat(extra);
const blender = process.env.SSS_BLENDER || (process.env.PATH||'').split(path.delimiter)
  .filter(Boolean).map(d => path.join(d,process.platform==='win32'?'blender.exe':'blender'))
  .find(p=>fs.statSync(p,{throwIfNoEntry:false})?.isFile());
const result = {suite,started:new Date().toLocaleString('zh-CN'),total:checks.length,rows:[]};
fs.mkdirSync(path.join(reports,'sss/0000'),{recursive:true});
report.write(reports,result);
for (const [name,file,...args] of checks) {
  const start = Date.now();
  console.log('['+(result.rows.length+1)+'/'+checks.length+'] '+name);
  const env = blender && file==='ImportExport/fbx.mjs' ? {...process.env,SSS_BLENDER:blender} : process.env;
  const child = spawnSync(process.execPath,[path.join(__dirname,file),...args],
    {cwd:app,env,windowsHide:true,encoding:'utf8',timeout:300000,maxBuffer:8*1024*1024});
  const log = [child.stdout,child.stderr,child.error?.message,child.signal].filter(Boolean).join('\n').trim();
  const skipped = child.status===0 && /^SKIP\b/.test(log);
  const ok = child.status===0 && !skipped;
  const ms = Date.now()-start;
  console.log((skipped?'  跳过  ':ok?'  通过  ':'  失败  ')+(ms/1000).toFixed(2)+' s');
  if (!ok && !skipped) {
    console.error(log.slice(-2200));
    process.exitCode=1;
  }
  result.rows.push({name,command:[file,...args].join(' '),ok,skipped,ms,log});
  report.write(reports,result);
}
console.log('通过 '+result.rows.filter(r=>r.ok).length+' / '+checks.length+'　报告 '+page);
