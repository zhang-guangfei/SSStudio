# Shaders · 着色器

主界面提供 SVS 和 MToon。[名称与旧模式映射](Registry/styles.mjs)可由角色卡解析器单独加载。[实现注册表](Registry/index.mjs)为实时预览选择材质适配器。

| 改动目标 | 模块 |
| --- | --- |
| SVS 材质与完整渲染流程 | [材质入口](SVS/index.mjs) · [人像渲染](SVS/view.mjs) · [皮肤](SVS/Skin/) · [衣物](SVS/Clothes/) |
| 脸、眼睛、头发的纹理和原始通道 | [人像输入](SVS/Portrait/portrait-inputs.mjs) · [网格匹配](SVS/Shared/mesh.mjs) · [原始交付模块](SVS/Vendor/) |
| 投影、描边和后处理 | [阴影](SVS/Shadow/) · [SVS 描边](SVS/Outline/) · [输出合成](SVS/PostProcess/) |
| MToon | [材质入口](MToon/index.mjs) · [Three.js 适配代码](MToon/mtoon.mjs) |
| 通用效果 | [服装分区混色](Shared/layers.mjs) · [屏幕空间描边](Shared/outline.mjs) · [展台遮罩](Shared/pedestal.mjs) · [调试显示](Debug/) |

材质适配器通过 apply 更新材质。可选的 supports 和 create 负责创建专用材质，orient 同步光向。portrait 控制专用人像渲染通道，clothZones 选择分区混色规则。无专用通道的网格使用常规 Three.js 材质。

SVS 原始交付模块按字节校验，脸、眼睛与发束的底层程序在同一模块中。日常修改先使用适配层。更换交付版本时须同步更新登记表和材质包，参见[渲染说明](../../Docs/Shaders/SVS-RENDER.md)。实验室里的代码不自动进入正式版本。
