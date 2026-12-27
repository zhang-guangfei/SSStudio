# charaAuto 开发期内置预设

## 个人版 0000

默认打开半身正面。[MToon 预览](../../Shaders/MToon/mtoon.mjs)使用 `@pixiv/three-vrm-materials-mtoon` 3.7.0。身体通过原始 UV0 采样皮肤和肉感细节，头发叠加 UV1 高光遮罩，眉睫、眼球和发丝描边按装配单使用独立的无光照材质。SVS 和 MToon 切换时保留机位。导出的 GLB 使用标准材质，移交包和角色卡保存预览设置。

个人版验收后可用 `node ../Tests/Shaders/mtoon-reference.cjs 'E:\ILLGAMES\svs package\sources'` 从 `SSS` 目录复核头部与所附正面参考图。结果写入 [calibration.json](../../../Tests/Reports/sss/0000/calibration.json)。

[编译脚本](samples.cjs) 按 [00 女性预设](../../abdata/source/configurations/0000/ill_Default_Female__33947696230833374.bytes) 读取 97 项初始值、发型选择和配色。工作台的目标编号为 `0000`。具体装配可查[装配单](../../../Tests/Reports/sss/0000/assembly.json)，原件、转换结果和摘要可查[来源登记](../../../Tests/Reports/sss/0000/source.json)。

| 部件 | 构建与装配 |
| --- | --- |
| 身体、头部与服装 | [samples.zip](../../abdata/source/models/0000/edited/samples.zip) 中的 `body.glb`、`head.glb` 和 `top.glb` 经[骨架记录](../../abdata/source/manifests/rig-0000.json)校验。身体工作副本通过 [skin.cjs](skin.cjs) 合成表面并补充控制节点标记。头部挂到 `cf_s_headlink`，外衣、内搭、袜子和鞋由 [wardrobe.cjs](wardrobe.cjs) 装配，并与身体共享骨架。[内置搭配](coordinates.cjs)直接使用原始 00 卡，保留 0 常服、1 职业装和 2 泳装的全部服装数据。原卡选定职业装 1，编辑器新建角色使用常服 0。用户卡保留自己的三套搭配。旧 top.glb 仅保留在样本中 |
| 前发、后发 | [发型记录](../../abdata/source/manifests/hair-0000.json) 将附件 `sources` 中后发 11 对应到 `p_cf_hair_b_12_00`，前发 3 对应到 `p_cf_hair_f_03_00`。两件各自保留蒙皮并挂到 `cf_s_headlink`。当前搭配的侧发和其他发件为空，包里的 `hair.glb` 仅留作核对 |

**参数覆盖**　97 项都有对应调节。[面部记录](../../abdata/source/manifests/face-0000.json)覆盖 51 个脸部参数，将原始轨道转换为 54 个节点上的 116 条局部轴曲线，每条保留 25 个采样点。眼镜挂点 `cf_J_megane_rx_ear` 不在头部蒙皮层级，跳过它的纵向位移。身体 40 项采用 25 点源曲线并重定向到现有导出骨架。眉毛宽高使用静态近似。手臂下垂和表情独立于这 97 项。

**身体校准**　[body-bindings.cjs](body-bindings.cjs)生成兼容绑定，其中 4 个附加字段保留静态规则。[body-curves.cjs](body-curves.cjs)读取当前运行包和已登记的身体轨道，生成校准表。内置预设匹配原绑定时，两段柔软度和重量由弹簧求解，局部尺寸在 SVS 下由材质控制。运行 `npm.cmd run test:body` 可一并检查校准表、实际模型和存卡复位。

**外观**　[面部](face-map.cjs)、[眉眼](eye-maps.cjs)和[头发](hair.cjs)结合源贴图与预设颜色生成材质。妆容坐标、瞳孔及高光布局、发丝明暗和场景光照仍含拟合，尚未完成原作同机位比对。

**只读验证**　在 `SSS` 执行 `node Tools/Builtin/samples.cjs --check`。脚本在内存复算预设，验证模型、参数、发型和款式，核对当前运行包。旧包与当前摄影棚背景不同会单独列出，不会改动默认人物或写入测试报告。

**更新内置预设**　需要修改登记内容时，在 `SSS` 执行 `node Tools/Builtin/samples.cjs`。这会写入标准化资产、角色运行包、版本指针和本地报告。接着运行 `node Tools/Library/catalog.mjs` 更新分类索引，执行 `npm.cmd run test:rig` 检查颈缝、发件跟随和上装。构建器按 [runtime.json](../../DefaultData/Character/0000/runtime.json) 的 SHA-256 从[运行包目录](../../abdata/bundles/)选取并嵌入单个包。修改来源后需核对骨骼、材质顺序和形态键。重新生成源记录和个人便携包的步骤见[开发说明](../../../Docs/Development/DEVELOPMENT.md)。使用 `--empty` 构建可跳过全部人物输入。

## 女性发型、眼周阴影与身体化妆

从仓库根目录重新登记已提供的女性素材。运行时无需挂载源资料目录。

```powershell
uv run --script SSS/Tools/Builtin/female-library.py 'E:/ILLGAMES/svs package/sources'
node SSS/Tools/Builtin/female-library.cjs
node Tests/Assets/female-library.cjs
```

转换器按槽位和原编号合并追加表。前发、侧发及扩展部件的空选项不计入模型数量，后发 0 是有效模型。保留已有 29 件的装配记录，新增 86 件，发型遮罩使用 R、G、B 分别存储挑染、内层与阴影。转换中间记录位于 `abdata/standard/female/source.json`，运行时读取 `abdata/source/manifests/female*-0000.json`。仅更新眼周、指甲与身体彩绘时可在 Python 命令末尾加 `--surfaces-only`。

测试在内存中逐件装配、检查两种头型的表情通道、采样已登记的女性动作，并对三个搭配做 SVS 卡片读写测试。测试不打开浏览器，画面和穿插需要另行验收。开发预览会在服务启动时缓存资产清单，迁移后需重启服务。

## 制作面板表情与动作

从工作区根目录按以下顺序重新登记已提供的角色制作素材。动作按正式女性菜单的 18 行选取，跳过未列入菜单的展示人台、体验版列表和剧情片段。运行时无需访问源目录。

```powershell
$sources = 'E:/ILLGAMES/svs package/sources'
python -B SSS/Tools/Builtin/face-expressions.py $sources
uv run --offline --script SSS/Tools/Builtin/source-poses.py $sources
node SSS/Tools/Library/catalog.mjs
node Tests/Assembly/svs-poses.cjs
node Tests/UI/preview-library.cjs
```

表情转换按网格名称对齐两个头型的 FaceBlendShape 开闭通道，生成 [patterns.json](../../DefaultData/Expression/patterns.json) 和 [特殊眼型登记](../../abdata/source/manifests/expressions-0000.json)。[动作登记](../../abdata/source/manifests/poses-0000.json) 记录源编号、名称、路径 ID、帧率和采样数。每个动作保留每秒 30 帧的 100 根骨骼局部旋转，去掉重复的末帧。四元数按 XYZW 量化成小端有符号 16 位整数，逐段压缩并按需解码。髋骨位移以米记录。轻跳另存离地高度，让展台保持在角色脚下。

## 扩展服装目录

在项目根目录使用已提供的 SVS 源文件重新生成扩展服装。转换器使用脚本顶部固定版本的 Python 依赖，按 Unity 包分批读取。

```powershell
uv run --script SSS/Tools/Builtin/wardrobe-library.py "E:\ILLGAMES\svs package\sources"
uv run --script SSS/Tools/Builtin/cloth-physics.py "E:\ILLGAMES\svs package\sources"
npm.cmd --prefix SSS run assets:wardrobe
npm.cmd --prefix SSS run assets:check
```

第二步提取服装骨链、碰撞体和蒙皮补丁。第三步将扩展清单与当前基础身体绑定，生成 [运行时服装索引](../../abdata/source/manifests/wardrobe-svs-0000.json) 并刷新分类目录。第四步检查登记文件和摘要。更新后重启开发服务，再运行 `npm.cmd --prefix SSS run test:wardrobe` 逐件验证换装和渲染。

[转换器](wardrobe-library.py) 读取分类 105 至 112 的所有非空记录。目录使用服装槽位和 SVS 编号作为联合标识。245 条记录中有 4 对同名、同预制体的版本重复，取后发布的目录组并在 `duplicates` 登记。保留 [基础目录](../../abdata/source/manifests/wardrobe-0000.json) 的 34 件，另外 207 件写入 `SSS/abdata/standard/wardrobe/`。只有全部转换通过且文件摘要正确时才更新 `manifest.json`，失败明细见 `Tests/Temp/svs-wardrobe/incomplete.json`。

每条记录保留日文原名、缩略图、源文件、预制体 ID、各网格和材质的映射。默认选择完整穿着状态的网格，衣摆根据可用节点选择普通外放样式。同一套衣服的其他穿着状态没有独立登记。原始材质的法线、分区、细节和反光贴图由各槽位单独解析。小于底图的分区遮罩按原分辨率保存，合成时双线性采样。

## 套装目录

[套装清单](../../DefaultData/Character/0000/wardrobe-outfits.json) 由[生成器](wardrobe-outfits.py)维护。P01 至 P70 保留原来的项目 ID 和套装编号。另有 8 套原卡主款、12 套推荐主款和 5 个变体。F 取自原版默认卡，N 是按名称、风格或系列选配的穿法。变体的 `variantOf` 指向主款 ID。纯数字查询按界面顺序匹配。

原版女装私服 001 至 010 排在「日常」最前面。005、008、009 沿用 P41、P43、P46。搜「私服005」只显示该套，搜「露脐吊带牛仔」也会找到它的变体私服010。生成时先分配套装编号，再按原卡名称排列私服。引用套装时用项目 ID 或套装编号，避免依赖清单下标。

95 套共使用 224 款女装和通用衣物。00 号快捷着装另用长裤 17 和短袜 5。P26 女忍装束保留足袋，默认不穿紧身短裤 7。手动搭配或导入原卡仍支持两者叠穿。按八个衣物槽位去重，再检查整槽遮挡后的组合。主款和变体均计入所属分类。花纹、手持物、特效和复杂挂接不随套装应用。开襟上装、吊带和短裤的叠穿组合在[服装登记](wardrobe-library.cjs)中配置。衣物透明区域需要保留身体，修改[遮挡规则](coverage.cjs)后运行 `node SSS/Tools/Builtin/wardrobe-library.cjs`。

9 套带有一到两件已登记的头部饰物。按类别和编号查重，优先保留用户的饰物，只向可写、可见且没有部件的空槽添加。再次换装只撤下未编辑的自动饰物。原生工程和原生 PNG 保留这一关联。原版 SVChara 沿用原卡字段，重新导入后，卡内饰物由用户管理。既有存档在点击套装前保留原配置。

在根目录执行以下命令。只改缩略图时可跳过第一步，给第二步加 `--code P14,F02` 可单独重拍。全量预览表写入 `Tests/Temp/`。更换清单后重启开发服务。

```powershell
uv run --script SSS/Tools/Builtin/wardrobe-outfits.py "E:\ILLGAMES\svs package\SamabakeScramble" --keep-icons
node SSS/Tools/Builtin/wardrobe-outfit-thumbs.cjs
node Tests/Assembly/outfit-collection.cjs
node Tests/UI/garment-picker.cjs
node Tests/Cards/wardrobe-roundtrip.cjs
```

## 服装骨骼和物理

标准 GLB 保留 103 骨基础绑定，额外骨骼的权重在基础文件中转移到邻近身体顶点。`auxiliaryBones` 与 `transferredVertices` 记录影响范围。[物理提取器](cloth-physics.py) 直接读取原始高精度预制体，按扩展清单的 SHA-256 生成[辅助骨架和物理配置](../../DefaultData/Character/0000/cloth-physics.json)。个人版按照服装 GLB 摘要按需读取配置。换装时，运行时从原始顶点编号和四组关节、浮点权重恢复 34 款、50 个网格的 71,045 个顶点。每个角色独享骨骼和权重，卸下部件时移除骨链。请从编辑器导出组装后的 GLB，单独复制基础 GLB 无法带走新增骨骼。

29 款包含 105 个 MagicaBoneCloth 组件，3 款包含 23 个 DynamicBone 组件。当前完整穿着网格中，31 款既有显式物理组件又受额外权重影响。上装 51 的当前网格不受组件影响，上装 11、39、57 有额外权重但未查到显式物理组件。后三款只恢复绑定和跟随。身体预制体提供 18 个 Magica 胶囊、16 个 Magica 球和 27 个 DynamicBone 碰撞体。

网页[求解器](../../Core/Engine/Physics/cloth-simulation.mjs) 以 60 Hz 更新，最多补算 6 步。读取骨链和跨链长度约束、深度曲线、惯性、重力、角度和摩擦参数。关闭动作物理后仍可保留静态服装避让。两项都关闭后恢复骨链静止姿态。GLB 保留导出帧的骨骼与蒙皮，不包含求解器。曲线插值、约束迭代与碰撞响应为网页近似实现。DynamicBone 源组件的局部碰撞列表为空，网页主动接入同类型人物碰撞体。尚未对照原程序逐帧验证，也未求解任意衣物之间的三角形自碰撞。

从根目录执行 `node Tests/Collision/cloth-physics.cjs` 校验权重、换装、复位、30/60/120 Hz 采样和 CPU 耗时。执行 `node Tests/Collision/cloth-browser.cjs` 检查网页按需请求、物理开关、体型边界、GLB 再读取和 glTF Validator 报告。完整页面导出验证使用临时浏览器环境，不写角色存档。

## 双分件模式

没有 `runtime.json` 时，构建器读取本目录下的 `female/`。没有这套文件时返回 `null`。缺少任一分件或校验失败时停止构建并指出问题文件。

| 相对本目录的文件 | 内容 |
| --- | --- |
| `female/body.glb` | 身体，对应 `base` 槽位 |
| `female/head.glb` | 头部，对应 `head` 槽位 |
| `female/profile.json` | 可选的 `charaAuto.Profile` v1，含初始参数、联动、表情或光照。可使用工作台导出的外观配置 |
| `female/config.json` | 可选，内容为 `{"mode":"world"}` 或 `{"mode":"skin"}`。默认 `world` |

两个 GLB 使用相同的坐标系、单位和静置姿态。默认模式按原始坐标组装，需在制作时对齐头身。共享骨架模式要求两个默认场景均有蒙皮网格，头部关节可在身体骨架中唯一定位，父子关系、静置姿态及逆绑定矩阵一致。实际骨架兼容性由工作台装配时核对。

每个 GLB 最多 128 MiB，使用 glTF 2.0 和内嵌贴图。禁止外链，不支持 Draco、Meshopt、KTX2。JSON 使用 UTF-8，单文件最多 1 MiB。内置文件会进入应用构建产物，发布前应核对要随程序提供的内容。

## 起始参数和显示

两件模型应使用不同的几何文件。配置中的骨骼、形态和表情只关联 `base` 或 `head`，共享骨架下将骨骼驱动关联到 `base`。内置配置覆盖 97 个通用参数的中性起点 0.5。各参数使用 0 到 1 的范围，界面显示 0 到 100。没有有效驱动的滑杆会锁定。原始形态和对应的联动曲线需要由模型提供者定义。

启动时优先恢复最近存档。新建按固定版本、本机起始文件、构建期内置预设的顺序读取。检测到损坏数据时报告错误，避免换用其它来源。内置预设首次有效加载会登记到当前资料库，无需二次选择文件，也不自动提交角色版本。

## 界面美术

欢迎立绘在 `SSS/abdata/custom/welcome/`，语音在 `SSS/abdata/sound/voice/`。更换界面素材不需要重新转换人物。

在 `SSS` 运行 `node ../Tests/Assets/builtin.cjs` 可用临时校准件验证构建器。更多构建说明见[开发手册](../../../Docs/Development/DEVELOPMENT.md)。

## SVS 渲染输入

[研究记录](../../../Docs/Assets/SVS-RESEARCH.md)与[操作及复测](../../../Docs/Shaders/SVS-RENDER.md)分开维护。日常构建读取 `source/manifests/svs-shaders-0000.json` 指定的本地材质包。仅在重新登记同版交付资料时从 `SSS` 目录运行下列命令。

```powershell
node Tools/Builtin/svs-package.cjs 'E:/ILLGAMES/svs package/sources'
node Tools/Library/catalog.mjs
node Tools/Library/catalog.mjs --check
```

重新登记会核对交付模块、原材质 CAB、PathID、GLB 和分支参数。更新交付版本时，应先检查片元程序、寄存器表与贴图绑定的变更，特别是 0524 和 0483 的独立分支。验收包使用同一次构建的截图和报告。硬件验证时将 SSS_GPU 设为 1。
