// Use the app's dependency versions without a second install or a junction.
module.exports = require('node:module').createRequire(
  require('node:path').resolve(__dirname, '../../SSS/package.json')
);
