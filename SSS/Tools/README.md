# SSS 资产工具

日常预览直接读取 [00 号资产目录](../abdata/list/README.md)所列的运行资源。以下工具用于校验、更新登记和重新转换。独立研究项目可整体归档，日常开发不需要访问对应目录。

| 位置 | 功能 |
| --- | --- |
| [Builtin](Builtin/README.md) | 00 号来源处理、人物装配、绑定与运行包复算 |
| [AssetPipeline](AssetPipeline/README.md) | 从 Unity 文本工程分析引用、进行标准化转换、校验和运行包复装 |
| [Calibration](Calibration/README.md) | 源资产转换与互通测试共用的只读数据和解析器 |
| [Library](Library/README.md) | 发行版库结构、登记和备份说明。目录定义见 [layout.json](Library/layout.json) |
| [Examples/kitchen](Examples/kitchen/README.md) | 可选的厨房示例，使用本机导出的 00 号 GLB |

## 日常检查

在 `SSS` 目录中执行。以下步骤不更新正式资源、用户数据或发行文件。

```powershell
node Tools/Library/catalog.mjs --check
node Tools/Builtin/samples.cjs --check
node Tools/AssetPipeline/cli.mjs selftest
```

第一项检查登记文件的 SHA-256 和分类表，第二项在内存中重新计算人物装配，最后一项使用临时几何校准件检查转换器。转换器自检需要本机 Chrome 或 Playwright Chromium。

## 更新分类目录

更换资产并完成登记后，执行 `node Tools/Library/catalog.mjs`。脚本只读取当前 00 号清单及预设中的引用，更新 `abdata/list/` 和 `abdata/chara/` 内的目录。不会复制模型，也不会收录缓存、历史版本和用户导入的原件。生成的 `catalog.json` 中所有路径均相对于 `SSS/abdata/`，`files.csv` 每行对应一个去重后的实际文件。
