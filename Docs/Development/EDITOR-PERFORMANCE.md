# charaAuto 编辑器性能与服装显示

本轮以[上一次相机优化](CAMERA-PERFORMANCE.md)交付的页面为基线。实际测量使用同一台 RTX 4080 SUPER、Chrome 159.0.8154.113 无头模式、ANGLE Direct3D 11、离线本地文件。内置 00 号默认常服、SVS 校准光、4× MSAA、Beautify 和原始画布尺寸保持不变。

## 哪些地方最耗时

| 项目 | 本轮优化前 | 本轮优化后 |
| --- | ---: | ---: |
| 冷启动至页面就绪，单次 | 10.28 秒 | 7.89 秒 |
| 面部滑块输入处理均值 | 18.74 ms | 3.00 ms |
| 身体滑块输入处理均值 | 20.21 ms | 2.98 ms |
| 光源方位输入处理均值 | 18.68 ms | 0.37 ms |
| 身体输入到下一次帧回调均值 | 28.70 ms | 9.01 ms |
| 身体输入到下一次帧回调 P95 | 35.20 ms | 10.00 ms |
| 切职业装、泳装、常服，首轮三次均值 | 775.20 ms | 530.53 ms |
| 同顺序再切两轮，六次均值 | 634.50 ms | 83.30 ms |

[编辑基线](../../Tests/Reports/sss/0000/editor-performance/before.json) · [当前数据](../../Tests/Reports/sss/0000/editor-performance/after.json)

测试窗口为 1600 × 1000。每个滑块分三次扫描，每次剔除前两个样本，保留 45 个输入。每次触发真实页面的 input 事件后等待下一次动画帧，再发送下一个值。换装从点击起计时，包含等待编辑器可用和下一次回调。数值包含主线程等待，与屏幕实际显示延迟会有差异。首次切到职业装和泳装分别花了 685 和 820 ms。首次加载受驱动编译缓存和浏览器存储状态影响，单次结果仅供参考。

- 拖身体滑块时，整份装配单深拷贝与 JSON 序列化合计 15.07 ms，占原输入处理的约 75%。现在只复制数值或灯光块，曲线、部件与其他未改数据沿用上一份快照。撤销按一次拖动记录，复位会重新判断未保存状态。完整导入和导出继续校验整份装配单。
- 调光时仅更新灯光与材质。改体型时跳过材质重建。关节索引用于曲线求值，光向、姿势、遮挡和透明度变化按对应依赖刷新阴影。
- 换装时重复解析、解码和创建渲染资源最明显。换回已登记的衣服可以复用已脱离场景的部件、材质、贴图和染色结果。实际装配会复核资源标识、采样设置与骨架，装配失败时保持旧场景。新贴图最多同时解码三张。只缓存已登记的服装，切换基础模型和销毁场景会清理缓存。
- 缓存用内存换响应时间。最多暂存 12 件，按最近使用顺序淘汰。浏览器报告设备内存至少 8 GiB 时，暂存纹理和渲染目标估算预算为 512 MiB，其他情况为 96 MiB。该值不包含全部驱动、解码图像与正在穿戴的衣物，实际内存占用会不同。
- 冷启动单独跟踪 WebGL 调用时，首次读取程序编译日志累计等待约 5.08 秒。等待发生在同步查询位置，也包含之前排队的图形工作。新版本在首次绘制前成批提交头身、衣物和后处理程序，保留编译错误检查。

## 转动视角

| 视口或项目 | 优化前 | 优化后 |
| --- | ---: | ---: |
| 1920 × 1080 窗口，实际画布 1470 × 989，平均帧间隔 | 8.33 ms | 8.33 ms |
| 同窗口绘制回调平均耗时 | 3.90 ms | 3.59 ms |
| 3840 × 2160 窗口，实际画布 2804 × 1711，平均帧间隔 | 8.34 ms | 8.32 ms |
| 同窗口绘制回调平均耗时 | 4.00 ms | 3.72 ms |
| SVS 每帧合并多重采样缓冲次数 | 6 | 1 |
| 每帧 texSubImage2D 调用 | 15 | 0 |
| 每帧绑定帧缓冲次数 | 94 | 69 |
| 默认 SVS 每帧绘制调用 | 50 | 50 |

[1080p 基线](../../Tests/Reports/sss/0000/camera/after.json) · [1080p 新版](../../Tests/Reports/sss/0000/camera/editor.json) · [4K 窗口基线](../../Tests/Reports/sss/0000/camera/after-4k.json) · [4K 窗口新版](../../Tests/Reports/sss/0000/camera/editor-4k.json)

两种窗口分别测 3 × 60、3 × 36 个连续旋转样本。设备已能维持每秒约 120 次回调，平均间隔基本持平。CPU 时间是包含驱动等待的绘制回调墙钟时间。不能据此断言所有设备的帧率。

同一姿势的骨骼矩阵纹理在多次绘制之间复用。编辑器更新姿势版本后会重新计算。Three.js 默认在每个场景绘制结束后合并多重采样缓冲。构建在内存中给该调用增加了一个条件，只有 SVS 连续绘制的中间步骤延后合并。最后一层绘制仍完整合并颜色与深度，供后处理使用。升级 Three.js 时应复核构建匹配和截图。原始 SVS 渲染模块与安装的 Three.js 文件均未改写。

## 阴影、描边和下摆

![52 号衬衫清晰阴影](../../Tests/Reports/sss/0000/editor-performance/shirt-52-sharp.png)
![52 号衬衫描边宽度 3](../../Tests/Reports/sss/0000/editor-performance/shirt-52-outline-3.png)

1. 衣物原先已有局部四级联投影，清晰与模糊切换只影响投影过滤，布料表面的主明暗由固定渐变图决定。新版让清晰、模糊、柔和、无阴影及浓度和阴影色控制衣物表面。现已根据 [mt_ramp 映射表](../Shaders/SVS-RENDER.md) 同步皮肤、面部、原配头发与服装，新预设默认清晰阴影。衣物之间的互投影仍有待校准。
2. 身体原先缺少额外的描边绘制。现在根据身体的表达、细节及凹陷遮罩生成蒙皮轮廓，保留原线色和深度遮挡。宽度为 0 时身体不增加绘制，正值增加一次绘制。服装同时修正最大宽度下透明度越界导致的白边。正式页面测试从 0 调到 1、3 再返回 0，前臂和衣服边缘均随线宽变化并精确恢复，内衬 450 个暗色采样始终保留。
3. 52 号安保衬衫和 19 号长袖衬衫原来固定使用内扎下摆。隐藏或卸下外层裤裙时，原先向内收紧的下摆会和腹部相交。现在自动切到已登记的 out1 外摆，穿回外层裤裙恢复内扎下摆，内搭下装可以保持显示。保留共享骨架和材质，GLB 与 OBJ 导出使用当前下摆。另一个 out2 外摆依赖未映射的裙骨，本轮未启用。
4. 使用 1 mm 正面采样网格比较蒙皮后前腹与下摆的深度。52 号默认最小间隙 9.81 mm，19 号为 9.13 mm。两件各测试 20 组体型和 9 段现有动作各一个中间帧，最小间隙分别为 8.31 和 7.69 mm。这些是前视方向的采样差值。其他姿势、部位或任意混搭仍可能发生相交。前襟中间自然张开的小 V 形缝隙保留。

[正式页面测量及裁剪图](../../Tests/Reports/sss/0000/editor-performance/editor-shading.json) · [两件衬衫测量](../../Tests/Reports/sss/0000/editor-performance/shirt-fit.json) · [34 件服装检查](../../Tests/Reports/sss/0000/cloth-check/verification.json) · [外摆登记](../../SSS/abdata/source/manifests/shirt-hems-0000.json)

[本轮旧画面摘要](../../Tests/Reports/sss/0000/editor-performance/reference.json)与[当时的检查](../../Tests/Reports/sss/0000/editor-performance/svs-verification-before-ambience.json)对照，22 张视口图中 18 张 PNG 摘要完全相同，包括默认光照、着装、机位、湿润、面部变形和复位。四张手选阴影图按预期改变。整页 UI 截图另存，未计入这 22 张。

## 柔光背景更新

上表记录早期性能优化阶段。默认背景和下颌描边更新后，整帧摘要会改变。[22 张图的前景复测](../../Tests/Reports/sss/0000/ambience/pixels.json)使用保存的旧帧识别背景，再统计 RGB 通道差值超过 10 的像素。八张场景图保留原背景，按整帧检查。默认背景图案在切换时生成，转动机位复用纹理。详情见[背景和描边说明](../Shaders/SVS-RENDER.md)。

## 复测

在 `SSS/` 目录运行。计时测试单独运行，避免其他 GPU 负载影响结果。复测使用新文件名保留发布基线。

```powershell
$env:SSS_GPU='1'
node ../Tests/Unit/documents.mjs
node ../Tests/Collision/garment-cache.mjs
node ../Tests/Collision/shirt-fit.cjs
node ../Tests/Shaders/svs-body-outline.cjs
node ../Tests/Shaders/mtoon-outlines.cjs --all --report
node ../Tests/UI/ambience.cjs
node ../Tests/UI/ambience-preview.cjs
node ../Tests/Rendering/svs-editor.cjs
node ../Tests/UI/ambience-images.cjs
node ../Tests/Shaders/svs-cloth.cjs
node ../Tests/Rendering/editor-shading.cjs
node ../Tests/Performance/editor-performance.cjs current
node ../Tests/Performance/camera-performance.cjs current
$env:CAMERA_WIDTH='3840'
$env:CAMERA_FRAMES='36'
$env:CAMERA_ONLY='1'
node ../Tests/Performance/camera-performance.cjs current-4k
```
