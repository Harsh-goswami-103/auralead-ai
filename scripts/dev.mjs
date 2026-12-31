import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, isAbsolute, join } from 'node:path';

// The web server and worker must use the same Node ABI as better-sqlite3.
const pinned = readFileSync(new URL('../.nvmrc', import.meta.url), 'utf8').trim();
const path = process.env.PATH ?? '';

function resolveNode() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major === 22 && minor >= 12) return process.execPath;

  const executable = process.platform === 'win32' ? 'node.exe' : 'node';
  for (const dir of new Set(path.split(delimiter))) {
    if (!isAbsolute(dir) || dir === dirname(process.execPath)) continue;
    const candidate = join(dir, executable);
    if (!existsSync(candidate)) continue;
    const version = spawnSync(candidate, ['--version'], { encoding: 'utf8', timeout: 3000 });
    if (version.stdout?.trim() === `v${pinned}`) return candidate;
  }
  console.error(`Found Node ${process.version}. Activate Node ${pinned} (.nvmrc) before starting the app.`);
  process.exit(1);
}

const node = resolveNode();
if (node !== process.execPath) console.log(`Using Node ${pinned} from ${dirname(node)}`);
const require = createRequire(import.meta.url);
const [, , target, ...args] = process.argv;
const command = target === 'worker'
  ? [require.resolve('tsx/cli'), 'worker/index.ts']
  : [require.resolve('next/dist/bin/next'), 'dev'];
const child = spawn(node, [...command, ...args], {
  stdio: 'inherit',
  env: { ...process.env, PATH: dirname(node) + delimiter + path },
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
});
