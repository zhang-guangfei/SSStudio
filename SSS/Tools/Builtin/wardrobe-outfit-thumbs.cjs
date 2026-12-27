// node SSS/Tools/Builtin/wardrobe-outfit-thumbs.cjs [--code P01,F41]
// Render 80x112 thumbnails on a fresh 00 in an isolated development preview.
// Use SSS_GPU=0 for SwiftShader. The verification sheet goes under Tests/Temp.
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {parseArgs} = require('node:util');
const assert = require('node:assert/strict');
const {chromium} = require('../../../Tests/Shared/deps.cjs')('playwright');
const {PNG} = require('../../../Tests/Shared/deps.cjs')('pngjs');
const preview = require('../../../Tests/Shared/preview.cjs');

const ROOT = path.resolve(__dirname, '../../..');
const OUTFITS_JSON = path.join(ROOT, 'SSS/DefaultData/Character/0000/wardrobe-outfits.json');
const TEMP_ROOT = path.join(ROOT, 'Tests/Temp');

function detectCropBox(canvasPngBytes) {
  const img = PNG.sync.read(canvasPngBytes);
  const {width: w, height: h, data} = img;
  // Find the figure against the light studio gradient, ignoring the pale pedestal.
  const sample = (x, y) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const bg = sample(8, Math.floor(h * 0.25));
  let minX = w, minY = h, maxX = -1, maxY = -1;
  const yStart = 0;
  const yEnd = Math.floor(h * 0.94);
  const xStart = Math.floor(w * 0.2);
  const xEnd = Math.floor(w * 0.8);
  for (let y = yStart; y < yEnd; y++) {
    for (let x = xStart; x < xEnd; x++) {
      const i = (y * w + x) * 4;
      const dr = Math.abs(data[i] - bg[0]);
      const dg = Math.abs(data[i + 1] - bg[1]);
      const db = Math.abs(data[i + 2] - bg[2]);
      // Threshold strong enough to skip the faint pedestal/shadow edge.
      if (dr + dg + db > 85) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  assert.ok(maxY > minY && maxX > minX, 'Failed to detect character bounds in canvas');
  const charH = maxY - minY;
  // Leave extra headroom for accessories on the same fixed camera.
  assert.ok(charH > h * .45 && charH < h * .93, 'Unexpected full-body camera framing');
  const cropH = Math.min(h, Math.round(charH / 0.82));
  const cropW = Math.round(cropH * (80 / 112));
  const cx = Math.round((minX + maxX) / 2);
  const cy = Math.round((minY + maxY) / 2);
  const x = Math.max(0, Math.min(w - cropW, cx - Math.round(cropW / 2)));
  const y = Math.max(0, Math.min(h - cropH, cy - Math.round(cropH / 2)));
  return {x, y, width: cropW, height: cropH, detected: {minX, minY, maxX, maxY, w, h}};
}

async function render(entries, indices, tempDir) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--mute-audio', ...(process.env.SSS_GPU === '0' ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : [])],
  });
  try {
    const page = await browser.newPage({viewport: {width: 1240, height: 860}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(90000);
    await page.addInitScript(() => localStorage.setItem('charaAuto.welcome.auto', 'off'));
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => {
      if (e.type() === 'error' || /GL_INVALID|WebGL: (INVALID|CONTEXT_LOST)/.test(e.text())) errors.push(e.text().slice(0, 300));
    });
    page.on('response', r => {
      if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
    });

    const ready = async () => {
      await page.waitForFunction(() => document.body.dataset.ready === 'failed' ||
        document.querySelector('#guide.guide-failed') ||
        (document.body.dataset.ready === 'yes' && !document.querySelector('#app').inert));
      await page.evaluate(() => {
        if (document.body.dataset.ready !== 'yes') throw Error(document.querySelector('#guide-status')?.textContent || 'Startup failed');
        const notice = document.querySelector('#notice:not([hidden])');
        if (notice && (notice.classList.contains('bad') || notice.textContent.includes('配饰未能戴上')))
          throw Error(notice.textContent);
      });
      assert.deepEqual(errors, []);
    };
    const click = async sel => { await page.locator(sel).first().click(); await ready(); };

    await page.goto(await preview.url(browser));
    await ready();
    await click('#maker-nav [data-maker-tab=clothes]');
    await click('#maker-content [data-maker-group=outfit]');
    const choices = page.locator('.outfit-grid [data-act=wear-outfit]');
    assert.deepEqual(await choices.evaluateAll(list => list.map(b => [b.dataset.ref, b.querySelector('span').textContent])),
      entries.map((o,i) => [String(i), o.name]), 'Preview catalog changed');
    await click('#pv-open');
    await click('#pv-panel [data-pv-tab=motion]');
    await page.locator('#pv-panel [data-seek]').evaluate(slider => {
      if (!slider.disabled) {
        slider.value = '0';
        slider.dispatchEvent(new Event('input', {bubbles: true}));
      }
    });
    await click('#pv-panel [data-pv-close]');
    await preview.showCamera(page);
    await click('#maker-controls [data-camera=front]');

    // Hide overlays without hiding the error state from ready().
    await page.addStyleTag({content: '#notice,#maker-view{visibility:hidden!important}'});
    await page.mouse.move(1, 1);
    const box = await page.locator('#stage canvas[aria-label="三维模型视口"]').boundingBox();
    assert.ok(box && box.width > 200 && box.height > 200, 'Invalid canvas bounding box');

    // Detect uniform crop box from first neutral standing frame (00 wearing casual outfit).
    const probe = await page.screenshot({clip: box});
    const crop = detectCropBox(probe);
    console.log('Detected crop box inside canvas:', crop);
    const clip = {
      x: box.x + crop.x,
      y: box.y + crop.y,
      width: crop.width,
      height: crop.height,
    };

    for (const [n, i] of indices.entries()) {
      const btn = choices.nth(i);
      // Use the normal editor action without scrolling the lazy thumbnail grid.
      await btn.evaluate(b => b.click());
      await ready();
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await btn.getAttribute('aria-pressed'), 'true', 'Outfit not applied: '+entries[i].code);
      await page.screenshot({clip, path: path.join(tempDir, `${i}.png`)});
      if ((n + 1) % 10 === 0 || n === indices.length - 1) {
        console.log(`  Captured ${n + 1} / ${indices.length} (${entries[i].code} ${entries[i].name})`);
      }
    }

    assert.deepEqual(errors, [], 'Browser errors encountered: ' + JSON.stringify(errors));
  } finally {
    await browser.close();
  }
}

function pack(tempDir, source, data, indices) {
  // Pillow only writes into the current job's directory. Node validates the
  // packed images before replacing the catalog that the editor consumes.
  const py = String.raw`
from base64 import b64encode, b64decode
from io import BytesIO
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

catalog = json.loads(Path('catalog.json').read_text('utf-8'))
entries = catalog['entries']

cols = 10
rows = (len(entries) + cols - 1) // cols
cw, ch = 122, 148
sheet = Image.new('RGB', (cols * cw + 16, rows * ch + 16), (242, 246, 252))
draw = ImageDraw.Draw(sheet)
font = None
for fp in ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf']:
    if Path(fp).exists():
        font = ImageFont.truetype(fp, 10)
        break
if font is None:
    font = ImageFont.load_default()

for i, entry in enumerate(entries):
    src = Path(f'{i}.png')
    if src.exists():
        with Image.open(src) as img:
            thumb = img.convert('RGB').resize((80, 112), Image.Resampling.LANCZOS)
            pal = thumb.quantize(colors=256, dither=Image.Dither.NONE)
            buf = BytesIO()
            pal.save(buf, format='PNG', optimize=True)
            entry['icon'] = b64encode(buf.getvalue()).decode('ascii')
    r, c = divmod(i, cols)
    x = 8 + c * cw + cw//2
    y = 8 + r * ch + 4
    with Image.open(BytesIO(b64decode(entry['icon'], validate=True))) as icon:
        if icon.size == (80, 112):
            sheet.paste(icon.convert('RGB'), (x-40, y))
        else:
            draw.text((x,y+56), 'Pending', anchor='mm', font=font, fill=(110,120,135))
    draw.rectangle([x-41, y-1, x+40, y+112], outline=(205, 214, 228))
    draw.text((x, y+121), entry['code'], anchor='mm', fill=(40,99,115), font=font)
    draw.text((x, y+135), entry['name'], anchor='mm', fill=(25,35,50), font=font)

sheet.save('sheet.png')
Path('wardrobe-outfits.json').write_bytes((json.dumps(catalog, ensure_ascii=False, separators=(',', ':'))+'\n').encode('utf-8'))
`;
  fs.writeFileSync(path.join(tempDir, 'catalog.json'), source);
  const res = spawnSync('uv', ['run', '--with', 'Pillow==11.1.0', 'python', '-c', py], {
    cwd: tempDir,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (res.error) throw res.error;
  assert.equal(res.status, 0, 'Pillow packing failed');
  const pending = path.join(tempDir, 'wardrobe-outfits.json');
  const packed = JSON.parse(fs.readFileSync(pending, 'utf8'));
  for (const i of indices) {
    assert.ok(fs.existsSync(path.join(tempDir, i+'.png')), 'Missing capture: '+data.entries[i].code);
    const icon = packed.entries[i].icon;
    const img = PNG.sync.read(Buffer.from(icon, 'base64'));
    assert.equal(img.width, 80);
    assert.equal(img.height, 112);
    assert.ok(new Set(img.data).size > 32, 'Blank thumbnail: '+data.entries[i].code);
    data.entries[i].icon = icon;
  }
  assert.deepEqual(packed, data, 'Packing changed fields outside the requested icons');
  return pending;
}

async function run() {
  const {values} = parseArgs({options: {code: {type: 'string', multiple: true}}});
  const requested = new Set((values.code || []).flatMap(v => v.toUpperCase().split(',')));
  const source = fs.readFileSync(OUTFITS_JSON, 'utf8');
  const data = JSON.parse(source);
  const {entries, count} = data;
  assert.ok(count > 0 && count === entries.length);
  const codes = new Set(entries.map(o => o.code));
  assert.ok(codes.size === count && entries.every(o => o.code), 'Expected a catalog with distinct outfit codes');
  for (const code of requested) assert.ok(codes.has(code), 'Unknown outfit code: '+code);
  const indices = entries.flatMap((o,i) => !requested.size || requested.has(o.code) ? [i] : []);
  console.log(`Rendering ${indices.length} / ${count} thumbnails...`);
  fs.mkdirSync(TEMP_ROOT, {recursive: true});
  const tempDir = fs.mkdtempSync(path.join(TEMP_ROOT, 'outfit-thumbs-'));
  try {
    await render(entries, indices, tempDir);
    const pending = pack(tempDir, source, data, indices);
    if (fs.readFileSync(OUTFITS_JSON, 'utf8') !== source) throw Error('Catalog changed during capture. Please run again.');
    const base = path.join(TEMP_ROOT, `verify-${count}-outfits-sheet`);
    let sheet = base+'.png';
    try {
      fs.copyFileSync(path.join(tempDir,'sheet.png'), sheet, fs.constants.COPYFILE_EXCL);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      sheet = base+'-'+tempDir.slice(-6)+'.png';
      fs.copyFileSync(path.join(tempDir,'sheet.png'), sheet, fs.constants.COPYFILE_EXCL);
    }
    fs.renameSync(pending, OUTFITS_JSON);
    console.log(`Updated ${indices.length} icons. Sheet: ${sheet}`);
  } finally {
    fs.rmSync(tempDir, {recursive: true, force: true});
  }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
