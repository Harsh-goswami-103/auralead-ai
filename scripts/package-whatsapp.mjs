// Create an isolated deployment context. Never upload .env, local databases, or the dashboard.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const stage = mkdtempSync(join(tmpdir(), 'auralead-whatsapp-'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// The generated client is embedded in the bundle. The container only runs migrations.
pkg.scripts = {};
writeFileSync(join(stage, 'package.json'), JSON.stringify(pkg));
for (const dir of ['src/lib', 'prisma']) mkdirSync(join(stage, dir), { recursive: true });
for (const file of ['package-lock.json', 'prisma.config.ts', 'src/lib/config.ts', 'src/lib/env-load.ts',
  'src/lib/paths.ts', 'prisma/schema.prisma', 'prisma/migrations']) {
  cpSync(join(root, file), join(stage, file), { recursive: true });
}
execFileSync(process.execPath, ['node_modules/tsup/dist/cli-default.js', '--entry.whatsapp', 'worker/whatsapp-http.ts',
  '--format', 'esm', '--platform', 'node', '--target', 'node22', '--out-dir', join(stage, 'dist')], { cwd: root });
writeFileSync(join(stage, 'Dockerfile'), `FROM node:22-bookworm
WORKDIR /app
COPY package*.json ./
RUN npm ci --include=dev --no-audit --no-fund
COPY . .
ENV NODE_ENV=production
CMD ["sh","-c","node node_modules/prisma/build/index.js migrate deploy && exec node dist/whatsapp.js"]
`);
console.log(stage);
