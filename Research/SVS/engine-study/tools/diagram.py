"""角色编辑结构图。SVG 无外部依赖，使用本地系统字体。"""
from html import escape
from pathlib import Path
BASE=Path(__file__).resolve().parents[1]
out=['''<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1030" viewBox="0 0 1600 1030" role="img" aria-labelledby="title desc">
<title id="title">SSStudio 女性人物编辑器静态数据流</title><desc id="desc">参数入口、面部和身体形变、穿搭与保存的分层证据。行内箭头展示直接引用或跨表匹配，行间不表示执行时间。</desc>
<style>text{font-family:"Microsoft YaHei","Noto Sans CJK SC",sans-serif;fill:#152f3c}.mono{font-family:Consolas,"Microsoft YaHei",monospace}.sub{fill:#486574}.bright{fill:white}.mint{fill:#007567}.accent{fill:#a0471d}.top{fill:#a0efdb}</style>
<defs><marker id="d" orient="auto" markerWidth="7" markerHeight="7" refX="6" refY="3.5"><path d="M0 0L7 3.5 0 7Z" fill="#007567"/></marker><marker id="h" orient="auto" markerWidth="7" markerHeight="7" refX="6" refY="3.5"><path d="M0 0L7 3.5 0 7Z" fill="#a5774c"/></marker></defs>
<rect width="1600" height="1030" fill="#f2f6f5"/><rect width="1600" height="137" fill="#122f3b"/>''']
def text(x,y,s,size=21,cls='sub',weight=400):
    out.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" class="{cls}">{escape(s)}</text>')
def arrow(x,y,w,solid):
    out.append(f'<path d="M{x} {y}h{w}" stroke="'+('#007567' if solid else '#a5774c')+'" stroke-width="2.8" fill="none" stroke-dasharray="'+('none'if solid else '6 5')+'" marker-end="url(#'+('d'if solid else 'h')+')"/>')
text(54,43,'SSStudio     /     ENGINE STUDY      ·      01',19,'mono top',650)
text(51,98,'人物编辑器的参数与运行时依赖',40,'bright',700)
text(1152,57,'SamabakeScramble  /  Win x64',21,'mono bright')
text(1152,95,'Unity 2021.3.33f1  ·  IL2CPP',19,'mono top')
def lane(n,y,title,boxes,relations):
    out.append(f'<rect x="50" y="{y-1}" width="132" height="146" rx="14" fill="#1b4450"/>')
    text(70,y+42,f'{n:02d}',21,'mono top',600)
    text(70,y+88,title,23,'bright',700)
    for j,(label,one,two)in enumerate(boxes):
        x=208+j*346
        out.append(f'<rect x="{x}" y="{y}" width="304" height="144" rx="14" fill="white" stroke="#cbdcda" stroke-width="1.5"/>')
        text(x+18,y+40,label,23,'mint' if j<3 else 'accent',700)
        text(x+18,y+82,one,18,'sub')
        text(x+18,y+113,two,18,'sub')
        if j<3:arrow(x+309,y+72,29,relations[j])
lane(1,169,'编辑入口',[
 ('原厂人物卡','Custom 里的两个分段','40 张卡 · 14 份不同基础'),
 ('面板分组','91 项数组值 · 6 项独立值','共 19 组构造记录'),
 ('总面板回调','面部走 SetShapeFaceValue','身体先走 InBody 分支'),
 ('普通参数采样','ChangeValue 与 GetInfo','每轨 25 点 · 24 段候选')],[0,0,1])
lane(2,341,'面部',[
 ('51 个常规参数','86 行映射 · 55 个名称','117 个启用分量'),
 ('头部更新','31 处 Get · 24 对查找','18 个间接调用尚未归属'),
 ('两套头部主网格','每套可关联 46 项参数','37 个源名直接绑定'),
 ('12 个附属网格 / 套','单独眉毛网格补足 5 项','角度另有材质旋转分支')],[0,0,0])
lane(3,513,'身体',[
 ('40 个常规参数','186 行映射 · 150 个源名','447 个去重启用分量'),
 ('UpdateCorrect','147 个取值源 · 34 个校正键','563 个目标分量'),
 ('140 个写入目标','265 个设置器位置','734 条候选路径至 138 目标'),
 ('身体主网格','35 项可经直接绑定关联','计入祖先后覆盖 40 项')],[0,1,0])
lane(4,685,'换装预览',[
 ('读取与覆盖','编辑面板读值传两个 false','覆盖表包含独立的负键'),
 ('覆盖表更新','OnUpdate 引用带表更新','写入参数 saveShape=false'),
 ('搭配重载','无参预设位值为 31','可检查 5 类刷新标志'),
 ('材质合成','脸、身、衣物引用重建','含 Blit 和渲染目标切换')],[0,0,1])
arrow(55,886,44,True);text(114,893,'方法直接引用，可压缩中间调用',19)
arrow(500,886,44,False);text(560,893,'字段、命名或表间关联',19)
text(1012,893,'按行阅读 · 箭头不表示运行顺序或必达性',19,'accent',600)
out.append('<path d="M52 923H1548" stroke="#c9dcdb"/>')
text(52,965,'保存边界',22,'mint',700)
text(188,965,'默认读 495　/　编辑读 511　/　观察到的保存入口 511　·　状态段复制受位 16 控制。',21)
text(52,1005,'本图汇总静态观察与跨表推定。实际顺序、形变量、插件影响和游戏回读仍需运行对照。',18)
out.append('</svg>')
(BASE/'engine-flow.svg').write_text('\n'.join(out),encoding='utf8')
