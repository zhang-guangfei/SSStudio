# SSStudio 打包与发行（v1.12.3）

[返回项目](../README.md) · [自动化测试](../Tests/README.md) · [Windows 用户说明](Windows/QUICKSTART.md)

日常开发请双击 `SSS/启动开发版.cmd`。需要发版时双击本目录的 `打包向导.cmd`，输入数字后按回车。**第 7 项只检查，不生成发行文件。** 首次使用请安装 Node.js 22.12 或更新版本，并在项目根目录运行 `npm.cmd --prefix SSS ci`。

## 选择目标

所有输出都在本目录的 `Releases/v版本号/` 下，版本号读取自 [SSS/package.json](../SSS/package.json)。重新生成同一版本会更新对应文件。

| 编号 | 目标 | 主要输出 |
| --- | --- | --- |
| 1 | 网页部署版 | `Site/` 整个目录。使用静态服务器，以 HTTPS 或 localhost 打开 |
| 2 | 单文件离线网页 | `Web/index.html`，在本地双击打开 |
| 3 | Windows 便携版 | `Windows/charaAuto-0000-Windows.zip`、展开版 `Windows/SSS/` 和含内置 00 号的 `Web/index.html` |
| 4 | Windows 空库版 | `Windows/SSS.zip`、展开版 `Windows/Empty/` 和空库 `Web/index.html` |
| 5 | 独立资产转换工具 | `Tools/SSS-离线工具.zip` |
| 6 | 全部目标 | 部署版、内置人物单文件网页、两种 Windows 版与转换工具 |
| 7 | 打包前检查 | 在内存中检查前端编译、已登记资产、C# 源码及转换工具的依赖，解析发行脚本 |
| 0 | 退出 | 无写入 |

第 2、3、4、6 项共用一个单文件网页路径。若两种网页都要保留，请在覆盖前另存旧版。浏览器使用 IndexedDB，地址变化可能无法访问原存档。迁移人物请导出完整移交包。

## 体积与资源加载

v1.12.3 在线版先并行读取编辑器、人物基础包和 SVS 贴图。新建人物只预取当前常服和发色所需的部件，切换搭配或打开已有角色时再按引用读取其他资源。启动资源逐个校验 SHA-256，优先复用已验证的浏览器缓存。欢迎页显示进度和预计剩余下载时间。

站点构建后，在项目根目录运行 `node Tests/Performance/payload.cjs --site` 核对清单、脚本校验值和资源内容，运行 `node Tests/Performance/startup.cjs site --site` 检查初次访问的请求，再运行 `node Tests/Performance/site-progress.cjs` 验证限速、缓存复用、失败重试和首帧完成时机。

v1.12 个人版保留完整衣橱。Windows 和单文件网页共用按摘要登记的资源。缩略图、身体彩绘、肉感图层和衣物辅助图按需加载。部分纹理按原始字节无损压缩，解压后仍按原卡引用的摘要校验。单文件网页将扩展文件分块写入 HTML，选款时才解码对应数据。Windows 版和网页部署版从 `app/library/` 按需读取文件。请完整解压 Windows ZIP 或完整复制 `Site/`，保留目录结构。静态服务器需允许同源读取 `.bin`、`.png` 和 `.mp3`，建议对 HTML、JS 和 CSS 开启 gzip 或 Brotli，只对文件名含完整内容摘要的静态资源启用长期缓存。部署目录专用于生成物，重新打包会移除过期的哈希文件。不要放入个人资料。

历史实测数据和复测方法见[本地发行与性能复测](../Docs/Development/DELIVERY-PERFORMANCE.md)。

## 维护与自动化

[GitHub Pages](https://zhang-guangfei.github.io/SSStudio/) 使用 `gh-pages` 分支根目录。更新时先运行 `npm.cmd --prefix SSS run build:site`，仅将当前版本的 `Site/` 目录内容和空的 `.nojekyll` 文件放在发布分支。保留文件的原始字节，避免换行转换令脚本校验失效。源码与构建输入保存在 `main` 分支。

在项目根目录执行 `node Packaging/cli.cjs --check` 等同于第 7 项。也可只检查一种目标，例如 `node Packaging/cli.cjs site --check`。发版时才去掉 `--check`。六个发行目标依次为 `site`、`web`、`windows`、`empty`、`tools`、`all`。

- [路径定义](paths.cjs) 与测试工程共享。构建脚本只写入相应版本的发行目录。旧工程备份位于本机 `Archive/`，构建不会读取。
- [网页构建](Web/build.cjs) 的两个独立目标都可脱离 Windows 启动器运行。部署版支持站点子目录。
- [Windows 构建](Windows/build.cjs) 需要 Windows PowerShell 5.1 和 .NET Framework 4.x。脚本编译[启动器](../SSS/Core/Platform/Windows/)，运行 `--verify`，再按[文件清单](Windows/release.ps1)创建 ZIP 并逐项核验。ZIP 只创建空的用户目录，不复制开发机的用户资料。
- [转换工具打包](Offline/package.mjs) 读取 [AssetPipeline](../SSS/Tools/AssetPipeline/)，打包后校验 ZIP 中每个文件的摘要。

打包前检查不会运行已发行程序，也不会写出或解压 ZIP。正式发版后还需运行相应的发行验收测试。展开版用于验收，分发请使用已校验过的 ZIP，避免把本地运行后产生的存档交给其他人。
