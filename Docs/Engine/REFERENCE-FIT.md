# 参考图拟合

制作页的「导入 → 参考图拟合」可以用正面或侧面图标记五官、轮廓和身体位置。当前版本由用户或外部程序提供对应点，求解器自动调整一组形态参数。尚未接入自动识图、角色搜索或多视图生成。

## 在制作页使用

1. 载入内置 00 号人物，切换为静止姿势，关闭自动眨眼。试算和标记期间保持相同表情。
2. 载入一张正面图，或鼻尖朝画面左侧的正侧面图。建议使用无明显透视、姿势相近、头部没有歪斜的参考。正面图上的右边对应人物自己的左侧。
3. 先标记头顶和下巴尖。头顶取头骨轮廓，避开发型顶部。可点击「放大面部」继续标记眼角、唇中、鼻尖和下颌。每张手动标注的图片至少需要三个点。标记不准时按下拉框选回原点重新点选，或点击撤销。
4. 若需要，切换到另一张视图继续标点。视图各自估计图像比例与平移，允许不同裁切和分辨率。侧面图有助于约束鼻梁、唇部和下巴的深度。
5. 点击「试算参数」查看拟合前后的均方根误差。绿色实心点为参考标记，橙色空心圈为模型投影。调整标点后需要重新试算。
6. 点击「应用到角色」一次性写入变化，支持撤销。保存角色卡或导出 GLB 仍从制作页的「导出」菜单进行。

「保存标点」下载 JSON，记录标点、相机标定、尺寸和待求参数名。文件不包含参考图本身。可以先导入相同像素尺寸的图片再读入标点，或只导入 JSON 直接求解。图片使用本机浏览器解码，关闭面板后不会写入角色卡。

## 自动化示例

在个人版网页中创建两个独立实例，分别作为目标和候选。下列示例只向求解器提供投影点。第二个模型需要推算目标的两个眼部参数。

```js
const ref = await charaAuto.createCharacter("0000")
const candidate = await charaAuto.createCharacter("0000")
try {
  ref.setParameters({ "face.eyeWidth": 0.84, face31: 0.57 })
  await ref.update()
  const target = {
    views: {
      front: ref.projectLandmarks("front"),
      side: ref.projectLandmarks("side")
    }
  }
  const options = { parameters: ["face.eyeWidth", "face31"], iterations: 8 }
  const dry = await candidate.fitReference(target, { ...options, apply: false })
  if (dry.errorMm < dry.initialErrorMm) {
    const fit = await candidate.fitReference(target, options)
    console.log(fit.values, fit.trace)
    const card = await candidate.exportCard()
    const glb = await candidate.exportGLB()
  }
} finally {
  candidate.dispose()
  ref.dispose()
}
```

`fitReference` 要求已调用 `update()` 提交待应用的参数。默认直接应用有改进的解，`apply:false` 只试算。每次求解恢复初始装配后再提交结果，不会把中间迭代快照写入角色。默认参数见 [fit.mjs](../../SSS/Core/Engine/Measurement/fit.mjs) 的 `fitDefaults`。导出的 JSON 若带有 `parameters`，在编程调用中将该数组传入第二个参数。默认迭代上限为 8，可选 1 至 24。默认容差为 0.01 毫米。

只根据测量值推算身高、眼距、肩宽时可以省略图片。

```js
const result = await candidate.fitReference({
  measurements: { height: 1.54, eyeSpacing: 0.085, shoulderSpan: 0.214 }
}, { parameters: ["body0", "face31", "body14"] })
```

测量值以米为单位，沿用 `getMeasurements()` 的定义，还支持 `headWidth`、`headHeight`、`headDepth`。身高取头部和身体网格的联合包围盒高度，不包含头发和鞋。肩距指两个上臂根关节之间的三维距离，眼距指左右眼睛旋转支点的三维距离。

## 投影坐标与模型适用范围

- `getSurfaceLandmarks()` 返回 42 个固定的表面顶点，包含 `points` 中的世界坐标及 `sources` 中的网格名称与顶点索引。锚点使用蒙皮与形态键求值后的结果。只支持内置 00 号标准头身拓扑，外部编辑过且摘要不同的模型需要重新登记锚点。
- `getLandmarks()` 仍返回原有的 18 个骨骼枢轴，含义与表面顶点不同。
- `projectLandmarks(view)` 使用与自动化实例 `capture(view)` 相同的 768 × 1024 正交机位。也可传入 `{ scale, origin: [ox, oy] }`。scale 为每米像素数，origin 为世界原点在图上的像素坐标。图像左上角为像素原点。正面投影为 `[ox + scale*x, oy - scale*y]`，侧面为 `[ox - scale*z, oy - scale*y]`。API 另支持 right、left 和 back。
- 每个视图可以只提供一部分 `points`。没有 scale 和 origin 时，优先用同视图的 `anchors` 估算标定，未指定则用所有观测点。也可独立调用 `calibrateView(view, anchors)`。标定至少需要两个分离的对应点，支持正比例缩放和平移，未处理镜像、倾斜与透视。
- 优化器对标准化参数计算有限差分，在 0 至 1 的范围内迭代阻尼最小二乘。只接受误差下降的步长。`initialErrorMm`、`errorMm` 与 `trace` 对应各坐标分量在标定尺度上的均方根误差。零响应参数列入 `unresponsive`。小误差不保证所有参数唯一，例如单张图的相对尺寸不能确定绝对身高。

## 回归检查

在 `SSS/` 目录执行 `node ../Tests/Parameters/fit-reference.cjs`。该测试在离线空浏览器中使用相同的 00 号拓扑产生隐藏真值，覆盖单视图、正侧联合、三项测量值、未知图像比例的两点标定，以及原生卡读回、重放和输入异常。

[拟合实测报告](../../Tests/Reports/sss/0000/automation/fit-reference.json) 的误差只反映上述同拓扑合成基准。手工标记噪声、角色比例和参考图画风会改变实际结果。
