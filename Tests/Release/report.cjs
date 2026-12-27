const link=file=>path.relative(out,file).split(path.sep).join('/');
const outputs=require('../../Packaging/paths.cjs');
/* Generate the local acceptance notes from a successful run on the shipped ZIP.
 * Only counts, hashes and the test results go into the report. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'Tests/Reports/sss');
const readJSON=name=>JSON.parse(fs.readFileSync(path.join(out,name)));
const report=readJSON('tests.json'),sizes=readJSON('responsive.json'),audit=readJSON('0000.audit.json');
const defaults=readJSON('defaults.json');
const maker=readJSON('maker.json');
const offline=readJSON('offline/validation.json'),tool=readJSON('offline/portable.json'),ref=readJSON('unity-references/page-tests.json');
const {details:d}=report,{technical:qa,exchange,visual}=offline.facts;
const fbx=tool.blenderOBJ?readJSON('offline/fbx.json'):null;
const hasQA=fbx&&fs.existsSync(path.join(out,'offline/fbx-qa.json'));
const quality=hasQA?readJSON('offline/fbx-qa.json'):null;
const sha256=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
assert.equal(d.zip?.sha256,sha256(outputs.emptyZip),'Run the suite with SSS_RELEASE=1 on this ZIP first.');
assert.equal(offline.facts.package,d.zip.sha256,'Run pipeline.mjs with this SSS.zip.');
assert.ok(defaults.verified&&defaults.checks.length>0);
assert.equal(defaults.package,d.zip.sha256,'Run test:defaults on this ZIP.');
assert.equal(defaults.webpage,sha256(outputs.web),'Run test:defaults on this single-file build.');
assert.ok(maker.verified&&maker.checks.length>0&&!maker.errors.length);
assert.equal(maker.webpage,defaults.webpage,'Run test:maker on this build.');
for(const [name,hash] of Object.entries(maker.screenshots))assert.equal(sha256(path.join(out,name)),hash,name);
assert.equal(tool.sha256,sha256(outputs.toolsZip),'The tool ZIP was changed since the isolated smoke test.');
assert.ok(offline.verified&&tool.verified&&ref.verified&&offline.errors.length===0&&qa.pngRoundtrip);
assert.ok(qa.uvReads.length>0&&qa.seams.length>0&&qa.exchange.errors+exchange.errors===0);
if(fbx)assert.ok(fbx.verified&&fbx.validation.maximumSourceErrorMeters<1e-5);
if(quality)assert.ok(quality.pass&&quality.errors.length===0);
assert.equal(report.failures.length+report.unexpected.length+sizes.errors.length,0);
assert.ok(sizes.checks.every(r=>r.issues.length===0));assert.ok(!audit.files.length&&audit.totalGroups===11&&audit.evidenceCount===0);
const verify=execFileSync(path.join(outputs.empty,'charaAuto.exe'),['--verify'],{windowsHide:true,encoding:'utf8'}).trim();
assert.match(verify,/ISSUES 0/);
const lines=[
 '# SSS '+outputs.version+' · 交付验证','',
 '三维装配测试使用临时几何件和合成卡片。角色 0 尚未装入三维人物，也未完成实机画面对比。','',
 '另见[身体形变、材质、实测帧与默认人物专项验证](validation/README.md)。','',
 '## 可运行版本','',
 '- [Windows 解压包]('+link(outputs.emptyZip)+') 包含 '+d.zip.entries+' 个文件与目录条目。解压后按白名单核对路径和字节，未打包人物模型、可导入的角色卡和存档。',
 '- 便携包 SHA-256 为 '+d.zip.sha256+'。',
 '- [单文件版]('+link(outputs.web)+') 在浏览器离线模式加载并通过移交测试。其 SHA-256 为 '+sha256(outputs.web)+'。',
 '- 本次测试于 '+report.date+' 完成，浏览器为 Chrome '+report.engine+'。WebGL 设备为 '+d.gpu+'。','',
 '正式程序目录执行 --verify 的输出如下。','',
 '~~~text',verify,'~~~','',
 '以下为临时副本，测试资产和角色卡只存在于这个副本中，测试结束后已清理。','',
 '~~~text',d.localVerify.trim(),'~~~','',
 '## 默认人物与三视图','',
 '共通过 '+defaults.checks.length+' 组检查，输入为临时几何校准件。正式库未添加人物。','',
 '[默认人物导入界面](default-import.png) · [检查记录](defaults.json)','',
 ...defaults.checks.map(c=>'- '+c),'',
 '## 角色制作与四层检查','',
 '[进入角色制作]('+link(outputs.web)+'#maker) · [桌面](maker.png) · [手机](maker-mobile.png) · [检查记录](maker.json) · [开发期内置](../../../SSS/Tools/Builtin/README.md)','',
 ...maker.checks.map(c=>'- '+c),'',
 '## 三层资产转换','',
 '[打开校准件检查页](offline/review.html) · [资产登记样例](offline/example/assets.json) · [映射样例](offline/example/mappings.json) · [双向依赖样例](offline/example/dependencies.json)','',
 '检查页使用临时工程的元数据和测试截图，页面和六份 JSON 可直接查看。演示目录未保存模型、贴图、底卡或运行包。','',
 '本次通过 '+offline.tests.length+' 项转换与运行包检查。独立工具解压在工作区外，未执行 npm 安装。源码和工具包生成相同的自检版本号。','',
 '- [离线工具]('+link(outputs.toolsZip)+') 包含 '+tool.entries+' 个文件，SHA-256 为 '+tool.sha256+'。',
 '- Node '+tool.node+' 独立执行 '+tool.commands.length+' 个命令，包括 '+tool.commands.join('、')+'。',
 '- [操作手册](../../../SSS/Tools/AssetPipeline/README.md) · [实际计划格式](../../../SSS/Tools/AssetPipeline/plan.example.json) · [转换测试](offline/validation.json) · [工具包验证](offline/portable.json)','',
 '| 层级 | 校准件实测 | 人物 0000 |','| --- | --- | --- |',
 '| L0 来源 | 版本、工具摘要、文件摘要、64 位标识与多来源去重 | 待确认默认角色与源文件 |',
 '| L1 依赖 | '+offline.facts.project.references+' 个非空引用，正反向均可查询。重复 GUID 与缺件被拦截 | 待核对搭配及运行时覆盖 |',
 '| L2 转换 | GLB 原字节、内嵌 glTF、OBJ 和 FBX 回读，转换后的模型可通过验证器 | 待逐件核对 |',
 '| L3 几何 | 五套 UV 往返一致。第五套经 '+qa.uvReads.reduce((sum,r)=>sum+r.count,0)+' 个 GPU 样本核对。静置位置详见下表 | 待核实真实顶点和形态 |',
 '| L4 装配 | '+qa.content.meshes+' 个图元，'+qa.content.bones+' 根运行骨骼。'+qa.seams[0].vertices+' 对接缝顶点测量 '+qa.seams[0].checks+' 次，最大新增间距 '+qa.seams[0].maximumIncreaseMeters+' 米 | 待测实际接缝和穿插 |',
 '| L5 调节 | '+qa.probes.join('、')+' 五档、组合、表情、内嵌动作。调节和动作复位最大偏差分别为 '+qa.maxResetErrorMeters+' 和 '+qa.maxAnimationResetErrorMeters+' 米 | 待映射原始参数 |',
 '| L6 画面 | '+qa.views.length+' 个机位或表情视图。差异工具定位到唯一变化像素 ('+visual.bounds.left+', '+visual.bounds.top+') | 未进行原作视觉对照 |',
 '| L7 交换 | PNG 卡、GLB、OBJ、空库恢复、回滚和标准化层重建通过 | 待使用真实角色复验 |','',
 '调色检查涉及 '+exchange.checkedChannels+' 个字节通道，离线合成和 GPU 烘焙的单通道最大差为 '+exchange.maxChannelDelta+'。共享材质首次合成 '+qa.compositorDraws+' 次，调形和表情切换无额外合成。','',
 '[正面](offline/view-front.png) · [右侧](offline/view-right.png) · [背面](offline/view-back.png) · [斜面](offline/view-angle.png) · [表情通道](offline/view-expression-rise.png) · [表情面板](offline/expressions.png) · [材质面板](offline/materials.png)','',
 ...offline.tests.map(t=>'- '+t),'',
 '## 模型交换','',
 '| 测试项 | GLB 字节 | Khronos 错误 | Khronos 警告 |','| --- | ---: | ---: | ---: |',
 ...[['input','输入件'],['single','单件动画与蒙皮'],['alpha','透明度合并'],['shared','两个分件共享骨架']].map(([k,n])=>'| '+n+' | '+d[k].size+' | '+d[k].errors+' | '+d[k].warnings+' |'),
];
lines.push('| 运行包初始装配 | '+qa.exchange.glbBytes+' | '+qa.exchange.errors+' | '+qa.exchange.warnings+' |',
 '| 动态分区着色烘焙 | '+exchange.glb+' | '+exchange.errors+' | '+exchange.warnings+' |','');
lines.push('共享骨架的两个测试件共 48 个顶点。回读 GLB 并计算变形后，所有顶点坐标的最大绝对差为 '+d.roundTripDrift+'。该数值仅针对测试件。','');
if(fbx){
 const f=fbx.validation,m=f.conversion.meshes[0];
 lines.push('### FBX 导入和标准化','',
  'Blender '+f.conversion.blender+' 导入的静置基础网格有 '+m.vertices+' 个顶点和 '+m.triangles+' 个三角面。转换后有 '+m.standardVertices+' 行顶点属性，映射覆盖 '+m.mappedSourceVertices+' 个源顶点。保留 '+m.uv+' 套 UV、'+m.colors+' 套顶点颜色、'+f.materials+' 个材质、'+f.joints+' 根骨骼和 '+m.morphs+' 个原始形态通道。','',
  '最大静置偏差为 '+(f.maximumSourceErrorMeters*1000).toPrecision(5)+' 毫米，基准为 Blender 导入后的网格。单顶点权重总和与 1 的最大差为 '+f.maxWeightError.toExponential(4)+'。Khronos 检查 '+f.errors+' 错误、'+f.warnings+' 警告。','',
  '[FBX 数值报告](offline/fbx.json)','');
 if(quality)lines.push('Blender 独立检查通过。'+quality.warnings.length+' 条警告记录如下。硬边、UV 和材质边界会产生重合的位置。保留拆点和映射，避免焊接改变属性。','',
   ...quality.warnings.map(w=>'- '+w),'','[检查结果](offline/fbx-qa.json) · [四视图](offline/fbx-solid.png) · [四视图线框](offline/fbx-wire.png)','');
}
if(d.blender){
 lines.push('Blender '+d.blender.blender+' 后台独立导入结果如下。测试关闭了导入器为骨骼增加的辅助球。','',
  '| 文件 | 网格 | 面 | 骨架 | 骨骼 | 各网格形态键 | 图片 | 动作 |','| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |',
  ...Object.entries(d.blender.files).map(([k,v])=>'| '+k+' | '+[v.meshes,v.faces,v.armatures,v.bones,v.morphs.join('、'),v.images,v.animations].join(' | ')+' |'),'')
}
lines.push('## Unity 只读调查','',
 '[引用检索页](unity-references/index.html) · [逐槽报告](unity-references/README.md) · [界面验证](unity-references/page-tests.json)','',
 '引用检索完成 '+ref.checks.length+' 组操作和 '+ref.sizes.length+' 种窗口尺寸的验证。其输入只用于研究，未加入应用包或离线工具包。','',
 '## 交互和存储','',
 '本次共有 '+report.checks.length+' 项端到端检查通过。兼容卡只进行了合成数据测试，未在原游戏内加载保存结果。','',
 ...report.checks.map(c=>'- '+c),'',
 '## 响应式界面','',
 sizes.checks.length+' 个尺寸通过工具栏可见性、点击目标、视口范围和底栏宽度检查。窄屏另检查左右面板关闭后视口仍可点击。','',
 sizes.checks.map(r=>r.width+' × '+r.height).join('、')+'。','',
 '[桌面首屏](desktop.png) · [紧凑布局](compact.png) · [平板](tablet.png) · [手机](mobile.png) · [形态联动测试](test-links.png) · [SVS 测试](test-lights.png) · [MToon 对照](test-mtoon.png)','',
 '[详细记录](tests.json) · [窗口测试](responsive.json) · [0 号检查](0000.audit.json) · [只读安装目录统计](inventory.md)','');
fs.writeFileSync(path.join(out,'README.md'),lines.join('\n'));
console.log('Acceptance notes written: '+report.checks.length+' checks, '+sizes.checks.length+' sizes.');
