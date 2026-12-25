# SSS 资产转换与标准化参考方案

> 本文保留早期方案的目录树、示例编号与格式。重构后正式资产库使用 `SSS/abdata/`，旧方案中的 `00_source`、`01_standard` 和 `02_runtime/bundles` 分别对应 `source/`、`standard/` 和 `bundles/`。实际路径以[项目架构](../Architecture/ARCHITECTURE.md)和[库布局](../../SSS/Tools/Library/layout.json)为准。

**项目** SSS　·　**应用名称** charaAuto　·　**文档版本** 1.0　·　**日期** 2026-12-23

**技术路线**　Unity 资源离线解析 → 资产转换与校验 → samabaka资产库 → 人物生成系统 → Three.js 渲染 → charaAuto

本文用于架构评审和分阶段验收。第 1 节区分已核实的事实与待验证事项。后续目录、数据格式和阈值均为设计建议。示例中的部件编号、骨名、颜色和参数曲线仅说明格式，不代表原作默认人物数据。

## 1. 目标与现状

SSS 要支持同一套资产生成不同人物，允许独立调整外观、替换部件、切换表情、保存角色卡和导出模型。资产标准化后，浏览器只依赖 SSS 运行包、所需资产及角色配置。原始 Unity 工程和游戏安装目录仅用于离线研究或转换阶段。

### 1.1 已核实的静态调查

调查范围为本机 Unity 2021.3.33f1 构建的 `abdata/chara`。统计包含不同性别、共享部件、辅助对象、禁用节点和 `_low` 版本。

| 对象 | 数量 | 统计口径 |
| --- | ---: | --- |
| 资源包 | 348 | 其中 135 个包包含 Mesh |
| 层级根对象 | 1,306 | 含 Mesh 的包内有 1,301 个根，另有 4 个骨架根及 1 个占位根 |
| Mesh | 1,165 | 按序列化对象计数 |
| Material | 1,371 | 包含未被渲染器直接引用的材质 |
| Texture2D | 4,695 | 包含目录输入和其他用途的纹理 |
| SkinnedMeshRenderer | 2,139 | 蒙皮网格渲染器 |
| MeshRenderer | 336 | 通过同节点 MeshFilter 定位网格 |

| 预制体样本 | 蒙皮渲染器 | 不同材质 | 不同直接引用贴图 |
| --- | ---: | ---: | ---: |
| `p_cf_sv_head_00` | 13 | 10 | 20 |
| `p_cf_sv_body_00` | 11 | 9 | 15 |
| `p_cf_hair_s_01_00` | 2 | 2 | 6 |
| `p_cf_top_dirndltops00`，`co_top_005_00` 包 | 5 | 1 | 8 |

材质和贴图按根内的对象身份去重。直接引用统计不包含仅由角色目录指定的纹理。启用状态也无法证明部件最终出现在画面里。

### 1.2 已有能力与待验证事项

- 当前 SSS 已有通用模型导入、部件装配、资产登记、参数联动、角色卡及模型导出能力。现行数据契约见 [开发说明](../Development/DEVELOPMENT.md)。
- 旧研究对头部、身体、侧发、上装共 14 个选定网格做过转换和回读检查。该结果只覆盖样本子集。整根转换、运行时部件选择和最终外观仍需分别验证。
- 40 张原厂女性样本卡均记录 `headId = 0`。这支持确认头型候选，无法单独确认创建页的初始人物卡、搭配、颜色和姿态。
- 原作人物尚未作为标准化运行资产接入 SSS。调查报告和模型样本不随应用自动发布。目标编号 `0000` 只表示 SSS 的首个验收目标。

## 2. 离线转换与运行时的分工

```mermaid
flowchart TD
    A[源素材] --> B[离线分析与依赖图]
    B --> C[网格、骨架、贴图及配置转换]
    C --> D{结构与数值校验}
    D -->|失败| E[问题清单与隔离区]
    D -->|通过| F[标准化资产与登记表]
    F --> G[生成运行包与版本索引]
    G --> H[SSS 资产管理器]
    I[角色卡与搭配] --> J[人物生成系统]
    H --> J
    J --> K[组装、形变与表情]
    K --> L[材质合成与 Three.js 渲染]
    L --> M[charaAuto]
    M --> N[角色卡、GLB、OBJ、完整项目包]
```

| 阶段 | 建议工具 | 输入 | 输出 |
| --- | --- | --- | --- |
| 离线分析 | Python、Unity 元数据读取器 | 源文件及目录 | 对象表、层级、引用图、冲突清单 |
| 标准化 | Python、Node.js、按需使用 Blender 后台 | 已确认来源的部件 | GLB、无损纹理、JSON 配置、校验报告 |
| 运行包生成 | Node.js、纹理编码器 | 标准化资产和目标设备配置 | 运行时文件、散列、依赖索引 |
| 网页运行 | Three.js、WebGL 2 | 运行包、角色卡 | 可编辑人物、预览、导出结果 |

**分工原则**　模型保存三维数据，预制体描述部件关系，角色卡保存选择和参数，渲染器解释材质语义，UI 只操作人物状态。完整 GLB 适合模型交换。长期编辑仍需保留部件定义和角色配置。

## 3. 资产库布局

以下是逻辑布局。大文件可按 SHA-256 存储一次，通过登记表映射到多个分类。无需为了目录分类重复复制同一份模型或纹理。

```text
samabaka资产库/
├── 00_source/                    源素材及来源清单
│   ├── models/
│   ├── textures/
│   ├── materials/
│   ├── animations/
│   ├── configurations/
│   └── manifests/
├── 01_standard/                  可重建、可校验的标准化资产
│   ├── skeletons/{female,shared}/
│   ├── meshes/{body,head,eyes,hair,clothes,accessories}/
│   ├── textures/{skin,face,eyes,hair,clothes,makeup,masks,matcap,ramp}/
│   ├── materials/
│   ├── prefabs/
│   ├── morphs/
│   ├── expressions/
│   ├── animations/
│   ├── physics/
│   ├── lighting/
│   └── presets/
├── 02_runtime/                   按目标设备生成的运行包
│   ├── models/
│   ├── textures/
│   ├── configurations/
│   └── bundles/
├── registry/                     索引和版本
│   ├── registry.sqlite
│   ├── assets.json
│   ├── dependencies.json
│   ├── categories.json
│   ├── mappings.json
│   └── versions.json
├── characters/0000/              角色配置、搭配与预览
└── reports/{conversion,validation,comparison}/
```

| 层 | 保留策略 | 重建规则 |
| --- | --- | --- |
| 源素材 | 原件只读，记录来源、版本、大小、散列 | 后续转换不覆盖原件 |
| 标准化资产 | 保留原有精度、原始通道及映射，记录不可逆差异 | 由原件、转换器版本和配置重建 |
| 运行时资产 | 允许经验证的压缩、降采样和分级 | 由标准化资产再生成，可独立替换 |

**与现行库兼容**　保留现有 `sources/`、`records/`、`assemblies/0000/` 和 `UserData/chara/female/`。先通过索引将它们映射到相应逻辑层。新增标准化和运行时目录时，旧卡、旧版本和原件地址保持可读。SQLite 可作为离线管理索引，网页使用按需加载的 JSON。现行目录见 [资产库说明](../../SSS/abdata/README.md)。

## 4. 离线分析与资产登记

### 4.1 解析真实引用关系

```text
预制体根 GameObject
└── Transform 层级
    ├── SkinnedMeshRenderer
    │   ├── m_Mesh → Mesh
    │   ├── m_Bones → 有序骨骼引用
    │   └── m_Materials[槽号] → Material
    └── MeshFilter + MeshRenderer
        ├── MeshFilter.m_Mesh → Mesh
        └── MeshRenderer.m_Materials[槽号] → Material

Material
└── m_SavedProperties.m_TexEnvs[属性名].m_Texture → Texture2D

角色目录
└── 分类、条目、来源表 → 预制体候选与附加纹理输入
```

离线分析应明确区分以下关系。

| 证据 | 可以确认 | 保留的限制 |
| --- | --- | --- |
| 对象指针 | 指定组件引用的网格、材质槽和纹理对象 | 运行时可能覆盖 |
| 目录关联 | 物品候选、底图、颜色遮罩等输入 | 同一分类和编号可能有多个候选 |
| 包依赖、预加载表 | 包或对象可能共同载入 | 无法证明某个材质槽使用该图 |
| 运行时观察 | 指定场景、配置下真正生效的部件与材质 | 不能自动推广到所有搭配 |

空槽、未解析引用、引擎内置资源和明确不存在的引用使用不同状态。保留禁用组件和节点激活状态。碰撞体、粒子和辅助网格另行标记。

### 4.2 对象身份与去重

- Unity 源工程采用项目版本、GUID 和局部 fileID 组合定位。
- 序列化资源包采用来源版本、Bundle 路径、CAB 和 PathID 组合定位。外部 fileID 先通过当前序列化文件的外部引用表解析。
- 所有 64 位对象编号以十进制字符串传递。Excel 导入时将相关列指定为文本。
- 同名可跨包重复，同一个 PathID 也可跨文件重复。调查中 `co_top_000_00` 与 `co_top_005_00` 两个包的同名上装根具有相同 PathID，需保留各自来源。
- SSS 逻辑编号保持稳定。SHA-256 标识物理内容。相同文件可以复用存储，同时保留多条来源记录。

### 4.3 登记表字段

| 表 | 主要字段 |
| --- | --- |
| assets | asset_id、type、category、name、version、status |
| sources | source_id、project_version、bundle、cab、path_id、source_path、sha256 |
| artifacts | asset_id、source_id、layer、path、sha256、bytes、converter_version、profile |
| dependencies | from_id、to_id、relation、slot、source_field、evidence、resolution |
| catalog | category、item_id、source_table、variant、prefab_id、quality |
| validation | asset_id、revision、check_name、actual、expected、result、report |
| releases | revision、manifest_hash、created_at、previous_revision |

索引支持正向依赖和反向引用查询。发布时先写临时目录并校验依赖闭包，再切换到新版本。失败时保留旧版本。用户存档应能继续解析旧资产编号。

## 5. 数据转换规范

| Unity 数据 | 标准化表示 | Three.js 对应能力 |
| --- | --- | --- |
| GameObject、Transform | JSON 层级及 GLB 节点 | Group、Object3D |
| Prefab | prefab.json | 部件装配器 |
| Mesh、MeshRenderer | GLB、材质槽配置 | BufferGeometry、Mesh |
| SkinnedMeshRenderer | GLB skin、绑定配置 | SkinnedMesh |
| Skeleton、BindPose、BoneWeight | 骨架定义、逆绑定矩阵、关节索引、权重 | Skeleton、Bone、skinIndex、skinWeight |
| BlendShape | GLB Morph Target 和通道映射 | morphTargetInfluences |
| Texture2D | 无损图像、纹理元数据 | Texture、DataTexture |
| Material | material.json | 标准材质或自定义着色器 |
| Shader | 独立定义的材质语义和着色实现 | GLSL、ShaderMaterial |
| AnimationClip、Animator | glTF 动画和状态配置 | AnimationClip、AnimationMixer |
| Light、Camera | 场景配置和可选 glTF 扩展 | 灯光、相机 |
| 物理组件 | physics.json | 独立约束与物理模块 |
| 角色卡 | JSON、含配置的 PNG | 人物配置系统 |

### 5.1 网格与坐标

1. 记录来源单位、朝向、坐标手性、纹理原点、静置姿态和转换矩阵。目标使用 glTF 的米制、右手、Y 轴向上约定。
2. 在同一转换规则下处理顶点、法线、切线、三角形绕序、局部矩阵、逆绑定矩阵、形态增量和动画。发生镜像时检查切线手性与背面剔除。
3. 保存全部 UV、顶点颜色、子网格与材质槽。主脸样本有 5 套 UV，身体主网格有 2 套，侧发样本有 3 套。对高序号 UV 进行着色器读取测试。
4. 保留原始顶点索引对应关系。若 glTF 分图元造成顶点拆分，另存源顶点到目标顶点映射，以便数值核对和形态更新。
5. 标准化阶段默认关闭焊接、减面、重新展开 UV、自动重算法线、材质合并和骨骼裁剪。任何优化均在派生版本执行并记录误差。

### 5.2 模块与预制体

建议分为身体、头部、前发、后发、侧发、其他发件、服装和饰品。一个部件可含多个逻辑节点和渲染器。共享材质通过编号引用，状态切换由配置控制。

```json
{
  "format": "SSS.Prefab",
  "version": 1,
  "id": "head.female.0000",
  "category": "head",
  "skeleton": "skeleton.female.base",
  "attachment": { "type": "bone", "target": "head_attach" },
  "model": "mesh.head.female.0000",
  "renderers": [
    {
      "id": "face",
      "mesh": "face",
      "materials": [{ "slot": 0, "id": "material.skin.face" }],
      "binding": "sharedSkeleton",
      "enabled": true
    },
    {
      "id": "eyebrow",
      "mesh": "eyebrow",
      "materials": [{ "slot": 0, "id": "material.eyebrow" }],
      "binding": "sharedSkeleton",
      "enabled": true
    }
  ]
}
```

示例为便于阅读使用短名。生产数据应使用稳定节点 ID 或模型内索引，并保存可读路径用于排查重名。

### 5.3 骨骼与蒙皮

公共骨架负责身体、头部和主要动作。头发、裙摆和饰品可挂接扩展骨架。每个蒙皮部件保留自己的有序关节列表和逆绑定矩阵。

```json
{
  "id": "skeleton.female.base",
  "version": 1,
  "bones": [
    {
      "id": "bone.neck",
      "name": "Neck",
      "parent": "bone.chest",
      "role": "deform",
      "restPosition": [0, 0.12, 0],
      "restRotation": [0, 0, 0, 1],
      "restScale": [1, 1, 1]
    }
  ]
}
```

装配时核对骨骼身份、父链、局部静置变换、逆绑定矩阵与权重。遇到同名异构骨骼时保存冲突记录，禁止静默合并。超过目标渲染器影响数上限的顶点需单独记录和验证降级方案。头身接缝应同时检查静止、转头、抬头及身体比例变化。

## 6. 参数化形变与表情

既有研究记录了 51 项常规面部参数、40 项常规身体参数，对应 55 个面部源节点和 150 个身体源节点。主脸 53 个形态键由眼部与口部表情通道组成，身体主网格有 0 个形态键。部分卡片的面部数组有第 52 项，其语义仍待确认。

**身份形状和表情分开管理。** 参数数量无法直接推导形态键索引。建议支持骨骼平移、旋转、缩放、形态键及可选程序化修正。同一参数允许通过多条曲线联动不同目标。

```json
{
  "id": "face.width",
  "label": "脸型宽度",
  "min": 0,
  "max": 1,
  "default": 0.5,
  "bindings": [
    {
      "type": "boneScale",
      "target": "face_width",
      "axis": "x",
      "curve": [[0, 0.9], [0.5, 1], [1, 1.1]]
    },
    {
      "type": "morph",
      "target": "cheek_correction",
      "curve": [[0, 0], [0.5, 0], [1, 0.25]]
    }
  ]
}
```

建议每帧按稳定顺序求值。

```text
静置姿态 → 身体比例 → 面部形状 → 动作姿态 → 表情
         → 局部修正 → 头发与服装物理 → 更新骨骼矩阵和蒙皮
```

每次从稳定基准重新计算，明确覆盖、加法、乘法和上下限。动画与捏人规则共同驱动骨骼时，使用独立的姿态层或显式合成规则。未知参数保留原值，并提示未绑定。

## 7. 材质与贴图

### 7.1 实际引用示例

女性头部 `p_cf_sv_head_00` 中，主脸网格 `cf_O_face` 使用材质 `cf_m_head_00`。下表前两列为已确认的直接引用，第三列为待画面对照的用途判断。

| 材质槽 | Texture2D 名称 | 推测用途 |
| --- | --- | --- |
| `_Detail_mask_01` | `cf_t_head_md` | 第一层面部细节 |
| `_Detail_mask_02` | `cf_t_head_md2` | 第二层面部细节 |
| `_Lamp` | `jm_lamp_05` | 明暗渐变 |
| `_Lip_line_texture` | `cf_lipline_00_00` | 唇线 |
| `_Lip_texture` | `cf_lip_00` | 嘴唇 |
| `_Nose_texture` | `cf_nose_00` | 鼻部细节 |
| `_Texture2` | `t_liquid_md` | 附加细节 |
| `_expressionmap` | `cf_t_hohoaka_00_00` | 表情相关效果 |
| `_shadematcap` | `t_body_matcap` | 视角相关明暗 |

角色目录 `100 / 0` 另行指定 `cf_face_00_t` 和 `cf_face_00_mc`。它们是底图及遮罩输入，与上表的直接材质槽分开登记。左右眼使用独立材质，共用 `cf_eye_01`、`cf_eyepipil_00` 和 `cf_eye_white_00_00` 三个贴图对象。静态引用无法确认运行时替换、混合顺序、强度或采样公式。

### 7.2 纹理规范

| 语义 | 标准化层 | 运行层候选 | 采样语义 |
| --- | --- | --- | --- |
| 皮肤、服装颜色 | 无损 PNG | KTX2 或 PNG | sRGB 颜色 |
| 法线 | 保留通道的 PNG 或原精度数据 | KTX2 UASTC 或 PNG | 非颜色数据 |
| 颜色遮罩、透明度 | 无损单通道或多通道数据 | PNG 或经验证的 KTX2 | 非颜色数据 |
| 明暗渐变、MatCap | 保留原精度图像 | PNG 或 KTX2 | 根据用途及导入设置确定 |
| 浮点参数、HDR | 保留源精度的二进制或浮点图像 | DataTexture 或浮点纹理 | 明确数值范围和解码规则 |

登记宽高、原始格式、通道语义、色彩空间、UV 编号与变换、寻址模式、过滤、Mip、纵向翻转、法线方向和 Alpha 处理。Three.js 中对遮罩和法线使用 `NoColorSpace`，避免重复颜色转换。现行加载器尚未接入 KTX2，首版运行包优先使用已支持的格式。

### 7.3 两个独立处理阶段

**动态合成**　使用 WebGLRenderTarget 合成肤色、底图、妆容和遮罩。按源贴图版本、颜色、图层顺序和混合参数建立缓存键。改变唇色只更新相关图层，改变脸宽时尽量复用已有纹理。动态表情遮罩可留给实时着色阶段。

**实时着色**　面部和身体关注柔和明暗、细节与高光。眼睛关注虹膜、眼白和高光。头发关注方向性高光、分段明暗和发丝遮罩。眉睫关注裁切、透明边缘与深度。服装和饰品关注分区染色、法线、粗糙度和反射。描边、阴影和后处理分别配置。

建议先建立中性光照基准，依次验证基础色、遮罩、法线、渐变、高光、阴影和后处理，再做最终画面对照。记录灯光方向、强度、曝光、相机视场角、色调映射和输出色彩空间。

## 8. 角色卡、运行时组装和导出

### 8.1 角色卡

角色卡保存资产选择、库版本、参数、外观、表情和搭配。以下是候选的逻辑表示。接入时通过适配器映射现行 `charaAuto.Assembly` 和 PNG 配置，保留旧格式回读能力。

```json
{
  "format": "SSS.Character",
  "version": 1,
  "id": "0000",
  "library": { "id": "samabaka", "version": "1.0.0" },
  "parts": {
    "body": "body.female.0000",
    "head": "head.female.0000",
    "hairFront": "hair.front.0001",
    "hairBack": "hair.back.0001",
    "hairSide": "hair.side.0001"
  },
  "parameters": {
    "face.width": 0.5,
    "face.height": 0.5,
    "eye.size": 0.5,
    "body.height": 0.5
  },
  "appearance": {
    "skinColor": "#F4D2BF",
    "hairColor": "#493C36",
    "eyeColor": "#79513F"
  },
  "expression": { "preset": "neutral", "weight": 1 },
  "outfits": [],
  "accessories": []
}
```

### 8.2 运行顺序

1. 解析人物卡并确认库版本、目录来源和搭配。
2. 查询依赖闭包，列出缺失、冲突和不支持的资源。
3. 与当前场景比较，仅加载新增部件和纹理。
4. 在临时场景组装骨架与部件，检查蒙皮、挂点和显隐规则。
5. 应用形变、外观、表情、动作及布光。
6. 确认加载请求仍对应最新编辑版本后替换画面，释放无引用资源。失败时保留上一份有效场景。

### 8.3 导出边界

| 交付物 | 保留内容 | 使用条件 |
| --- | --- | --- |
| PNG 角色卡、JSON 装配单 | 选择、参数和引用 | 目标端具有相应资产及版本 |
| GLB | 网格、蒙皮、形态键、兼容材质和支持的动画 | 自定义着色需提供标准材质近似或烘焙结果 |
| OBJ | 当前形变后的静态几何和 UV | 不保留骨骼、表情控制器和人物生成逻辑 |
| 完整项目包 | 配置、卡片、所需资产和散列清单 | 在空库内离线验证后交付 |

## 9. 质量校验与验收

| 级别 | 通过条件 |
| --- | --- |
| L0 来源 | 可识别源文件、版本和内容摘要 |
| L1 依赖 | 对象引用可追溯，缺件、内置引用和多候选分开报告 |
| L2 转换 | 标准化文件可回读，glTF Validator 无错误，警告逐项处理 |
| L3 几何 | 网格、UV、形态、蒙皮和骨架通过数值检查 |
| L4 组装 | Three.js 完成部件组装，静置和动作下接缝可接受 |
| L5 调节 | 单参数、组合参数、复位及表情测试通过 |
| L6 画面 | 固定机位和光照下完成外观对照，差异有记录 |
| L7 交换 | 角色卡往返、换装、导出、空库项目包恢复通过 |

### 9.1 建议的首轮阈值

| 检查项 | 目标 |
| --- | --- |
| 三角形、UV 通道、形态通道 | 数量与语义一致，记录合法的拆分与重映射 |
| 顶点 | 数量一致或具有可验证的源到目标映射 |
| 蒙皮 | 无缺失关节，非零权重归一化误差小于 0.0001 |
| 静置顶点位置 | 统一坐标后，最大偏差目标小于 0.01 毫米 |
| 材质与纹理 | 槽位可追溯，标准化层无意外降采样、丢通道或翻转 |
| 调节 | 逐项检查 0、0.25、0.5、0.75、1，复位后回到基准 |
| 人物卡 | 资产引用和已知参数往返一致，未知字段有保留策略 |
| 独立运行 | 隔离原安装目录、断开外网，在空库恢复完整包并重新导出 |

上述位置阈值用于源网格和转换后同一网格的误差。不同网格之间的颈部接缝需单独测量源基准和新增误差。不可将两项混为同一指标。

画面对照至少包括正面、侧面、背面、面部特写、闭眼、微笑、转头和服装切换。固定分辨率、姿态、相机、曝光与背景，保留对照图、差异图和人工评价。

## 10. 实施顺序

| 阶段 | 工作 | 验收交付 |
| --- | --- | --- |
| 1 | 离线引用分析、资产登记、来源冲突 | 可双向查询的引用表与缺件清单 |
| 2 | GLB、纹理、骨架及材质标准化 | 单个部件可独立回读并通过校验 |
| 3 | 预制体、公共骨架与部件装配 | 完整人物的静置和动作接缝检查 |
| 4 | 皮肤、眼睛、头发及服装渲染 | 固定灯光下的分层对照图 |
| 5 | 参数化骨骼形变和形态键 | 单参数、组合、复位报告 |
| 6 | 妆容、染色和动态纹理合成 | 仅重绘受影响图层，检查显存释放 |
| 7 | 角色卡、搭配、历史版本 | 同一角色可重复重建 |
| 8 | 表情、姿态、动作和物理 | 连续切换时形状与蒙皮稳定 |
| 9 | 导入导出、性能及独立部署 | 离线回读、兼容结果和性能报告 |

### 首个目标 0000

优先确认创建页初始角色的证据、搭配和机位。暂时无法确认时，将试验样本标记为候选。先验证一套完整人物的 L0 至 L7，再按同一流程扩大资产范围。保留每次构建的输入清单、工具版本、参数、失败原因和对照结果。

## 11. 工作区参考资料

- [项目说明与当前支持范围](../../README.md)
- [实施计划](../Roadmap/PLAN.md)
- [现行数据契约与构建方法](../Development/DEVELOPMENT.md)
- [0 号人物资料清单](../../SSS/abdata/plans/requirements-0000.json)
- [Unity 对象引用调查数据](../../SSS/Tools/Calibration/references.json)
- [网格、蒙皮、UV 与回读研究](../../Research/SVS/model-export/README.md)
- [头身目录及卡片样本核对](../../Research/SVS/model-export/data/fit.json)
- [预制体根对象清单](../../Research/SVS/model-export/data/roots.csv)
- [资源依赖与换装成本研究](../../Research/SVS/loading-study/README.md)
- [角色生成与参数研究](../../Research/SVS/engine-study/README.md)

本文只记录设计和调查结论，不包含游戏模型、图像、角色卡或程序代码。相对链接以本工作区根目录为基准。
