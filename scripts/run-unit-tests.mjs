// Runs the compiled unit tests with node:test. The file list is built here
// because Node 20 does not expand globs passed to `node --test`, and cmd.exe
// on Windows does not expand them either.
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const dir = path.join('out', 'test');
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.test.js'))
  .sort()
  .map((f) => path.join(dir, f));

if (files.length === 0) {
  console.error(`no compiled tests found in ${dir}; run "npm run pretest" first`);
  process.exit(1);
}

const res = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(res.status ?? 1);
