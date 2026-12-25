> 历史研究记录。旧版程序已移除。当前操作请看[新版说明](../../../README.md)。

# 数据读写与编辑模型回归记录

> 第一、二阶段历史记录。当前版本只提供三维预览，测试方法与数据见[第三阶段记录](stage3.md)。

**2026-12-22，四项主测试全部通过。** 读取 40 张女性人物卡和 125 张女性搭配卡，回读 740 份临时输出，165 个源文件逐字节保持原样。所有 97 个形状参数均通过单项改写与整批回读。另测得 66 项会改变二维示意图。

本次仅使用原厂 `DefaultData` 四组目录中的女性 PNG。没有启动游戏、浏览器或读取用户存档。文件读写测试只能回答编辑器改动了哪些字节。游戏能否载入及再次保存，见[两组实机复核](roundtrip.md)。本页的 165 张卡和 740 次回读均不计入实机样本数。

## 测试结果

| 检查 | 实测结果 | 检查方法 |
| --- | --- | --- |
| 文件读写 | 165 张空操作、全值原样写回、批改后恢复三组比较各通过 165 次 | 逐字节对照输入，分别改变每个可写值，检查修改位置与差异字段 |
| 姓名与块偏移 | 40 张人物卡 × 6 种改名共 240 次还原通过，另有 80 次原值写回、40 次先改形状再改名 | 姓名增、减、等长分别 120、80、40 次。块目录编码长度增加 114 次、缩短 4 次，均验证后续块位置和总长度 |
| 文档模型 | 19 组、97 项映射通过。165 次组合编辑、结果校验、原件差异识别、批量恢复均通过 | 比较重新打开的数值和文件字节。复核完整及增量预设、合并拖动、取消、撤销、重做、300 条历史限额与保存状态 |
| 独立解析 | Node.js 输出、Python 回读 740 次，差异字段与预期全相符，165 个源文件复读一致 | Node.js 写出器比较文档 API 与直接写出的数据。Python 用 msgpack 独立定位字段、核对精度和目录偏移，并比较其余全部字节 |

### 实际覆盖范围

- 40 张人物卡各含 3 套搭配，125 张独立搭配卡各含 1 套。合计 245 套、7,840 个槽位，每套含 8 件衣物、20 个饰品位和 4 个头发位。槽位数是结构读取量。
- 逐项改写共 **5,908 次**，包括 3,880 次形状、68 次已有覆盖值和 1,960 次开关。形状中有 240 次独立标量，覆盖值中有 12 次负编号键。这两项已包含在各自小计内。独立解析的整批改写得到相同计数。
- 形状包含面部 53 项和身体 44 项。4 张人物卡的面部数组长度为 51，36 张长度为 52。第 52 个数组元素用途待确认，未计为可写参数。含该元素的 36 张卡在 216 份编辑器输出中均保留原始字节。全部 240 份人物卡输出均保留原 `Status` 块。
- 模型在有两个覆盖来源的合成冲突中返回未决结果。本次单条覆盖改写只覆盖原有记录，没有验证新增覆盖、改变槽位或游戏内冲突优先级。

### 740 次回读如何计数

| 顺序 | 操作 | 人物卡 | 搭配卡 |
| --- | --- | ---: | ---: |
| 1 | 原值复制 | 40 | 125 |
| 2 | 改一项形状或开关 | 40 | 125 |
| 3 | 继续改完其余形状、覆盖值与开关 | 40 | 125 |
| 4 | 延长姓名 | 40 | 0 |
| 5 | 缩短姓名，并恢复一项独立身体参数 | 40 | 0 |
| 6 | 恢复原值并核对原始文件 | 40 | 125 |
| **合计** | **同一张卡逐轮编辑** | **240** | **500** |

每一轮都从上一次输出继续，比较基准始终为最初原件。跨语言测试仅在游戏目录外的系统临时目录写入并清理副本，其他三项主测试在内存中编辑。

### 拒绝错误输入

| 检查层 | 预期拒绝且实际拒绝 |
| --- | --- |
| 文件读写 | 1,235 个异常输入，44 个无效写入请求。包括截断、版本不符、偏移异常、越界写入及篡改原件 |
| 姓名 | 29 个无效姓名或改名请求，另拒绝向搭配卡写姓名 1 次 |
| 文档模型 | 51 次无效操作均未改变文档、拖动状态或重做记录 |
| Python 独立解析 | 4 次内存扰动均被识别，分别涉及外层 PNG 校验值、第 52 个面部元素、状态块与越界形状 |

以上为合成反例的检查次数，原厂样本均成功读取。

## 复现主测试

从包含 `studio` 的目录执行 PowerShell。实测环境为 Windows、Node.js 22.22.0、uv 0.11.19。前三项无需外部依赖。最后一项由脚本声明 Python ≥ 3.10、msgpack 1.2.4，`--offline` 需要本机已有相应缓存。样本总数和两种面部布局的数量均为明确断言，其他版本或增删过样本的目录可能触发断言。

```powershell
$game = 'E:\ILLGAMES\SamabakeScramble'
foreach ($name in 'codec','profile','model') {
    node "studio/tests/$name.cjs" $game
    if ($LASTEXITCODE -ne 0) { throw "$name failed" }
}
uv run --offline --script studio/tests/interop.py --game $game
if ($LASTEXITCODE -ne 0) { throw 'interop failed' }
```

另以两个不同面部数组长度的人物样本及一个搭配样本进行同文件对照。三次均返回 `identical: true`、`changed: []`，面部数组长度依次为 51、52、无。下列 `--expect` 后留空要求差异集合为空。

```powershell
foreach ($name in 'chara/female/SV_F_009','chara/female/SV_F_000','coordinate/female/cyberset') {
    $card = Join-Path $game "DefaultData/0/$name.png"
    uv run --offline --script studio/tests/interop.py --pair $card $card --expect
    if ($LASTEXITCODE -ne 0) { throw "$name failed" }
}
```

## 二维示意图的单项响应

旧版示意图函数曾做独立的内存检查。该函数已退出发布包，下方命令仅供留存旧版源码时复核。固定其余参数为 0.5，每次只切换当前项为 0、0.5、1。去除每次绘制自动递增的 SVG 标识，比较同一项三个结果。291 次输出均有 SVG 外层标签，未发现 `NaN`、`Infinity` 或 `undefined`。各参数是否引发字符串变化与程序的 `mapped` 标记全部相符。此检查未评估浏览器实际绘制、视觉幅度或原游戏三维形变精度。

| 区域 | 可编辑 | 示意图随值变化 | 示意图不随值变化 |
| --- | ---: | ---: | ---: |
| 面部 | 53 | 45 | 8 |
| 身体 | 44 | 21 | 23 |
| 合计 | 97 | 66 | 31 |

示意图未体现变化的项仍参与编辑和副本校验。面部编号为 `1, 4, 7, 10, 12, 15, 17, 32`。身体编号为 `-4 至 -1, 3 至 13, 15, 17, 19, 21, 23, 25, 27, 34`。

```powershell
node --check studio/js/figure.js
@'
const {params}=require('./studio/js/fields.js');
const {draw,mapped}=require('./studio/js/figure.js');
const assert=require('node:assert/strict');
const values=new Map(params.map(p=>[p.key,0.5]));
const changed={face:0,body:0},fixed={face:0,body:0};
let calls=0;
for (const {key,area} of params) {
  const svg=[0,0.5,1].map(v=>{
    values.set(key,v);
    const result=draw(area,values,key).replace(/ssfig\d+-/g,'ssfig-');
    assert(/^<svg\b[^>]*>.*<\/svg>$/s.test(result));
    assert(!/NaN|Infinity|undefined/.test(result));
    calls++;
    return result;
  });
  values.set(key,0.5);
  const differs=new Set(svg).size>1;
  assert.equal(differs,mapped(key),key);
  (differs?changed:fixed)[area]++;
}
console.log({calls,changed,fixed});
'@ | node
```
