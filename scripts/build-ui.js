// Cross-platform "ng build" with the pure-JS Sass compiler (the embedded one is blocked on some machines).
const { spawnSync } = require('node:child_process');
const ng = require.resolve('@angular/cli/bin/ng.js');
const r = spawnSync(process.execPath, [ng, 'build', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, NG_BUILD_SASS_EMBEDDED: '0' },
});
process.exit(r.status ?? 1);
