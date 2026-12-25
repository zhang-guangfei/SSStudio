# abdata · 正式资产库

内置资源与用户导入的原件分开保存。以下位置都相对于程序目录。Windows 版将个人资料写入同级的 `UserData/`。开发网页和单文件网页使用浏览器 IndexedDB，迁移单个角色可导出「完整移交包」。

## 查找 00 号资产

打开[中文目录](list/README.md)按部位和编号查找模型、预览图和来源。也可以在[文件清单](list/files.csv)按用途或 SHA-256 筛选。当前使用的运行包由[内置版本指针](../DefaultData/Character/0000/runtime.json)选择。

[标准化资产来源](source/README.md) · [生成和核对方法](../Tools/README.md)

## 资产从哪里来

| 目录 | 用途 |
| --- | --- |
| `abdata/source/manifests/` | 转换来源、编号、文件摘要和工具记录。重新转换时仍需保留对应的源工程 |
| `abdata/standard/` | GLB、纹理、材质、骨架、形变、表情、动作和预设。标准化文件可按内容复用 |
| `abdata/bundles/` | 自包含的 `.sss.zip` 运行包，可导入另一份应用 |
| `abdata/material/shaders/` | 已登记的材质输入包。着色器程序在开发工程的 `Shaders/` |
| `abdata/registry/` | 发布版本、当前版本指针、资产编号、来源与依赖关系 |
| `abdata/reports/` | 离线转换结果、校验报告、图像对照和失败记录 |
| `abdata/plans/` | 目录规范和空库需求单，实际部件以当前选定版本为准 |

用离线转换工具时将 `--library` 指向 `abdata/`，再在 charaAuto 中选择「导入 → 打开本机发布版」。发布版本用 64 位十六进制摘要标识，人物编辑版本用 32 位十六进制编号标识。切换发布版本会保留已保存的人物。

## Windows 版的个人资料

| 目录 | 用途 |
| --- | --- |
| `UserData/library/sources/` | 通过应用导入的原件。相同内容和格式只存一份 |
| `UserData/library/records/` | 对应的结构、字段与预览记录 |
| `UserData/library/assemblies/0000/` | 人物的装配历史和当前版本指针 |
| `UserData/library/characters/0000/` | 可选起始文件与个人默认版本指针 |
| `UserData/chara/female/` | 每个保存版本对应的 PNG 角色卡 |

在「导入」中选择「批量登记资产」，或直接装入模型。只复制文件到 `sources/` 无法建立登记记录。OBJ 仅支持多边形几何体及其坐标等数据。

「导入 → 默认人物」将选择的版本写到 `UserData/library/characters/0000/default.json`。没有指定版本时，Windows 版会检查同一目录的 `default.glb` 或 `default.sss.zip`。两者只能选一个。前者需自包含贴图，后者为 SSS 运行包或完整移交包。启动优先恢复已保存角色。

## 备份与检查

先关闭托盘中的 charaAuto，再同时备份 `abdata/` 和 `UserData/`。不要直接改写版本指针。选择「完整移交包」可以单独备份一个角色及其所需原件。

使用 `charaAuto.exe --verify` 检查程序文件、当前发布版运行包、资产原件、版本链和角色卡。离线工具的 `verify` 还会检查标准化文件及转换报告。
