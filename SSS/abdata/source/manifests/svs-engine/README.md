# SVS 引擎研究 · 本地引用版本

引用目录为 `E:\ILLGAMES\svs package\SamabakeScramble`。本登记仅保存目录清单、摘要、对象类型计数和引擎设置。没有写出游戏模型、纹理、音频、动画或着色器内容，没有修改安装目录和 charaAuto 默认装配。

| 研究问题 | 对应记录 |
| --- | --- |
| 当前核对的是哪份安装副本 | [版本与校验摘要](reference.json) |
| 各目录分别有多少网格、贴图、动画和渲染组件 | [对象类型交叉表](types.csv) |
| 单个文件包含几个序列化文件、多少个对象 | [逐文件清单](inventory.csv) |
| 需要完整类型、平台及目录统计 | [结构化索引](inventory.json) |
| 项目使用的渲染管线及质量配置 | [引擎设置](engine.json) |

## 读取范围

覆盖 `abdata`、`DefaultData` 和 `SamabakeScramble_Data` 三个目录，共 1,566 个文件。1,560 个文件计算了 SHA-256。另 6 个引擎与插件目录文件只登记名称和大小。根目录的播放器、游戏启动程序及 GameAssembly 另行检查了架构标志。未读取个人存档或加载插件。

| 数据类型 | 数量 | 计数方法 |
| --- | ---: | --- |
| UnityFS 容器 | 1,260 | 1,205 个 .unity3d、46 个无扩展名清单、9 个 StreamingAssets 下的 .bundle |
| 包内序列化文件 | 1,288 | 每包分别核对，craft 有 21 个双文件包，map 有 7 个双文件包 |
| 独立序列化文件 | 27 | 包括场景、共享资源和引擎配置 |
| Unity 对象记录 | 878,736 | 共 77 类，跨包重复记录分别计数 |
| 独立 PNG | 233 | 记录文件摘要与图像尺寸，未判断卡片类型 |

使用 UnityPy 1.25.4 读取对象表。1,170 个包的版本字段是 2021.3.33f1，另 90 个为 0.0.0。后者包括 75 个 craft 包和 15 个无扩展名清单，按同一播放器的 2021.3.33f1 作为读取器兼容设置。1,315 份序列化文件均为格式 22。读取对象表未报错，尚未逐对象检查资源正文或外部流数据。

## 引擎与角色系统

- 播放器、游戏程序及 GameAssembly 的 PE 头均标记为 x64，GameAssembly 与 IL2CPP 元数据同时存在，符合 Unity Windows IL2CPP 构建。未还原 C# 源码。
- 图形设置和 Windows 质量配置引用相同的管线对象。读取该对象的脚本引用后，类型为 `UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset`。播放器颜色空间为 Linear。质量配置记录了 4 权重蒙皮、LOD 偏移 2 和抗锯齿字段 8。实际抗锯齿、着色顺序、灯光和后处理还受管线资产、相机及运行时覆盖影响。
- 角色目录有 348 个包，包含 1,165 个 Mesh、1,371 个 Material、4,695 个 Texture2D、2,139 个 SkinnedMeshRenderer 和 336 个 MeshRenderer。与[早期引用报告](../../../../../Tests/Reports/sss/unity-references/README.md)按相对路径及以上五种对象数量逐包比对，348 个均吻合。相同计数无法证明包内每个对象字节相同。
- [既有形变研究](../../../../../Research/SVS/engine-study/README.md)记录了参数更新、骨架形变和 LateUpdate 校正。研究时可把参数改变后的关节变化与表情形态键分开测量。本次只进行了文件级静态核对，未启动程序或测量实际帧。
