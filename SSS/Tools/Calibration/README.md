# 来源校准数据

这些文件随正式工具维护。重新转换素材时通过命令行指定源工程。日常调用无需访问研究工作区。

| 文件 | 作用 |
| --- | --- |
| `references.json` | Unity 预制体引用索引。提供材料引用、渲染器与尺寸等信息，供 `Builtin/source-rig.py` 和 `Builtin/handoff.cjs` 读取 |
| `api.json` | 当前使用的字段与枚举快照，供饰物挂点和角色卡互通检查读取 |
| `export_glb.py` | 读取 Unity 预制体、网格、骨骼和形变数据。需要 NumPy 和 UnityPy |
| `audit_catalog.py` | 读取角色款式目录对应的四字段数据表 |
| `audit_cards.py` | PNG 和 MessagePack 角色卡读取与重组，需要 msgpack |

来源分别是 SVS 引用表、编辑器字段表及早期模型与卡片研究。这里仅保留工具实际调用的模块接口，原有实验命令留在研究资料中。
