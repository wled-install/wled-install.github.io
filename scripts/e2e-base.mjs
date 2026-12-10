// Preview check (G-39): build the site under a base path like a project page in the test account
// (wled-develop.github.io/<repo>/) and run tests/e2e/base-path.spec.ts and counter.spec.ts (previews never count) against it. Afterwards the
// normal build ("/") is restored, so `npm run e2e` keeps testing the production build.
//
//   npm run e2e:base [-- /mein-pfad/]
import { spawnSync } from 'node:child_process';

const base = process.argv[2] ?? '/preview-test/';
// Git Bash (MSYS) would rewrite "/preview-test/" into a Windows path when it passes it on
const NO_PATHCONV = { MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*' };
const run = (args, env) => {
  const r = spawnSync('npm', args, {
    stdio: 'inherit',
    env: { ...process.env, ...NO_PATHCONV, ...env },
    shell: process.platform === 'win32',
  });
  return r.status ?? 1;
};
let status = run(['run', 'build'], { BASE_PATH: base });
if (status === 0)
  status = run(['exec', '--', 'playwright', 'test', 'tests/e2e/base-path.spec.ts', 'tests/e2e/counter.spec.ts'], { BASE_PATH: base });
// restore the production build (also after a failure)
const restore = run(['run', 'build'], { BASE_PATH: '' });
process.exit(status || restore);
