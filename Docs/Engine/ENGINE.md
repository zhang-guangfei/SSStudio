# charaAuto 人物生成引擎

[项目架构](../Architecture/ARCHITECTURE.md) · [阶段与验收](../Roadmap/PLAN.md) · [可运行示例](../../Tests/Engine/automation.cjs) · [参数定义](../../Tests/Reports/sss/0000/automation/parameters.json) · [逐项验收表](../../Tests/Reports/sss/0000/parameter-coverage.md)

编辑器、批量生成和几何检查共用人物数据和规则。在个人版网页上，`createCharacter("0000")` 与新建内置 00 号使用相同的常服（0）、种类01头型、[SVS 材质](../Shaders/SVS-RENDER.md)和校准光。原卡与原始运行包保留职业装（1）。`setRenderStyle("mtoon")` 切换为 MToon，`setRenderStyle("svs")` 恢复 SVS，调用 `await character.update()` 应用修改。兼容旧名称 `studio`、`cel` 和 `pbr`，均按 `svs` 载入。

## 调用示例

[开发预览](http://127.0.0.1:8888/#maker) 提供 `globalThis.charaAuto`。以下代码可在页面的 JavaScript 环境运行。每次创建得到独立实例，当前编辑、存档和默认人物不受影响。输出是内存中的 Blob，调用方决定保存位置。

```js
const engine = globalThis.charaAuto
const character = await engine.createCharacter("0000")
try {
  const before = character.getMeasurements()
  character.setParameter("face.eyeWidth", 0.65)
  character.setParameter("face.chinWidth", 0.32)
  character.setParameter("body.height", 0.58)
  await character.setHair({ front: 3, back: 11 })
  character.setExpression("smile", 0.5)
  const plan = await character.update()
  const after = character.getMeasurements()
  const joints = character.getLandmarks()
  const parameters = character.getParameterDefinitions()
  console.log({ before, after, joints, parameters, unlinked: plan.unlinked })
  const views = {}
  for (const view of ["front", "side", "back"]) {
    views[view] = await character.capture(view)
  }
  const card = await character.exportCard()
  const glb = await character.exportGLB()
  console.log({ views, card, glb })
} finally {
  character.dispose()
}
```

历史底包测试输出包括[正面](../../Tests/Reports/sss/0000/automation/front.png)、[侧面](../../Tests/Reports/sss/0000/automation/side.png)、[背面](../../Tests/Reports/sss/0000/automation/back.png)、[角色卡](../../Tests/Reports/sss/0000/automation/sample.chara.png)和[模型](../../Tests/Reports/sss/0000/automation/sample.glb)。这些样例使用独立运行包，搭配和光照可能与当前网页不同。个人版实例的初始搭配和光向见[网页验证记录](../../Tests/Reports/sss/0000/svs/verification.json)中的 `auto.initialCoordinate` 和 `auto.initialLight`。

## 数据和职责

```text
00 预设 / 兼容人物卡 / 形态参数 JSON / 程序调用
                  ↓
           人物装配单与编辑草稿 ← 版本化部件配置、资产摘要
                  ↓
           参数规则 + 可用目标清单
                  ↓
     关节位移、旋转、缩放、形态权重、表情混合指令
                  ↓
       当前几何后端 Three.js → 测量 / GLB / OBJ
                  ↓
            可选 WebGL 取景 → PNG / 角色卡封面
```

| 模块 | 职责 | 边界 |
| --- | --- | --- |
| [参数定义](../../SSS/Core/Engine/Parameters/definitions.mjs) | 将公共名称映射到现有存档键 | 例如 `face.eyeWidth → face35`、`face.chinWidth → face9`、`body.height → body0`。下巴尖宽度另有字段 |
| [参数求解](../../SSS/Core/Engine/Parameters/parameters.mjs) | 根据数值和目标清单计算指令、缺失目标、限幅项 | 仅用数据，可在 Node.js 运行。位置以模型本地单位增量表示，旋转为度数增量，缩放默认使用倍率，形态为目标权重。胸部的旋转顺序和加法缩放见下文 |
| [部件目录](../../SSS/Core/Engine/Assembly/parts.mjs) | 以库、版本、槽位和模型摘要找回部件 | 从已校验的运行包装配单恢复预制体、变换、材质和挂点。不同版本隔离。手动登记的裸模型没有预制体定义 |
| [编辑器预设](../../SSS/Core/Engine/Character/starter.mjs) | 从 `000_02` 底卡读取 97 项参数、脸部和身体外观，选用常服、应用校准光 | 配置继承原运行包的绑定和表情。新角色的复位、换装和导出使用对应底卡与配置。原包和已有存档保持原样 |
| [头型切换](../../SSS/Core/Engine/Face/heads.mjs) | 种类01 和种类02 各有一套头部网格 | 种类01 支持拟合。种类02 的顶点拓扑不同 |
| [人物实例](../../SSS/Core/Engine/Character/character.mjs) | 草稿、批量输入、提交、复位、后端调用 | 无 DOM、Three.js 或文件系统依赖。工厂接收 `loadPreset` 和可选的 `createBackend` |
| [场景适配](../../SSS/Core/Engine/Assembly/assembly.mjs) | 把目标清单映射到真实骨架与顶点 | 编辑器和程序调用共用同一套规则。先恢复静姿，再应用体型、动作，最后混入表情。动作播放器仍属于 Three.js 后端 |
| [浏览器后端](../../SSS/Core/Automation/browser.mjs) | 读取内存运行包、测量、取景、导出 | 可独立于编辑器运行。浏览器负责图像解码，截图需要 WebGL 2。当前只验证了内置 0000，尚未实现通用多角色目录 |

将来切换渲染器时可复用装配数据、参数名和求解器。实际蒙皮、网格加载、动作、几何查询与导出仍要为新后端实现适配。当前编辑器和自动化实例分别维护自己的编辑状态，共用生成逻辑。

## 接口约定

| 操作 | 结果与限制 |
| --- | --- |
| `setParameter(name, value)`、`setParameters(object)` | 写草稿，0 到 1 的有限数值。可用语义名或原键。未知键、重复映射或越界使整批失败。未绑定参数可以保存，几何不会改变 |
| `resetParameter(name)`、`reset()` | 恢复所选字段或整个初始预设，保留原始浮点精度。修改后调用 `update()` |
| `await setHead(id)` | 0 为种类01，1 为种类02。保留当前形态、表情和材质编辑，随后调用 `await update()`。编号 2 已停用。[读取旧工程或 PNG 卡](../../SSS/Core/Shared/document.mjs)时，原「03 短脸」自动转换为种类01 和八项等效滑杆值，再次保存不再写入 `headVariant` |
| `getStyles()`、`await setHair({front:1,back:2,side:1,otherHair:1})` | 取当前款式清单。传 null 隐藏，未登记的编号报错。只传基础运行包时仅开放默认发件 |
| `await setClothes({top:6,bottom:17})`、`await setAccessories({item0:{type:123,id:1}})` | 按原卡款式选择衣物、眼镜。随附目录提供 34 件衣物鞋袜和 21 件饰物。写入后调用 `update()` |
| `setColors({front:{color:"#775544"},top:{color:"#c2e3ff"}})` | 编辑前发、发根、发梢、高光或服装三分区颜色。调色参数和部件一起提交 |
| `setExpression(id, weight)` | 可选 blink、smile、joy、wink、wonder。空字符串回到中性。强度范围 0 到 1 |
| `await update()` | 提交并返回 drives、blend、linked、unlinked、clamped、issues。内置身体还会返回 bodySprings、materialSize 和 chestRoot，指示弹簧、局部材质和胸部根节点姿势补偿是否启用。linked 包含独立的 body.pose，统计形态覆盖时只数 97 个定义中的项 |
| `getState()`、`exportShape()` | 前者为已提交人物的独立快照，后者只含 97 项归一化形态值。头型编号和搭配属于外观数据。可从编辑器导出含完整资源清单的 JSON 装配单 |
| `getParameterDefinitions()` | 可读取草稿值、名称、范围、分组和当前骨架的绑定状态。linked 仅表示目标已解析，不能代替顶点位移测试 |
| `getLandmarks()` | 18 个骨架参考点，米制世界坐标，左右以人物自身为准。包括眼部旋转支点、肩、手、膝、脚等。缺失返回 null 和原因。面部支点与图像上可见的轮廓点存在偏差 |
| `getMeasurements()` | 身高取 o_body 与 cf_O_face 变形后的合并 Y 跨度，头部三轴跨度只取面部网格。排除发型和衣物。眼距、肩距按两侧关节中心的三维距离计算 |
| `capture(view, options)` | 返回 768 × 1024 PNG Blob。front、side 或 right、left、back 使用创建时确定的同尺度正交机位。个人版 SVS 预览使用校准光，正交构图和深度处理与编辑器透视视图有差异 |
| `exportCard()`、`exportGLB()`、`exportOBJ()` | 异步返回 Blob。charaAuto 卡引用已登记的资源，GLB 采用标准材质并保留骨架和形态键，OBJ 为静态几何。跨库移交使用编辑器导出的完整包 |
| `dispose()` | 释放实例。异步操作依次等待，避免在导出期间编辑同一人物。未提交修改时测量、截图和导出会提示先更新 |

### 几何检查模式

检查图使用 Three.js 自带材质，临时覆盖只在单次截图期间生效。灰模和线框用于看几何，透明眉睫卡片也会显示其网格边界。骨骼图用蓝线连接关节。权重图显示指定关节对顶点的直接影响，深色为零权重。下表为历史自动化输出。编辑器的「设置 → 高级工具 → 开发调试」提供相同的四种检查模式。

| [灰模](../../Tests/Reports/sss/0000/automation/solid.png) | [线框](../../Tests/Reports/sss/0000/automation/wireframe.png) | [骨骼](../../Tests/Reports/sss/0000/automation/skeleton.png) | [左上臂权重](../../Tests/Reports/sss/0000/automation/weights.png) |
| --- | --- | --- | --- |
| `{mode:'solid'}` | `{mode:'wireframe'}` | `{mode:'skeleton'}` | `{mode:'weights',slot:'base',bone:'cf_s_arm02_L'}` |

## 无界面调用

1. **只算参数**。从工作区根目录运行下列命令。输入为装配单与制作面板导出的四层检查记录，可选第三个形态 JSON。标准输出为纯数据指令。命令不加载模型、贴图、Three.js 或浏览器。无绑定的保留字段列在 unlinked。绑定指向不存在的目标时退出码为 2，格式错误为 1。

```powershell
node SSS/Core/Automation/solve.mjs Tests/Reports/sss/0000/assembly.json Tests/Reports/sss/0000/foundation.json Tests/Reports/sss/0000/0000.shape.json
```

2. **只改部分参数**。编辑器的“导出 → 形态参数”提供完整文件。编辑器和命令行也接受下列增量。只改变给定字段，不替换复位基准、骨架、表情或灯光。

```json
{"format":"SSStudio.Shape","version":1,"mode":"changes","values":{"face35":0.65,"face9":0.32,"body0":0.58}}
```

3. **需要几何或截图**。在支持 ES 模块打包的浏览器项目中导入 `createBrowserEngine`。只传入 `{runtime, hair}` 时沿用原始运行包的装配和光照。runtime 为运行包 Uint8Array 或纯 Base64 字符串，hair 来自与该包摘要配套的 [runtime.json](../../SSS/DefaultData/Character/0000/runtime.json)。同时提供匹配的 `looks` 和 `svCard` 才会在新建时装配常服。[完整输入](../../SSS/editor-inputs.cjs)另含 `maker`，提供 `000_02` 的新建底卡及复位配置摘要。`svCard` 仍是原包贴图的 `000_00` 参考卡。完整的 `svsShaders` 提供 SVS 材质和校准光，`looks.heads` 提供两种头型。个人版已内置这些输入，详见[构建入口](../../Packaging/Web/build.cjs)。当前尚无纯 Node.js 的三维网格后端。

## 三套穿搭与动作取样

离屏实例可在不改变编辑器角色的情况下切换搭配。0 为常服，1 为职业装，2 为泳装。示例将新建角色从常服换到职业装。两套装配都包含两件内搭，外衣遮住内搭时可见网格统计和模型导出均跳过它们。

```js
const model = await globalThis.charaAuto.createCharacter("0000")
try {
  const {clips, poseControls, facialGroups} = model.getPerformanceOptions()
  const missing = await model.setCoordinate(1)
  model.setFacials({brow: 2, eyes: 1, eyeOpen: 0.96, mouth: 1, mouthOpen: 0.25})
  model.setPose({headYaw: 6, fingersLeft: 15})
  model.setClip(clips[0].id, {physics: true, clearance: true, speed: 1})
  await model.update()
  model.sample(0.45)
  const frame = await model.capture("front")
  const svs = await model.exportSVChara()
  const project = await model.exportCard()
  const glb = await model.exportGLB()
  model.setMotion("wave", {noBlink: false, speed: 1.25})
  await model.update()
  const measured = model.sample(1.28)
} finally {
  model.dispose()
}
```

`getPerformanceOptions()` 提供 18 个女性角色制作片段、5 个程序动作和 5 个静态姿势。按 `clips.find(c => c.sourceId === 2).id` 查找原地轻跳。表情接口和旧工程卡沿用内部编号。要设置制作面板显示的原作编号，先用 `facialSourceIds.eyes.indexOf(12)` 取得内部编号 10，再传给 `setFacials({eyes: 10})`。眉和口也可按同样方法用 `brow`、`mouth` 查找。

原片段选项 `clearance` 控制服装避让，默认开启。按登记网格与片段选择关节角度和局部衣物修正，再叠加手动姿势。关闭后仍保留基础衣物裁切与静置贴合。`physics` 控制身体与发束惯性、肩部约束和衣物动态。关闭后仍按身体参数求静态平衡。选项只影响工程内的演出，不改写 SVS 的原始动作数据。

**内置 00 号的 44 项身体调节**　[形态求解](../../SSS/Core/Engine/Parameters/body-shape.mjs)核对身体资产和各组原始曲线。40 项常规参数使用重定向曲线，胸部大小还调节尖度的生效幅度，形状分开控制中线与左右各段。改写绑定后，对应组沿用自定义规则。不要按 `drives.length` 统计生效参数。SVS 下 `body-4` 改变局部材质采样尺寸，MToon 使用骨骼缩放。

**胸部轮廓**　根据原版 `ShapeBodyInfoFemale.UpdateCorrect` 的静态分析和[身体轨道](../../SSS/abdata/source/manifests/body-0000.json)，第一段定位并调节开度。第二、三段长度节点仅调本地 Z，保留绑定高度和旋转。左右蒙皮骨按原曲线叠加形状与尖度，中线横截面相乘。第二段的横向缩放在大小 100、其余参数居中时约为 3.429，受每个顶点的蒙皮权重影响。

读 `charaAuto.ParameterPlan` 时，从绑定姿势依次应用 `drives`。旋转指令带 `order` 时，先按指定顺序（胸部用 `YXZ`）读取当前局部四元数的欧拉角，再加指定轴的角度并转回四元数。缩放指令带 `additive: true` 时将值加到当前轴的缩放量上，其余缩放仍相乘。未声明混合的自定义轴保留自己的结果。

开启 `chestRoot` 时，在[动作采样](../../SSS/Core/Engine/Motion/motion.mjs)中按 `YZX` 读取 `cf_j_spine03` 的局部旋转，将各角乘以 −0.3 后以 `YXZ` 施加到 `cf_d_bust00`。根节点的高度和前后偏移也随俯仰角变化。该补偿先于弹簧响应，暂停时仍有效。直接绑定此根节点会停用补偿。

[衣物修正](../../SSS/Core/Engine/Parameters/wear-values.mjs)仅在槽位启用、款式与模型匹配时参与求解。相同字段出现冲突时用基础值。设 `bodyCoverPreview=false` 可在工程中临时停用修正。`getState().values` 和形态文件始终保留基础值。

[身体物理](../../SSS/Core/Engine/Physics/jump-response.mjs)分别求解两侧胸部基部、前段和臀部。两段柔软度分别调回弹和阻尼，重量调重力，大小调胸部混合比例。运动轨迹按约 90 Hz 计算周期响应，可按时间定位。静止或纯眨眼不会叠加固定晃动。三项物理绑定中有一项自定义时，整组按原有绑定执行以免重复。曲线增益、材质换算、泳装限位和求解步长均按当前模型校准，未做 SVS 客户端逐帧比对。

`model.setLook({eyes:'camera',head:'pose'})` 设定眼睛看镜头、头部随动作。编辑器新建 00 号时默认使用此组合，系统开启「减少动态效果」时视线改为正面。可单独传入一个字段，`eyes` 接受 `camera`、`front`，`head` 接受 `camera`、`pose`。调用 `await model.update()` 后，浏览器后端的 `capture` 按拍摄机位临时求解，拍摄后复原。方向选择保存在工程和 charaAuto PNG 卡的 `look` 字段中，不写入 SVChara 的虹膜参数。

[手脚指甲](../../SSS/Core/Engine/Body/makeup.mjs)使用原图的灰度标出浅色甲尖和月牙，在底色上按人物卡的甲色与浓度调色，光泽单独控制粗糙度。SVS 和 MToon 共用甲面贴图。混色是本项目的近似实现。

`setClip` 与 `setMotion` 选择相互独立的动作库，同一时间播放一条。姿势和面部控制可叠加，`sample` 使用绝对秒数。游戏卡以原始 SVChara 为底稿，保留所有已读取的搭配。首张卡从内置 00 模板创建。姿势、动作与显示方式属于工程状态。GLB 保留当前可见网格、骨骼、权重和形态键，未烘焙多部件动画轨道。详细覆盖见 [P6 自动化测试](../../Tests/Performance/automation-performance.cjs)。

## 材质与静态参考图

- 在实例上调用 `setRenderStyle('svs', {svsSamples:4, svsPost:true, svsWet:0, svsSweat:0})`，再调用 `await update()` 可切换材质。旧调用中的 `studio` 自动映射为 `svs`。通过 `capture('front')` 获取正面图。GLB 传递标准材质和染色贴图，实时投影与高光保留在网页。
- 编辑器「身体 → 隐藏服装 · 完整皮肤」临时恢复完整网格和皮肤，卡片与模型导出使用实际穿搭。SVS 支持乳头 7 种款式、阴毛 13 种款式及「无」。MToon 和 GLB 不包含这两种局部材质。辅色与光泽仅保留卡片字段。
- `getSurfaceLandmarks()` 读取内置 00 号身体与种类01 的 42 个表面顶点。表面点随形态键、骨骼和蒙皮变化，点位登记依赖顶点拓扑。种类02尚未登记拟合点，拟合前需调用 `await character.setHead(0)` 和 `await character.update()`。原有的 `getLandmarks()` 返回 18 个骨骼支点。
- 以 `projectLandmarks('front')` 和 `projectLandmarks('side')` 取得固定机位的二维坐标。外部图可通过 `calibrateView(view, points)` 估计比例与平移。`fitReference(target, { apply: false })` 只试算，确认误差下降后再提交。可用的六项测量值与输入格式见[求解示例](REFERENCE-FIT.md)。

[自动化测试](../../Tests/Reports/sss/0000/automation/fit-reference.json)覆盖合成标点求解、角色卡读回及复位。[正式网页检查](../../Tests/Reports/sss/0000/studio/editor.json)覆盖材质、两张图片标点、保存与读入标点、应用结果、装配单导出和撤销。

## 尚需解决的设计问题

- 分离预设、部件目录和实例覆盖值。当前完整装配单仍携带规则和资源引用。后续要为资产目录升级提供显式迁移，保证老卡可重放。
- SVS 角色卡的形态、姓名、搭配、妆容和颜色可读写。三套搭配切换会登记工作副本，保留旧底卡。外部款式缺失时保留编号，材质按本地目录预览。饰物支持 54 个已定位挂点和每轴变换，仍需校准移动比例、第二层变换和动力学。
- 几何拟合还需验证外部参考的透视、遮挡与标点偏差。尚未自动识图或搜索角色。新增动作和动画制作暂缓。
