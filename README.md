# SSStudio · CharaAuto v1.12.3

[在线使用 CharaAuto](https://zhang-guangfei.github.io/SSStudio/) · [本机预览](http://127.0.0.1:8888/) · [更新日志](CHANGELOG.md)

首次打开在线版可能需要几分钟。欢迎页显示启动进度和预计剩余下载时间，再次访问会优先复用已缓存的资源。

网页版在浏览器本地保存角色。在线版和本机预览的存档相互独立，迁移前请导出完整移交包。

charaAuto 是基于 Three.js 的角色制作工具。你可以组装人物、调整脸型与身体、换装、预览动作和灯光，最后保存角色卡或导出模型。

**打开编辑器**　双击 [SSS/启动开发版.cmd](SSS/启动开发版.cmd)。首次启动会安装开发依赖，建议使用 Node.js 22.12 或更新版本。浏览器会打开固定的[本机预览地址](http://127.0.0.1:8888/)。

## 工作区

| 文件夹 | 从这里开始 |
| --- | --- |
| [SSS](SSS/README.md) | 运行编辑器，查找[人物资产](SSS/abdata/list/README.md)、[默认设置](SSS/DefaultData/README.md)、[着色器](SSS/Shaders/README.md)和功能代码 |
| [Research](Research/README.md) | 查看 SVS 解析资料和独立材质实验室的归档说明 |
| [Tests](Tests/README.md) | [快速测试](Tests/一键快速测试.cmd) · [完整测试](Tests/一键完整测试.cmd) · [查看测试报告](Tests/查看测试报告.cmd) |
| [Packaging](Packaging/README.md) | [打包向导](Packaging/打包向导.cmd)的第 7 项只做检查。正式发行文件按版本号存放 |
| [Docs](Docs/README.md) | 阅读[架构](Docs/Architecture/ARCHITECTURE.md)、[开发手册](Docs/Development/DEVELOPMENT.md)、[引擎接口](Docs/Engine/ENGINE.md)和[开发计划](Docs/Roadmap/PLAN.md) |

双击入口请在本机文件资源管理器中使用。在 GitHub 上点击链接只会显示脚本内容。

![charaAuto 角色制作](Docs/UserGuide/charaAuto.png)

## 日常使用

- 新建内置 00 号时默认穿常服，使用 SVS、校准光和「Google · 晴朗晨光」。若启动时恢复了上次的角色，先保存编辑，再选择「导入 → 载入内置 00 号」。
- 左侧选择面部、身体、发型、服装或饰物。右上角「预览设置」可调整表情、动作、光照和摄影棚。「设置 → 高级工具」提供装配与材质检查。
- [款式总表](SSS/abdata/list/parts.csv)可用 Excel 打开。通过编号在[文件清单](SSS/abdata/list/files.csv)中查找模型和贴图。内置 00 号的 97 项参数包括 51 项面部曲线、40 项身体曲线重定向及 6 项近似字段，详见[引擎说明](Docs/Engine/ENGINE.md)。
- 开发网页的存档在当前浏览器的 IndexedDB，按地址和端口隔离。换设备前导出「完整移交包」。Windows 版需备份运行目录里的整个 [UserData](SSS/UserData/README.md)。

## 开发与归档

在仓库根目录运行以下命令。首次安装用第一行，日常预览用第二行。前端代码改动后刷新网页，替换内置资产后重启服务。

```powershell
npm.cmd --prefix SSS ci
npm.cmd --prefix SSS run dev
```

验收时可在另一窗口执行以下命令。

```powershell
npm.cmd --prefix SSS test
npm.cmd --prefix SSS run test:full
npm.cmd --prefix SSS run assets:check
npm.cmd --prefix SSS run pack:check
```

开发、快速测试和打包前检查不依赖原游戏或研究目录。重新转换 Unity 素材时需要另外指定源文件。历史资料与当前依赖的划分见[工作区迁移说明](Docs/Architecture/WORKSPACE.md)。

`.gitignore` 排除个人数据、临时结果和本地实验室，`.gitattributes` 约定换行与二进制处理。新增模型或贴图后请核对资产登记表和 Git 文件清单，避免遗漏摘要校验所需的文件。
