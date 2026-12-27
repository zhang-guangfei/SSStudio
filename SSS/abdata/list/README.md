# 00 号资产目录

按部位打开下方分类表，或使用 Excel 打开[全部款式表](parts.csv)，搜索编号、名称或 Unity 根对象。编号由槽位和款式组成，例如 `front/3` 是 3 号前发。

当前装配有 29 款发件、241 件衣物鞋袜、21 件饰物。分类表还列出颜色、贴图、预设和关闭选项。多条记录可以复用同一文件。

| 分类 | 条目 |
| --- | ---: |
| [身体](../chara/body/README.md) | 27 |
| [头部与面部](../chara/head/README.md) | 42 |
| [眼睛与眉睫](../chara/eye/README.md) | 182 |
| [发型](../chara/hair/README.md) | 57 |
| [服装](../chara/clothes/README.md) | 241 |
| [饰物](../chara/accessory/README.md) | 21 |
| [缩略图](../chara/thumb/README.md) | 340 |

## 其他资源

[角色运行包](../bundles/fc0685296d02317edc58e9c1d19fedbb34d6cb2306c26917e5208eac807f670a.sss.zip) · [部件与配色](../standard/presets/001399ebb1d36db59ca87f5619c8f31a7e026f06187ff43309c2d49aea43154a.json) · [材质包](../material/shaders/23b442fc7dfc815c84179a7eebbcfdcab8a69ed244aed8ff849c2f281448e951.json) · [动作登记](../source/manifests/poses-0000.json) · [音乐](../standard/audio/3466c439bce08202361845fe80913cc53cb97530ad7a983d037a1018033bc264.mp3)

背景图包括 [粉色卧室](../standard/textures/49485ba2d2f97859657aa8749437f56953e7c9a7193c2425d8a62db08786a604.png)、[蓝色卧室](../standard/textures/8511d447b31ebb52eefc97d86c32669d5cc5d08d16a62be6addf4d4a85e5db9a.png)、[商店街](../standard/textures/807661048d610a1e7dd7e251333e314286cf75cbdd48d5cf9ccad84c61df2566.png)、[海滨沙滩](../standard/textures/ea7521cd7b92ea6e2f7a64787c486c786ad9913b7624017c2528407e657de54f.png)、[咖啡馆](../standard/textures/fcf987aa322c236794e6913f6057630d21183b385536e6fb0d913faadb178ef6.png)、[林间神社](../standard/textures/ca84e6fb0ed5ddff86eb3de02f17f6a2fcb84019a8b58f98c5c03ba5dde9dadf.png)。

本表引用 2188 个标准化文件，另有角色运行包和材质包各一份。打开[文件清单](files.csv)按 SHA-256 或用途筛选，程序可直接读取 [catalog.json](catalog.json)。所有数据路径都相对于 abdata。

目录由当前登记表生成。在 SSS 目录运行 `node Tools/Library/catalog.mjs --check` 进行只读检查，去掉 `--check` 可重新生成。请勿直接修改生成结果。
