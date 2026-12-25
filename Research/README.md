# 研究与实验

[返回工作区](../README.md) · [SVS 研究索引](SVS/README.md) · [当前实现](../Docs/Architecture/ARCHITECTURE.md)

| 资料 | 位置 | 归档方式 |
| --- | --- | --- |
| SVS 解码、预制体、角色卡和参数研究 | [SVS](SVS/README.md) | 同一课题的脚本与数据相对路径已保留。可单独备份整个 SVS 目录，跳过 `_scan/node_modules` 目录联接 |
| 独立材质实验室 | 本机 `StylizedPBR/` | 包含材质代码、图册、镜头库、选图记录和 `Archive/` 下两批镜头回收资料。请一起备份。此项目未收入主仓库 |
| 原始 Unity 资料 | 外部 `svs package/sources/` | 由来源方保存。无需复制进开发目录。只有重新分析、转换时才需要指定对应路径 |

主工程通过 [Calibration](../SSS/Tools/Calibration/README.md) 保存转换所需的工具和基准表。独立实验的成熟结果应先移入正式模块，登记资产，再通过 [Tests](../Tests/README.md) 验证。

移动实验室前请导出尚未保存的筛选标记。浏览器保存的选择可能跟随页面地址。实验室的 Python 虚拟环境和 Node 依赖与主项目分开，换电脑或移动盘符后可能需要重新安装。
