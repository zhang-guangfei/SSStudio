# 0000 · 来源登记与 Blender 编辑区

这里保存附件原件、预设、转换记录和编辑资料。个人版构建时按[指定配方](../../Tools/Builtin/samples.cjs)读取文件。charaAuto 运行时直接加载内嵌运行包，保存 Blender 工程或导出 GLB 不会切换默认人物。

## 当前个人版输入

| 来源 | 用途 |
| --- | --- |
| [models/0000/edited/samples.zip](models/0000/edited/samples.zip) | 上传的身体、头部、侧发、上装 GLB 和对应 JSON。个人版使用身体与头部，原包内的侧发和上装留作结构核对 |
| [models/0000/original/hair](models/0000/original/hair/) | 附件 `sources` 的[后发](models/0000/original/hair/bo_hair_b_000_00.unity3d/)和[前发](models/0000/original/hair/bo_hair_f_000_00.unity3d/)各有一个 CAB 和配套的 `.resS` 数据流 |
| [基础表 000_00 女性预设](configurations/0000/ill_Default_Female__33947696230833374.bytes) | 原始运行包、烘焙贴图和旧工程的参考卡。后发、前发、侧发、其他发件依次为 `[11, 3, 0, 0]` |
| [覆盖表 000_02 女性预设](configurations/0000/ill_Default_Female__-8049414255271642089.bytes) | 来自 `custom/presets_f_00_02.unity3d` 的 `ill_Default_Female`。新建角色使用该卡的 97 项形态值、妆容、身体外观与三套搭配。[底卡登记](../../Tools/Builtin/sv-card.cjs)校验文件长度及 SHA-256 |
| [rig-0000.json](manifests/rig-0000.json) | 核对 `samples.zip` 与 SVS 索引中的骨骼层级、蒙皮顺序、材质引用和相机视野 |
| [hair-0000.json](manifests/hair-0000.json) | 记录预设摘要、原件路径、目录编号、预制体、模型与贴图编号。后发 11 对应 `p_cf_hair_b_12_00`，前发 3 对应 `p_cf_hair_f_03_00` |
| [face-0000.json](manifests/face-0000.json) | 记录 51 项脸部参数的原始轨道来源、局部轴曲线及跳过的眼镜挂点 |
| [look-0000.json](manifests/look-0000.json) | 按外观部位列出目录选择、贴图来源及标准化文件编号。眉眼、妆容、发色合成中仍有拟合步骤 |

查找标准化文件时，将发型记录中对应部件的 `glb` 文件名放到 [standard/meshes](../standard/meshes/) 下查找，贴图的 `id` 对应 [standard/textures](../standard/textures/) 下的文件。标准化原件与运行时描边、合成贴图可能有不同摘要。当前构建使用的文件见[来源登记](../../../Tests/Reports/sss/0000/source.json)和[装配单](../../../Tests/Reports/sss/0000/assembly.json)。

97 项中，51 项脸部参数使用原曲线，40 项身体使用源曲线重定向，2 项眉毛使用静态近似。运行包为 4 项附加身体参数保留兼容绑定。内置 00 号应用[身体校准表](../../DefaultData/Character/0000/body-curves.json)后，3 项交给身体弹簧，1 项在 SVS 下使用材质。更新来源及重建步骤见[开发说明](../../../Docs/Development/DEVELOPMENT.md)。

## 研究和编辑资料

| 目录 | 内容 |
|---|---|
| [manifests/svs-engine](manifests/svs-engine/README.md) | SVS 本地引用版本的 Unity 对象统计、引擎设置和逐文件摘要。仅保存研究元数据 |
| [reference/0000](reference/0000/) | 对话中提供的预设卡面和脸形对照 PNG，保留上传时的原始字节 |
| [materials/0000](materials/0000/) | 近景卡面上取样的两组显示颜色，每组 7 色，含光照和后期效果 |
| [models/0000/work](models/0000/work/) | [Blender 参考工程](models/0000/work/0000-reference.blend)，内嵌两张对照图和两套取色板。当前没有人物网格 |
| [textures/0000](textures/0000/) · [animations/0000](animations/0000/) | 预留给后续编辑的贴图及动作 |
| [manifests/blender-0000.json](manifests/blender-0000.json) | 数据来源及交接时的文件校验值。后续编辑不需维持工作文件的原始摘要 |

在 Blender 中打开参考工程，通过「参考图」工作区的图像下拉菜单切换两张对照图。「Modeling」工作区保留三维视口。可以将自己的工作工程另存到 work 目录。编辑完成后，建议把选中的模型、骨架、蒙皮、形态键和贴图导出为自包含 GLB，保存在 edited 中。文件名可自定。

此处的工作文件不会写入用户资料库。导出模型后请通过编辑器的导入功能登记，或明确更新内置人物的构建配方。

身体轨道、服装、眉眼图层、衣物和发型缩略图登记在 [body](manifests/body-0000.json)、[wardrobe](manifests/wardrobe-0000.json)、[styles](manifests/styles-0000.json)、[previews](manifests/previews-0000.json)。
