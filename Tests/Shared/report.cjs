const fs = require('node:fs');
const path = require('node:path');
const escape = value => String(value).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);

function write(folder, result) {
  const {suite, started, total, rows} = result;
  const passed = rows.filter(r => r.ok).length;
  const skipped = rows.filter(r=>r.skipped).length;
  const failed = rows.length-passed-skipped;
  const cells = rows.map(r => `<details ${r.ok?'':'open'}><summary>
    <b class="${r.ok?'ok':'fail'}">${r.skipped?'跳过':r.ok?'通过':'失败'}</b>
    <span>${escape(r.name)} <small>${escape(r.command)}</small></span>
    <time>${(r.ms/1000).toFixed(2)} s</time></summary><pre>${escape(r.log)}</pre></details>`).join('');
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>SSStudio · 自动化测试</title>
  <style>
   :root{font:16px/1.55 system-ui,"Microsoft YaHei",sans-serif;color:#19304b;background:#f2f6fc}
   body{max-width:940px;margin:clamp(12px,4vw,52px) auto;padding:0 16px}
   h1{margin:.25em 0} header{background:#172c49;color:white;padding:24px;border-radius:16px}
   header small{color:#b5d7ff}progress{width:100%;height:10px;accent-color:#3fba9c}
   p{color:#526880}.ok{color:#13705a}.fail{color:#b93339}
   details{border-radius:10px;background:white;padding:14px;margin:8px 0}
   summary{cursor:pointer;display:grid;align-items:center;grid-template-columns:52px minmax(0,1fr) auto}
   summary small{display:block;color:#526880;overflow-wrap:anywhere}
   time{font-variant-numeric:tabular-nums}pre{background:#f6f8fc;white-space:pre-wrap;overflow-wrap:anywhere;padding:12px}
  </style>
  <header><small>SSStudio　/　charaAuto　·　${escape(started)}</small>
  <h1>${suite==='full'?'完整开发测试':'快速测试'}</h1>
  已执行 ${rows.length} / ${total}　·　通过 ${passed}　·　失败 ${failed}　·　跳过 ${skipped}
  <progress value="${rows.length}" max="${total}"></progress></header>
  <p>点击项目查看日志。${rows.length<total?'上次运行尚未完成，请刷新查看最新结果。':'本次测试不包括发行包验收。'}</p>
  ${rows.some(r=>r.ok && r.command==='UI/startup.cjs')?'<p><a href="../Screenshots/startup.png">查看默认人物启动截图</a></p>':''}
  ${cells}</html>`;
  fs.writeFileSync(path.join(folder,'latest.json'),JSON.stringify(result,null,2)+'\n');
  fs.writeFileSync(path.join(folder,'index.html'),html);
}
module.exports = {write};
