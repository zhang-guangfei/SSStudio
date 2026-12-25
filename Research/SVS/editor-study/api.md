# 人物制作器的接口与数据流

这份索引解决三个实现问题。哪一个面板持有数据和运行对象，哪个操作可能影响预览，以及存回卡片时哪些值最容易丢失。最值得先验证的是 **同一个数值在原始卡、当前编辑数据、穿衣后显示结果中的差异**。三者应独立记录，直到实测能说明它们何时相同。

[查询数据](data/api.json) · [生成脚本](tools/Api.ps1)

## 1. 从入口找到数据

以下实线表示属性声明或继承，虚线表示名称和类型支持的待测关联。不是方法调用顺序。省略了命名空间前缀，UI 类型以 `CharacterCreation` 为根，执行与卡片类型以 `Character` 为根，变形基类在 `ILLGames.Unity` 中。

```mermaid
flowchart LR
    H[HumanCustom] -->|Human| U[Human]
    H -->|HumanData / EditHumanData / DefaultData| D[HumanData]
    U -->|data| D
    D -->|Custom| C[HumanDataCustom]
    C -->|Face| F[HumanDataFace]
    C -->|Body| B[HumanDataBody]
    D -->|Coordinates| O[HumanDataCoordinate 数组]
    U -->|face| R[HumanFace]
    U -->|body| S[HumanBody]
    P[UI.Face_07] -->|_shapeAllEdit| PF[View.Face.ShapeAllEdit]
    PF -->|_humanFace| R
    PF -->|_faceData| F
    T[UI.Body_09] -->|_shapeAllEdit| PB[View.Body.ShapeAllEdit]
    PB -->|_humanBody| S
    PB -->|_bodyData| B
    R -->|sibFace| K[ShapeInfoBase]
    S -->|sibBody| K
    K -->|anmKeyInfo| A[AnimationKeyInfo.Controller]
    K -->|dictDst| W[UnityEngine.Transform 字典]
    K -->|dictSrc| Z[BoneInfo 字典]
    U -->|cloth| CL[HumanCloth]
    CL -->|_coverState| CS[CoverState]
    CS -. GetShape 与 useCover .-> S
    H -->|_commandController| Q[CommandController]
    CE[CategoryEdit] -->|_parameterWindow| PW[UI.ParameterWindow]
    PW -->|_inputSliderButtonPool| PL[InputSliderButtonPool]
    PL -->|original| SL[InputSliderButton]
    SL -. 委托签名相符 .-> H
```

- `HumanCustom.SetReceiver` 有三组入口。首参分别是 `Boolean isMan`、`Byte sex`、`HumanData data`，第二个参数都是 `Boolean deleteAll`。`Received` 对应的 `Receiver` 有 `ModeNew`、`ModeSex`、`HumanData` 和 `DeleteAll`。`LoadChara(token)` 返回 `UniTask<Human>`。前端需要显式表示加载状态，等待角色就绪再接收编辑。
- `HumanCustom.HumanData`、`EditHumanData`、`DefaultData` 的声明类型相同，另有 `RestoreHumanData(isNew)` 与 `RestoreHumanDataOrigin()`。这些名称不足以证明对象独立、深拷贝或哪个对象最终写卡。`SaveData` 的类型为 `CharacterCreation.CustomSaveData`，不能用它代替 `HumanData`。
- `Human` 同时提供 `data`、`fileCustom`、`fileFace`、`fileBody` 与 `face`、`body`、`cloth`、`hair`、`acs`、`coorde`、`graphic`。例如 `fileFace` 的类型是 `HumanDataFace`，`face` 是 `HumanFace`。浏览器中应把可保存字段、运行对象及其短期预览值分开建模。

## 2. 面板、分组与输入

`HumanCustom.SelectionTop` 为 `CategorySelectionTop`。其 `CategoryNo` 枚举从 0 到 8，依次为 Face、Body、Hair、Clothes、Accessory、EasySetting、CoordeCopy、Parameter、System。`SetCategoryIndex(category,index)` 返回布尔值。`CategoryViewBinderBase` 声明 `file` 和 `_result`，`HumanCustom` 有 `LoadUIBinder(Component)` 与 `LoadUIBinder(GameObject)`。预制体的具体装载顺序需另测。

下表从 `CharacterCreation.UI` 面板的属性类型查到 `CharacterCreation.UI.View` 下的编辑器。第三列为缓存或列表的成员名，保留程序集拼写。可以据此组织调查，无法单凭名称确定数组索引、顺序、可见性或显示文字。

| 面板 | 主要编辑器 | 索引证据或额外职责 |
|---|---|---|
| Face_00 | Face.FaceEdit | FaceIndexs、EarIndexs、CheekIndexs、ChinIndexs，另有 DetailEdit、MoleEdit、MoleLayoutEdit |
| Face_01 / 02 | Face.EyebrowEdit / EyesEdit | EyebrowIndexs、EyesIndexs |
| Face_03 / 04 | Face.EyelidEdit / PupilTypeEdit 等 | EyelidIndexs，04 另有瞳孔预设、左右标签 |
| Face_05 / 06 | Face.NoseEdit、MouthEdit / MakeupEdit 等 | NoseIndexs、MouthIndexs，06 另有眼影、唇色和贴花 |
| Face_07 | Face.ShapeAllEdit | _titleIndexs、_btnMin、_btnDefault、_btnMax |
| Body_00 / 01 | Body.BodyEdit / SimpleEdit | BodyIndexs 属于 BodyEdit |
| Body_02 / 03 | Body.UpperEdit / NipEdit | UpperIndexs、ArmIndexs、BreastIndexs、NipIndexs |
| Body_04 / 05 | Body.LowerEdit / UnderhairEdit | LowerIndexs、LegIndexs 属于 LowerEdit |
| Body_06 / 07 / 08 | Body.DetailEdit、SunburnEdit、PaintEdit 等 | 皮肤细节、日晒、手脚甲、贴花 |
| Body_09 | Body.ShapeAllEdit | _titleIndexs、_btnMin、_btnDefault、_btnMax |
| Hair_00 / 01 | Hair.HairEdit 等 / GlossEdit | 共同参数、分部件、选项、位置、光泽 |
| Clothes_00 | Clothes.ClothesEdit 等 | 选项、初始色、图案、贴花、体形覆盖 |
| Accessory_00 / 01 | Accessory.AcsEdit 等 / 复制控件 | 槽、父节点、移动、FK、分组、图案，01 有源、目标与反转选项 |

`HumanCustom.TitleIndex` 有 `String Title` 和 `Int32 Index`。两个 `ShapeAllEdit` 都有 `Initialize(Human,BaseUI)`、`Refresh`、`Setting` 和 `Define.Add(List<TitleIndex>)`。`TLFaceShape` 与 `TLBodyShape` 是整数到翻译记录的字典。以上证据适合做动态生成控件的测试，不能从场景里静态滑杆个数推导总参数数。

**滑杆模板有可查的对象池。** `CategoryEdit._parameterWindow` 的类型为 `UI.ParameterWindow`。两者均有 `CreateSlider() → InputSliderButton`、`GetSliders()` 与 `ClearPool()`。后者的 `_inputSliderButtonPool` 声明为 `InputSliderButtonPool`，其基类是 `HumanCustom.Pool<InputSliderButton>`，有 `original` 属性和 `OnBeforeRent(instance)` 方法。这和[场景与预制件检查](scene.md)发现的共享模板吻合。下一步在切换面板前后记录控件实例及其绑定的数据键。

`InputSliderButton.Initialize` 接受读取数值、设置并返回布尔值、从 `HumanData` 取复位值三个委托，以及 `isAutoSet=true`。`HumanCustom.EntryUndo` 有四个重载，其中一个接受 `Do/Undo/Redo`，另外三个面向 `IInputSliderButton`、`IInputSlider` 和 `ISlider`。`CommandController` 声明了 `_undoList`、`_redoList`、`_size`、`CanUndo`、`CanRedo`、`Undo`、`Redo` 和按钮绑定方法。历史深度、一次拖动会生成几条命令、失败的布尔返回如何处理仍未知。

建议 HTML 初版把一次拖动合并为一条命令，预览过程中保留起始值。提交前回读数据，失败则恢复并显示原因。另测 `ConvertTextFromRate`、`ConvertRateFromText` 和 `GetScrollValue`，避免把输入框文字直接当作卡片浮点值。

## 3. 形状参数怎样到达骨骼

| 环节 | 已核实的接口 | 实验要点 |
|---|---|---|
| 卡片字段 | `HumanData.Custom.Face.shapeValueFace`、`Custom.Body.shapeValueBody` 的末端类型都是 `Il2CppStructArray<Single>` | 保留原始长度、未知尾值及单精度。类型本身不限定数组长度 |
| 面部 | `SetShapeFaceValue(Int32 index, Single value) → Boolean`，`GetShapeFaceValue(index, original=true) → Single` | 同时记录返回值、原值、当前值与下一帧结果 |
| 身体 | `SetShapeBodyValue(index, value, saveShape=true) → Boolean`，`GetShapeBodyValue(index, original=true, useCover=true) → Single` | 比较四种读取参数，分别测试保存开关。`HumanDataBody.GetOriginalShapeValue` 另有整数与枚举两个重载 |
| 刷新 | Face 和 Body 均有 `SetUpdateShape…Value`、`UpdateShape…Value`、`UpdateShape…`，Body 另有 `OnShapeChangedObservable` | 观察刷新时机，避免假定设置方法同步完成重算 |
| 资源映射 | `ShapeInfoBase.dictCategory` 值为 `List<CategoryInfo>`。`CategoryInfo.param` 是 `ShapeInfoData`，有 `No / Name / Pos / Rot / Scl / Item` | Pos、Rot、Scl、Item 是布尔数组。各轴和通道处理需与资源表对照 |
| 采样 | `ChangeValue(category,value)` 与 `ChangeValue(category,key01,key02,blend)` 均返回布尔值。`AnimationKeyInfo.Controller.GetInfo` 第二参可为 `Single rate` 或 `Int32 key` | 余下参数含按引用传递的 pos、rot、scale 和布尔数组 flags。静态签名不确定插值、外推和旋转顺序 |
| 骨骼 | `dictSrc` 存 `BoneInfo`，含 `vctPos / vctRot / vctScl`，`dictDst` 存 `UnityEngine.Transform`。`ShapeHeadInfoFemale` 和 `ShapeBodyInfoFemale` 均继承 `ShapeInfoBase` | 头部 BoneName 55 项。身体 SrcName 152 项、DstName 141 项、CorrectKeyName 37 项，`UpdateCorrect` 单列。枚举项数不等于有效节点数 |

### 负编号有独立语义

负值必须与区域组成复合键。下表前两列为元数据，后两列按名称与职责配对，实际绑定有待一次只改动一个参数的实验。不能把 `-1` 当作数组末项。

| 区域及编号 | DummyDefine.ID 成员 | 同区域数据属性 | 候选方法 |
|---|---|---|---|
| Face −1 | EyebrowWidth | eyebrowWidth | HumanFace.ChangeSettingEyebrowWidth |
| Face −2 | EyebrowHeight | eyebrowHeight | HumanFace.ChangeSettingEyebrowHeight |
| Body −1 | BustSoftness1 | bustSoftness | HumanBody.ChangeBustSpring |
| Body −2 | BustSoftness2 | bustSoftness2 | HumanBody.ChangeBustSpring2 |
| Body −3 | BustWeight | bustWeight | HumanBody.ChangeBustGravity |
| Body −4 | AreolaSize | areolaSize | HumanBody.ChangeSettingAreolaSize |

六个候选方法均接受可空的 `value` 与 `absValue`。二者的相对或绝对语义、同时传入时的优先级、负编号能否传入通用 setter 都没有运行证据。尤其要单独验证弹簧和重力三项。

## 4. 换装与材质的交叉影响

**服装覆盖是显示体形的候选影响因素。** `UI.View.Clothes.CoverEdit` 同时声明 `_humanCloth`、`_coverState`、`_clothesData`、`_clothesDataSet`，`HumanCloth._coverState` 也是 `HumanCloth.CoverState`。数据侧可沿 `HumanDataClothes.coverInfos[] → CoverInfo.use / infoTable` 查到整数到单精度浮点的字典。运行侧有 `CoverState.GetShape(index,ref value)` 和接收整张表的重载。将这些接口与 `GetShapeBodyValue(...,useCover)` 做成成对测试。显示变化不宜自动写回 `shapeValueBody`。

[原厂样本](cards.md)中有 4 处人物卡第三套搭配的覆盖表与基础形状在索引 5、7、8、9 存在差异。优先用其中一处测试 `useCover`，然后切到第一套并切回。对照面板读数、原始数组、覆盖表和预览结果，避免选用基础值与覆盖值恰好相同的索引。

**搭配拥有独立的发型、衣物、饰品、面妆和身体妆数据。** `HumanCoordinate.nowCoordinate` 是 `HumanDataCoordinate`。`ChangeCoordinateTypeAndReload(CoordinateType type, changeBackCoordinateType=true)` 返回布尔值。`Human.ReloadFlags.Coorde=12` 仅合并 `Clothes=4` 和 `Accessory=8`，`Hair=16` 独立，`Makeup=3` 等于 Face 与 Body 的位或。不能用单一的 Coorde 掩码代表所有搭配字段。这个位关系也不能证明切换方法实际漏刷发型。

- `HumanHair.ChangeHair(kind,id,forceChange=false)` 与 `HairEdit` 的多个引用提示要测跨部件联动。`HairEdit` 还持有 `_humanFace`、`_humanBody`、`_humanAcs`，有 `ChangeAccessoryColor()`。
- `HumanCloth.ChangeClothesTop` 同时接受主 ID 和三个子 ID。`UpdateAlphaMask`、`UpdateDentTexture` 与 `Clothes.CreateCustomTextures()` 分开声明。`Clothes` 同时有 MagicaBoneCloth 和 DynamicBone 数组，是否启用及两者选择逻辑待测。
- `HumanAccessory.ChangeAccessory(slotNo,type,id,parentKey,forceChange=false)` 的 `parentKey` 是 `ChaAccessoryDefine.AccessoryParentKey`，共 56 项，含 none 和 RootBone。卡侧 `PartsInfo.parentKeyType` 是整数，`fkInfo` 有 `use` 和向量数组 `bones`。`SetAccessoryFK(slotNo,correctNo,value,add,flag=7)` 返回布尔值。切换槽、父节点或搭配后需检查局部坐标与 FK 能否保留。
- `ChaListControl.GetListInfo(CategoryNo,id)` 返回 `ListInfoBase`，`GetFilePath` 有六个重载，可返回或输出 bundle、asset 和可选 manifest。`ChaListDefine.CategoryNo` 的 78 项是资源类别，和界面的 9 项菜单编号分属不同枚举。仅凭方法签名无法判定重复资源的优先级。
- `HumanFace.customTexCtrlFace`、`HumanBody.customTexCtrlBody` 都是 `CustomTextureControl`，继承 `CustomTextureCreate`。衣物侧 `Clothes.ctCreateClothes` 是 `CustomTextureCreate` 数组。基类有 `SetTexture`、`RebuildTextureAndSetMaterial() → Texture` 及 `_createTex: RenderTexture`。面部和身体分别有 Tex、Color、Parameter、Layout 四类更新标记，FaceTexKind 有 8 项，BodyTexKind 有 10 项。Web 端应先记录哪种改动使哪层失效，再定合成顺序与缓存策略。枚举顺序不能充当混合顺序。

## 5. 默认读写的差异

**先做无改动往返，再测单项写入。** `HumanData.LoadFromBytes(bytes, flags=495)` 的默认值来自参数元数据。读取枚举 `Default=495` 比 `Edit=511` 少 `Status=16`。保存枚举也有 `Default=511`，但 `ToBytes(flags)` 要求显式参数，`SaveCharaFile(path)` 内部采用什么掩码未知。该差异构成状态丢失风险，尚未证明发生了丢失。

| 枚举 | 关键值 | 核验方式 |
|---|---|---|
| HumanData.LoadFileInfo.Flags | Default 495、Edit 511、Fusion 6、FileView 72、ALL −1 | 比较 Default 与 Edit 的 Status、预览图和各块字节，避免直接以 ALL 替代 Edit |
| HumanData.SaveFileInfo.Flags | Default 与 All 均为 511，EditCheck 为 38 | 保留来源卡副本，单独比较 PNG 区域与二进制区块 |
| HumanData.LoadLimited.Flags | Face 1、Body 2、Hair 4、Parameter 8、Coorde 16、Graphic 32 | All 为 63，适用于人物局部加载 |
| HumanDataCoordinate.LoadLimited.Flags | Clothes 1、Accessory 2、Hair 4、FaceMakeup 8、BodyMakeup 16、About 32 | All 也为 63，含义与上一行不同 |
| HumanDataCheck.Flags | Full 255 | `IsRange(data, checkFlags=255, checkInfo=null)` 是独立的范围检查入口，不能证明保存时必然执行 |

`GetCustomBytes`、`GetCoordinateBytes` 有实例与带数据参数的重载。`SetCustomBytes` 和 `SetCoordinateBytes` 都接收字节数组与版本。`UI.CustomCharaFile` 和 `UI.CustomCoordinateFile` 均持有 `_customScene` 和 `_human`。前者有 `OverwriteCharaFileWithCapture`，`HumanCustom.CaptureAsync` 接收姿势、回调和取消令牌。后续验证应把卡片数据一致性和预览图一致性分成两项。

## 6. 复核与范围

在本目录运行以下命令。第二条命令以写入临时目录的方式复查，避免覆盖快照。脚本使用 PowerShell 7 和 .NET 内置的 PEReader，只编译自身的签名解码器，不加载游戏程序集、不读取方法体、不启动游戏或插件。

```powershell
$game = 'E:\ILLGAMES\SamabakeScramble'
pwsh -NoProfile -File ./tools/Api.ps1 -Root $game -OutFile "$env:TEMP\SSStudio-api-check.json"
$api = Get-Content ./data/api.json -Raw -Encoding utf8 | ConvertFrom-Json
($api.types | Where-Object name -EQ 'Character.HumanBody').methods |
    Where-Object name -Match '^(Get|Set)ShapeBodyValue$' | ConvertTo-Json -Depth 6
($api.types | Where-Object name -EQ 'Character.HumanData.LoadFileInfo.Flags').fields |
    Select-Object name,value
```

- `sources` 含两份互操作程序集的文件名和 SHA-256。`types` 含 752 个选定类型，来自 Assembly-CSharp.dll 的 744 个和 IL.dll 的 8 个。共 4,230 个属性、3,383 个方法签名、1,771 个字段。覆盖角色制作、角色数据、部件定义与形变相关命名空间及嵌套类型，筛掉构造器、部分自动生成包装和访问器。数字仅代表本索引的筛选范围。
- 每个类型含 `name / file / base / properties / methods / fields`。属性 `access` 的 r、w 表示代理元数据存在对应读写访问器，不能据此断言写入安全。方法 `token` 是本代理程序集内的十六进制元数据标识，需与 `file` 和版本指纹一起使用。`&` 表示按引用，`out` 表示出参标志。只有存在 `HasDefault` 标志及常量记录才输出 `default`。省略该键与显式 null 含义不同。
- 互操作缓存可能与游戏版本不同步。这里没有比较当前进程、确认插件干预、实测帧时序或写入任何人物卡。类型引用能证明接口边界，不能证明实际分支、调用顺序、数据别名或最终画面。

