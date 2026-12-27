# SSS · charaAuto v1.12

当前版本为 **v1.12**。日常验收以本机 `http://127.0.0.1:8888/` 的人工视觉审查为主。

[返回工作区](../README.md) · [启动开发版](启动开发版.cmd) · [人物制作手册](../Packaging/Windows/QUICKSTART.md) · [常见开发操作](../Docs/Development/DEVELOPMENT.md)

在 Windows 上双击「启动开发版」。首次启动需要安装 Node.js 22.12 或更新版本。预览窗口开着时可以刷新浏览器查看修改，结束后在控制台按 Ctrl+C。开发预览固定使用 8888 端口。重复启动会复用已有预览，其他程序占用该端口时会提示错误。

| 想做什么 | 打开哪里 |
| --- | --- |
| 调整默认穿搭、视角、摄影棚或打光 | [DefaultData](DefaultData/README.md) |
| 搜索发型、服装、饰物和贴图 | [abdata 分类目录](abdata/list/README.md) · [Excel 款式表](abdata/list/parts.csv) |
| 改捏脸、身体参数或衣物避让 | [Core/Engine](Core/Engine/) 下的 [Face](Core/Engine/Face/)、[Body](Core/Engine/Body/)、[Parameters](Core/Engine/Parameters/) 和 [Collision](Core/Engine/Collision/) |
| 改面板、按钮、主题或欢迎页 | [Core/UI](Core/UI/) 按菜单分类。通用布局在 [Layout](Core/UI/Layout/)，滑块和选择器在 [Components](Core/UI/Components/) |
| 改着色器 | [Shaders](Shaders/README.md) |
| 改镜头、灯光、场景和材质调度 | [Core/Renderer](Core/Renderer/) |
| 导入导出角色卡、模型和移交包 | [Core/IO](Core/IO/) |
| 接入自动捏人流程 | [Core/Automation](Core/Automation/) · [独立引擎接口](../Docs/Engine/ENGINE.md) |
| 备份或恢复个人资料 | [UserData](UserData/README.md) |
| 转换与检查模型 | [Tools/AssetPipeline](Tools/AssetPipeline/README.md) · [内置 00 号](Tools/Builtin/README.md) |

开发服务在 [dev.cjs](dev.cjs)，[editor-inputs.cjs](editor-inputs.cjs) 负责校验并载入登记过的资产。[package.json](package.json) 统一维护命令，测试与发行脚本分别在工作区根目录的 [Tests](../Tests/README.md) 和 [Packaging](../Packaging/README.md)。
