# charaAuto 本地发行与性能复测

> 当前版本为 **v1.0**。本轮只维护本机开发预览，不执行打包或发布。以下性能数字是历史记录，用于工程参考，不是本轮验收门槛。

## 历史记录 · 3.2.0 · 241 款服装

| 本机目标 | 文件或目录体积 | 首屏响应正文 | 冷启动中位数 |
| --- | ---: | ---: | ---: |
| 开发预览 | 按需读取 | 67.72 MiB | 3.166 秒 |
| 网页部署版 | 413.64 MiB | 52.80 MiB | 3.390 秒 |
| 单文件网页 | 541.47 MiB | 541.47 MiB | 5.155 秒 |
| Windows 便携版 | ZIP 397.41 MiB，展开 444.52 MiB | 未单独测量 | 未单独测量 |

[启动实测](../../Tests/Reports/sss/0000/performance/startup-wardrobe.json) 使用相同的本机环境，三个新浏览器上下文，新人物按半身取景，测试时启用减少动态效果。首屏数据取三次中位数，背景音乐请求时间会影响统计。单文件版需要一次读取整个 HTML，扩展服装以独立数据块保存。Windows 和静态站点只在选中时读取扩展文件。打包测试比对三种输出的二进制内容，并回读模型和贴图。

从项目根目录运行 `npm.cmd --prefix SSS run bench:startup -- wardrobe` 复测。新增衣物的[逐款测试](../../Tests/Assembly/full-wardrobe.cjs)与[角色卡交换测试](../../Tests/Cards/wardrobe-roundtrip.cjs)独立运行，见[测试入口](../../Tests/README.md)。

## 历史记录 · 3.1.0 · 原 34 款服装的优化记录

同一工作区、相同的 00 号人物和常服，同一台 RTX 4080 SUPER，Chrome 159 无头模式，ANGLE D3D11。基线是本轮修改前由相同命令重新生成的个人版。未使用历史发布附件作基线。

### 结果

| 指标 | 优化前 | 最终复测 | 减少 |
| --- | ---: | ---: | ---: |
| 单文件网页 | 189.94 MiB | 149.00 MiB | 21.6% |
| Windows 个人版 ZIP | 121.01 MiB | 109.64 MiB | 9.4% |
| 开发版首屏响应正文合计 | 190.81 MiB | 63.83 MiB | 66.5% |
| 开发版冷启动中位数 | 4.259 s | 3.515 s | 17.5% |
| 单文件网页冷启动中位数 | 4.903 s | 4.405 s | 10.2% |
| SVS 旋转时每帧绘制调用 | 115 | 97 | 15.7% |
| SVS 旋转时每帧 CPU 回调均值 | 4.65 ms | 3.43 ms | 26.2% |
| SVS 旋转时平均帧间隔 | 7.54 ms | 6.93 ms | 8.1% |
| SVS 旋转时帧间隔 P95 | 13.4 ms | 7.7 ms | 42.5% |

网页部署版全目录 118.41 MiB，放在本机服务器的子目录时，默认人物首屏 30 个请求、48.91 MiB，三次启动的中位数为 3.687 秒。切换款式、场景、音乐时还会读取对应资源。开发版首屏为 33 个请求，优化前为 6 个。HTTP 测量使用本机回环，网络延迟和服务器缓存策略会影响线上结果。

启动从页面导航开始，到编辑器完成初始化并接受输入为止。每种目标使用三个全新浏览器上下文，开发服务器在测量前已启动。首屏统计使用 Resource Timing 的 encodedBodySize，不计 HTTP 头。相机测试用 1920 × 1080 窗口、1470 × 989 实际三维画布，关闭自动动作，连续横向旋转 3 轮，每轮 60 帧。帧间隔是浏览器回调间隔，CPU 是提交绘制的回调时间，均不能直接代表 GPU 耗时或输入到显示的总延迟。

### 改动和画质检查

- [渲染场景](../../SSS/Core/Renderer/Scene/stage.mjs)和服装读取装配系统已经更新的骨骼矩阵。展台的投影代理仅参与阴影绘制。升级 Three.js 后需重新检查展台阴影、绘制次数和角色动作。
- [资产打包器](../../SSS/Tools/Builtin/payload.cjs)只处理登记表已校验的文件。GLB 对部分索引、UV 和切线使用可逆字节差分。内置运行包在原 ZIP 外压缩，解码后仍按原清单校验。贴图逐张比较原编码、通道分离和差分的压缩大小。保留透明像素里的 RGB、原始精度和尺寸。
- [默认面部贴图](../../SSS/Tools/Builtin/startup-face.cjs)在构建时生成。启动复用这张贴图，后续编辑仍用动态合成。测试逐字节比对两条路径的 4,194,304 个 RGBA 字节。
- 开发版及部署版通过内容哈希按需取文件。47 张同时使用的 SVS 人物材质共用一个网络请求，每批最多解压 4 张。单文件网页和 Windows 程序仍内嵌全部款式，使用时才解压模型。首次切换需要少量解码时间，生成发行版时也会多做一轮压缩。
- 保留 4× 抗锯齿、12 层 SVS、原有阴影和后处理。以修改前的画布为基准，SVS 正面、斜面、胸像和 MToon 正面、斜面共五个固定视角，最终单文件版的像素差异为零。该检查覆盖默认角色和固定机位。

### 复测

后续正式发版时才运行下列命令。当前 v1.0 只启动本机预览，不生成本地发行文件。

```powershell
npm.cmd --prefix SSS run release:personal
npm.cmd --prefix SSS run build:site
npm.cmd --prefix SSS run test:payload
npm.cmd --prefix SSS run bench:startup -- current
npm.cmd --prefix SSS run bench:camera -- current
npm.cmd --prefix SSS run test:full
npm.cmd --prefix SSS run test:uploaded
```

本机报告可查看[启动基线](../../Tests/Reports/sss/0000/performance/startup-base.json)、[启动复测](../../Tests/Reports/sss/0000/performance/startup-final.json)、[相机基线](../../Tests/Reports/sss/0000/camera/perf-base.json)、[相机复测](../../Tests/Reports/sss/0000/camera/perf-verified.json)和[成品验收](../../Tests/Reports/sss/0000/verification.json)。这些报告保留在本机。
