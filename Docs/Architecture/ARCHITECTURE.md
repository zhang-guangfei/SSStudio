# SSS 项目架构

当前以[人物生成引擎与自动化接口](../Engine/ENGINE.md)和[分阶段验收](../Roadmap/PLAN.md)为主。参数求解只读取数值、规则和目标清单。角色编辑器与独立实例使用同一套求解器。

[工作区导航](../../README.md) · [开发与构建](../Development/DEVELOPMENT.md) · [实施计划](../Roadmap/PLAN.md) · [参考方案](../Assets/SSS-资产转换与标准化参考方案.md)

开发预览、静态网站、单文件网页和 Windows 版共用同一套 Three.js 前端。**资产库保存可复用的文件，装配单记录某个角色如何使用它们。** 两个版本可以引用同一份模型，各自保留形态、材质与灯光。目前启用一个角色编号 `0000`，允许保存多个版本。

## 工程边界

| 根目录 | 职责 |
| --- | --- |
| [SSS](../../SSS/) | 正式工程。`Core` 负责编辑器和人物引擎，`Shaders` 负责着色，`abdata` 存放资产，`DefaultData` 选择默认人物，`Tools` 提供转换与登记工具 |
| [Research](../../Research/) | `SVS` 存放历史调查，`StylizedPBR` 存放独立实验室及其参考资料。正常运行和常规构建无需挂载研究库 |
| [Tests](../../Tests/) | [测试入口](../../Tests/run.cjs)、回归基准和本机测试报告。日常回归读取开发源码，`Release` 下的发行验收读取已构建程序 |
| [Packaging](../../Packaging/README.md) | [打包向导](../../Packaging/打包向导.cmd)和构建脚本，产物写入 `Packaging/Releases/v版本号/` |
| [Docs](../) | 核心模块说明、资产规范、历史对比报告与路线图 |

主项目只能从明确登记的来源加载内置资产。转换脚本共用的分析工具和引用表在 [Tools/Calibration](../../SSS/Tools/Calibration/)。只有重新分析原始素材或与原始画面做比对时才需要另行提供相应来源目录。

## 一份模型怎样进入编辑器

```text
Unity 文本源工程（含 .meta）         已有 GLB、glTF、OBJ 或贴图
        ↓                                       │
Tools/AssetPipeline 分析依赖、转换、校验          │
        ↓                                       │
abdata 来源清单 → 标准化资产 → 运行包             │
        ↓                                       ↓
加载本机发布版或导入 .sss.zip                 手动导入
        └─────────────────┬─────────────────────┘
                          ↓
              登记原件与结构，按装配单加载
                          ↓
           组装骨架和部件 → 参数、动作与表情
                          ↓
                 材质合成 → Three.js 视口
                          ↓
             保存角色版本 · 导出模型 · 制作移交包
```

手动导入会直接登记到当前运行环境。离线转换适合需要追溯 Unity 预制体、材质、贴图来源并复用发布版本的项目。两条路径都可以独立运行，启动编辑器无需原游戏。

## 代码分工

| 环节 | 入口与职责 |
| --- | --- |
| 生成引擎 | [character.mjs](../../SSS/Core/Engine/Character/character.mjs) 管理独立实例，[parameters.mjs](../../SSS/Core/Engine/Parameters/parameters.mjs) 生成形变指令，[parts.mjs](../../SSS/Core/Engine/Assembly/parts.mjs) 按库版本与槽位恢复预制体 |
| 几何和自动化 | [browser.mjs](../../SSS/Core/Automation/browser.mjs) 适配内存运行包、浏览器截图与导出，[geometry.mjs](../../SSS/Core/Engine/Measurement/geometry.mjs) 测量已变形的顶点与骨架 |
| 界面与编辑状态 | [main.mjs](../../SSS/Core/App/main.mjs) 接收界面操作，[document.mjs](../../SSS/Core/Shared/document.mjs) 定义装配单、约束、撤销与重做 |
| 离线转换 | [project.mjs](../../SSS/Tools/AssetPipeline/project.mjs) 解析标识和引用，[plan.mjs](../../SSS/Tools/AssetPipeline/plan.mjs) 生成分件计划，[compile.mjs](../../SSS/Tools/AssetPipeline/compile.mjs) 编译配置，[release.mjs](../../SSS/Tools/AssetPipeline/release.mjs) 登记和发布 |
| 装配与调节 | [assembly.mjs](../../SSS/Core/Engine/Assembly/assembly.mjs) 组装部件，[shared-skin.mjs](../../SSS/Core/Engine/Skeleton/shared-skin.mjs) 核对共享骨架，[deform.mjs](../../SSS/Core/Engine/Body/deform.mjs) 与 [pose.mjs](../../SSS/Core/Engine/Expression/pose.mjs) 处理形变、动作和表情 |
| 材质与渲染 | [appearance.mjs](../../SSS/Core/Renderer/Materials/appearance.mjs) 管理贴图与材质，[compositor.mjs](../../SSS/Core/Renderer/Materials/compositor.mjs) 合成遮罩，[SVS](../../SSS/Shaders/SVS/view.mjs) 和 [MToon](../../SSS/Shaders/MToon/mtoon.mjs) 处理角色着色，[stage.mjs](../../SSS/Core/Renderer/Scene/stage.mjs) 管理场景、灯光和相机 |
| 存储 | [library.mjs](../../SSS/Core/Storage/library.mjs) 统一读写接口。Windows 版由 [Launcher.cs](../../SSS/Core/Platform/Windows/Launcher.cs) 和 [Catalog.cs](../../SSS/Core/Platform/Windows/Catalog.cs) 提供本机服务，单文件版使用 IndexedDB |
| 导入和导出 | [runtime-package.mjs](../../SSS/Core/IO/Packages/runtime-package.mjs) 读取资产运行包，[models.mjs](../../SSS/Core/IO/Models/models.mjs) 处理模型，[cards.mjs](../../SSS/Core/IO/Cards/cards.mjs) 读写卡片，[portable.mjs](../../SSS/Core/IO/Packages/portable.mjs) 处理完整移交包 |
| 构建与测试 | [网页编译](../../Packaging/Web/build.cjs)、[Windows 版](../../Packaging/Windows/build.cjs)、[独立转换器](../../Packaging/Offline/package.mjs)分别处理三类输出。[发行验收](../../Tests/Release/)依照[统一路径表](../../Packaging/paths.cjs)定位程序 |

## 渲染与着色器

[着色器登记入口](../../SSS/Shaders/Registry/index.mjs)负责接入当前使用的渲染模式。材质开发从 [SVS](../../SSS/Shaders/SVS/) 或 [MToon](../../SSS/Shaders/MToon/) 进入。SVS 的皮肤、衣物、轮廓和阴影分目录管理，[Vendor](../../SSS/Shaders/SVS/Vendor/) 保留按字节校验的交付模块。程序会比对[材质登记表](../../SSS/abdata/source/manifests/svs-shaders-0000.json)中的摘要和 `abdata/material/shaders/` 下的数据。

[场景](../../SSS/Core/Renderer/Scene/)和[灯光](../../SSS/Core/Renderer/Lighting/)负责机位、环境、视角联动与场景对象。更换着色器时保留人物参数、骨骼和资产引用。材质没有匹配的专用数据时使用基础材质。调试显示和正式渲染模式分开管理。

## 资产、角色和存档

开发时以下路径相对于 [SSS](../../SSS/)。Windows 版使用解压后 `charaAuto.exe` 所在目录作为根目录，只携带必要的程序、说明和初始目录。

| 路径 | 保存的内容 |
| --- | --- |
| [abdata/source/](../../SSS/abdata/source/README.md) | Blender 参考图、工作工程和编辑后导出件。`manifests/` 保存来源、版本和摘要 |
| `abdata/standard/` | 按内容复用的模型、贴图、骨架、材质、表情、灯光和动作配置 |
| [abdata/list/](../../SSS/abdata/list/README.md)、[abdata/chara/](../../SSS/abdata/chara/) | 资产登记和面向部件分类的索引。可通过索引定位实际模型与贴图 |
| `abdata/bundles/` | 可导入的自包含资产运行包 |
| `abdata/registry/`、`abdata/reports/` | 发布版本、分件依赖、转换记录与校验结果 |
| [DefaultData/Character/0000/](../../SSS/DefaultData/Character/0000/runtime.json)、[DefaultData/Coordinate/](../../SSS/DefaultData/Coordinate/outfits.json) | 内置运行包、发型选项与默认穿搭 |
| `UserData/library/sources/`、`UserData/library/records/` | Windows 版用户登记的原件及结构索引 |
| `UserData/library/characters/0000/`、`UserData/library/assemblies/0000/` | Windows 版用户指定的起点、实际编辑版本和当前指针 |
| `UserData/chara/female/` | Windows 版各次保存对应的 PNG 卡片 |

**发布版本**选定可供加载的资产集合，**编辑版本**记录一次人物保存。切换发布版本会保留已有编辑历史。备份 Windows 版时应先退出托盘服务，再一起备份 `abdata/` 和 `UserData/`。开发预览、网页部署和单文件版的 IndexedDB 由当前浏览器管理。改变浏览器、地址或端口时，建议先导出「完整移交包」。

[库布局定义](../../SSS/Tools/Library/layout.json) · [离线操作手册](../../SSS/Tools/AssetPipeline/README.md) · [测试入口](../../Tests/) · [历史发行验收记录](../../Tests/Reports/sss/README.md)

## 制作与高级编辑

[角色制作](http://127.0.0.1:8888/#maker)是空库版和个人版的默认界面。左侧只有面部、身体、发型、服装和饰物五项。新建角色、恢复存档或导入角色卡后会进入制作页。按 Esc 只处理当前弹层或编辑面板。

“设置 → 高级工具”提供[全部资产](http://127.0.0.1:8888/#catalog)、[角色装配](http://127.0.0.1:8888/#advanced)、[验证与导出](http://127.0.0.1:8888/#delivery)。[工作区控制器](../../SSS/Core/App/workspaces.mjs)协调切换。底栏统计由开发者模式单独控制。

| 范围 | 正式入口与数据边界 |
| --- | --- |
| 全部资产 | [构建索引](../../SSS/Tools/Library/asset-index.cjs)解析选定运行包与款式原件。[资产会话](../../SSS/Core/App/asset-session.mjs)合并登记库，[关系索引](../../SSS/Core/Shared/Assets/index-model.mjs)汇总正反向引用。[资产工作区](../../SSS/Core/UI/Assets/workspace.mjs)使用独立草稿与临时装配，在共用渲染器中离屏预览。[应用命令](../../SSS/Core/App/asset-actions.mjs)只在确认后提交所选对象 |
| 角色装配 | [装配清单](../../SSS/Core/UI/Advanced/assembly-checklist.mjs)和[检查图层](../../SSS/Core/UI/Advanced/assembly-view.mjs)读取正在编辑的角色。复用制作页画布、角色历史与物理时钟，图层仅用于视口。两个工作区共用[纹理通道表](../../SSS/Core/UI/Components/texture-channels.mjs) |
| 验证与导出 | [工作区检查](../../SSS/Core/Automation/Validation/workspace-check.mjs)读取目录、草稿和实际装配。[导出面板](../../SSS/Core/UI/Advanced/validation-export.mjs)提供报告与文件入口。[共享模型导出](../../SSS/Core/IO/Models/share.mjs)复制可见装配，[片段生成](../../SSS/Core/IO/Models/share-animation.mjs)用独立实例采样循环动作。两档 GLB 下载前均由项目加载器回读 |

## 默认人物和展示

[开发期打包](../../SSS/Tools/Builtin/README.md)支持双分件和自包含运行包。当前个人版根据 [runtime.json](../../SSS/DefaultData/Character/0000/runtime.json) 选择上传模型的标准化运行包，校验 SHA-256 后供开发预览与个人版构建使用。构建不扫描其他个人文件。[开发服务](../../SSS/dev.cjs)与发布构建共用[资产读取和入口模板](../../SSS/editor-inputs.cjs)。加载时先显示欢迎立绘，空库可直接导入角色卡或模型，网格全部隐藏后可一键恢复。立绘和欢迎语均不进入三维场景、角色卡或导出网格。

在“设置 → 快捷入口 → 场景调试”中可查看以下四层装配状态。

| 层级 | 当前实现 | 如何核对 |
| --- | --- | --- |
| L0 基础模型 | [samples.cjs](../../SSS/Tools/Builtin/samples.cjs) 编译指定的分件包，[embedded.mjs](../../SSS/Core/App/embedded.mjs) 调用运行包导入器 | 基础分件分别绑定到 base 和 head。检查原件摘要、可见网格和共享骨架兼容性 |
| L1 参数化模型 | [assembly.mjs](../../SSS/Core/Engine/Assembly/assembly.mjs) 解析骨骼、分段曲线与形态键 | 制作面板仅激活有效的目标。报告区分已连接的参数和仅供记录的参数 |
| L2 人物预设 | [foundation.mjs](../../SSS/Core/Engine/Assembly/foundation.mjs) 用一套配置覆盖 97 项通用中性值 | 预设值与实际驱动分开计数。重置参数保留额外字段，并可撤销 |
| L3 人物实例 | [maker.mjs](../../SSS/Core/UI/Layout/maker.mjs) 和 [maker-camera.mjs](../../SSS/Core/UI/Preview/maker-camera.mjs) 使用装配后的 Three.js 场景 | 对准独立头部、切换机位、保存角色及导出检查记录。就绪状态仅表示分件可见且参数齐全 |

四层制作视图和下文离线转换的验收级别各有自己的含义。构建期加载的资产可在首次使用时自动登记，用户存档和固定版本优先，内置数据只作起点。

[默认人物研究资料](../UserGuide/default-study/)单独保存两张对照图和测量记录，供离线分析使用。前端构建和人物装配均不依赖这些文件。

启动优先读取最新存档。没有存档且资料库检查正常时才尝试默认人物。用户主动新建时，先读取指定的历史版本，Windows 版没有指定版本时再查找 `UserData/library/characters/0000/default.glb` 或 `default.sss.zip`。两个起始文件同时出现会提示冲突。均未指定时再尝试内置预设。用户始终可在默认人物面板中选“新建空白”。

“导入并设为默认人物”先校验输入并试装，再保存角色版本并固定起点。Windows 版将默认版本号写在 `UserData/library/characters/0000/default.json`，浏览器版在 IndexedDB 的 `state` 中保存 `defaultRevision`。从默认人物新建会重置撤销栈，不自动添加历史。后续保存只更新最新存档。取消指定会保留历史、原件和本机起始文件。

[stage.mjs](../../SSS/Core/Renderer/Scene/stage.mjs) 对当前可见网格的变形后顶点计算包围盒，用同一正交投影比例在一个动画帧内绘制正面、右侧和背面，保存为 3072 × 1664 PNG。正面方向为 +Z，右侧方向为 +X。输出时隐藏网格辅助线并临时关闭线框。测试覆盖展示图像素、取景与恢复，详见[默认人物专项记录](../../Tests/Reports/sss/defaults.json)。

## 资源与格式

| 用途 | 实际支持 | 边界 |
| --- | --- | --- |
| 三维输入 | GLB 2.0、自包含 glTF 2.0、OBJ | GLB / glTF 最大 128 MiB，OBJ 最大 48 MiB。模型外链、外置 MTL、Draco、Meshopt 和 KTX2 暂不支持 |
| 贴图 | PNG、JPEG、WebP | 独立图片最大 32 MiB。包含基础色、法线、粗糙度、金属度、环境遮蔽、自发光和透明度通道 |
| 模型导出 | GLB、OBJ | 完整版 GLB 保留可见多部件、标准材质、蒙皮、形态键、可用表情和动作。当前循环按 30 Hz 采样，衣物动态烘焙进动作，物理配置附在节点 extras。极简版固定当前姿态，保留可见面和最长边 512 像素的基础贴图。原基础 GLB 仅对完整单件保留内嵌动作。OBJ 只写变形和 UV |
| 角色与调节 | SSS 原生 PNG、JSON 装配单、联动配置、兼容 PNG 底卡和早期形状 JSON | 可读取 97 项兼容形状参数。需要对应的形态键、骨骼规则或手动指定的可调网格才会影响画面。兼容卡会以当前画面更新双预览图并写回支持的参数，模型通过款式编号引用 |
| 版本与移交 | 本机历史、浏览器历史、ZIP 移交包 | 支持标准化运行包和完整移交包，上限 256 MiB。一个目标支持多个版本 |
| 显示 | SVS、MToon、内嵌灯光与工作室三点布光。高级工具可临时检查模型自带的物理材质 | 预览着色写入装配配置，通用 GLB 查看器按标准 glTF 材质显示。内嵌相机做登记，视口独立取景 |

## 服装库和角色卡

1. **查款式**　[服装目录](../../SSS/abdata/chara/clothes/README.md) 以槽位和 SVS 编号标识款式。例如 `top/1` 和 `bottom/1` 是不同部件。八类源表里有 245 条非空记录，其中 4 条与后续版本重复，合计 241 款。保留来源名称，中文显示名由[翻译表](../../SSS/DefaultData/Character/0000/wardrobe-zh.json)维护。
2. **查文件**　基础 34 款保留在原运行包对应的登记表中。[扩展清单](../../SSS/abdata/standard/wardrobe/manifest.json) 保存另 207 款的网格、材质、缩略图、来源和骨骼转移记录。模型和贴图以内容摘要命名。共用一个 GLB 的款式可以有不同材质，界面按槽位和编号定位选中项。
3. **登记与装配**　[登记工具](../../SSS/Tools/Builtin/wardrobe-library.cjs) 校验模型、贴图和基础身体的摘要，并生成[遮挡规则及索引](../../SSS/abdata/source/manifests/wardrobe-svs-0000.json)。构建时合并目录，保留旧款式顺序和原角色版本。[换装逻辑](../../SSS/Core/Engine/Clothes/wardrobe.mjs) 由编辑器和自动化接口共用，负责选款、染色、显隐和依赖读取。渲染器按内存预算缓存最近使用的部件。
4. **跨库恢复**　原生 PNG 和 JSON 会按文件摘要补齐卡中引用的内置部件，保留已编辑的材质。SVS PNG 按槽位和编号查找款式。外部模型、自制贴图和额外底卡仍需随完整移交包传递。

目前收录完整穿着状态。新增款式走通用服装材质，原始专用渲染程序覆盖基础 34 款。扩展库里另有 34 款包含额外动态骨骼，这些权重已转入 103 骨共享骨架。独立裙摆与飘带动力学还没有恢复。逐款加载测试覆盖默认人物的正面渲染，未穷举全部搭配、动作和体型的防穿模效果。

## 当前验证范围

[研究目录](../../Research/SVS/README.md)保存历史分析和调查工具。[Unity 引用报告](../../Tests/Reports/sss/unity-references/README.md)描述静态引用关系。通用转换器读取保留 `.meta` 的 Unity 文本源工程。服装扩展使用[专用离线转换器](../../SSS/Tools/Builtin/README.md)，读取已提供的 Unity 源文件，运行时只需要登记后的资产。

[0000 实测](../../Tests/Reports/sss/0000/README.md)记录了默认可见的八个槽位、脸部和身体的位移测量、导出与 Blender 回读。[空装配检查](../../Tests/Reports/sss/0000.audit.json)属于早期空库测试。历史数字仅对应各自的测试输入和版本。要确认当前源码，请运行[日常回归](../Development/DEVELOPMENT.md#日常测试)。
