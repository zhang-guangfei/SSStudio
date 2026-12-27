const assert = require('node:assert/strict');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('../Shared/deps.cjs')('playwright');
const preview = require('../Shared/preview.cjs');
const baseline = require('../Baselines/startup.json');

async function check() {
  execFileSync(process.execPath,[path.resolve(__dirname,'../../SSS/Tools/Library/catalog.mjs'),'--check'],
    {stdio:'inherit',windowsHide:true});
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const url = await preview.url(browser);
    const page = await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.url()+' '+r.status()) });
    await page.goto(url, {waitUntil:'commit'});
    await page.waitForFunction(() => document.body.dataset.ready && !document.querySelector('#app').inert,
      null, {timeout:90000});
    assert.equal(await page.getAttribute('body', 'data-ready'), 'yes');
    assert.equal(await page.title(), 'CharaAuto');
    assert.ok(await page.isVisible('#stage canvas'));
    const version=require('../../SSS/package.json').version.split('.').slice(0,2).join('.');
    assert.equal((await page.textContent('.version')).trim().split(/\s+/).pop(),'v'+version);
    assert.equal(await page.textContent('#revision'), baseline.revision);
    assert.equal(await page.inputValue('#maker-shading'), baseline.shading);
    assert.deepEqual(await page.locator('#maker-shading option').evaluateAll(options=>options.map(o=>o.value)), baseline.modes);
    assert.deepEqual(await page.locator('[data-maker-tab]').allTextContents(), baseline.menus);
    const count = Number(await page.textContent('#statistics [data-stat=meshes]'));
    assert.ok(count > 2);
    await page.screenshot({path:path.resolve(__dirname,'../Screenshots/startup.png')});
    const name = await page.textContent('#title');
    await page.click('#header [data-act=rename]');
    await page.fill('#new-name', 'QA-0000');
    await page.click('[data-act=apply-name]');
    await page.locator('#dirty').waitFor({state:'visible'});
    assert.equal(await page.textContent('#title'), 'QA-0000');
    assert.equal(await page.title(), 'CharaAuto');
    await page.click('#undo');
    await page.waitForFunction(previous => document.querySelector('#title').textContent === previous, name);
    assert.equal(await page.title(), 'CharaAuto');
    assert.deepEqual(errors, []);
    console.log('PASS 00 · SVS · '+count+' meshes');
  } finally {
    await browser.close();
  }
}
check().catch(error => {console.error(error); process.exitCode=1});
