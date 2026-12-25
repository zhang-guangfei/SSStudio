# SamabakeScramble 女性角色模型与导出实测

**本机可以离线读取并导出带骨骼的角色部件。** 如果目标是在 Blender 中研究网格、蒙皮和表情，先导入这次验证的 [头部](samples/head.glb)、[身体主网格](samples/body.glb)、[侧发](samples/hair.glb) 和 [上衣](samples/top.glb)。要得到某张人物卡在游戏中的完整外观，还要复现捏脸、体型调整、换装和材质合成。

[打开离线模型索引](index.html)　·　[导出脚本](export_glb.py)　·　[逐根试算](data/coverage.json)　·　[Blender 回读](data/blender.json)　·　[源网格复核](data/source.json)

本次只读检查 `E:\ILLGAMES\SamabakeScramble` 下的 Windows x64 安装。使用 Unity 2021.3.33f1、IL2CPP、UnityFS 8、SerializedFile 22。检查范围包括角色包、目录、形变表、已存在的互操作类型信息，以及 `DefaultData` 的原厂卡。没有启动游戏、运行游戏插件、读取 `UserData` 或写入安装目录。样本来自本地游戏文件，未发布。对外使用或分发前请核对游戏及追加内容的许可。

## 1　怎样找到女性角色

目录 `abdata/list/characustom/000_00.unity3d` 记录了分类、物品编号、资源包和预制体根名。用根 GameObject 限定层级，再沿渲染器引用找到 Mesh。这能区分同名网格和普通版、`_low` 版。以下路径相对 `abdata/`。

| 用途 | 目录分类 / ID | 包路径 | 普通根与主要内容 |
|---|---|---|---|
| 女体 | 99 / 1，体(女) | `chara/body/body_00.unity3d` | `p_cf_sv_body_00` → `o_body` → `cf_m_body_00` |
| 男体对照 | 99 / 0，体(男) | 同一包 | `p_cm_sv_body_00` 下面也有名为 `o_body` 的对象，实际 Mesh 为 `o_body_cm` |
| 原厂女卡头部 | 100 / 0 | `chara/head/head_00.unity3d` | `p_cf_sv_head_00` → `cf_O_face` → `cf_m_head_00` |
| 原厂男卡头部 | 100 / 1 | `chara/head/head_01.unity3d` | `p_cf_sv_head_01` → `cf_O_face` → `cm_m_head_00` |
| 层级参照 | — | `chara/body/bone/000.unity3d`、`chara/head/bone/000.unity3d` | 模型预制体内另有蒙皮所引用的 Transform 和父级 |
| 皮肤底图 | — | `chara/body/bo_body_000_00.unity3d`、`chara/bo_head_000_00.unity3d` | 身体底图 2048²，脸部底图 1024²、颜色遮罩 2048² |
| 头发、衣物、饰品 | 多个目录项 | `chara/bo_hair_*.unity3d`、`chara/co_*.unity3d`、`chara/ao_*.unity3d` | 前后发、侧发和其他发件分包。衣物可含多状态和可选件。饰品也有无骨骼的静态网格 |

[原厂卡与目录复核](data/fit.json)中，40 张女卡的 `headId` 全为 0，8 张男卡全为 1。两个头部目录项都没有性别列，无法由此断定其他组合被游戏禁止。人物卡的 `Parameter.sex` 与部件目录的 `Sex` 使用不同编码，筛选衣物时还要考虑通用件。

人物卡 PNG 附带分块序列化的角色配置，保存部件编号、形变值、妆容和多套搭配。实际顶点和绑定数据在资源包里。详见工作区已有的[卡片解析](../editor-study/cards.md)及[角色生成调用关系](../engine-study/README.md)。

## 2　网格、骨骼与捏脸

| 统计范围 | 顶点 | 三角形 | 蒙皮骨骼槽 | 有正权重的槽 | UV 套数 | 形态键 |
|---|---:|---:|---:|---:|---:|---:|
| 女体主网格 `o_body` | 10,597 | 19,382 | 103 | 103 | 2 | 0 |
| 女头主脸 `cf_O_face` | 3,446 | 6,174 | 42 | 41 | 5 | 53 |
| 独立眉毛 `cf_O_mayuge` | 650 | 1,152 | 6 | 6 | 1 | 11 |
| 侧发主体 `hair_s_o_01_00` | 1,658 | 2,428 | 9 | 9 | 3 | 0 |

**骨骼槽数和 Blender 中的骨骼总数不同。** 每个渲染器用自己的有序骨骼表。父节点可能没有直接权重，却参与体型变化。例如身体主网格用了 103 个槽，导入后连同父级和挂点共有 249 根 Blender 骨骼。单顶点有 1 至 4 个有效影响，部分眼睛和牙齿网格只写骨索引，导出器为其补 1.0 权重。表中正权重的统计阈值为 0.000001。

**主脸的 53 个形态键由 13 个眼部和 40 个口部通道组成。** 它们用于表情。捏脸另由 `list/customshape.unity3d` 中的 `cf_customhead`、`cf_custombody` 和两份形变轨道表参与驱动。常规面部 51 个参数映射到 55 个源节点，身体 40 个参数映射到 150 个源节点。部分女卡的脸形数组长 52，第 52 项语义尚未确认。身高等参数会通过父级传递。单独给 53 个表情键按顺序赋值无法重现脸型。可查[形变表统计](../evidence/bundles.json)和[参数与顶点关联](../engine-study/data/reach.csv)。

**静止姿势下，头身可以在颈部对齐。** 在源坐标中将头部根保留原始局部变换，作为女体 `cf_s_headlink` 的子级。两侧颈口均有 26 个顶点，合并接缝的同位置顶点后各 24 个，最近邻双向一一对应。用未舍入的顶点求双向最近距离，最大值为 0.0000298044 Unity 单位。按 1 单位为 1 米换算约 0.030 毫米。该姿势下 `cf_j_head` 和 `cf_s_head` 也有同一世界矩阵，测试无法唯一确定运行时挂点，也未验证运动中接缝。单独导入两个 GLB 时它们仍在各自局部空间。按默认 glTF 坐标转换，头部整体在 Blender 世界空间的初始平移参考值为 (0.000010975, 0.045855031, 1.465945721) 米，移动整个头部骨架，避免给各网格再叠加一次位移。

## 3　导出与验证结果

本次选择 GLB 作为中间格式，以便同时保存多套 UV、骨骼、蒙皮、材质槽和形态键。使用 Blender 的「文件 → 导入 → glTF 2.0」打开，保持默认比例，关闭合并顶点。若目标工具需要 FBX，可在确认 Blender 中的静置姿势后另存，导出时关闭添加叶骨骼，保留必要的非变形父级。此次只验证了 GLB。

| 本地样本及同名记录 | 网格数 | 顶点 | 三角形 | 形态键合计 | 选择范围 |
|---|---:|---:|---:|---:|---|
| [body.glb](samples/body.glb) · [记录](samples/body.json) | 1 | 10,597 | 19,382 | 0 | 仅 `o_body`，保留头部挂点，排除阴影、轮廓和其余附属件 |
| [head.glb](samples/head.glb) · [记录](samples/head.json) | 9 | 6,222 | 11,036 | 107 | 主脸、眉、上睫毛、眼睑、左右瞳孔和三块口腔部件。排除三种泪水和特殊眼部效果 |
| [hair.glb](samples/hair.glb) · [记录](samples/hair.json) | 1 | 1,658 | 2,428 | 0 | 一组侧发，另有描边网格未选 |
| [top.glb](samples/top.glb) · [记录](samples/top.json) | 3 | 6,940 | 11,093 | 0 | 上衣 `_a`、`_a_alpha` 和 `_op1`，排除 `_b` 状态，内嵌一张 2048² 主底图 |

头、身、侧发使用无贴图材质。上衣的 `_Create_main_texture` 只作为基础色预览。透明遮罩和专用着色器尚未还原，眉毛、眼睑可能显示为矩形片，瞳孔无颜色，衣服的透明层和染色也会不同。材质记录保留可定位的纹理槽、包内文件标识和对象 ID，方便进一步还原。没有附带动作片段、物理组件或人物卡参数。

**四项样本的测试结果**

- [glTF Validator](data/gltf.json) 返回 0 错误、0 警告。未接入材质的 UV 和切线有信息提示，已保留用于后续着色。
- [独立网格比对](data/source.json)重新从 Unity 渲染器确认来源。反射 X、反转三角形绕序和翻转 UV 的 V 分量后，25,417 个顶点位置、43,939 个三角形和 24 套 UV 与源数据逐项相符。
- [Blender 5.3.1 回读](data/blender.json)确认 14 个网格的顶点、三角形、UV 层数、形态键名称与顺序相符。没有未绑定或权重未归一的顶点。14 次骨骼测试和 7 个含形态键网格的抽测均产生位移。主脸闭眼键 `face.eye_f00_def_cl` 调至 0.5 后有 424 个顶点移动。GLB 计算值与 Blender 回读静置位置最大偏差约 0.00046 毫米。
- [拓扑检查](data/mesh-qa.json)中只有身体样本通过全部严格检查。侧发有 5 个、上衣有 321 个第一套 UV 面积近零的三角形。舌部有 2 个退化三角形和 2 条零长度边，犬齿与牙齿有 4 对近重叠面。均可在源数据复现。其余提示包括接缝重复顶点、镜像叠放 UV、部件原点和贴近的背面。为保留原始索引、形态键和权重对应关系，未焊接、删面或重排 UV。重新烘焙前建议在副本中处理。

## 4　全目录能转换多少

[资源清单](data/inventory.json)覆盖 `abdata/chara` 下 348 个包，其中 135 个含 Mesh，共有 1,165 个 Mesh 对象和 1,301 个预制体根。多个根可复用网格。数量含男女、通用部件、辅助对象和 649 个 `_low` 根。不能据此计算女性角色人数或单人渲染成本。

| 分类 | 总根数 | 整根内存转换通过 | 停止 | 跳过 |
|---|---:|---:|---:|---:|
| 头身及辅助对象 | 11 | 8 | 3 | 0 |
| 头发 | 270 | 248 | 22 | 0 |
| 服装 | 520 | 506 | 14 | 0 |
| 饰品 | 500 | 462 | 32 | 6 |
| 合计 | 1,301 | 1,224 | 71 | 6 |

逐根在内存里生成 GLB，重新读文件头、JSON 和二进制块长度，核对网格引用、顶点、三角形和形态键总数。该测试未将整个目录写成模型文件，也没有逐个进行 Blender 回读。112 个通过项带有绑定偏移提示，工具保留有效骨骼一致的变换及原始逆绑定矩阵，需在目标工具复核。

停止项中 69 个的有效骨骼在静置时给出了不一致的网格变换，另 2 个的骨骼与绑定姿势数量不同。6 个跳过项缺少可用的本地网格，其中两个引用 Unity 内置胶囊体。女体整根在辅助对象 `n_body_silhouette` 上停止，单独选择 `o_body` 可以通过。整根试算失败时，可以用 `--list` 核对渲染器，再选需要的部分。

## 5　在本机复用

打开[索引页](index.html)即可搜索，无需服务器。选中一行后，用右侧下拉框切换列举、内存试算或导出命令。建议先选「导出已测部件」。整根导出会包含备用、隐藏和重叠部件。索引中的 ID 全程用十进制文本保存。在 Excel 中打开 [CSV](data/roots.csv) 时应将 ID 列以文本导入。同包有同名根，跨包有相同 ID，建议用 `bundle + path_id` 联合定位。

请在工作区的 `research/` 目录下用 PowerShell 执行以下命令。此机已有 uv 和缓存依赖。换机首次运行如无缓存，可去掉 `--offline`。脚本使用 Python 3.11 以上及内联依赖。可用 `--game` 指向另一份相同布局的安装。写出时会一并创建同名 JSON，拒绝覆盖已有文件和写入指定游戏根目录。

```powershell
uv run --offline --script model-export/export_glb.py --preset head --list
uv run --offline --script model-export/export_glb.py --preset head --out model-export/out/head.glb
uv run --offline --script model-export/export_glb.py --preset body --out model-export/out/body.glb
uv run --offline --script model-export/export_glb.py --preset hair --out model-export/out/hair.glb
uv run --offline --script model-export/export_glb.py --preset top --base-texture --out model-export/out/top.glb
```

例如，只查看主脸的转换结果时可以省略 `--out`。要写出主脸，再追加 `--out model-export/out/face.glb`。

```powershell
uv run --offline --script model-export/export_glb.py --bundle chara/head/head_00.unity3d --root-id -6360876247564633949 --renderer cf_O_face
```

重复传递 `--renderer` 可选多个渲染器。导出器支持本版本的内联或同包流式顶点、三角形、最多四个权重、单帧形态键及本地网格引用。顶点色作为自定义属性 `_UNITY_COLOR` 保存，避免直接将遮罩乘到基础色。使用 `--base-texture` 时仅尝试同包 `_Create_main_texture`。原材质的遮罩、色彩空间和混合过程需要额外处理。

复核脚本会更新本目录中的同名统计文件，依赖工作区已有的 `tools/audit_*.py`。完整试算会读取接近 1 GB 的单包，建议串行运行。

```powershell
python -B model-export/inventory.py
uv run --offline --script model-export/check_fit.py
uv run --offline --script model-export/coverage.py
uv run --offline --script model-export/verify_source.py
$files = @(Get-ChildItem model-export/samples/*.glb | Select-Object -ExpandProperty FullName)
blender --background --factory-startup --python-exit-code 1 --python model-export/verify_blender.py -- @files --report model-export/data/blender.json
python model-export/build_index.py
```

## 6　如果目标是导出一张人物卡的成品

这一步目前是技术方案。已有静态证据见[调用记录](../engine-study/data/lifecycle.csv)和[部件及纹理依赖](../loading-study/README.md)。

1. **固定目标。** 选同一张原厂卡、同一套搭配和同一质量档。记录部件目录、实际启用的渲染器和材质。用头部、颈口、袖口和头发作为对照点。
2. **保留可编辑性。** 在完成加载和骨架重绑后，按实际 `SkinnedMeshRenderer` 取 `sharedMesh`、有序 `bones`、`bindposes`、父级局部变换和当前表情值。附加服装和发件要映射到对应角色的骨架，处理动态节点与遮挡。只要定格时可用 `BakeMesh` 取得当前变形的几何，仍需单独记录材质。
3. **获取合成结果。** 追踪 `CustomTextureCreate.RebuildTextureAndSetMaterial` 和材质实例，区分底图、颜色遮罩、法线、透明度及最终 RenderTexture。重建或烘焙妆容、染色、阴影和描边。原始底图无法单独表现这些层。
4. **验证。** 比较同视角下的眼睛开合、口型、头身接缝、服装穿插和发件挂点。再分别改变一个体型参数和一个妆容参数复测。此次没有执行运行时采集，也没有将原厂角色接入 SSStudio 的现有三维预览。
