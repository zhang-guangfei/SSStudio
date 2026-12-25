# SamabakeScramble 架构与文件索引

安装根目录为 `E:\ILLGAMES\SamabakeScramble`。本机快照采集于 2026 年 12 月 22 日 13 时 09 分（UTC+8）。共 2,121 个文件，674 个子目录，包含 14 个空目录。按文件逻辑长度合计 27,824,560,514 字节，约 25.91 GiB。

**先打开 [交互架构图与文件检索](index.html)**。图中 20 个模块都能点击，点击文件可查看路径、类型、正反向关系及内容相同的文件。搜索框支持空格分词和两种路径分隔符。筛选后可导出全部匹配行的 CSV。HTML 内嵌快照，无需服务端。离线附件请保持相对位置。

- [Excel 文件清单](outputs/ssstudio/files.xlsx) 可对照总览、文件、引用关系、目录与包内对象。文件名可能重复，关联键应使用安装相对路径。
- [SVG 架构图](game-architecture.svg) 可无损放大。[PNG 架构图](game-architecture.png) 可直接插入设计文档。
- [总索引 JSON](data/inventory.json) 可用于程序查询与版本比较。计数中的引用包括登记、元数据匹配等关系，只有“包依赖”代表清单明确记录的内容包依赖。

![游戏架构总图](game-architecture.png)

## 1. 先确定要分析的层

| 位置 | 文件数 | 能回答什么 |
|---|---:|---|
| 根目录直属文件 | 8 | 哪个程序启动 Unity，原生逻辑和插件启动配置在哪里 |
| SamabakeScramble_Data | 72 | 内置场景、脚本登记、原生插件、共享资源和 Addressables 目录 |
| abdata | 1,251 | 资源包的文件边界、直接依赖、对象种类和内容分布 |
| DefaultData | 243 | 48 张原厂人物卡、133 张原厂服装卡，以及背景、卡框和默认配置 |
| UserData | 9 | 本机进度、编辑器偏好、用户设置和空的卡片目录 |
| BepInEx | 348 | 本机插件、补丁组件、日志、翻译扩展和互操作缓存 |
| dotnet | 190 | Doorstop 配置引用的 CoreCLR 及随附 .NET 运行库 |

本机安装是带扩展组件的 Unity 2021.3.33f1 Windows x64 发行构建。原生播放器通过 `SamabakeScramble.exe` 导入的 `UnityMain` 进入。UnityPlayer 的导入表有 HID.DLL，根目录 hid.dll 的版本资源显示它是 Unity .NET 预加载器。Doorstop 配置声明了 CoreCLR 和 BepInEx 目标。是否真正解析到该路径仍需运行验证。IL2CPP 代码与 .NET 插件应分开分析。

`SamabakeScramble_Data/ScriptingAssemblies.json` 有 153 条程序集名称登记，`RuntimeInitializeOnLoads.json` 有 41 条初始化登记，包含 GameSetup.Setup、Manager.GameSystem、Character.HumanManager、AssetBundleManager 等。文件出现次序不等于实际回调顺序。

### 场景的三种载体

1. **内置场景。** globalgamemanagers 的 BuildSettings 与 Addressables 场景路径一致，都登记 10 个。level0、1、2 为 Init、Logo、Title。level3 是 CustomScene，level4 是 Simulation，level5 是人物数据转换。level6 至 9 涉及昵称、网络检查和内容分享。额外的 level10 有 DownloadScene 与 NetworkInformation 根对象，没有找到对应登记路径。请保留该文件，暂不归入正式场景。
2. **按资源包加载的场景。** abdata 中实测 28 个流式场景包，分为 7 个 map 和 21 个 craft，均读到场景路径和流式标记。不能据此认定有 28 张不同的玩法地图。
3. **带 Scene 名称的界面或逻辑预制体。** `StreamingAssets/aa` 有 9 个独立包，包含 Manager、ADVScene、AdditionalScene、Config 等。对应条目是 prefab。对话流程可先从 level4 的 ADVManager 与 ADVScene 预制体切入。

## 2. 按问题跟踪

下图展示建议的证据查找顺序。实线表示在场景或表中直接核实过的引用，虚线表示待验证的职责关联，不表示动态调用栈。

```mermaid
flowchart TD
  T["level2 · Title"] --> C["SV.Title.TitleScene"]
  C -. "GotoCustomScene" .-> L3["level3 · CustomScene"]
  C -. "GotoSimulationScene" .-> L4["level4 · Simulation"]
  C -. "GotoNetworkScene" .-> N["level6 至 9 · 联网"]
  L3 --> H["CharacterCreation.HumanCustom"]
  L3 --> S3["sharedassets3.assets"]
  L4 --> S3
  L4 --> SM["Manager.SimulationManager"]
  L4 --> ADV["ADV.ADVManager"]
  H -.-> F["HumanData 与 HumanDataCoordinate"]
  H -.-> R["ChaListControl 与 ShapeInfoBase"]
  R -.-> Q["abdata/list 与 abdata/chara"]
  F -.-> D["DefaultData 与 UserData 下的卡片"]
  SM -.-> W["SaveData.WorldData 与 GlobalData"]
  SM -.-> AI["行为、地图、互动"]
  ADV -.-> P["ADV.Program 与 TextScenario"]
  P -.-> SC["abdata/adv/scenario"]
```

### 角色制作与后续 HTML 迁移

| 要研究的行为 | 起点 | 下一处证据 |
|---|---|---|
| 场景入口与面板 | level3 的 CharacterCreation.HumanCustom | `abdata/custom/ui.unity3d`、`abdata/localization/02/ui/5`、CategorySelectionTop |
| 角色数据与部分读取 | Character.HumanData、HumanDataCoordinate | DefaultData 的 chara 与 coordinate 目录。UserData 的对应目录本次为空 |
| 捏脸与体形 | HumanFace.SetShapeFaceValue、HumanBody.SetShapeBodyValue | `abdata/list/customshape.unity3d`、shapecorrect、chara/head 和 chara/body |
| 换装、材质和遮挡 | ChaListControl、HumanCloth、CustomTextureCreate | list/characustom、chara/co_*、chara/mt_* 与衣物合成资源 |
| 插件扩展范围 | 日志中的 SVS_SliderUnlock | 对比基础配置和插件配置，尤其关注撤销、范围校正与持久值 |

建议先在“文件检索”选“角色资源”并将包内对象设为 Mesh。当前命中 135 包。再检查其中一个包的正向关系和反向关系。两个位于 XUnity.AutoTranslator 下的同路径后缀包与 abdata 对应包 SHA-256 相同，无法由相同内容推断加载优先级。

### 模拟与剧情

- **时间、活动和角色关系。** 从 level4 的 Manager.SimulationManager 和 SV.SimulationScene 出发，对照 `abdata/action/list` 中的 week、event、relationship、thinking、state。相关 AI 证据类型有 SV.BehaviorTreeCtrl、SV.SVRichAI。
- **互动转入剧情。** 查 Manager.TalkManager、SV.Talk.TalkTaskBase 的 ADV 相关成员，再核对 ADV.ADVManager、ADV.Program.FindADVBundleFilePath、ADV.TextScenario.LoadFile。剧情资源中 scenario 下有 247 个包。
- **地图和角色移动。** 对照 Manager.MapManager、SV.MapMoveUI、abdata/map 的场景路径与光照依赖。只看内置场景表会遗漏流式地图。
- **存储边界。** SaveData.GlobalData、SaveData.WorldData 与单个角色卡的 HumanData 是不同入口。不能依据文件名断定某个 .dat 对应某个序列化类。本次未读取个人存档内容。

### 资源引用

`abdata` 约占安装字节数的 94.88%。46 份根清单登记 1,102 条记录，去重后 1,098 个包路径全部存在。相同路径被重复登记的 4 项为 custom/ui、h/scene/hscene、list/characustom/000_00 和 list/characustom/000_02。其余 107 个磁盘内容包均位于 sound 下，清单未覆盖。

- 81 个源包声明 304 条直接依赖。其中 co_top_000_00 与 co_bot_000_00 相互依赖，递归遍历需要按路径记录已访问节点。
- mt_ramp_000_00 被 45 条包依赖引用，适合研究公共角色材质。引用数量不等于运行时加载次数。
- 1,205 个内容包中共读到 1,233 个序列化文件、49 种对象类型和 843,973 条记录。数值含跨包重复项，并非独立素材数量。不要按单个序列化文件假设统计整包。
- 75 个 craft 内容包的头版本为 0.0.0，保留原始字段。单独的 15 份 craft 根清单使用当前构建的 Unity 版本作解析回退。

## 3. 证据文件与覆盖范围

| 文件 | 用法 |
|---|---|
| [inventory.json](data/inventory.json) | files 的 path 为主键。links 每条为源路径、目标路径、关系类型。folders 包含全部子目录，emptyFolders 记录空目录 |
| [boot.json](data/boot.json) | 关键 PE 导入与版本信息、Doorstop 路径、历史日志行号、19 个插件与 5 个补丁组件的匹配 |
| [scenes.json](data/scenes.json) | 构建设置、全部 level 的外部引用、共享表、脚本类型、Addressables 位置 |
| [modules.json](data/modules.json) | 三份代理程序集中的 2,525 个顶层类型按 17 个功能域统计，提供 95 个代表类型的成员证据和命名空间分组 |
| [manifest-index.json](data/manifest-index.json) | 每个清单内部的编号、路径和直接依赖。path 相对 abdata，id 仅在来源清单内使用 |
| [bundle-objects.json](data/bundle-objects.json) | 按相对 abdata 的包路径查询对象类型和计数 |
| [bundle-scenes.json](data/bundle-scenes.json) | 28 个流式场景包及其内部场景路径 |

引用关系共 1,653 条。其中清单登记 1,102、包依赖 304、序列化引用 123、代理程序集引用 75、日志与元数据匹配 24、场景登记 10、目录登记 9、PE 导入 2、启动配置 2、同路径后缀且同内容 2。只关联本快照中能映射到实际文件的项目。PE 导入只选取相关本地模块，程序集引用从三份代理程序集出发。未列出某条关系不代表运行时不会动态加载。

名称归类和图中模块分组属于导航建议。场景、外部引用、资源表与运行记录各自提供不同层次的证据。只读检查没有启动游戏、运行插件、读取方法体或导出美术资源，无法验证实际调用次序、联网服务现状和某个插件当前是否工作。

## 4. 游戏更新后比较版本

在解压后的架构资料目录运行。比较脚本只需要 Python 3.10 以上。默认使用原始路径，也可传入其他安装根目录。

```powershell
python tools/check_install.py --quick
python tools/check_install.py "E:\ILLGAMES\SamabakeScramble"
```

快速模式只比较路径、文件长度和修改时间。完整模式另比较 SHA-256，需顺序读约 26 GiB。出于隐私和可变性考虑，UserData、DefaultData/url、BepInEx/config 与日志文件共 37 项不计算哈希。其余 2,084 项已计算。比较输出的 changed 表示大小或可比指纹改变，time_only 只说明可比指标中仅时间变化。返回 0 表示未发现差异，1 表示有差异或跳过项，请同时检查运行错误。保留本次基线再比较新版本。

若要重新生成机器可读的索引，在资料的**副本**中依次运行下列命令。需 PowerShell 7、Python 3.10 以上和 uv。首次安装脚本依赖可能联网，已生成的报告和浏览器索引可以完全离线使用。

```powershell
$game = 'E:\ILLGAMES\SamabakeScramble'
uv run --script tools/audit_boot.py $game --out data/boot.json
uv run --script tools/audit_scenes.py $game
uv run --script tools/audit_objects.py $game
pwsh -NoProfile -File tools/Export-Modules.ps1 -Root $game
python tools/build_index.py $game
```

上述命令仅重建 data 下的 JSON。HTML、图表与 Excel 是本次快照，不会自动刷新。游戏版本、互操作缓存或包格式变化时，先检查脚本返回码和未解析项，再解释统计差异。压缩包只收入分析材料和只读脚本，未附带游戏二进制或存档。
