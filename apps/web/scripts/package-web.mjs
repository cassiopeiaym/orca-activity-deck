import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const version = process.argv[2];
if (!/^v\d+\.\d+\.\d+(?:-[a-z0-9]+(?:\.[a-z0-9]+)*)?$/.test(version ?? '')) {
  throw new Error('Pass a release tag such as v0.4.5-preview.1.');
}

const web = fileURLToPath(new URL('../', import.meta.url));
const root = fileURLToPath(new URL('../../../', import.meta.url));
const name = `orca-activity-deck-web-${version}`;
const output = join(root, 'release', 'web');
await mkdir(output, { recursive: true });
const staging = await mkdtemp(join(tmpdir(), 'orca-web-'));
const archiveDir = await mkdtemp(join(output, '.archive-'));
const archive = `${name}.tar.gz`;
try {
  execFileSync(process.execPath, [join(web, 'scripts', 'build-web.mjs')], { cwd: root, stdio: 'inherit' });
  const target = join(staging, name);
  await mkdir(join(target, 'licenses'), { recursive: true });
  await mkdir(join(target, 'scripts'));
  await copyFile(join(web, 'dist', 'server.cjs'), join(target, 'server.cjs'));
  await mkdir(join(target, 'public'));
  for (const file of ['index.html', 'style.css', 'client.js']) {
    await copyFile(join(web, 'dist', 'public', file), join(target, 'public', file));
  }

  for (const file of ['gen-cert.mjs', 'hash-password.mjs']) {
    await copyFile(join(web, 'scripts', file), join(target, 'scripts', file));
  }
  await copyFile(join(web, 'deploy', 'README.md'), join(target, 'README.md'));
  await copyFile(join(web, 'deploy', '.env.example'), join(target, '.env.example'));
  await copyFile(join(root, 'packages', 'orca-adapter', 'vendor', 'ORCA-LICENSE'), join(target, 'licenses', 'ORCA-LICENSE'));
  for (const dependency of ['tweetnacl', 'ws', 'zod']) {
    await copyFile(join(root, 'node_modules', dependency, 'LICENSE'), join(target, 'licenses', `${dependency}-LICENSE`));
  }
  try {
    await copyFile(join(root, 'LICENSE'), join(target, 'LICENSE'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  execFileSync('tar', ['-czf', join(archiveDir, archive), '-C', staging, name], { stdio: 'inherit' });
  await rename(join(archiveDir, archive), join(output, archive));
  console.log(join(output, archive));
} finally {
  await rm(staging, { recursive: true, force: true });
  await rm(archiveDir, { recursive: true, force: true });
}
