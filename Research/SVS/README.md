# SSStudio 研究资料

[返回 SSS](../README.md) · [历史研究首页](SSStudio-research.html) · [当前项目架构](../../Docs/Architecture/ARCHITECTURE.md) · [Unity 引用检索](../../Tests/Reports/sss/unity-references/index.html)

这里保留历次研究结果、原始统计与当时的工具。当前应用的构建、启动和个人存档都独立于本目录。旧报告中的实验、估算和界面截图仅代表对应阶段。

## 默认人物静态验证

[内置预设卡面对照](../../Docs/UserGuide/default-study/01-presets.png) · [Three.js 主脸位移图](../../Docs/UserGuide/default-study/02-shapes.png) · [测量记录](../../Docs/UserGuide/default-study/checks.json)

历史工作台的静态验证页已退役，保留上方对照图和测量记录。26 组单项实验按主脸与眉毛两个部件统计位移。两组均标有默认人物名称，实际启动选择仍未核实。测量结果没有写入角色库。

## 按问题查阅

| 想了解的内容 | 资料 |
| --- | --- |
| 安装结构和模块 | [架构检索](architecture/index.html) · [架构研究](architecture/README.md) · [只读统计](../../Tests/Reports/sss/inventory.md) |
| 人物编辑器和卡片 | [编辑器研究](editor-study/README.md) · [角色卡字段](editor-study/cards.md) · [早期卡片工具](tools/card-check.html) |
| 参数与部件依赖 | [参数研究](engine-study/index.html) · [生成过程](engine-study/README.md) · [加载与换装](loading-study/README.md) |
| 预制体、网格、材质、贴图 | [逐槽报告](../../Tests/Reports/sss/unity-references/README.md) · [历史模型研究](model-export/README.md) · [根对象清单](model-export/data/roots.csv) |
| 早期可行性评估 | [交互评估](SSStudio-assessment.html) · [PDF](output/pdf/SSStudio-feasibility.pdf) |
| 旧版实验 | [编辑器笔记](evidence/editor-notes/) · [C2 统计](c2-study/inventory.md) · [肖像研究](portrait/data/README.md) · [Blender 图册说明](output/blender/README.md) |

静态调查记录了 348 个资源包、1,306 个层级根、1,165 个网格、1,371 个材质和 4,695 个纹理对象。文件夹编号 `0` 只能说明分组，无法据此认定新建人物时加载了哪张卡。历史模型和肖像图册未接入正式人物库。

## 工具和归档

- [tools/](tools/) 保存跨报告共用脚本。各专题自己的工具仍在对应目录。历史命令提到“资料包最外层”时，从 `Research/SVS/` 开始执行。
- [output/](output/) 保存历史图册、PDF 和截图。当前项目的自动验收统一写入 [../../Tests/Reports/sss/](../../Tests/Reports/sss/)。
- [archives/](archives/) 保存原始研究 ZIP、已退役的静态展示页备份和早期目录树。压缩包内容保留归档时的路径。
- `_scan/` 仅保留早期实验和缓存，部分脚本依赖已退役源码。其 `node_modules` 是指向本机外部缓存的目录联接，备份时可跳过该联接。

从工作区根目录使用已有研究数据重建引用报告并复测页面，可执行以下命令。生成器读取本地研究表和 `SSS/Tools/Calibration/references.json`，无需访问游戏安装目录。

```powershell
python -B Research/SVS/tools/reference_report.py
npm.cmd --prefix SSS run test:references
```
