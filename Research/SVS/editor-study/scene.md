# CustomScene 与角色制作面板

**寻找某个滑杆时，先查分类菜单和参数窗口。** 本机构建的 18 个脸部、身体面板预制件合计没有一个静态的 `UnityEngine.UI.Slider`。面部与身体“各种变形”面板只给出入口和批量操作。另一个预制件 `ParameterWindow` 有可复用的滑杆模板。当前证据支持把参数定义、菜单与控件实例分开建模，尚不能确认运行时如何把某个形状 ID 绑定到某个实例。

[机器可读证据](data/scene.json) · [只读采集脚本](tools/scene.py)

## 1　场景层

在 `SamabakeScramble_Data/level3` 中，通过 Transform、RectTransform 的父级关系重建 364 个 GameObject。根对象是 `CustomScene`（PathID 108）。539 个 MonoBehaviour 的脚本引用均对应 `globalgamemanagers.assets` 中的 MonoScript。核心组件 `CharacterCreation.HumanCustom` 的场景组件 ID 是 1099，脚本 ID 是 4852。两种 ID 属于不同文件。

以下路径省略前缀 `CustomScene/UI/Root/`。

| 所在位置 | 组件或字样 | 可继续追查 |
|---|---|---|
| Cvs_CategoryView | CategoryView | 分类内容显示 |
| Cvs_CategoryEdit | CategoryEdit | 编辑窗承载与切换 |
| Cvs_CategoryEdit/Window/Category/Kind | CategoryKindToggle | 子分类切换 |
| Cvs_Coorde | CoordinateTypeChange | 当前搭配类型 |
| Cvs_StateMiniWindow | StateMiniSelection | 预览状态、光照、表情与姿势 |
| Cvs_ControlPanelHint/ControlPanelHint | UndoBG、RedoBG | 简中分类 0 的文本 28 和 29 是撤销、重做提示，未证实实际撤销粒度 |
| SaveFrame | SaveFrame | 与独立的 CaptureFrame 预制件分开核查 |

场景中 8 个 UIBinder 按 UI 包中同类字段的长度、引用类型和目标进行交叉核验，得到 55 条本地化关联。其中 36 条有非空简中标签。负 ID 和空文本保留原值。上述父子路径可在 `sceneNodes` 和 `sceneLabels` 复核。

## 2　从主控到面板

`abdata/custom/ui.unity3d` 中的 46 个预制件覆盖 4,990 个 GameObject、9,355 个挂载脚本组件。原包另有 3 条无 GameObject 的 MonoBehaviour 记录，未纳入组件数。以下分组能完整解释这 46 个预制件的查找入口。

| 入口证据 | 数量 | 说明 |
|---|---:|---|
| HumanCustom 中成对的字符串 | 10 | 颜色选择、确认、拍摄、角色文件、搭配文件、两类融合、按形象制作、角色图像和分类菜单 |
| CategoryTop 下的绑定组件 | 33 | 62 个绑定组件按 file 字段匹配 33 个根对象名 |
| editwindow 目录 | 3 | ParameterWindow、ThumbnailWindow、MoveCorrectWindow。该归类只按路径 |

主控序列化数据中，从偏移 1332 起有两个相邻的长度前缀字符串 `categorytop.unity3d`、`CategoryTop`。第二项匹配包内 `categorytop.prefab` 的根名称。第一项可能是逻辑键，不能据此拼接磁盘路径。偏移 1384 的 12 字节可解释为指向同场景 CategoryView 组件 1169 的 PPtr。未得到主控完整字段布局，故 `human.candidateRefs` 属于候选匹配。`human.pairs` 的偏移均相对组件原始数据起点，指向第一项的长度字段。

| 菜单 | 绑定组件 | 独立目标 | 关键预制件根名 |
|---|---:|---:|---|
| 面部 | 8 | 8 | 00_FaceAll、02_FaceEyesShape、07_FaceShapeAll |
| 身体 | 10 | 10 | 01_BodySimple、02_BodyUpper、04_BodyLower、09_BodyShapeAll |
| 发型 | 5 | 2 | 4 项共用 00_Hair，另有 01_HairGloss |
| 服装 | 8 | 1 | 00_Clothes |
| 饰物 | 21 | 2 | 20 项共用 00_AcsSlot，另有 01_AcsCopy |
| 复制搭配 | 5 | 5 | 面、身、发、衣、饰物各一个 |
| 角色设定 | 5 | 5 | 角色、职务、特性、附加特性、其他设定 |

30 个普通绑定各指向一个目标，32 个 CategoryViewBinderUnion 复用 3 个目标。20 个饰物入口的标签 ID 都为 −100，不能拿它当槽位编号。移植时应把槽位索引作为独立上下文传给面板，切换搭配时检查当前槽位与编辑对象是否还对应。

## 3　复查两个变形入口

- `CategoryTop/00_Face/Index/Kind_Base(Toggle) (8)` 下的文本 ID 为 8，菜单绑定字段为 `07_FaceShapeAll`，目标根组件为 `CharacterCreation.UI.Face_07`，目标本地化分类为 17。
- `CategoryTop/01_Body/Index/Kind_Base(Toggle) (10)` 下的文本 ID 为 19，菜单绑定字段为 `09_BodyShapeAll`，目标根组件为 `CharacterCreation.UI.Body_09`，目标本地化分类为 29。

两者各有 19 个 GameObject。脚本字段 `_shapeAllEdit` 可解析出 `_kind`、`_contentRoot._root`、`_btnMin`、`_btnDefault`、`_btnMax` 的实际引用。具体对象 ID 与路径见 `shapePanels`。两个面板均未在这些字段中直接指定逐项形状 ID。

参数窗组件的 `_inputSliderButtonPool._original` 指向 `InputSliderButton`，其四个字段分别指向标题、Slider、TMP_InputField、默认按钮。这个 Slider 模板范围为 0 到 1，允许非整数，持久事件数为 0。代码可在运行中重设范围和监听器。整个 UI 包只有 40 个静态 Slider，其中详细融合占 21 个。将静态滑杆总数作为参数数量会误判需求。

简中资源 `abdata/localization/02/ui/5/100_00.unity3d` 中，分类 200 和 201 分别提供 53 个脸部名称与 44 个身体名称，包含 6 个负 ID。`100_01.unity3d` 另有身体 3、26 的异文。见 `shapes` 的 label 和 alternative。两个文件的生效顺序尚未验证。关联时使用区域加 ID，区分菜单文本 ID、面板分类、形状 ID 和卡片数组下标。

**后续验证**可选面部 0 与身体 0 做对照。分别记录打开面板时创建的控件、显示值与卡片原值，单次修改后检查节点变化、撤销、重做、切换搭配及另存回读。再抽查一个负 ID 和一个额外数组元素，确认有无专用字段。插件启用状态必须同时记录。

## 4　复查方法

在本专题目录运行以下命令。脚本只读取安装目录中的 5 个文件。来源指纹见 `files`。使用 Python 3.10 以上与 uv，首次获取 UnityPy 依赖可能需要联网。

```powershell
uv run --script tools/scene.py 'E:\ILLGAMES\SamabakeScramble' --out data/scene-recheck.json
```

`prefabs.file` 相对于包内 `assets/illgames/assetbundle/custom/ui/`，`objects` 为该根及其子级的 GameObject 数，`rootFields` 按根编辑脚本列出字段。`group` 和部分 `title` 是分析用中文归类，原绑定文本见 `binders[].labels`。64 位对象 ID 按字符串保存，避免浏览器整数舍入。所有查找均为只读静态分析，未运行游戏、插件或加载用户存档。
