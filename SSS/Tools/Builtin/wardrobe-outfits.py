# /// script
# requires-python = ">=3.11"
# dependencies = ["msgpack==1.2.4", "Pillow==11.1.0"]
# ///
"""uv run SSS/Tools/Builtin/wardrobe-outfits.py <game> [--keep-icons] — build the outfit catalog."""
from argparse import ArgumentParser
from base64 import b64encode
from collections import Counter
from io import BytesIO
import json
from pathlib import Path
import sys

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'Calibration'))
import audit_cards as ac

SLOTS = ('top', 'bottom', 'innerTop', 'innerBottom', 'gloves', 'legwear', 'socks', 'shoes')
VALID_CATEGORIES = ('uniform', 'theme', 'casual', 'swim', 'inner')
PRESETS_PATH = Path(__file__).resolve().parents[2] / 'DefaultData/Character/0000/wardrobe-presets.json'
DEST = Path(__file__).resolve().parents[2] / 'DefaultData/Character/0000/wardrobe-outfits.json'

# Format:
#   card:   (category, id, zh_name, jp_name, 'card', card_coordinate_name)
#   prefab: (category, id, zh_name, jp_name, 'prefab', shirt_type, slot_dict)
OUTFITS = [
    # --- uniform (15) ---
    ('uniform', 'sailor-classic', '经典水手服', 'セーラー服', 'prefab', 1,
     {'top': 1, 'bottom': 1, 'innerTop': 7, 'innerBottom': 4, 'socks': 11, 'shoes': 2}),
    ('uniform', 'sailor-cropped', '短款水手服', 'クロップドセーラーセット', 'card', 'クロップドセーラーセット'),
    ('uniform', 'suit-a', '西装制服 A', 'ジャケットA制服', 'prefab', 1,
     {'top': 11, 'bottom': 9, 'innerTop': 7, 'innerBottom': 4, 'socks': 11, 'shoes': 2}),
    ('uniform', 'suit-b', '西装制服 B', 'ジャケットB制服', 'prefab', 1,
     {'top': 24, 'bottom': 25, 'innerTop': 7, 'innerBottom': 4, 'socks': 11, 'shoes': 2}),
    ('uniform', 'gym-uniform', '体操服', '体操着セット', 'prefab', 0,
     {'top': 16, 'bottom': 15, 'innerTop': 9, 'innerBottom': 24, 'socks': 4, 'shoes': 5}),
    ('uniform', 'jersey', '运动套装', 'ジャージセット', 'prefab', 1,
     {'top': 46, 'bottom': 29, 'innerTop': 9, 'innerBottom': 6, 'socks': 4, 'shoes': 5}),
    ('uniform', 'slim-jersey', '修身运动套装', 'スリムジャージセット', 'prefab', 1,
     {'top': 47, 'bottom': 30, 'innerTop': 9, 'innerBottom': 6, 'socks': 6, 'shoes': 1}),
    ('uniform', 'china-jersey', '中式运动套装', 'サブカルセット', 'card', 'サブカルセット'),
    ('uniform', 'security', '安保制服', 'セキュリティガードセット', 'card', 'セキュリティガードセット'),
    ('uniform', 'nurse-classic', '经典护士服', 'ナースセット', 'prefab', 0,
     {'top': 30, 'innerTop': 1, 'innerBottom': 1, 'socks': 1, 'shoes': 18}),
    ('uniform', 'nurse-short', '短款护士服', 'ナースコスセット', 'card', 'ナースコスセット'),
    ('uniform', 'waitress', '侍应生', 'ウェイトレスセット', 'card', 'ウェイトレスセット'),
    ('uniform', 'cheerleader', '啦啦队', 'チアリーダーセット', 'card', 'チアリーダーセット'),
    ('uniform', 'lifesaver', '救生员 · 岸勤', 'ライフセーバーセット', 'card', 'ライフセーバーセット'),
    ('uniform', 'mechanic', '机修工', 'メカニックセット', 'card', 'メカニックセット'),

    # --- theme (21) ---
    ('theme', 'concierge', '礼宾套装', 'コンシェルジュセット', 'prefab', 0,
     {'top': 5, 'bottom': 2, 'innerTop': 2, 'socks': 3, 'shoes': 4}),
    ('theme', 'witch', '魔女套装', 'ウィッチセット', 'prefab', 1,
     {'top': 27, 'bottom': 19, 'innerTop': 10, 'innerBottom': 7, 'gloves': 6, 'shoes': 15}),
    ('theme', 'miko-classic', '传统巫女', '巫女服セット', 'prefab', 0,
     {'top': 29, 'bottom': 21, 'innerTop': 26, 'innerBottom': 13, 'gloves': 7, 'socks': 10, 'shoes': 17}),
    ('theme', 'miko-chihaya', '巫女千早', '巫女セット', 'card', '巫女セット'),
    ('theme', 'xmas-classic', '经典圣诞', 'クリスマスセット', 'prefab', 1,
     {'top': 36, 'bottom': 23, 'innerTop': 8, 'innerBottom': 5, 'gloves': 10, 'shoes': 22}),
    ('theme', 'happy-holidays', '假日圣诞礼服', 'ハッピーホリデーセット', 'card', 'ハッピーホリデーセット'),
    ('theme', 'bondage', '束带皮革', 'ボンデージセット', 'prefab', 1,
     {'top': 32, 'innerTop': 17, 'innerBottom': 14, 'gloves': 8, 'shoes': 19}),
    ('theme', 'bunny', '兔女郎', 'バニーセット', 'prefab', 0,
     {'innerTop': 16, 'gloves': 2, 'socks': 9, 'shoes': 14}),
    ('theme', 'robo', '机械战衣', 'ロボセット', 'prefab', 0,
     {'innerTop': 21, 'gloves': 11, 'socks': 12, 'shoes': 23}),
    ('theme', 'gothloli', '哥特洋装', 'ゴスロリセット', 'card', 'ゴスロリセット'),
    ('theme', 'kunoichi', '女忍装束', 'くノ一セット', 'card', 'くノ一セット'),
    ('theme', 'cowgirl', '西部牛仔', 'カウガールセット', 'card', 'カウガールセット'),
    ('theme', 'dirndl', '德式民俗', 'ディアンドルセット', 'card', 'ディアンドルセット'),
    ('theme', 'cyberpunk', '赛博朋克', 'サイバーパンクセット', 'card', 'サイバーパンクセット'),
    ('theme', 'koakuma', '小恶魔', '小悪魔セット', 'card', '小悪魔セット'),
    ('theme', 'gardening', '园艺套装', 'ガーデニングセット', 'card', 'ガーデニングセット'),
    ('theme', 'fujin', '风神套装', '風神セット', 'card', '風神セット'),
    ('theme', 'raijin', '雷神套装', '雷神セット', 'card', '雷神セット'),
    ('theme', 'mummy-wolf', '绷带狼', 'マミーウルフセット', 'card', 'マミーウルフセット'),
    ('theme', 'valentine', '情人节巧克力', 'バレンタインセット', 'card', 'バレンタインセット'),
    ('theme', 'cowhide', '荷叶边奶牛装·基础款', '牛柄コスプレセット', 'card', '牛柄コスプレセット'),

    # --- casual (11) ---
    ('casual', 'heroine', '背带连衣裙套装', 'サロペットワンピースセット', 'prefab', 0,
     {'top': 4, 'innerTop': 7, 'innerBottom': 4, 'legwear': 2, 'shoes': 3}),
    ('casual', 'knit-pleats', '针织学院套装', 'ニット＆キャミソールセット', 'prefab', 1,
     {'top': 28, 'bottom': 20, 'innerTop': 7, 'innerBottom': 4, 'socks': 11, 'shoes': 16}),
    ('casual', 'frill-long', '荷叶边优雅长裙', 'フリルシャツ＆ロングスカート', 'prefab', 0,
     {'top': 13, 'bottom': 11, 'innerTop': 6, 'innerBottom': 3, 'legwear': 4, 'shoes': 9}),
    ('casual', 'vest-shorts', '学院马甲短裤', 'ブラウスベスト＆ショートパンツ', 'prefab', 1,
     {'top': 34, 'bottom': 22, 'innerTop': 7, 'innerBottom': 4, 'socks': 1, 'shoes': 1}),
    ('casual', 'navel-denim', '露脐吊带牛仔', '私服005', 'card', '私服005'),
    ('casual', 'qipao', '旗袍', 'チャイナドレス', 'prefab', 0,
     {'top': 33, 'innerTop': 15, 'innerBottom': 12, 'legwear': 1, 'shoes': 9}),
    ('casual', 'offshoulder-dress', '露肩连衣裙', '私服008', 'card', '私服008'),
    ('casual', 'highwaist', '高腰连衣套装', 'ハイウェストコーデ', 'prefab', 0,
     {'top': 21, 'innerTop': 7, 'innerBottom': 4, 'socks': 2, 'shoes': 3}),
    ('casual', 'summer-dress', '荷叶边夏裙', 'フリルサマーワンピース', 'prefab', 0,
     {'top': 41, 'innerTop': 7, 'innerBottom': 4, 'shoes': 7}),
    ('casual', 'overalls', '工装背带裤', '私服009', 'card', '私服009'),
    ('casual', 'negligee', '蕾丝睡裙', 'ネグリジェ', 'prefab', 0,
     {'top': 31, 'innerTop': 12, 'innerBottom': 9}),

    # --- swim (8) ---
    ('swim', 'swim-bikini', '经典比基尼', 'ビキニ水着', 'prefab', 0,
     {'innerTop': 3, 'innerBottom': 2, 'shoes': 26}),
    ('swim', 'swim-ring', '圆环比基尼', 'リングビキニ', 'prefab', 0,
     {'innerTop': 29, 'innerBottom': 22, 'shoes': 26}),
    ('swim', 'swim-band', '抹胸比基尼', 'バンドゥビキニ', 'prefab', 0,
     {'innerTop': 31, 'innerBottom': 23, 'shoes': 12}),
    ('swim', 'swim-micro', '迷你比基尼', 'マイクロビキニ', 'prefab', 0,
     {'innerTop': 20, 'innerBottom': 15, 'shoes': 26}),
    ('swim', 'swim-gantai', '窄带比基尼', '眼帯ビキニ', 'prefab', 0,
     {'innerTop': 22, 'innerBottom': 16, 'shoes': 26}),
    ('swim', 'swim-school', 'Y 背死库水', 'Yバックワンピース水着', 'prefab', 0,
     {'innerTop': 4, 'shoes': 26}),
    ('swim', 'swim-comp', '竞技泳衣', '競泳水着', 'prefab', 0,
     {'innerTop': 5, 'shoes': 26}),
    ('swim', 'swim-open', '前开连体泳衣', 'Fオープンワンピース', 'prefab', 0,
     {'innerTop': 30, 'shoes': 12}),

    # --- inner (15) ---
    ('inner', 'inner-simple', '简约内搭', 'シンプル下着', 'prefab', 0,
     {'innerTop': 1, 'innerBottom': 1}),
    ('inner', 'inner-frontlace', '前蕾丝内搭', 'フロントレース下着', 'prefab', 0,
     {'innerTop': 6, 'innerBottom': 3}),
    ('inner', 'inner-ribbon', '蝴蝶结内搭', 'ミニリボン下着', 'prefab', 0,
     {'innerTop': 7, 'innerBottom': 4}),
    ('inner', 'inner-pretty', '甜美蕾丝内搭', 'プリティレース下着', 'prefab', 0,
     {'innerTop': 8, 'innerBottom': 5}),
    ('inner', 'inner-sport', '运动内搭', 'スポーツ下着', 'prefab', 0,
     {'innerTop': 9, 'innerBottom': 6}),
    ('inner', 'inner-gorgeous', '华丽内搭', 'ゴージャス下着', 'prefab', 0,
     {'innerTop': 10, 'innerBottom': 7}),
    ('inner', 'inner-fopen', '前开式内搭', 'Fオープン下着', 'prefab', 0,
     {'innerTop': 11, 'innerBottom': 8}),
    ('inner', 'inner-sheer', '薄纱内搭', 'シースルー下着', 'prefab', 0,
     {'innerTop': 12, 'innerBottom': 9}),
    ('inner', 'inner-sexy', '镂空内搭', 'セクシー下着', 'prefab', 0,
     {'innerTop': 15, 'innerBottom': 12}),
    ('inner', 'inner-athlete', '训练背心短裤', 'アスリート下着', 'prefab', 0,
     {'innerTop': 24, 'innerBottom': 17}),
    ('inner', 'inner-laceup', '系带内搭', 'レースアップ下着', 'prefab', 0,
     {'innerTop': 25, 'innerBottom': 18}),
    ('inner', 'inner-gather', '褶皱内搭', 'ギャザー下着', 'prefab', 0,
     {'innerTop': 27, 'innerBottom': 20}),
    ('inner', 'inner-frilllace', '荷叶边蕾丝内搭', 'フリルレース下着', 'prefab', 0,
     {'innerTop': 28, 'innerBottom': 21}),
    ('inner', 'inner-heart', '爱心贴套装', 'ハートニップレスセット', 'prefab', 0,
     {'innerTop': 13, 'innerBottom': 10}),
    ('inner', 'inner-star', '星形贴套装', 'スターニップレスセット', 'prefab', 0,
     {'innerTop': 14, 'innerBottom': 11}),
]



# Assign P01..P70 before grouping the numbered casual outfits for display.
# F recipes use an SVClothes card or the specified SVChara coordinate.
# N recipes use the registered prefab palette unless customized below.
ADDITIONS = [
    ('F01', 'casual', 'vest-pleats', '马甲百褶裙', '私服001', 'card', '私服001'),
    ('F02', 'casual', 'open-parka', '开襟运动装', '私服002', 'card', '私服002'),
    ('F03', 'casual', 'sleeveless-skirt', '无袖长裙', '私服003', 'card', '私服003'),
    ('F04', 'casual', 'hooded-jacket', '连帽夹克', '私服004', 'card', '私服004'),
    ('F06', 'casual', 'knit-pencil', '针织直筒裙', '私服006', 'card', '私服006'),
    ('F07', 'casual', 'frill-sailor', '荷叶边水手裙', '私服007', 'card', '私服007'),
    ('F35', 'casual', 'tank-denim', '背心半拉链牛仔裤', 'SV_F_001 · 職業服', 'chara', 'SV_F_001', 1),
    ('F46', 'casual', 'hoodie-denim', '连帽卫衣牛仔短裤', 'SV_F_008 · 職業服', 'chara', 'SV_F_008', 1),
    ('N01', 'uniform', 'coast-training', '海滨训练', 'タンクトップ＆スポーツショートパンツ', 'prefab', 1,
     {'top': 45, 'bottom': 26, 'innerTop': 9, 'innerBottom': 6, 'socks': 4, 'shoes': 5}),
    ('N02', 'casual', 'frill-pleats', '荷叶边学院装', 'フリルブラウス＆フリルプリーツスカート', 'prefab', 1,
     {'top': 12, 'bottom': 10, 'innerTop': 8, 'innerBottom': 5, 'socks': 2, 'shoes': 2}),
    ('N04', 'casual', 'overalls-light', '工装背带裤·简款', 'オーバーオール', 'prefab', 0,
     {'top': 44, 'shoes': 1}),
    ('N05', 'inner', 'inner-japanese', '和风内搭', 'さらし＆オープンバックふんどし', 'prefab', 0,
     {'innerTop': 26, 'innerBottom': 19}),
    ('N06', 'inner', 'inner-ribbon-formal', '蝴蝶结礼装', 'リボンガーターセット', 'prefab', 0,
     {'innerTop': 7, 'innerBottom': 27, 'legwear': 10, 'socks': 19, 'shoes': 25}),
    ('N07', 'uniform', 'office-blouse', '长袖通勤装', 'ブラウス＆ミニタイトスカート', 'prefab', 0,
     {'top': 19, 'bottom': 13, 'innerTop': 1, 'innerBottom': 1, 'legwear': 5, 'socks': 13, 'shoes': 8}),
    ('N08', 'casual', 'blouse-flare', '短袖衬衫伞裙', '半袖ブラウス＆フレアスカート', 'prefab', 0,
     {'top': 50, 'bottom': 14, 'innerTop': 7, 'innerBottom': 4, 'socks': 2, 'shoes': 6}),
    ('N09', 'casual', 'summer-knit', '夏季针织七分裤', 'サマーニット＆七分丈パンツ', 'prefab', 1,
     {'top': 51, 'bottom': 16, 'innerTop': 1, 'innerBottom': 1, 'shoes': 7}),
    ('N10', 'casual', 'cami-rollup', '交叉吊带卷边短裤', 'Bクロスキャミソール＆ロールアップパンツ', 'prefab', 1,
     {'top': 15, 'bottom': 4, 'innerTop': 1, 'innerBottom': 1, 'shoes': 7}),
    ('N11', 'casual', 'tee-jeans', '短袖牛仔长裤', 'Tシャツ＆ジーパン', 'prefab', 1,
     {'top': 3, 'bottom': 18, 'innerTop': 7, 'innerBottom': 4, 'socks': 6, 'shoes': 1}),
    ('N12', 'casual', 'tee-shorts', '短袖休闲短裤', 'Tシャツ＆ショートパンツ', 'prefab', 0,
     {'top': 3, 'bottom': 3, 'innerTop': 9, 'innerBottom': 6, 'socks': 4, 'shoes': 5}),
    ('N13', 'inner', 'inner-cutout', '镂空连体礼装', 'セクシーワンピース＆ロンググローブ', 'prefab', 0,
     {'innerTop': 19, 'gloves': 4, 'legwear': 8, 'shoes': 9}),
    ('F41', 'theme', 'miko-light', '巫女千早 · 轻装', 'SV_F_005 · 職業服', 'chara', 'SV_F_005', 1),
    ('F10', 'casual', 'navel-beach', '海滨吊带', '私服010', 'card', '私服010'),
    ('N14', 'swim', 'lifesaver-swim', '救生员 · 训练泳装', 'ハイネック競泳水着', 'card', 'ライフセーバーセット'),
    ('N15', 'theme', 'concierge-sling', '礼宾 · 吊带礼装', 'コンシェルジュスリング', 'prefab', 0,
     {'innerTop': 2, 'socks': 3, 'shoes': 4}),
    ('N16', 'theme', 'bondage-two-piece', '束带 · 皮革两件套', 'レザーバンドゥセット', 'prefab', 0,
     {'innerTop': 17, 'innerBottom': 14, 'gloves': 8, 'shoes': 19}),
]

VARIANTS = {
    'F41': 'miko-chihaya', 'F10': 'navel-denim', 'N14': 'lifesaver',
    'N15': 'concierge', 'N16': 'bondage',
}

# These replacements apply to copies, preserving the card's colors and options
# for all other garments. N14 reads the original swim layers before P14's edits.
REPLACEMENTS = {
    'P14': {'bottom': 26, 'innerTop': 9, 'innerBottom': 6},
    'P26': {'legwear': 0},
    'P27': {'legwear': 9, 'socks': 0},
    'N14': {'top': 0},
}

# Only these simple, registered accessories are part of the outfit. SVS item
# identity is (type, id), never id alone. Order determines allocation priority.
ACCESSORIES = {
    'P08': [(122, 54), (121, 36)],
    'P09': [(122, 52)],
    'P12': [(122, 49)],
    'P13': [(122, 5)],
    'P14': [(122, 48), (123, 8)],
    'P15': [(123, 11)],
    'P25': [(122, 49)],
    'P27': [(122, 55)],
    'F07': [(122, 6)],
}


def hex_color(rgba):
    return '#' + ''.join('%02x' % round(min(1.0, max(0.0, float(c))) * 255) for c in rgba[:3])


def placeholder_icon():
    buf = BytesIO()
    Image.new('RGBA', (1, 1), (0, 0, 0, 0)).save(buf, format='PNG')
    return b64encode(buf.getvalue()).decode('ascii')


def read_sample(path):
    raw = BytesIO(path.read_bytes())
    ac.png_header(raw)
    return ac.parse(raw.read())


def load_cards(coord_dir):
    # Some original card files have duplicate display names. Prefer the
    # ASCII-named file, matching the first release of the outfit catalog.
    cards = {}
    for path in sorted(coord_dir.glob('*.png'), key=lambda p: (not p.name.isascii(), p.name)):
        sample = read_sample(path)
        if sample.marker != ac.CLOTHES:
            raise ValueError(f'Expected an SVClothes card: {path}')
        prefix = BytesIO(sample.prefix)
        ac.number(prefix)        # product number
        ac.read_string(prefix)   # marker
        ac.read_string(prefix)   # version
        ac.take(prefix, 1)       # language
        name = ac.read_string(prefix).decode('utf-8')
        cards.setdefault(name, sample.blocks['Coordinate'][0])
    return cards


def accessory(parts, key):
    item, = [p for p in parts if (p['type'], p['id']) == key]
    if item['fkInfo']['use'] or item['addMove'][:2] != [2, 3]:
        raise ValueError(f'Unsupported accessory transform: {key}')
    result = {name: item[name] for name in ('type', 'id', 'parentKeyType', 'hideCategory', 'noShake')}
    result['visible'] = True
    for i, color in enumerate(item['color'], 1):
        field = 'color' + (str(i) if i > 1 else '')
        result[field] = hex_color(color)
        result[field + 'Alpha'] = color[3]
    # Accessory slots use positionX and position2X etc. Keep both transform
    # layers, in the original units, for accessoryPose() and card round-trips.
    vectors = ('position', 'rotation', 'scale', 'position2', 'rotation2', 'scale2')
    for name, xyz in zip(vectors, item['addMove'][2], strict=True):
        for axis, value in zip('XYZ', xyz, strict=True):
            result[name + axis] = value
    return result


def garment(presets, code, slot, gid, part=None):
    if not gid:
        return dict(id=0)
    key = f'{slot}/{gid}'
    if key not in presets or presets[key].get('male'):
        raise ValueError(f'Outfit {code} references an unavailable garment: {key}')
    if part is None:
        palette = presets[key]['palette']
        colors, alpha = list(palette['colors']), palette['alpha']
        hidden = [False, False]
    else:
        rgba = [info['baseColor'] for info in part['colorInfo']]
        colors = [hex_color(c) for c in rgba]
        alpha = [c[3] for c in rgba]
        hidden = part['hideOpt']
    if len(colors) != 4 or len(alpha) != 4:
        raise ValueError(f'Invalid palette in {code}: {key}')
    return dict(id=gid, colors=colors,
                alpha=[round(min(1.0, max(0.0, float(a))), 4) for a in alpha],
                hideOpt1=bool(hidden[0]), hideOpt2=bool(hidden[1]))


def style_recipe(code, slots):
    if code == 'P14':
        slots['top']['hideOpt1'] = False  # show the jacket's own tank top
    elif code == 'N07':
        slots['socks']['colors'][0] = slots['legwear']['colors'][0]
    elif code == 'N12':
        slots['top']['colors'][0] = '#ffffff'
        slots['bottom']['colors'][:2] = ['#254f45', '#b8d4c9']
    elif code == 'N15':
        for slot in ('socks', 'shoes'):
            slots[slot]['colors'][1] = '#a6678b'
    elif code == 'N16':
        for slot in ('innerTop', 'innerBottom'):
            slots[slot]['colors'][:2] = ['#722d42', '#414141']
        for slot in ('gloves', 'shoes'):
            slots[slot]['colors'][:2] = ['#414141', '#722d42']


def main():
    parser = ArgumentParser()
    parser.add_argument('game', type=Path)
    parser.add_argument('--keep-icons', action='store_true')
    args = parser.parse_args()
    root = args.game.resolve(strict=True) / 'DefaultData/0'
    cards = load_cards(root / 'coordinate/female')
    series = sorted(name for name in cards if name.startswith('私服') and name[2:].isdigit())
    presets = json.loads(PRESETS_PATH.read_text('utf-8'))['entries']
    existing_icons = {}
    if args.keep_icons and DEST.exists():
        old = json.loads(DEST.read_text('utf-8'))
        existing_icons = {e['id']: e['icon'] for e in old['entries'] if e.get('icon')}

    stub = placeholder_icon()
    entries = []
    seen_ids, seen_codes, combinations = set(), set(), set()
    recipes = [(f'P{i:02}', *spec) for i, spec in enumerate(OUTFITS, 1)] + ADDITIONS
    for code, category, oid, zh, jp, mode, *args_in in recipes:
        if category not in VALID_CATEGORIES or oid in seen_ids or code in seen_codes:
            raise ValueError(f'Invalid or duplicate outfit: {code} {oid} {category}')
        if mode == 'prefab':
            shirt_type, parts = args_in
            slots = {s: garment(presets, code, s, parts.get(s, 0)) for s in SLOTS}
            accessories = []
        else:
            if mode == 'card':
                coordinate = cards[args_in[0]]
            elif mode == 'chara':
                stem, index = args_in
                sample = read_sample(root / 'chara/female' / (stem + '.png'))
                coordinate = sample.blocks['Coordinate'][index]
            else:
                raise ValueError(f'Unknown outfit source: {mode}')
            clothes, items = coordinate[:2]
            shirt_type = int(clothes['shirtType'])
            slots = {s: garment(presets, code, s, int(p['id']), p)
                     for s, p in zip(SLOTS, clothes['parts'], strict=True)}
            accessories = [accessory(items['parts'], key) for key in ACCESSORIES.get(code, [])]

        for slot, gid in REPLACEMENTS.get(code, {}).items():
            slots[slot] = garment(presets, code, slot, gid)
        style_recipe(code, slots)
        combination = tuple(slots[slot]['id'] for slot in SLOTS)
        if shirt_type not in (0, 1) or combination in combinations:
            raise ValueError(f'Invalid shirt type or duplicate clothing in {code}: {combination}')
        entry = dict(id=oid, code=code, category=category, name=zh, sourceName=jp,
                     shirtType=shirt_type, slots=slots, accessories=accessories,
                     icon=existing_icons.get(oid, stub))
        if code in VARIANTS:
            if VARIANTS[code] not in seen_ids:
                raise ValueError(f'Missing base outfit for {code}')
            entry['variantOf'] = VARIANTS[code]
        entries.append(entry)
        seen_ids.add(oid)
        seen_codes.add(code)
        combinations.add(combination)

    # Three of the source cards have legacy P codes. Group by original card
    # name so their identifiers, thumbnail keys and variant links stay intact.
    numbered = sorted((e for e in entries if e['sourceName'] in series), key=lambda e: e['sourceName'])
    if [e['sourceName'] for e in numbered] != series:
        raise RuntimeError('Missing or duplicate numbered casual outfit')
    for entry in numbered:
        entry['name'] = entry['sourceName'] + ' · ' + entry['name']
    entries = [e for e in entries if e['sourceName'] not in series]
    first = next(i for i, e in enumerate(entries) if e['category'] == 'casual')
    entries[first:first] = numbered

    counts = Counter(e['category'] for e in entries)
    if counts != dict(uniform=17, theme=24, casual=27, swim=9, inner=18):
        raise RuntimeError(f'Unexpected outfit categories: {counts}')
    if {e['code'] for e in entries if e['accessories']} != ACCESSORIES.keys():
        raise RuntimeError('Missing outfit accessories')
    out = dict(version=1, count=len(entries), entries=entries)
    encoded = (json.dumps(out, ensure_ascii=False, separators=(',', ':'))+'\n').encode('utf-8')
    tmp = DEST.with_suffix('.tmp')
    tmp.write_bytes(encoded)
    tmp.replace(DEST)
    print(f'Wrote {DEST}: {len(entries)} outfits, {dict(counts)}, {len(encoded)} bytes')


if __name__ == '__main__':
    main()
