# charaAuto 开发期内置预设

## 个人版 0000

默认打开全身正面。[MToon 预览](../../Shaders/MToon/mtoon.mjs)使用 `@pixiv/three-vrm-materials-mtoon` 3.7.0。身体通过原始 UV0 采样皮肤和肉感细节，头发叠加 UV1 高光遮罩，眉睫、眼球和发丝描边按装配单使用独立的无光照材质。SVS 和 MToon 切换时保留机位。导出的 GLB 使用标准材质，移交包和角色卡保存预览设置。

个人版验收后可用 `node ../Tests/Shaders/mtoon-reference.cjs 'E:\ILLGAMES\svs package\sources'` 从 `SSS` 目录复核头部与所附正面参考图。结果写入 [calibration.json](../../../Tests/Reports/sss/0000/calibration.json)。

[编译脚本](samples.cjs) 按 [00 女性预设](../../abdata/source/configurations/0000/ill_Default_Female__33947696230833374.bytes) 读取 97 项初始值、发型选择和配色。工作台的目标编号为 `0000`。具体装配可查[装配单](../../../Tests/Reports/sss/0000/assembly.json)，原件、转换结果和摘要可查[来源登记](../../../Tests/Reports/sss/0000/source.json)。

| 部件 | 构建与装配 |
| --- | --- |
| 身体、头部与服装 | [samples.zip](../../abdata/source/models/0000/edited/samples.zip) 中的 `body.glb`、`head.glb` 和 `top.glb` 经[骨架记录](../../abdata/source/manifests/rig-0000.json)校验。身体工作副本通过 [skin.cjs](skin.cjs) 合成表面并补充控制节点标记。头部挂到 `cf_s_headlink`，外衣、内搭、袜子和鞋由 [wardrobe.cjs](wardrobe.cjs) 装配，并与身体共享骨架。[内置搭配](coordinates.cjs)直接使用原始 00 卡，保留 0 常服、1 职业装和 2 泳装的全部服装数据。原卡选定职业装 1，编辑器新建角色使用常服 0。用户卡保留自己的三套搭配。旧 top.glb 仅保留在样本中 |
| 前发、后发 | [发型记录](../../abdata/source/manifests/hair-0000.json) 将附件 `sources` 中后发 11 对应到 `p_cf_hair_b_12_00`，前发 3 对应到 `p_cf_hair_f_03_00`。两件各自保留蒙皮并挂到 `cf_s_headlink`。当前搭配的侧发和其他发件为空，包里的 `hair.glb` 仅留作核对 |

**参数覆盖**　97 项都绑定了模型。[面部记录](../../abdata/source/manifests/face-0000.json)覆盖 51 个脸部参数，将原始轨道转换为 54 个节点上的 116 条局部轴曲线，每条保留 25 个采样点。眼镜挂点 `cf_J_megane_rx_ear` 不在头部蒙皮层级，跳过它的纵向位移。身体 40 项采用 25 点源曲线并重定向到现有导出骨架。眉毛宽高和 4 个附加身体参数使用静态近似。手臂下垂和表情独立于这 97 项。

**外观**　[面部](face-map.cjs)、[眉眼](eye-maps.cjs)和[头发](hair.cjs)结合源贴图与预设颜色生成材质。妆容坐标、瞳孔及高光布局、发丝明暗和场景光照仍含拟合，尚未完成原作同机位比对。

**只读验证**　在 `SSS` 执行 `node Tools/Builtin/samples.cjs --check`。脚本在内存复算预设，验证模型、参数、发型和款式，核对当前运行包。旧包与当前摄影棚背景不同会单独列出，不会改动默认人物或写入测试报告。

**更新内置预设**　需要修改登记内容时，在 `SSS` 执行 `node Tools/Builtin/samples.cjs`。这会写入标准化资产、角色运行包、版本指针和本地报告。接着运行 `node Tools/Library/catalog.mjs` 更新分类索引，执行 `npm.cmd run test:rig` 检查颈缝、发件跟随和上装。构建器按 [runtime.json](../../DefaultData/Character/0000/runtime.json) 的 SHA-256 从[运行包目录](../../abdata/bundles/)选取并嵌入单个包。修改来源后需核对骨骼、材质顺序和形态键。重新生成源记录和个人便携包的步骤见[开发说明](../../../Docs/Development/DEVELOPMENT.md)。使用 `--empty` 构建可跳过全部人物输入。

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
