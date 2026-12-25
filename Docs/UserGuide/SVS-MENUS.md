# SVS 菜单与 charaAuto 对照

这份清单记录一次编辑器源码核对。原作顶层有九个分类。面部八项，身体十项，发型包括四个发件、高光和应用至全部搭配，服装八槽，饰物二十槽外加复制与全部解除。拍摄状态还有独立的七组工具。**97 项形变的覆盖率只回答几何参数是否接入，菜单还包含款式、材质、状态和文件操作。**

左侧分为面部、身体、发型、服装和饰物。在制作视口点「预览设置」可切换表情、动作、服装、打光、音乐与显示。左上角「主题」统一切换背景和界面配色。顶部提供 SVS 和 MToon，均支持四档阴影。新建内置 00 号使用 SVS、常服（0）和校准光。可查阅[当前搭配与原卡对照](../../Tests/Reports/sss/0000/outfits/verification.json)、[角色卡互通记录](../../Tests/Reports/sss/0000/sv-interchange.json)、[历史 P6 面板测试](../../Tests/Reports/sss/0000/editor-p6.json)和[历史动作接触记录](../../Tests/Reports/sss/0000/outfit-motion.json)。

charaAuto 的“高级工具”集中在顶栏“设置”里。选择“模型装配”可手动调整部件，选择“开发调试”可查看装配检查。材质和灯光页的物理光照检查可临时查看外部模型原件。开启“开发者模式”后，底栏显示模型统计。

## 核对依据

- [原始界面结构](<file:///E:/ILLGAMES/svs%20package/sources/08_Structure/abdata/custom/ui.unity3d.jsonl>) 的 SHA-256 为 `1378bf2c821bddb680e5a694908ed336f4d1b409afe13c32e91bad6c7223b835`。共 4,990 个 GameObject、4,988 个 RectTransform、2 个 Transform、46 个根对象。4,944 条非根父子关系均经 m_Father 与 m_Children 反向核对。
- [结构与对照 JSON](../../Tests/Reports/sss/0000/svs-menus.json) 保留每个根的名称、原始标识、标签、命名控件摘录和对应代码摘要。按 GameObject.m_Name 及父链恢复路径，按子对象顺序列出按钮，日文标题取自关联脚本的 m_text 或 m_Text。排除 Title 等占位文本，保留未激活模板。重复路径用 transformId 区分。
- 此处的“已接入”表示可定位到对应操作。“部分”表示存在操作但未覆盖所有子项。“仅数据”指可读写或复制字段。“待复核”表示新功能须在成品中复查。“未覆盖”表示本次未找到相应操作。“范围外”单列。静态节点数不能用于推算运行时按钮总数，画面一致性和穿插也需另验。

## 原作分类

| CategoryTop 下的路径 | 原文标题 | 有效子项 | 标签摘录 |
|---|---|---:|---|
| `00_Face` | 顔 | 8 | 輪郭、眉、目の変形、目元、瞳、鼻/口、化粧、変形まとめ（顔） |
| `01_Body` | 身体 | 10 | 身体全般、簡易操作、上半身の変形、乳首、下半身の変形、陰毛、肉感、日焼け跡、化粧、変形まとめ（身体） |
| `02_Hair` | 髪型 | 6 | 後ろ髪、前髪、横髪、エクステ、ハイライト、全コーデに反映 |
| `03_Clothes` | 衣装 | 8 | トップス、ボトムス、インナー上、インナー下、手袋、パンスト、靴下、靴 |
| `04_Accessories` | アクセサリー | 22 | スロット01 至 スロット20、コピーする、全解除 |
| `05_EasyCustom` | 簡易作成 | 3 | 簡易融合、詳細融合、イメージで作成 |
| `06_CoordeCopy` | コーデコピー | 5 | 顔化粧、身体化粧、髪型、衣装、アクセサリー |
| `07_Profile` | キャラ設定 | 5 | キャラ、役職、特性、エッチ特性、その他設定 |
| `08_System` | システム | 10 | 変更内容の保存、キャラのカード化、キャラ読込み、キャラ保存と削除、衣装読込み、衣装の保存と削除、撮影し直す、ウィンドウ配置の初期化、編集前に戻す、デフォルトに戻す |

原作服装的八个槽共用 `00_Clothes`，饰物的二十个槽共用 `00_AcsSlot`。发型的四个槽共用 `00_Hair`，高光另用 `01_HairGloss`。搭配顺序按游戏枚举为 0 常服、1 职业装、2 泳装。三套数据分开保存，八个衣物和二十个饰物的显示状态由 Status 共享。

原卡和原始运行包选中职业装（1）。新建内置 00 号时编辑器在副本上选中常服（0）。导入外部角色卡时沿用卡内选择。

## 面部

在「面部 → 轮廓 → 基础头型」点选种类01或种类02。两张卡分别切换到不同的头部网格，沿用形态参数和表情。种类02 在 SVS 下使用独立细节贴图。参考图拟合目前只支持种类01。见[头型切换实现](../../SSS/Core/Engine/Face/heads.mjs)和[自动化接口](../Engine/ENGINE.md#接口约定)。

可查阅 [maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs)、[maker-actions.mjs](../../SSS/Core/UI/Controls/maker-actions.mjs)、[face-layers.mjs](../../SSS/Core/Engine/Face/face-layers.mjs)、[eye-layers.mjs](../../SSS/Core/Engine/Face/eye-layers.mjs)、[styles.mjs](../../SSS/Core/Engine/Character/styles.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `00_FaceAll` | 轮廓 | 部分 | 两种基础头型，脸部、下巴、脸颊、耳朵的形变滑块 | 特殊表现、痣和痣布局的选择与预览 |
| `01_FaceEyebrow` | 眉 | 部分 | 形状、宽高、种类、主色和辅色 | 眉毛显示在头发前方的开关，向发色及体毛色同步 |
| `02_FaceEyesShape` | 眼部变形 | 已接入 | 六个眼睑局部变形滑块 | 实际插值效果仍需与原作校准 |
| `03_FaceEyes` | 眼周围 | 部分 | 上下睫毛、双眼皮与眼白种类，颜色、浓度和位置 | 眼部显示在头发前方的开关 |
| `04_FacePupil` | 眼睛 | 部分 | 双眼与左右单独编辑、复制、眼睛预设、颜色自动匹配、虹膜、瞳孔、渐变及三层高光 | 自动配色是前端估算，预设库和着色尚未逐项核对 |
| `05_FaceNoseAndLip` | 鼻子与嘴 | 部分 | 鼻口形状滑块、鼻影和唇线种类 | 鼻口种类的逐款材质效果 |
| `06_FaceMakeup` | 面部化妆 | 部分 | 眼影、腮红和唇彩的种类与颜色，部分浓度、位置及高光 | 三组面部彩绘图案和布局，眼部图案限制提示 |
| `07_FaceShapeAll` | 各种变形（面部） | 已接入 | 53 项集中调节、逐项复位和整组最小、最大、复位 | 组合极值仍需外观核对 |

## 身体

「隐藏服装 · 完整皮肤」会临时显示完整身体和当前皮肤。点击「恢复穿搭」或切走身体页即可还原。该开关不改变卡片或模型导出时的穿搭。「预览设置 → 服装」中的逐件显隐会改变实际装配。下表两种局部材质仅在 SVS 中显示，MToon 和 GLB 不包含这两层。

可查阅 [maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs)、[maker-actions.mjs](../../SSS/Core/UI/Controls/maker-actions.mjs)、[sv.mjs](../../SSS/Core/IO/Cards/Codec/sv.mjs)、[parameters.mjs](../../SSS/Core/Engine/Parameters/parameters.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `00_BodyAll` | 全身 | 部分 | 整体比例、肤色、手臂下垂、临时隐藏服装检查完整皮肤 | 原版全身种类入口 |
| `01_BodySimple` | 快速操作 | 部分 | 八项比例快捷调节和身体复位 | 原版简易调整预设与算法 |
| `02_BodyUpper` | 上半身 | 部分 | 上身、手臂等形变和上身阴影开关 | 柔软与重量采用静姿近似，阴影混色待校准 |
| `03_BodyNip` | 乳头 | 部分 | 局部形变，7 种款式和底色预览 | 辅色、光泽只随卡片保存 |
| `04_BodyLower` | 下半身 | 已接入 | 腰腹、臀部和腿部形变滑块 | 极限形变的衣物适配应另做几何验收 |
| `05_BodyUnderhair` | 阴毛 | 部分 | 13 种款式及「无」，支持毛发颜色预览和卡片读写 | 尚未提供跨区域颜色同步 |
| `06_BodyDetail` | 肉感 | 已接入 | 无、普通、丰满、纤细、肌肉，强度和身体线条。读取原法线与细节遮罩 | 通过材质表现，混色与原着色器的数值一致性未校准 |
| `07_BodySunburn` | 晒痕 | 范围外 | 原卡未编辑字段保留 | 不列入当前范围 |
| `08_BodyMakeup` | 身体化妆 | 范围外 | 原卡未编辑字段保留 | 手脚指甲、彩绘和布局不列入当前范围 |
| `09_BodyShapeAll` | 各种变形（身体） | 已接入 | 44 项集中调节、逐项复位和整组最小、最大、复位 | 不含编辑器附加手臂姿势 |

## 发型

可查阅 [maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs)、[wardrobe.mjs](../../SSS/Core/Engine/Clothes/wardrobe.mjs)、[hair-tint.mjs](../../SSS/Core/Engine/Hair/hair-tint.mjs)、[cards.mjs](../../SSS/Core/IO/Cards/cards.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `00_Hair` | 后发、前发、侧发、扩展发件 | 部分 | 四个独立槽、款式、发色、发根、发梢、高光色和统一发色 | 独立描边、挑染、内层、阴影、选项、发饰颜色复位及跨区域发色同步 |
| `01_HairGloss` | 高光 | 已接入 | 无及 27 张原高光遮罩，MToon 大小可调，写入原卡 | 动态高光位置和宽度采用前端近似 |
| `CategoryTop/02_Hair` | 应用至全部搭配 | 已接入 | 当前发型可复制到其他两套并导出 | 发型附加字段在原卡内整组复制 |

## 服装

可查阅 [maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs)、[maker-actions.mjs](../../SSS/Core/UI/Controls/maker-actions.mjs)、[wardrobe.mjs](../../SSS/Core/Engine/Clothes/wardrobe.mjs)、[coverage.mjs](../../SSS/Core/Engine/Parameters/coverage.mjs)、[cards.mjs](../../SSS/Core/IO/Cards/cards.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `00_Clothes` | 上装、下装、内搭上下、手套、裤袜、袜子、鞋 | 部分 | 8 槽、34 件、3 套，逐件显隐、替换、卸下、分区颜色、恢复配色和整组复制。34 件登记源材质，33 件有原法线贴图 | 上衣内扎外放、着衣修正表编辑、花纹与彩绘。部分原动作仍有穿插 |

## 饰物

可查阅 [maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs)、[wardrobe.mjs](../../SSS/Core/Engine/Clothes/wardrobe.mjs)、[accessory-transform.mjs](../../SSS/Core/Engine/Accessories/accessory-transform.mjs)、[sv.mjs](../../SSS/Core/IO/Cards/Codec/sv.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `00_AcsSlot` | 20 个饰物槽 | 部分 | 20 槽、21 件，显隐与颜色、挂点选择、位移、旋转和各轴缩放。保留原卡两组变换 | 预览采用第一组，位移按厘米推定。分组、花纹、FK 和继承选项未齐 |
| `01_AcsCopy` | 复制饰物 | 部分 | 复制当前饰物至指定槽位，支持撤销 | 未做挂点左右镜像和独立变换组选择 |
| `CategoryTop/04_Accessories` | 全部解除 | 已接入 | 一键全部解除和撤销 | 仅对当前装配生效 |

## 拍摄与状态

可查阅 [maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs)、[panels.mjs](../../SSS/Core/UI/Advanced/panels.mjs)、[stage.mjs](../../SSS/Core/Renderer/Scene/stage.mjs)、[cards.mjs](../../SSS/Core/IO/Cards/cards.mjs)、[pose.mjs](../../SSS/Core/Engine/Expression/pose.mjs)。

下表前七项都位于 `CaptureFrame/State/Top`。服装状态的四个预览选项与卡片中每个槽的状态字节分开核对。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `Clothes` | 衣物状态 | 部分 | 逐槽可见、全部显示、隐藏外衣、仅编辑临时隐藏，保存原卡 Status | 原版半穿保留原值，尚无半穿网格 |
| `Visible` | 显示切换 | 部分 | 逐件显隐、饰品成组切换，身体页可临时查看完整皮肤 | 部分状态共享，尚未同步原版全部互斥规则 |
| `Accessory` | 饰物显示 | 部分 | 20 槽独立显隐和整体切换 | 主副分组未接入 |
| `Exp` | 表情 | 已接入 | 眉、眼、口分别选形态，眼口开度、不眨眼和预设混合 | 使用已提供头部的形态键，序号与源表情表未完全校准 |
| `Pose` | 姿势 | 部分 | 9 段原片段、5 个姿势、5 个程序动作和 14 项姿势控制，手指弯曲、播放暂停、时间定位、发束约束和服装避让 | 完整 18 项、视线目标、手指预设、逆向运动学和动力学待补 |
| `Light` | 灯光 | 已接入 | 水平、垂直、强度、颜色、曝光及补光。「恢复预设打光」回到新建 00 号的校准光 | [正脸比较](../Shaders/SVS-RENDER.md#本机正脸比较)仅覆盖局部，其他机位待核对 |
| `Frame` | 背景与相框 | 部分 | 15 套摄影棚、6 张原版场景图及自选色，截图与卡面带背景 | 尚未接入前后相框和自定义图片导入 |
| `CaptureFrame` | 人物卡和游戏内预览图 | 部分 | 导出游戏卡时按原图尺寸写入内外两张 PNG | 两张图取自同一截图，独立面部机位、拍摄与重拍流程未核实 |

## 通用工具

可查阅 [maker-controls.mjs](../../SSS/Core/UI/Controls/maker-controls.mjs)、[dialogs.mjs](../../SSS/Core/UI/Components/dialogs.mjs)、[panels.mjs](../../SSS/Core/UI/Advanced/panels.mjs)、[cards.mjs](../../SSS/Core/IO/Cards/cards.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `CharaGraphic` | 画面表现 | 部分 | 清晰、模糊、柔和、无阴影，阴影浓度、颜色及轮廓线宽度 | SVS 专用着色与 MToon，尚未验证所有部件与原作逐像素一致 |
| `MoveCorrectWindow` | 移动修正 | 部分 | 装配变换及饰物变换数据 | 操作轴、灵敏度、步长、复制粘贴和重置 |
| `ColorPicker` | 颜色窗口 | 部分 | 颜色输入及部分透明度滑块 | 独立 HSV、RGB、透明度、四组色样和预设管理 |
| `ParameterWindow` | 参数窗口 | 已接入 | 数值输入、滑块和复位 | 未逐像素比对布局 |
| `ThumbnailWindow` | 缩略图窗口 | 部分 | 部分种类的缩略图、上一个及下一个 | 完整分类与各资源缩略图 |
| `charaFileControl` | 人物卡管理 | 部分 | SVS 女性人物卡导入、兼容导出，本地版本保存 | 分组选择导入、原版列表、覆盖及删除流程 |
| `cosFileControl` | 服装卡管理 | 未覆盖 | 可在人物卡内切换三套搭配 | 独立 SVClothes 卡的编辑与输出 |

## 搭配复制

可查阅 [cards.mjs](../../SSS/Core/IO/Cards/cards.mjs)、[sv.mjs](../../SSS/Core/IO/Cards/Codec/sv.mjs)、[maker-actions.mjs](../../SSS/Core/UI/Controls/maker-actions.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `00_CopyFace` | 面部化妆 | 仅数据 | makeup 整组复制 | 腮红、眼影、唇彩、三项彩绘的逐项选择 |
| `01_CopyBody` | 身体化妆 | 范围外 | bodyMakeup 整组复制 | 指甲与彩绘的逐项复制不列入当前范围 |
| `02_CopyHair` | 发型 | 部分 | 当前发型复制至其余两套 | 逐项选择 |
| `03_CopyClothes` | 衣物 | 部分 | 衣物整组复制，保留修正数据 | 逐件选择 |
| `04_CopyAccessory` | 饰物 | 部分 | 饰物整组复制，保留挂点与 FK | 跨搭配的逐槽选择 |

## 其他入口

可查阅 [maker.mjs](../../SSS/Core/UI/Layout/maker.mjs)、[dialogs.mjs](../../SSS/Core/UI/Components/dialogs.mjs)、[main.mjs](../../SSS/Core/App/main.mjs)。

| 来源节点 | 项目 | 状态 | 已有能力 | 待补或需核对 |
|---|---|---|---|---|
| `CategoryTop/05_EasyCustom` | 简易制作 | 未覆盖 | 无 | 简单融合、详细融合、按印象生成 |
| `CategoryTop/07_Profile` | 个人资料 | 仅数据 | 姓名可改。新卡使用原默认块，导入卡保留个人资料、职务、特性与 H 特性 | 其他资料尚无单独编辑页 |
| `CategoryTop/08_System` | 系统 | 部分 | 导入导出、本地保存与历史、恢复起点 | 原版文件管理、重拍和布局初始化 |
| `ConfirmDialog` | 确认对话框 | 部分 | 本地操作确认与校验 | 原版覆盖与命名流程 |

## 后续核对方法

1. 逐项比对缩略图、调节、复位与撤销。确认角色视图、参数数据、导出的 PNG 都能反映同一项编辑。
2. 三套搭配分别改一件服装、一个发件和一件饰物，切换回原套并重新导入。独立验证“复制至全部搭配”和“只复制所选组”对未选字段的影响。
3. 在拍摄界面分别检查眉、眼、口、姿势与双手，确认状态切换不会覆盖形变参数。灯光、背景、四种阴影和卡面构图需要分开截图验收。
4. 对照 [卡片回归](../../Tests/Cards/sv-cards.mjs) 与 [浏览器双图及独立解码](../../Tests/Cards/sv-card-preview.mjs)。二进制字段回读能验证写入位置和精度，实际游戏是否加载仍需在相应版本另验。
