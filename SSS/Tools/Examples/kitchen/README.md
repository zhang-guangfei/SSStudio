# 晨间烘焙 · Three.js 角色动画

[离线交互页](../../../../Tests/Reports/sss/kitchen/index.html) · [竖屏短片](../../../../Tests/Reports/sss/kitchen/morning.mp4) · [成片截图](../../../../Tests/Reports/sss/kitchen/cover.png)

本例使用 [charaAuto 00 号 GLB](../../../../Tests/Reports/sss/0000/charaAuto-0000.glb)，以厨房参考图的柔和光影和人物造型为目标，编排了 8 秒的单人动作。全部画面来自 Three.js r180。打开本机 HTML 即可播放，页面自带模型、渲染代码和场景，不需要网络或 MAGI 2 服务。示例独立于角色编辑器，不读写存档。

## 看材质差异

用 Chrome 或 Edge 打开交互页，需要 WebGL 2。拖到约 4 秒，按 B 看人物脸颊、鼻下和头发，再按 C 放大。按 S 可保存不带控制条的 PNG。按空格或点击画面恢复播放。F 切换全屏。

| 操作 | 观察内容 |
| --- | --- |
| B 切换基础和成片 | 基础保留原 GLB 的材质与法线，成片启用角色材质调整、局部法线修正和镜头后期。两种模式共用运动、机位、灯光、帽子和围裙 |
| C 切换运镜、近景和侧面 | 看低头时的发影、抬头时的表情和双手与道具的相对位置 |
| 拖动时间轴 | 约 2.3 秒开始抬眼，3.4 秒看向镜头，4.6 秒闭眼微笑，随后低头继续搅拌 |

## 实现

| 源码 | 可调整的内容 |
| --- | --- |
| [main.mjs](main.mjs) | 模型加载、环境贴图、主光、轮廓光、VSM 阴影、相机和播放控制 |
| [wardrobe.mjs](wardrobe.mjs) | 保留手绘眼睛，混合脸部法线，改写皮肤漫反射，给头发叠色，给衣袖加条纹。自定义着色器依赖 r180 的着色器片段 |
| [actor.mjs](actor.mjs) | 用时间直接计算事件和骨骼姿态。先求打蛋器轨迹，再以握点和碗沿为目标求解双臂。眨眼和微笑使用面部形态键 |
| [clothing.mjs](clothing.mjs) | 用曲面、旋转体和管线制作帽褶、围裙、金属环和煎蛋贴布，绑定到头和脊柱 |
| [kitchen.mjs](kitchen.mjs) | 碗的中心位置、打蛋器几何和随搅拌节奏变形的面糊表面 |
| [room.mjs](room.mjs) 和 [props.mjs](props.mjs) | 橱柜、器皿、绿植、台面、木纹和静态几何合批 |
| [lens.mjs](lens.mjs) | 由深度缓冲估算邻近遮挡和景深，在线性空间完成调色，再做色调映射与输出转换 |

皮肤用包裹式漫反射近似柔光。围裙跟着躯干运动，发梢使用带延迟的旋转。面糊由高度函数驱动。示例没有做完整的次表面散射、布料和流体模拟。双臂误差检查针对设定的握点，不能证明每根手指全程都与物体精确接触。

## 重新构建和检查

使用项目内的 Node.js 22、Three.js 0.180.0、esbuild 和 Playwright。在工作区根目录执行下列命令。交互测试使用本机 Chrome，视频导出还需 FFmpeg 和 libx264。

```powershell
Set-Location SSS/Tools/Examples/kitchen
node build.cjs
node check.cjs --ui 0 2.71 4.65,1 5.04,2 8
node check.cjs --video --cover 3.95 1.74 4.6
```

构建脚本只写入 `Tests/Reports/sss/kitchen/index.html`。检查脚本将检查图写入 `Tests/Reports/playwright/kitchen/`，参数如 `4.65,1` 指第 4.65 秒的近景。视频命令逐帧采样并输出 1080 × 1920、30 fps、8 秒的静音 H.264 文件和封面。可用 WIDTH 和 HEIGHT 环境变量更改输出尺寸，视频需偶数宽高。

更换角色时先核对骨骼名称、局部轴、手指弯曲方向、眼睛 UV 和表情键，再按新体型调整围裙、帽子与台面位置。当前版本使用 00 号角色的具体骨架和服装尺寸。
