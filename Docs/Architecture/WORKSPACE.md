# SSStudio 工作区迁移对照

[工作区](../../README.md) · [工程架构](ARCHITECTURE.md) · [测试说明](../../Tests/README.md) · [发行说明](../../Packaging/README.md)

| 旧位置 | 现位置 |
| --- | --- |
| `atelier/src` | [SSS/Core](../../SSS/Core/) 按人物引擎、场景、界面、存储和模型交换分类 |
| `atelier/src/svs`、`mtoon.mjs`、公共着色代码 | [SSS/Shaders](../../SSS/Shaders/README.md) 和 [Core/Renderer](../../SSS/Core/Renderer/) |
| `atelier/art/welcome` | [立绘](../../SSS/abdata/custom/welcome/guide.png) 与 [语音](../../SSS/abdata/sound/voice/greeting.wav) |
| `atelier/builtin/runtime.json` | [默认人物运行包指针](../../SSS/DefaultData/Character/0000/runtime.json) |
| `atelier/builtin`、`offline` 和 `library` | [SSS/Tools](../../SSS/Tools/) 的 Builtin、AssetPipeline 和 Library |
| `atelier/local` | [Windows 启动器](../../SSS/Core/Platform/Windows/) 和 [Windows 打包工具](../../Packaging/Windows/) |
| `SSS/samabaka资产库` 内的原始文件、标准化资源和运行包 | `SSS/abdata/source`、`standard`、`bundles` 与 `material/shaders` |
| 旧资产库的 sources、records、assemblies、characters | [SSS/UserData](../../SSS/UserData/README.md) 下的 library，原件和编辑记录需要一起迁移 |
| `research`、`StylizedPBR` | [Research](../../Research/README.md) 下的 SVS 和 StylizedPBR |
| `output/archive/StylizedPBR` | 本地 `Research/StylizedPBR/Archive` |
| `atelier/tests`、`output/sss` | [Tests](../../Tests/README.md) 和本地 `Tests/Reports/sss` |
| `atelier/build.cjs`、旧发行目录 | [Packaging](../../Packaging/README.md) 按目标分组，产物写入 `Releases/v版本号/` |
| 根目录 `index.html`、`SSS/app`、`SSS/assets`、旧启动器 | 本机备份 `Packaging/Archive/legacy`。不会被开发服务或发行脚本选中 |

## 本机数据和恢复

网页开发存档仍按浏览器地址隔离。旧单文件页面的独有存档可能要求原来的文件地址才能看到。这时先关闭页面，确认工作区根目录没有同名文件，将 `Packaging/Archive/legacy/index.html` 临时复制回原来的根目录，用原浏览器打开并导出「完整移交包」，再导入开发版。备份网页本身不包含浏览器里的个人存档。

Windows 版迁移见[使用指南](../../Packaging/Windows/QUICKSTART.md)。旧程序的备份用于追溯旧构建，当前用户文件独立放在 UserData。使用过自定义资产时，需一起备份用户库和自己的发布库。

## 验收

- 不带 Research、历史报告、用户数据或发行包，单独安装 SSS 的锁定依赖。运行快速测试、资产校验和打包检查。
- 用完整测试验证参数、变形、遮挡、欢迎页、相机、着色器、GLB 和角色卡。发行验收留到实际打包时执行。
- 通过 `npm.cmd --prefix SSS run assets:verify:0000` 在内存复算原始人物。旧运行包保留了历史背景标识 `mist`。新建界面通过[主题默认值](../../SSS/DefaultData/Studio/default.json)选择 `google`。两者会影响重建后的摘要。
- 迁移前提交号、根目录清单、输入文件摘要和路径表位于本机 `Tests/Reports/workspace/`。这些清单只用于追溯，不能代替个人存档备份。
