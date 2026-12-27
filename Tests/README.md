# 自动化测试

[工作区](../README.md) · [开发说明](../Docs/Development/DEVELOPMENT.md) · [打包与发行](../Packaging/README.md)

## 在 Windows 上运行

安装 Node.js 22.12 或更新版本及 Chrome。双击以下入口即可。首次运行时，如果缺少测试依赖，会在 `SSS/` 中使用项目锁文件安装。日常测试使用临时端口和独立的浏览器环境，不读取个人存档，不生成发行包。

| 双击入口 | 用途 |
| --- | --- |
| [一键快速测试.cmd](一键快速测试.cmd) | 运行 7 组检查，覆盖参数、几何、角色卡、套装、骨骼装配、已登记资产及默认人物启动 |
| [一键完整测试.cmd](一键完整测试.cmd) | 在快速测试基础上增加服装、全部制作表情和动作、碰撞、材质、模型读写、角色接口、相机、欢迎语和光照检查 |
| [查看测试报告.cmd](查看测试报告.cmd) | 打开最近一次的本机报告，点击单项展开日志 |

快速与完整测试使用当前源码，即使未打开开发预览，或 `Research/` 已归档，也可以运行。完整测试通过系统 PATH 或 `SSS_BLENDER` 寻找 Blender，未找到时会明确标记 FBX 项目为「跳过」。测试从独立的校准模型生成 FBX，检查转换和回导。

最新结果保存在 `Tests/Reports/index.html` 和 `Tests/Reports/latest.json`，默认人物截图在 `Tests/Screenshots/startup.png`。两个入口共用最新报告，建议顺序运行。报告会在每项测试完成后更新。失败时打开对应条目查看原因。

## 从项目根目录运行

```powershell
npm.cmd --prefix SSS ci
node Tests/run.cjs quick
node Tests/run.cjs full
node Tests/run.cjs report
```

首次安装或依赖变化时执行第一行。单独检查某一项可以使用以下命令。

```powershell
npm.cmd --prefix SSS run test:engine
npm.cmd --prefix SSS run test:body
node Tests/Rendering/nails.cjs
node Tests/Collision/outfit-motion.cjs --calibrated
npm.cmd --prefix SSS run test:rig
npm.cmd --prefix SSS run test:welcome
npm.cmd --prefix SSS run test:lighting
npm.cmd --prefix SSS run test:preview-library
node Tests/UI/preview-library.cjs --local
node Tests/Assembly/default-outfits.cjs
node Tests/UI/camera-toolbar.cjs
node Tests/UI/garment-picker.cjs
node Tests/Cards/wardrobe-roundtrip.cjs
npm.cmd --prefix SSS run test:wardrobe
```

后三项为服装专项回归。依次验证搜索、缩略图和选中状态，验证新资料库中的双格式角色卡、蒙皮 GLB 与默认动作速度，再逐件选择 241 款服装并渲染。对已有个人版单文件网页，可以在脚本后加 `--release`，例如 `node Tests/Assembly/full-wardrobe.cjs --release`。窗口截图和清单在 [wardrobe](Reports/sss/0000/wardrobe/)。

`test:body` 使用登记的 00 号运行包。检查身体曲线、命令行求解、44 项身体调节、六点物理、穿着修正、SVS 局部材质、方向边界和 97 项参数复位及存卡，生成[逐项验收表](Reports/sss/0000/parameter-coverage.md)。其中[胸部轮廓检查](Parameters/chest-profile.cjs)从来源清单读取 25 档绝对值，核对左右骨骼、混合参数和蒙皮后的侧面截线。`--calibrated` 使用实际运行包的身体和绑定检查服装接触，省略该参数时检查离线转换结果。

浏览器内的四种方向组合、两种头型与两种材质见 [look-direction.cjs](UI/look-direction.cjs)。[旧卡迁移](Cards/legacy-short-head.mjs)验证原「03 短脸」的八项换算及重复保存。[新建人物](UI/maker-presets.cjs)按 `000_02` 的常服搭配核对 97 项初值、妆容和身体外观。[指甲颜色检查](Rendering/nails.cjs)在 SVS 和 MToon 下采样手脚甲面的实际像素，覆盖默认色、蓝色、黑色和透明涂层。

## 查找测试代码

| 路径 | 内容 |
| --- | --- |
| [Unit](Unit/) · [Engine](Engine/) · [Parameters](Parameters/) | 文档、人物生成、独立调用和参数测量 |
| [Assets](Assets/) · [Assembly](Assembly/) · [Collision](Collision/) | 资产校验、人物组装、服装与毛发接触检查 |
| [Shaders](Shaders/) · [Rendering](Rendering/) · [Performance](Performance/) | 着色器、光照和性能专项 |
| [UI](UI/) · [Cards](Cards/) | 界面、欢迎页及角色卡兼容 |
| [ImportExport](ImportExport/) · [Blender](Blender/) | 模型交换与 Blender 回导 |
| [Fixtures](Fixtures/) · [Baselines](Baselines/) | 独立校验数据及预期结果。改动预设前先核对预期，不要从实测结果自动覆盖基准 |
| [Shared](Shared/) · [run.cjs](run.cjs) | 测试环境、脚本清单和报告生成 |
| [Release](Release/) | 针对已生成发行文件的独立验收 |

运行专项脚本前，可查看文件头部说明。部分专项依赖之前生成的 `Tests/Reports/sss/` 实测数据、外部源素材、Python 或 Blender。完整开发测试的范围由 [run.cjs](run.cjs) 定义，发行版验收另行执行。

## 发行验证

个人版和网页部署版都生成后，运行 `npm.cmd --prefix SSS run test:payload` 可逐字节检查实际成品中解码的模型、贴图、遮罩、场景和音频。用 `npm.cmd --prefix SSS run bench:startup` 复测冷启动，用 `npm.cmd --prefix SSS run bench:camera` 复测旋转。见[测量范围与结果](../Docs/Development/DELIVERY-PERFORMANCE.md)。

空库版与个人版按各自的构建结果分开验证。发行路径由 [Packaging/paths.cjs](../Packaging/paths.cjs) 根据版本号提供。请先按[开发说明](../Docs/Development/DEVELOPMENT.md)完成相应版本的打包。开发期间无需运行这些步骤。

使用 [Shared/preview.cjs](Shared/preview.cjs) 的浏览器专项脚本默认连接内存开发服务。显式传入 `--release` 时改用已生成的单文件版，报告中的 `webpage` 校验值也改为该文件的摘要。开发模式下该字段记录代码和默认配置的摘要。比较不同版本时请保持测试入口一致。
