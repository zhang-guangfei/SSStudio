# 默认设置

修改后刷新开发预览，新建内置 00 号查看效果。已保存的角色会优先恢复自己的设置。修改运行包指针后需重启服务。

| 目标 | 配置与含义 |
| --- | --- |
| 起始人物 | [character.json](Character/0000/character.json) 中 coordinate 选择常服 0、职业装 1 或泳装 2。cheekId 为新建时的腮红款式。style 可选 svs 或 mtoon |
| 原始参数、网格和贴图 | [runtime.json](Character/0000/runtime.json) 引用已校验的装配包，预设和发型来自资产工具。用工具重建，避免直接编辑摘要 |
| 身体调节 | [body-curves.json](Character/0000/body-curves.json) 保存原始绑定识别数据和 25 档曲线增量。用[校准表工具](../Tools/Builtin/body-curves.cjs)从已登记的运行包与源曲线生成，保留角色卡中的原始数值 |
| 着装名称 | [outfits.json](Coordinate/outfits.json) 按原卡的 0、1、2 顺序定义菜单名称和图标。更换衣物请在编辑器操作 |
| 衣柜套装 | [wardrobe-outfits.json](Character/0000/wardrobe-outfits.json) 包含 90 套主款、5 个特色变体及其试穿图。在「服装部件 → 套装」按名称或编号查找。原版女装私服001 至私服010 在「日常」中连续排列，搜「私服」可查看全部十套。搜「变体」或「配饰」可筛选对应搭配。更新方式见[套装目录](../Tools/Builtin/README.md#套装目录) |
| 相机 | [default.json](Camera/default.json) 中 fov 是垂直视野角，frontPitch 是全身正面俯角，单位为度 |
| 灯光和后处理 | [SVS 光照](Lighting/svs.json) · [后处理](System/render.json)。主光方向从登记的摄影棚数据计算 |
| 摄影棚 | [默认主题](Studio/default.json) 从[已注册主题](../Core/Renderer/Lighting/studios.mjs)选择，已记住的本机主题优先 |
| 表情和动作 | [中性表情](Expression/neutral.json) · [眉眼口开闭通道](Expression/patterns.json) · [动作登记](../abdata/source/manifests/poses-0000.json) · [待机动作](Motion/idle.json)。系统减少动态效果时不自动播放待机 |

这里保存新建角色时的选择和默认值。角色卡的 97 项参数与三套原装搭配仍由同一份运行包和底卡提供，避免编辑两份数据造成差异。
