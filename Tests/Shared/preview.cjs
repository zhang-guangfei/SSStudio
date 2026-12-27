const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {start} = require('../../SSS/dev.cjs');
const app = path.resolve(__dirname, '../../SSS');
const previews = new WeakMap();

// All pages in a test share a port. Never open an existing user's profile.
async function url(browser) {
  if (process.argv.includes('--release')) return require('node:url').pathToFileURL(require('../../Packaging/paths.cjs').web).href;
  let service = previews.get(browser);
  if (!service) {
    service = start(0);
    previews.set(browser, service);
    browser.once('disconnected', async () => {
      try { await (await service).close() }
      catch (error) { console.error(error); process.exitCode = 1 }
    });
  }
  return (await service).url;
}

// The in-memory editor has no physical HTML artifact. Fingerprint sources
// and registered asset identifiers, excluding user data and previous reports.
function fingerprint() {
  const hash = createHash('sha256');
  if (process.argv.includes('--release')) return hash.update(fs.readFileSync(require('../../Packaging/paths.cjs').web)).digest('hex');
  for (const dir of ['Core','Shaders','DefaultData','abdata/source/manifests']) {
    const files = fs.readdirSync(path.join(app,dir), {recursive:true,withFileTypes:true});
    for (const file of files.filter(f=>f.isFile()).map(f=>path.join(f.parentPath,f.name)).sort()) {
      hash.update(path.relative(app,file).split(path.sep).join('/')).update('\0').update(fs.readFileSync(file));
    }
  }
  for (const file of ['package-lock.json','dev.cjs','editor-inputs.cjs','Tools/Builtin/payload.cjs','Tools/Builtin/startup-face.cjs'])
    hash.update(fs.readFileSync(path.join(app,file)));
  return hash.digest('hex');
}
// Camera presets start collapsed. Exercise the same disclosure as the user.
async function showCamera(page) {
  const toggle=page.locator('#maker-controls-toggle');
  if (await toggle.getAttribute('aria-expanded')==='false') await toggle.click();
  await page.locator('#maker-controls').waitFor({state:'visible'});
}
module.exports = {url,fingerprint,showCamera};
