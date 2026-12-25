# /// script
# requires-python = ">=3.11"
# dependencies = ["UnityPy==1.25.4", "msgpack==1.2.4"]
# ///
"""C2 固定样本的只读兼容性复核。在工作区根目录运行 uv run --offline --script research/c2-study/check_cards.py。

仅检查本机的十份默认预设与四十张原厂女性人物卡。使用工作区已有
research/tools/audit_cards.py 和 atelier/src/cards.mjs。卡片只经内存管道送入
前端编解码器，测试结束只留下汇总 cards.json。不启动游戏。
"""
import json
import subprocess
import sys
from collections import Counter
from io import BytesIO
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RESEARCH = HERE.parent
PROJECT = RESEARCH.parent
sys.path.insert(0, str(RESEARCH / "tools"))
import audit_cards
import UnityPy

GAME = Path(r"E:\ILLGAMES\SamabakeScramble")
LOCATIONS = ["custom", *[f"localization/{i:02d}/defdata/custom" for i in range(4)]]
FAMILIES = ["presets_f_00", "presets_f_00_02"]
LIMIT = 8 * 1024 * 1024

# Check the in-memory editor's own public operations. Standard output carries
# only test counts. No thumbnails, names, parameter values or raw payloads.
TEST = r"""
import fs from 'node:fs';
import {readCard, saveOriginal} from './atelier/src/cards.mjs';
const expect = ok => {if (!ok) throw Error('Card verification failed')};
const bytes = async blob => Buffer.from(await blob.arrayBuffer());
const input = fs.readFileSync(0);
const {source,values,name,look} = await readCard(new Blob([input]));
const card = source.card;
const keys = ['eye','skin','hair','lip'];
expect(source.person && Object.keys(values).length === 97);
expect(keys.every(k => /^#[0-9a-f]{6}$/i.test(look[k])));
const copy = await bytes(await saveOriginal(source,values,name,look));
expect(input.equals(copy));
const changed = Object.fromEntries(Object.entries(values).map(([k,v]) => [k,v === .75 ? .25 : .75]));
const renamed = name.length < 18 ? 'ABCDEFGH ABCDEFGHIJK' : 'J K';
const palette = Object.fromEntries(keys.map(k => [
  k,'#'+(0xffffff ^ parseInt(look[k].slice(1),16)).toString(16).padStart(6,'0')
]));
const nameOnly = await saveOriginal(source,values,renamed);
const n = await readCard(nameOnly);
expect(n.name === renamed);
const before = n.source.card;
const expected = await bytes(nameOnly);
// Use the renamed document's offsets. Require byte equality outside the
// 97 shape and 12 colour components, including alpha and inactive outfits.
for (const [key,value] of Object.entries(changed)) {
  const field = before.shapes.get(key);
  expect(field.tag === 'f32' && field.raw.length === 5);
  expected.writeFloatBE(value,field.raw.byteOffset+1);
}
const outfit = '搭配 '+(before.status.coordinateType+1)+' · ';
for (const [key,section,label] of [
  ['eye','Custom · 面部','eye01Color'], ['skin','Custom · 身体','skinMainColor'],
  ['hair',outfit+'发型','baseColor'], ['lip',outfit+'面妆','lipColor']
]) {
  const group = before.groups.get(section);
  const pos = Buffer.from(group).indexOf(label);
  expect(pos > 0);
  const start = group.byteOffset + pos + label.length;
  expect(expected[start] === 0x94);
  for(let i=0;i<3;i++) {
    const p = start+2+5*i;
    expect(expected[p-1] === 0xca);
    expected.writeFloatBE(parseInt(palette[key].slice(1+2*i,3+2*i),16)/255,p);
  }
}
const saved = await saveOriginal(source,changed,renamed,palette);
const raw = await bytes(saved);
expect(raw.equals(expected));
const edited = await readCard(saved);
expect(edited.name === renamed);
expect(Object.keys(changed).every(k=>Object.is(edited.values[k],changed[k])));
expect(keys.every(k=>edited.look[k]===palette[k]));
const result = edited.source.card;
expect(card.faceCount === result.faceCount);
if(card.faceCount===52) expect(Buffer.from(result.trailing.raw).equals(card.trailing.raw));
for (const key of ['外层 PNG','内层 PNG','Status','Graphic','About','GameParameter_SV','GameInfo_SV']) {
  expect(Buffer.from(card.groups.get(key)).equals(result.groups.get(key)));
}
const again = await bytes(await saveOriginal(edited.source,edited.values,edited.name,edited.look));
expect(again.equals(raw));
expect(input.equals(card.bytes) && !source.past.length);
console.log(JSON.stringify({read:1, noEditExact:1, shapeFields:97, rgbTriplets:4, rgbChannels:12,
  nameRoundTrip:1, changedFileLength:Number(saved.size!==input.length),
  mixedEditExact:1, thumbnailsUnchanged:1, extraFaceSlotUnchanged:Number(card.faceCount===52),
  secondSaveExact:1, originalUnchanged:1}));
"""


def require(condition, explanation):
    if not condition:
        raise ValueError(explanation)


def checked(rel):
    path = GAME / rel
    require(path.resolve(strict=True) == path and path.is_file(), "样本路径不符")
    require(0 < path.stat().st_size <= LIMIT, "样本过大或为空")
    return path


def verify_frontend(data):
    check = subprocess.run(["node", "--input-type=module", "-e", TEST],
                           cwd=PROJECT, input=data, capture_output=True, timeout=30)
    require(check.returncode == 0, "前端兼容性或回读测试失败")
    report = json.loads(check.stdout)
    require(all(type(v) is int for v in report.values()), "只接受计数")
    return report


def structure(raw):
    f = BytesIO(raw)
    audit_cards.png_header(f)
    card = audit_cards.parse(f.read())
    blocks = card.blocks
    face, body = blocks["Custom"]
    slots = blocks["Coordinate"]
    require(card.marker == audit_cards.CHARA and blocks["Parameter"]["sex"] == 1,
            "不是预期的女性人物卡")
    require(len(card.directory["lstInfo"]) == 8 and len(slots) == 3, "卡片布局不同")
    versions = {tuple(part["version"] for part in outfit) for outfit in slots}
    require(len(versions) == 1, "不同搭配的版本不一致")
    meta = {
        "code": card.code, "containerVersion": card.version,
        "blockNames": ",".join(blocks), "blocks": len(blocks),
        "blockVersions": ",".join(dict.fromkeys(row["version"] for row in card.directory["lstInfo"])),
        "faceVersion": face["version"], "bodyVersion": body["version"],
        "faceArrayLength": len(face["shapeValueFace"]), "bodyArrayLength": len(body["shapeValueBody"]),
        "outfits": len(slots), "outfitVersions": ",".join(next(iter(versions))),
        "activeOutfitIndex": blocks["Status"]["coordinateType"],
        "steamLimitedFlag": str(body.get("isSteamLimited")).lower(),
    }
    return meta, blocks


def compared(blocks):
    face, body = blocks["Custom"]
    return (tuple(face["shapeValueFace"][:51]), tuple(body["shapeValueBody"]),
            (face["eyebrowWidth"], face["eyebrowHeight"], body["bustSoftness"],
             body["bustSoftness2"], body["bustWeight"], body["areolaSize"]))


def hist(rows):
    return {k: dict(sorted(Counter(row[k] for row in rows).items())) for k in rows[0]}


def run():
    require(GAME.resolve(strict=True) == GAME and not HERE.is_relative_to(GAME), "目录不符")
    stats, tests, variants = {}, {}, {}
    # Only fixed official fixtures. No directory walking into user-created files.
    for family in FAMILIES + ["DefaultData"]:
        summary, tally, rows = [], Counter(), []
        if family == "DefaultData":
            folders = [f"DefaultData/{i}/chara/female/SV_F_{j:03d}.png"
                       for i in range(4) for j in range(10)]
        else:
            folders = [f"abdata/{loc}/{family}.unity3d" for loc in LOCATIONS]
        for relative in folders:
            path = checked(relative)
            if family == "DefaultData":
                raw = path.read_bytes()
            else:
                # Only the named default metadata record is accepted. No asset
                # export, filesystem copy or image decoding is involved.
                env = UnityPy.load(str(path))
                assets = [o for o in env.objects if o.type.name == "TextAsset"]
                require(len(assets) == 1, "默认项数目不同")
                record = assets[0].read()
                require(record.m_Name == "ill_Default_Female", "预设名称不同")
                raw = record.m_Script.encode("utf8", "surrogateescape")
            meta, blocks = structure(raw)
            summary.append(meta)
            tally.update(verify_frontend(raw))
            rows.append(compared(blocks))
        variants[family] = rows
        stats[family] = dict(count=len(summary), structure=hist(summary),
                             distinctEditableShapes=len(set(rows)))
        tests[family] = dict(tally)
    a, b, factory = (variants[k] for k in FAMILIES + ["DefaultData"])
    differences = {}
    for loc, arow, brow in zip(LOCATIONS, a, b, strict=True):
        delta = [sum(u != v for u, v in zip(x, y, strict=True))
                 for x, y in zip(arow, brow, strict=True)]
        differences[loc] = dict(face51=delta[0], body40=delta[1],
                                extra6=delta[2], total97=sum(delta))
    pool = {v[:2] for v in a + b}
    total = sum((Counter(t) for t in tests.values()), Counter())
    return {
        "scope": "固定十个内置女性预设和四组各十张原厂女性人物卡。所有转换只在内存执行。",
        "inputs": {"builtInLocationsUnderAbdata": LOCATIONS, "families": FAMILIES,
                   "textAsset": "ill_Default_Female",
                   "factory": "DefaultData/[0-3]/chara/female/SV_F_00[0-9].png"},
        "versions": {"node": subprocess.check_output(["node", "-v"], text=True).strip(),
                     "unityPy": UnityPy.__version__, "msgpack": audit_cards.msgpack.__version__},
        "structure": stats,
        "interpretation": {
            "versions": "外层 code、格式版本和 isSteamLimited 是不同字段。各结构项按文件计数。",
            "outfitVersions": "各套依次为服装、饰品、面妆、发型、指甲及身体彩绘。每张卡内三套的版本序列均一致。",
            "defaultSelectionUnique": False,
            "limit": "两系列均有显式女性默认标识。仅凭文件、格式版本或安装并存状态无法唯一判定新建界面实际选用的系列或语言。没有启动游戏验证加载与渲染。"
        },
        "comparison": {
            "betweenFamiliesByLocation": differences,
            "distinctEditableShapesAcrossBuiltIns": len(set(a + b)),
            "factoryMatchingAnyBuiltInFace51Body40": sum(v[:2] in pool for v in factory),
            "comparisonBasis": "按数值比较前 51 个脸形、40 个身体和 6 个附加项。未知脸形第 52 项单独校验原字节。"
        },
        "tests": {
            "adapter": "atelier/src/cards.mjs",
            "procedure": "每份经 Python 核实 PNG 和块目录，调用前端 readCard / saveOriginal。无改动逐字节比较。联合改名、全部形变和四项主色，逐字节对照仅改名版本加预期字段变化，复读并再次无改动保存。",
            "paletteScope": "第一眼第一层、主肤色、当前搭配第一发件与唇色，仅 RGB。保留透明度、其他部件及其他搭配。",
            "byFamily": tests, "totals": dict(total), "passed": total["read"] == 50,
        }
    }


if __name__ == "__main__":
    result = run()
    output = HERE / "cards.json"
    require(not output.is_symlink() and (not output.exists() or output.stat().st_nlink == 1), "输出路径不安全")
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(result["tests"]["totals"])
