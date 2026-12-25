const path = require('node:path');
const app = path.resolve(__dirname,'../../SSS');

// Serve only app scripts and their typed JSON imports to the synthetic origin.
module.exports = function serveModule(route, file) {
  const script = /^\/(Core|Shaders|node_modules)\/[\w./@-]+\.m?js$/.test(file);
  const config = /^\/(DefaultData|Tools\/Library)\/[\w./-]+\.json$/.test(file);
  if (!(script || config) || file.split('/').includes('..')) return route.abort();
  return route.fulfill({
    contentType: config ? 'application/json' : 'text/javascript',
    path: path.join(app,file)
  });
};
