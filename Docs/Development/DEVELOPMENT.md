# charaAuto v1.12 开发说明

当前版本从 **v1.0** 起迭代，后续公开版本使用 `v1.1`、`v1.2` 等格式。`SSS/package.json` 使用兼容 npm 的 `1.12.3` 内部值。开发预览和正式发行物分别验收。

[工作区导航](../../README.md) · [项目架构](../Architecture/ARCHITECTURE.md) · [测试入口](../../Tests/) · [打包说明](../../Packaging/README.md)

## 本机预览

在根目录进入 `SSS`，双击「启动开发版」。命令行使用 Node.js 22.12 或更新版本。首次使用或依赖锁文件变化后，在项目根目录运行下面三行。后文各条命令默认从 `SSS/` 目录执行。

```powershell
Set-Location -LiteralPath .\SSS
npm.cmd ci
npm.cmd run dev
```

开发预览和带 `--local` 的界面测试统一使用 [127.0.0.1:8888](http://127.0.0.1:8888/)。重复启动会复用已有预览。若其他程序占用 8888，请先释放端口再启动。浏览器按地址和端口分别保存 IndexedDB 存档，先前 5173 的存档不会自动迁移到 8888。

前端源码刷新生效，更新内置人物资产后重启服务。开发服务在内存中编译，只从登记表读取所选的资产，无需提前构建网页或 Windows 程序。

加载人物前先显示[欢迎页](../../SSS/Core/UI/Welcome/welcome.html)，空场景复用该界面。当前使用 [941 × 1672 立绘](../../SSS/abdata/custom/welcome/guide-hd.png)，保留 [756 × 1344 原图](../../SSS/abdata/custom/welcome/guide.png)。横屏在文字右侧等比显示全身，竖屏在文字上方为整张立绘留出空间。语音为用户提供的 [HachiMic 录音](../../SSS/abdata/sound/voice/greeting.wav)，3.05 秒、24 kHz、单声道 PCM。

开启欢迎语时，前台页面先预载录音，达到可播放状态后尝试自动播放，再加载立绘、显示欢迎页并初始化三维视口。关闭欢迎语、页面在后台、音频出错或等待超过 2.5 秒时，页面直接继续启动。欢迎页不显示播放按钮。浏览器拦截时，加载期间的首次点击、触摸或按键会触发重试。

加载完成时若语音正在播放，会等它播完，最多等 4 秒。未开始播放时直接进入编辑器。进入后撤销自动播放请求，在「预览设置 → 音乐」可手动重听，启动开关保存在当前来源的 localStorage 中（`charaAuto.welcome.auto`）。首次进入默认尝试以 12% 音量播放 BGM，保留已有音量和开关偏好。浏览器拦截自动播放时，进入后的首次有效交互只会启动 BGM。

部署版的[启动脚本](../../SSS/Core/UI/Welcome/site-loader.js)根据构建清单统计主程序、人物基础包、SVS 贴图和默认着装。0–85% 按文件字节累计，后续进度对应实际装配、绘制和语音阶段。开发版和离线版只使用启动阶段，不估算网络时间。部署版按 HTTP 解码后的字节统计 MB，包括已校验的本地缓存，不含非阻塞的欢迎图、音乐和缩略图。已有存档或本地资产时，结算时跳过未使用的项目。

单个文件连续 60 秒未收到数据时中止该次请求，最多重试两次。连续 10 秒没有新数据时提示网络较慢。估算仅针对剩余启动资源，缓存读取不计入速度。CacheStorage 被禁用、配额不足或缓存摘要校验失败时仍可通过网络启动。缓存只用于加快重复访问，用户存档仍在独立的 IndexedDB 里。

## 日常测试

双击 `Tests/` 下的「一键快速测试」「一键完整测试」或「查看测试报告」。测试会在独立浏览器环境中启动所需的临时开发服务。图形回归需要本机安装 Chrome。测试不更新发行程序。

| 从 `SSS/` 执行 | 作用 |
| --- | --- |
| `npm.cmd test` | 快速检查参数、几何、角色卡、人物装配和启动 |
| `npm.cmd run test:choices` | 检查款式缩略图、眼睛组合、原版色样、隐藏服装菜单和新浏览器中角色卡贴图恢复 |
| `npm.cmd run test:page-reset` | 检查本页重置、相邻页数据保留、单步撤销、切换穿搭和肉感菜单 |
| `npm.cmd run test:preview-library` | 核对 18 段动作的骨架、帧数、循环与腾空高度，在预览设置中逐项切换动作、眉眼口和视线及头部方向 |
| `npm.cmd run test:full` | 在快速测试基础上增加模型读写、衣物、动作、着色器、浏览器交互等检查 |
| `npm.cmd run test:report` | 根据已有结果刷新本机报告 `Tests/Reports/index.html` |
| `npm.cmd run test:welcome`、`npm.cmd run test:lighting` | 分别复测欢迎语和光照，后者更新[光照实测](../../Tests/Reports/sss/0000/light/check.json) |
| `npm.cmd run assets:check` | 核对资产分类索引与已登记资源 |
| `npm.cmd run assets:verify:0000` | 在内存中核对内置人物装配结果，不更换当前包 |
| `npm.cmd run pack:check` | 仅检查发版条件。全部目标检查需要 Windows PowerShell 5.1 和 .NET Framework 4.x |

[测试运行器](../../Tests/run.cjs)列出最新的测试项目。`Tests/Reports/sss/` 下有按项目保存的测量记录和历史报告，`Tests/Reports/Archive/` 保存旧的空库环境和眼部截图。本机报告不随 Git 克隆，阅读旧数字时应核对测试日期与输入。

## 人物生成引擎

`npm.cmd run test:engine` 验证无渲染参数计算、语义名和测试网格，`npm.cmd run test:automation` 使用登记的运行包验证独立人物实例。示例与文件约定见[人物接口](../Engine/ENGINE.md)。

运行 `npm.cmd run test:body` 检查身体和方向边界，生成[逐项验收表](../../Tests/Reports/sss/0000/parameter-coverage.md)。命令行与几何测试从同一个 00 号运行包取模型、装配单和绑定，临时输入在 `Tests/Temp/`，无需发行包或历史报告。单独执行 `node ../Tests/Parameters/parameter-coverage.mjs --automation` 可与最近一次 `test:automation` 生成的浏览器参数定义比较。

更新身体模型、原始绑定或[源曲线](../../SSS/abdata/source/manifests/body-0000.json)后，先核对新骨架和增益，再用 `node Tools/Builtin/body-curves.cjs` 更新[校准表](../../SSS/DefaultData/Character/0000/body-curves.json)。加 `--check` 只核对，无需访问原游戏。执行 `node ../Tests/Collision/outfit-motion.cjs --calibrated` 验证应用校准后的四套衣物与三种体型。省略该选项可单独检查基础转换规则。

## 发行命令

准备正式发版时，打开 [Packaging](../../Packaging/README.md) 下的打包向导，或按需运行下表中的命令。版本号来自 [SSS/package.json](../../SSS/package.json)。输出路径相对于 `Packaging/Releases/v版本号/`，由[统一路径定义](../../Packaging/paths.cjs)提供给构建和验收脚本。普通开发期间无需运行这些命令。

| 从 `SSS/` 执行 | 输出 |
| --- | --- |
| `npm.cmd run build:site` | `Site/` 静态站点，使用浏览器本地存储，可部署在子目录 |
| `npm.cmd run build:web` | `Web/index.html` 独立单文件网页，无需 Windows 启动器 |
| `npm.cmd run build:local` | `Windows/SSS/` 展开版及程序完整性清单 |
| `npm.cmd run build` | 内置人物单文件网页和 Windows 展开版 |
| `npm.cmd run release:personal` | 内置人物单文件网页、Windows 展开版及 `Windows/charaAuto-0000-Windows.zip` |
| `npm.cmd run release` | 空库 `Web/index.html`、`Windows/Empty/` 与白名单打包的 `Windows/SSS.zip` |
| `npm.cmd run release:offline` | `Tools/SSS-离线工具.zip` |
| `npm.cmd run release:all` | 全部目标。单文件网页保留内置 00 号 |

**空库和个人版共用同一份 `Web/index.html` 输出路径。** 如需依次验收两个版本，先构建空库并完成空库验收，再生成个人版并做配套验收。各版 Windows 目录与 ZIP 分开保存。

## 用户上传的 0000 个人版

个人版使用上传的身体、头部与 SVS 00 预设搭配。97 项均有驱动，依据见[来源和限制](../../Tests/Reports/sss/0000/README.md)。构建使用标准库的模型、曲线、款式和两类缩略图清单。常规重建无需访问游戏。

新增的来源脚本位于 `Tools/Builtin/`。新建来源库时先运行 `source-body.py`、`wardrobe.py`、`source-styles.py` 与 `catalog-previews.py`，输入为已提供的 sources 目录。眼睛颜色组合由 `node Tools/Builtin/eye-presets.cjs <已提供的游戏目录>` 读取，仅保留眼部字段。使用 `npm.cmd run release:personal` 构建，再运行 `npm.cmd run test:uploaded`、`npm.cmd run test:p3` 和 `npm.cmd run test:p6`。Blender 回导检查见 `../Tests/Blender/blender-return.py`。

在 `SSS/` 下执行 `node ../Tests/Cards/sv-interchange.mjs "<游戏目录>"` 对照 40 张女性卡的原始字段和跨库导出结果。仅使用 DefaultData 作为测试输入。三套衣物的源网格验证使用 `uv run --offline --with UnityPy==1.25.4 --with numpy==2.4.6 --with msgpack==1.2.4 python -X utf8 -B ../Tests/Assets/cloth-source.py "<sources 目录>"`。离线执行要求 uv 已缓存对应依赖。

`node ../Tests/Collision/outfit-motion.cjs --regions` 按原片段中点归类接触面。加 `--cycles` 后在周期的 0、20%、40%、60%、80% 各测一次。加 `--no-clearance` 可在相同动作下关闭服装避让作对照，基础穿着贴合仍保留。分区只依据静置坐标近似判断，不能推算可见面积或穿透深度。

`node ../Tests/Collision/outfit-motion.cjs --added-clips` 单独检查 v1.8 新增的 9 段动作，取上述五个时刻和周期中点，三套现行服装和三种体型共 486 个样本。常规检查保留旧西装 `uniform`，当前职业装为 `knit`。高体型另在 0.5、1、2 倍速下检查泳装轻跳的下冲阶段。

### 用已登记的资源重建

普通构建复用[来源目录](../../SSS/abdata/source/README.md)中的预设和登记表，以及 [standard](../../SSS/abdata/standard/) 下的标准化发件、贴图。无需连接外部 `sources` 目录。

1. 需要重建人物包时执行 `node Tools/Builtin/samples.cjs`。它会生成包、[来源登记](../../Tests/Reports/sss/0000/source.json)、[装配单](../../Tests/Reports/sss/0000/assembly.json)和 [runtime.json](../../SSS/DefaultData/Character/0000/runtime.json)。重启开发服务即可查看新版本。仅需校验时使用 `npm.cmd run assets:verify:0000`。
2. 发行个人版时直接使用已登记的运行包。`test:uploaded` 还使用上述 `assembly.json`，全新工作区如未生成请先执行第 1 步。设置 `SSS_GPU` 和 `SSS_BLENDER` 可使用本机 GPU 和 Blender，未安装 Blender 时略过对应行。

```powershell
npm.cmd run release:personal
npm.cmd run test:rig
$env:SSS_GPU = '1'
$env:SSS_BLENDER = (Get-Command blender.exe).Source
npm.cmd run test:uploaded
```

[test:fit](../../Tests/Parameters/fit-reference.cjs) 在隔离的浏览器中验证同拓扑静态参考拟合。[test:static-preview](../../Tests/Rendering/static-preview.cjs) 使用临时开发服务检查材质切换、标点读写、求解、应用和撤销。使用 `node ../Tests/UI/studio.cjs --release` 对发布网页检查三套搭配、四种阴影与 GLB，命令末尾可附带含有 15_RenderCalibration 的参考资料目录。查看 [SVS 材质](../Shaders/SVS-RENDER.md) 与 [参考图拟合](../Engine/REFERENCE-FIT.md)。

[test:rig](../../Tests/Assembly/rig-seam.cjs) 按运行包摘要在内存中装配，检查 24 对颈部边界点、前后发蒙皮和跟随复位、上装联动。单行 JSON 输出到终端。[test:uploaded](../../Tests/Release/uploaded-default.cjs) 检查网页和 Windows 版的启动、编辑与导出，写入 [verification.json](../../Tests/Reports/sss/0000/verification.json)。若目录已有个人便携包，测试会核对包内文件与当前前端的一致性。

### 从附件重新生成源记录

仅当需要重新核对或转换原始数据时执行。使用 Python 3.11 以上和 uv，`$sources` 指向附件展开后含 `00_Index`、`01_Unity`、`02_Images`、`05_Text` 和 `08_Structure` 的目录。下列命令依次更新[骨架](../../SSS/Tools/Builtin/source-rig.py)、[面部曲线](../../SSS/Tools/Builtin/source-face.py)、[发件与预设](../../SSS/Tools/Builtin/source-hair.py)、[外观贴图](../../SSS/Tools/Builtin/source-look.py)。骨架检查还读取工作区的 [Unity 引用表](../../SSS/Tools/Calibration/references.json)。uv 依照脚本头部的依赖声明准备环境。

```powershell
$sources = 'E:\ILLGAMES\svs package\sources'
npm.cmd run source:rig -- "$sources"
python -B Tools/Builtin/source-face.py "$sources"
uv run --script Tools/Builtin/source-hair.py "$sources"
uv run --script Tools/Builtin/source-look.py "$sources"
```

确认 [manifests](../../SSS/abdata/source/manifests/) 中的 `rig-0000.json`、`face-0000.json`、`hair-0000.json`、`look-0000.json` 已更新，再按上节重建。单独保存 Blender 工程或替换文件不会切换已内嵌的默认人物。

仅更新人物制作面板的缩略图和原版眼睛预设时，运行以下命令。脚本按已登记的款式读取列表中的缩略图引用，并校验眼睛预设中的遮罩编号。完成后重启预览服务。

```powershell
python -B Tools/Builtin/maker-previews.py 'E:\ILLGAMES\svs package\sources'
node Tools/Library/catalog.mjs
node Tools/Library/catalog.mjs --check
```

## 空库构建与验证

空库发行验收使用独立目录中的临时几何件和合成卡片。先从托盘退出已打开的 Windows 版本，避免 EXE 被占用。下列命令用于发版，`npm.cmd run test:release` 读取发行文件，`npm.cmd test` 执行日常回归。

```powershell
npm.cmd run release
npm.cmd run release:offline
$env:SSS_RELEASE = '1'
npm.cmd run test:defaults
npm.cmd run test:maker
npm.cmd run test:release
npm.cmd run test:offline
```

`SSS_RELEASE=1` 使运行时验收解压 ZIP 并核对白名单。转换测试读取空库 ZIP，独立工具测试读取转换工具 ZIP。额外设置 `SSS_BLENDER_QA` 到含 `qa_check.py` 和 `review_shots.py` 的本地脚本目录，可生成独立四视图与线框检查。`npm.cmd run test:validation` 使用 Python 3 和 Node 核对统计、卡面与材质，输出到 `Tests/Reports/sss/validation/`。

本机如已生成 `Tests/Reports/sss/unity-references/` 下的静态检索页，可运行 `npm.cmd run test:references`，再用 `npm.cmd run report` 汇总通过的发行验收。后者会复核网页与 ZIP 摘要，重新打包后需要重新验收。[历史验收记录](../../Tests/Reports/sss/README.md)仅对应其生成时使用的程序。

可从 `SSS/` 单独调用空库本机版完整性校验。

```powershell
$exe = node -p "require('node:path').join(require('../Packaging/paths.cjs').empty,'charaAuto.exe')"
& $exe --verify | Out-String
```

[安装目录调查](../../SSS/Tools/Library/inventory.mjs)使用 `Tools/Library/headers.mjs`。可执行 `npm.cmd run inventory -- "E:\ILLGAMES\svs package\SamabakeScramble"`。该命令只更新本地调查记录，开发服务不会调用。

## 默认人物专项测试

导航回归覆盖无片段地址、[`#maker`](http://127.0.0.1:8888/#maker)、[`#catalog`](http://127.0.0.1:8888/#catalog)、[`#advanced`](http://127.0.0.1:8888/#advanced) 和 [`#delivery`](http://127.0.0.1:8888/#delivery)。前两者默认显示角色制作，包括空库启动。检查新建、恢复存档和导入角色卡后仍能看到五项制作分类。需手动装配模型时，通过“设置 → 高级工具 → 角色装配”或 `#advanced` 进入，点“返回角色制作”后核对角色和撤销记录。制作页的 Esc 应关闭弹层或收起面板，并留在制作页。检查“场景调试”可访问四层装配状态，“开发者模式”可切换底栏统计。

完整回归包含 `Tests/UI/asset-workspace.cjs`、`assembly-view.cjs`、`validation-export.cjs` 和 `Tests/ImportExport/share-glb.cjs`。需要在其他程序检查 GLB 时，从 `SSS/` 执行以下两行。第一行在 `Tests/Reports/sss/0000/advanced/` 生成使用内置 P01 的独立样例，第二行在全新的 Blender 后台进程中核对两档文件。检查输出为 `blender-import.json`。

```powershell
node ../Tests/ImportExport/share-glb.cjs --samples
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python ../Tests/Blender/share_import.py
```

Khronos 校验检查 glTF 文件格式，Blender 回读核对网格、形态键、动作和内嵌贴图。两者都不保证网格适合重新展 UV 或制作碰撞体。内置 P01 的发丝、描边、眼部与衣物存在重叠或贴近表面，另有局部退化面与零面积 UV。导出保留原拓扑和蒙皮编号。极简版不携带纯色材质未使用的 UV。

制作模式使用[内置预设约定](../../SSS/Tools/Builtin/README.md)。[maker.cjs](../../Tests/Release/maker.cjs) 在当前无人物的标准发行构建上检查桌面、手机和缺件状态。另在临时目录将编译后的校准件装入两种前端副本并更新摘要，验证自动装配、参数驱动像素差异、机位、四层检查、复位和重启。不会改动已启动的本机服务。测试入口要求发行包未携带角色文件，以便同时验证空库行为。

[card-metrics.cjs](../../Tests/Cards/card-metrics.cjs) 使用[卡面对照图和测量记录](../UserGuide/default-study/)。前端构建不读取这些资料。

[defaults.cjs](../../Tests/Release/defaults.cjs) 在隔离副本中使用合成几何件，验证本机默认 GLB、移交包、损坏文件处理、版本固定、重启与新建的优先级、离线浏览器持久化以及正交三视图。多部件运行包的启动验收在 [pipeline.mjs](../../Tests/Release/pipeline.mjs)。生成报告时会校对 `defaults.json` 中的网页和发行包摘要，重新打包后应重新执行专项测试。

## 独立转换器

[操作手册](../../SSS/Tools/AssetPipeline/README.md) 和[计划样例](../../SSS/Tools/AssetPipeline/plan.example.json) 同时进入独立工具包。命令可在 `SSS/` 下直接运行，例如 `npm.cmd run unity:selftest`。自检使用临时 Unity 文本工程，不访问安装目录。常用的脚本包括 unity:analyze、unity:plan、unity:build、unity:verify、unity:refs、unity:activate、unity:repack 和 unity:compare。

- [project.mjs](../../SSS/Tools/AssetPipeline/project.mjs) 保留 GUID 和十进制字符串 fileID。[plan.mjs](../../SSS/Tools/AssetPipeline/plan.mjs) 选择确定的渲染器和源节点，输出草稿。[compile.mjs](../../SSS/Tools/AssetPipeline/compile.mjs) 编译逻辑部件、贴图、曲线、接缝及表情。
- [model.mjs](../../SSS/Tools/AssetPipeline/model.mjs) 和 [convert_blender.py](../../SSS/Tools/AssetPipeline/convert_blender.py) 记录原顶点索引、模型姿态、静置误差和验证器结果。[material.mjs](../../SSS/Tools/AssetPipeline/material.mjs) 处理通道和采样约定。
- [release.mjs](../../SSS/Tools/AssetPipeline/release.mjs) 负责不可变文件、登记、双向引用、隔离记录、重建和版本切换。[check-scene.mjs](../../SSS/Tools/AssetPipeline/check-scene.mjs) 在断网页面调用实际装配器与渲染器。[compare.mjs](../../SSS/Tools/AssetPipeline/compare.mjs) 输出指定机位的像素差异。[review.mjs](../../SSS/Tools/AssetPipeline/review.mjs) 生成可离线检索的分件与技术检查 HTML。
- [runtime-package.mjs](../../SSS/Core/IO/Packages/runtime-package.mjs) 读取 SSS.RuntimeBundle v1。未压缩 ZIP 内的 manifest、assembly、models、textures 和 configurations 在写库前依次校验。所有资源按 SHA-256 和扩展名去重。登记表摘要覆盖除摘要字段外的 JSON 结构，只检测完整性。
- [package.mjs](../../Packaging/Offline/package.mjs) 把 CLI 与验收页面分别打包，仅携带所需库和许可证。[portable-tool.mjs](../../Tests/Release/portable-tool.mjs) 在工作区外复核九个命令与源码生成的版本。

## 源码分工

| 文件 | 职责 |
| --- | --- |
| [build.cjs](../../Packaging/Web/build.cjs) 与 [Windows/release.ps1](../../Packaging/Windows/release.ps1) | 本机和单文件打包，程序完整性清单与白名单发布 |
| [Launcher.cs](../../SSS/Core/Platform/Windows/Launcher.cs) 和 [Catalog.cs](../../SSS/Core/Platform/Windows/Catalog.cs) | 仅监听回环地址，静态页面、内容寻址、版本读写和深度检查 |
| [library.mjs](../../SSS/Core/Storage/library.mjs) 与 [inspection.mjs](../../SSS/Core/Automation/Validation/inspection.mjs) | 本机存储和浏览器存储的同一接口，结构登记和摘要验证 |
| [models.mjs](../../SSS/Core/IO/Models/models.mjs) 与 [shared-skin.mjs](../../SSS/Core/Engine/Skeleton/shared-skin.mjs) | 格式读取、GLB/OBJ 写出、骨架共享、透明度合并 |
| [assembly.mjs](../../SSS/Core/Engine/Assembly/assembly.mjs) 和 [deform.mjs](../../SSS/Core/Engine/Body/deform.mjs) | 部件与蒙皮装配、可选网格调形、形态与骨骼联动 |
| [pose.mjs](../../SSS/Core/Engine/Expression/pose.mjs)、[appearance.mjs](../../SSS/Core/Renderer/Materials/appearance.mjs) 和 [compositor.mjs](../../SSS/Core/Renderer/Materials/compositor.mjs) | 姿态与表情叠加、语义材质和共享渲染目标 |
| [stage.mjs](../../SSS/Core/Renderer/Scene/stage.mjs) 、[mtoon.mjs](../../SSS/Shaders/MToon/mtoon.mjs) 与 [svs/view.mjs](../../SSS/Shaders/SVS/view.mjs) | 交互取景、灯光、SVS、MToon、截图和卡片构图 |
| [document.mjs](../../SSS/Core/Shared/document.mjs)、[cards.mjs](../../SSS/Core/IO/Cards/cards.mjs) 和 [portable.mjs](../../SSS/Core/IO/Packages/portable.mjs) | 数据约束、撤销重做、卡片、联动规则与整包移交 |
| [audit.mjs](../../SSS/Core/Automation/Validation/audit.mjs) | 对照 11 类来源清单核对当前资源和缺件 |
| [main.mjs](../../SSS/Core/App/main.mjs)、[panels.mjs](../../SSS/Core/UI/Advanced/panels.mjs) 和 [dialogs.mjs](../../SSS/Core/UI/Components/dialogs.mjs) | 顶栏设置、高级编辑、文件选择和版本面板 |
| [maker.mjs](../../SSS/Core/UI/Layout/maker.mjs)、[maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs) 和 [maker-preview.mjs](../../SSS/Core/UI/Preview/maker-preview.mjs) | 角色制作、参数调节、预览设置和开发调试 |

## 数据契约

- `charaAuto.Asset/1` 记录输入文件的原名、类型、字节数、时间与结构。内容编号为 64 个十六进制字符和扩展名。不同扩展名会单独分桶。
- `charaAuto.Assembly` v1 保存目标、槽位、变换、手动调形网格编号、显隐、材质覆盖、形态权重、参数、联动和预览光照。引用集合必须和资源清单相同。上限 1 MiB 与 512 个引用。
- 原生 PNG 在 IEND 之前使用 `caPR` 块保存装配单 UTF-8 字节和 CRC。原生卡、独立配置、兼容底卡用途不同。兼容底卡导出采用原件副本，只写可验证的有限字段。
- `charaAuto.Transfer` v1 使用未压缩 ZIP，包含 manifest.json、assembly.json、card.png 与本次引用的 sources。逐件比较编号、文件大小、类型及 SHA-256。不会直接解压到用户数据目录。
- `charaAuto.Profile` v1 为数据配置。下列示例仅说明字段语义，目标编号和名称必须和所提供模型对应。配置不执行脚本。

```json
{
  "format": "charaAuto.Profile",
  "version": 1,
  "values": { "face0": 0.5 },
  "bindings": [
    { "key": "face0", "slot": "head", "kind": "morph", "target": 0,
      "low": 0, "center": 0.5, "high": 1 }
  ],
  "light": { "style": "svs", "fov": 32, "exposure": 1, "embedded": true }
}
```

一个参数可以驱动多个目标。联动值支持原有 0、0.5、1 三点或 2 至 64 点分段线性曲线。可选 labels 记录参数名，expressions 和 expression 记录表情与混合权重，library 与 prefab 分别记录发布版本和逻辑部件。形态键取当前部件内的序号，骨骼用名称和局部轴 `x`、`y` 或 `z`。位置为原单位偏移，旋转为角度增量，缩放为相对初始姿态的倍率。同一目标轴只接受一条规则。未匹配的规则会显示提示。手动调形适用于独立的、局部 +Y 朝上、+Z 朝前的面部网格。未指定时不猜测面部区域。
