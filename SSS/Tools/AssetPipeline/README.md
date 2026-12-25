# SSS 离线转换工具 · charaAuto 3.1

将 Unity 文本源工程中的预制体、模型、贴图和材质转换成可追溯、可验证的独立运行包。转换和网页运行分开。charaAuto 只需要运行包中的模型、图像和配置。

## 先做一次自检

在独立工具包的 `SSS-Offline` 目录打开 PowerShell。需要 Node.js 22.12 或更高版本、可用的桌面版 Chrome 或已安装的 Playwright Chromium，以及 WebGL 2。工具包已带 JavaScript 依赖，无需联网安装。仅在转换 OBJ 或 FBX 时需要 Blender，本机使用 5.3.1。

~~~powershell
node .\sss.mjs --help
node .\sss.mjs selftest
~~~

自检会在系统临时目录创建两个几何校准件，验证五套 UV、共享蒙皮、参数、表情、遮罩、接缝、相机、角色卡、模型交换和运行包重建。看到 `verified` 和 `rebuilt` 均为 `true` 即可。临时工程会在结束时清理。自检不写正式资产库。

使用开发源码时，在 `SSS` 目录将命令开头的 `node .\sss.mjs` 换成 `node .\Tools\AssetPipeline\cli.mjs`。源代码初装需要 `npm.cmd ci`。默认使用软件 WebGL 做无头验收。可通过 `$env:SSS_GPU = '1'` 使用系统显卡。若 Blender 未加入 PATH，设置 `$env:SSS_BLENDER` 为 blender.exe 的实际路径。

## 从工程生成运行包

例子中的工程、工作目录和库路径请替换为实际路径。工程需要 Unity 的 Force Text 文本序列化格式，保留 Assets 内的 .meta。入口可以是独立 .prefab 或 .unity 文件。指定你在维护的源工程版本，例如一次美术交付版本。原始文件只读，分析结果和计划保存在工程之外。命令不会覆盖已有的结果文件。

~~~powershell
$project = 'D:\Art\Authoring'
$work = 'D:\Art\Conversion-01'
$library = 'D:\SSS\abdata'
node .\sss.mjs analyze --project $project --out "$work\analysis.json"
node .\sss.mjs plan --project $project --entry 'Assets/Studio.prefab' --source-version 'art-1.0' --out "$work\plan.json"
~~~

先检查 `analysis.json` 中的 `problems`、`scenes[].renderers` 和 `materials[].slots`。分析命令遇到错误会写清单并返回退出码 2。普通命令失败返回 1。工程仅有一个可用入口时可以省去 `--entry`。计划生成器按源模型归类，首组放在 base，其他组暂放 item0 至 item19。骨架默认独立。它不会凭文件名推断身体部位、面部参数、姿态或搭配。遇到多义节点会列出候选，需在计划中明确选择。

复核计划后执行发布。可以使用独立目录，也可以写到 Windows 本机版的同名库。前者适合预发布测试。

~~~powershell
node .\sss.mjs build --project $project --plan "$work\plan.json" --library $library
node .\sss.mjs verify --library $library
node .\sss.mjs refs --library $library --id assembly
~~~

发布成功会返回 `revision`、`runtime`、`review` 和检查结果。双击 `review` 指向的本地 HTML，即可查看固定机位、搜索材质槽和来源、核对 L0 到 L7 的数据。检查页使用同一版本的相对路径，移库时需连同图片和登记表保存。相同版本校验通过后会复用。Windows 版选“导入 → 打开本机发布版”，或在任一版本选“导入 → 运行包或移交包”打开 `runtime` 所示的 .sss.zip。打开后通过“保存”建立可编辑的角色版本。单独 PNG 卡和 JSON 只保存引用，跨电脑继续编辑请用“完整移交包”。

## 查询、恢复和对照

~~~powershell
$index = Get-Content "$library\registry\versions.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$revision = $index.current
node .\sss.mjs refs --library $library --id 'Assets/Grid.png' --revision $revision
node .\sss.mjs repack --library $library --revision $revision --out "$work\rebuilt.sss.zip"
node .\sss.mjs compare --library $library --reference "$work\reference" --out "$work\diff"
if ($index.previous) {
  node .\sss.mjs activate --library $library --revision $index.previous
}
~~~

- `refs` 支持逻辑部件编号、内容编号、材质编号、源文件相对路径和 `Assets/文件#fileID`。forward 是正向依赖，reverse 是所有上游调用者。标注 audit 的边是来源证据。空引用、内置资源和解析失败分别记录，不能用目录共现推断实际贴图。
- `activate` 会改变随后打开的发布版。它先复核指定版本全部文件。旧角色存档保留原有内容编号。首次发布还没有 previous。历史版本与当前版均使用完整的 64 位十六进制标识。
- `repack` 使用已校验的标准化层、登记表和发行记录，原工程和原运行包都可以离线。重建的 ZIP 必须与记录里的 SHA-256 一致。输出必须是库外新文件。它不会覆盖损坏的文件或切换版本。
- `compare` 读取同名的 720 × 720、8 位不透明 PNG，如 front.png、right.png、back.png、angle.png、head.png、expression-rise.png。机位与灯光见 reports/comparison 下的版本 JSON。输出 comparison.json 和放大四倍的 RGB 差异图。记录平均绝对差、均方根误差、变化范围、单通道最大差、超过 8 级的像素数以及缺图机位。无自动对齐或缩放。像素差不能代替人物外观的人工评价。
## 转换计划字段

[plan.example.json](plan.example.json) 是自检工程使用的实际计划。编号、遮罩和曲线来自临时几何校准件。请用本工程的分析结果生成自己的计划。

| 字段 | 解释 |
| --- | --- |
| format、version | 固定为 SSS.UnityPlan 和数字 1。projectVersion 写来源交付版本，library 默认 samabaka |
| entry、parts | 入口用 Assets/ 开头的相对路径。每个部件有独立 id、slot 和 renderer，允许用 entry 覆盖总入口 |
| renderer、renderers | 单个 fileID 用带引号的十进制字符串。多个渲染器用数组，每项为字符串或含 id、node、visible 的对象。node 是 GLB 节点数字索引。数组覆盖本部件模型的全部图元，每图元只用一次 |
| id | 建议使用稳定的小写逻辑编号。可含数字、点、横线和下划线。不要随版本更换。自动编号基于入口 GUID 和有序组件 ID 集合 |
| slot | base、head、eyes、front、back、side、otherHair、top、bottom、shoes、innerTop、innerBottom、gloves、legwear、socks 或 item0 到 item19。每槽一个部件 |
| mode | world 独立，socket 需要唯一骨名 anchor，skin 复用 base 的骨架。共享前核对名字、父链、静置矩阵和逆绑定。绑定模式与槽位选择由计划明确 |
| placement | model 保留模型坐标，可叠加 position、rotation、scale。单位为米、XYZ 欧拉角度和正的统一倍率。prefab 用单个渲染器的 Unity 世界变换，不能再叠加手工变换 |
| model | 可选的等价多节点文件，需逐条明示 node。形状误差只对照显式输入，不证明替代模型与原工程一致 |
| visible | 部件整体可见性。单个渲染器默认同时检查层级激活和组件启用。renderers 中的 visible 可逐个指定 |
| materialMode | unity 解释 .mat。model 直接使用 GLB 或自包含 glTF 的内嵌材质。OBJ 与 FBX 只转换几何和槽位，表面配置来自 .mat |
| category、itemId、variant、quality | 只用于登记和查询，不自动决定变体或搭配 |
| lightId、light | 方向光组件 ID 是字符串。变换决定主光方向，颜色和强度近似映射。light 覆盖默认值，如 style 为 pbr 或 cel，fov 为垂直角度 |
| parameters、values | id 采用 face.width、body.height 或兼容的编号键。label 用于显示。默认区间 0 到 1，values 可覆盖初值。无绑定的已知参数保留数值 |
| bindings | 参数内使用 type。morph 用形态名或从 0 开始的展开序号，bonePosition、boneRotation、boneScale 用目标骨名和轴。位置是米制偏移，旋转为局部角度增量，缩放为静置倍率 |
| curve | 2 至 64 个严格递增的采样点，必须含横坐标 0 和 1。相邻点线性插值。也可只填 low、center、high。同目标同轴只允许一条规则 |
| expressions、expression | 表情列表中每项包含 id、name、targets。每个目标有 slot、target、value。当前选择用 id 和 0 至 1 的 weight，空 id 表示中性 |
| seams | 每项包含 id、a、b、pairs、maxIncreaseMeters。两端分别用 slot 和从 0 开始的网格序号 mesh 定位。每对填两个顶点序号，可附第三个数表示源间距，单位为米。省略时以首次装配为基准 |

单个形态通道在同一节点因多个材质图元而拆开时，按名称引用会驱动所有对应图元。跨节点重名必须明确选择展开序号。调节以静置姿态为基准，动作轨道叠加位置差、局部旋转差、缩放倍率和形态权重差，最后混合表情。停止播放回到人物配置。导出 GLB 保留标准能力，完整的规则与着色配置保存在角色卡、装配单、运行包或移交包里。

## 材质和纹理

materials 的键可以是 `Assets/Test.mat` 或更精确的 `Assets/Test.mat#2100000`。未使用的计划条目会导致构建失败。保持原始纹理和派生纹理的来源记录。对于未映射的材质属性，只登记来源与警告。

| 设置 | 实际处理 |
| --- | --- |
| role | standard、skin、eyes、hair、lashes、clothes 决定分段着色的响应。PBR 保留标准材质计算 |
| colorSpace | 可填 srgb 或 linear，影响材质中的颜色常数。底图和自发光按 sRGB 采样，法线、遮罩、粗糙度、金属度和遮蔽按非颜色数据读取 |
| maps | base、normal、metallic、occlusion、emission 可填实际属性名，null 表示停用该项。自动识别 _BaseMap、_MainTex、_BaseColorMap、_BumpMap、_NormalMap、_MetallicGlossMap、_OcclusionMap 和 _EmissionMap |
| uv | 可按 maps 同名字段指定 0 至 3。更高序号的 UV 保留在 GLB 中，由专用 WebGL 2 着色测试验证读取。常规材质暂不从 UV4 以上采样 |
| 平铺与偏移 | Unity 左下原点换到 glTF 左上原点。scale 保留，offset 换为 [x, 1 - scaleY - y]，flipY 关闭。登记寻址、过滤、Mip 与各向异性 |
| 通道转换 | 金属度取红通道写入蓝通道，粗糙度为 1 减去 Alpha 与平滑度的乘积并写入绿通道。遮蔽从绿通道转红通道。flipGreen 控制法线绿通道反向 |
| palette | slot 指定 RGB 遮罩属性，colors 填三个 #RRGGBB。dynamic 为 true 时以 WebGLRenderTarget 缓存动态结果，其余情况在离线阶段烘焙。遮罩与底图使用相同 UV 变换。遮罩可以与底图同尺寸或宽高各两倍，后者先对每个 2 × 2 区域的线性权重求平均。输出沿用底图尺寸和透明度 |

分区颜色先转线性。遮罩总权重小于 1 的剩余部分保留原色，超过 1 时按比例归一。基础色 Alpha 不参与染色。相同来源、采样和配色共享渲染目标，调形与表情切换不会触发重新合成。GLB 导出使用烘焙后的图像，保留编辑中的底图和遮罩。

## 文件与验证边界

- source/manifests 记录选中源文件的相对路径、.meta 摘要、GUID、版本、长度、SHA-256、原计划和工具版本。原工程由作者保存。库内未保留源纹理副本时，调整烘焙参数后重新转换仍需原工程。
- standard 内的模型、图像和外观配置按内容寻址。骨架、形态、预制体、材质、灯光、表情、动作和预设按发布版本索引。逆绑定矩阵及形态增量保存在 GLB 访问器中。physics 仅为预留目录。
- bundles 含无外链、未压缩的 ZIP。registry/versions.json 是切换版本的最后一步。每个版本在 registry/releases 下有 manifest、assets、sources、categories、mappings 和 dependencies。构建失败会在 reports/quarantine 写入说明。SHA-256 用于检查完整性，不提供发行者身份证明。
- 网格默认不焊接、不减面、不重展 UV。GLB 原字节保存，内嵌 glTF 保留访问器后重新封装。FBX 与 OBJ 从 Blender 导入后的基础网格计量，按 _SSS_VERTEX 追踪图元拆点，静置偏差须小于 0.01 毫米。这个数值不衡量输入文件进入 Blender 之前的差异。
- 蒙皮在 Three.js 自动归一化前检查原权重，误差须小于 0.0001。额外关节组、同名异构骨骼、身份冲突、映射遗漏、无法对应的材质槽和指定接缝超限将中断发布。根的放置由模型或计划控制，静置比较在相邻有序关节间执行。
- 每版验证单参数和组合的五个取值，逐一检查每个表情。每个独立部件至多抽查前 16 段动作，每段取 25%、50%、75%。大网格会抽样检查复位，报告包含实际检查顶点数。固定机位额外记录可见头部和前八个表情。GLB 回读和 Khronos 校验在发布前执行，超过 20 万顶点或 30 万三角形时跳过自动 OBJ 检查。
- 支持未压缩的二进制 GLB、自包含 glTF 和由 Blender 读取的 OBJ、FBX。模型单件 128 MiB，OBJ 48 MiB。贴图单件 32 MiB，最长边 8192，基础输入支持 PNG、JPEG 和 WebP。逐像素变换需要 8 位 PNG。装配单上限 1 MiB、512 份引用，ZIP 上限 256 MiB。
- 输入为 Unity 文本创作工程，可包含 SVS 的任何资源。当前不展开嵌套预制体、二进制 Unity 资源、外部链接、商业游戏安装包、Animator 状态机、自定义程序、布料物理、HDR、KTX2、Draco 或 Meshopt。未执行 Unity 自定义着色器。角色身份、运动穿插和视觉质量需要另行验收。
