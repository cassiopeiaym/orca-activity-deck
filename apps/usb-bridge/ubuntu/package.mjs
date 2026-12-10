import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = dirname(fileURLToPath(import.meta.url));
const root = fileURLToPath(new URL('../../../', import.meta.url));
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const architecture = { x64: 'amd64', arm64: 'arm64' }[process.arch];
if (process.platform !== 'linux' || !architecture || !process.version.startsWith('v24.')) {
  throw new Error('Build the Ubuntu package on native amd64 or arm64 Linux with a Node.js 24 distribution.');
}
if (execFileSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).trim() !== architecture) {
  throw new Error('The build Node.js architecture must match the Debian architecture.');
}

const runtimeLicense = join(dirname(process.execPath), '..', 'LICENSE');
const staging = await mkdtemp(join(tmpdir(), 'orca-usb-bridge-package-'));
try {
  execFileSync('npm', ['run', 'build:bridge'], { cwd: root, stdio: 'inherit' });
  const library = join(staging, 'usr/lib/orca-usb-bridge');
  const bin = join(staging, 'usr/bin');
  const services = join(staging, 'usr/lib/systemd/user');
  const desktop = join(staging, 'usr/share/applications');
  const notices = join(staging, 'usr/share/doc/orca-usb-bridge');
  const debian = join(staging, 'DEBIAN');
  for (const directory of [library, bin, services, desktop, notices, debian]) {
    await mkdir(directory, { recursive: true });
  }

  await copyFile(process.execPath, join(library, 'node'));
  await copyFile(runtimeLicense, join(notices, 'Node-LICENSE'));
  try {
    await copyFile(join(root, 'LICENSE'), join(notices, 'Activity-Deck-LICENSE'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await copyFile(join(root, 'packages/orca-adapter/vendor/ORCA-LICENSE'), join(notices, 'ORCA-LICENSE'));
  for (const dependency of ['tweetnacl', 'ws', 'zod']) {
    await copyFile(join(root, 'node_modules', dependency, 'LICENSE'), join(notices, `${dependency}-LICENSE`));
  }
  await copyFile(join(root, 'apps/usb-bridge/dist/bridge.cjs'), join(library, 'bridge.cjs'));
  for (const script of ['bridge_host.py', 'bridge_gui.py']) {
    await copyFile(join(source, script), join(library, script));
  }
  await chmod(join(library, 'node'), 0o755);
  for (const command of ['orca-usb-bridge', 'orca-usb-bridge-gui']) {
    await copyFile(join(source, command), join(bin, command));
    await chmod(join(bin, command), 0o755);
  }
  await copyFile(join(source, 'orca-usb-bridge.service'), join(services, 'orca-usb-bridge.service'));
  await copyFile(join(source, 'orca-usb-bridge.desktop'), join(desktop, 'orca-usb-bridge.desktop'));

  await writeFile(join(debian, 'control'), [
    'Package: orca-usb-bridge',
    `Version: ${version}`,
    `Architecture: ${architecture}`,
    'Maintainer: cassiopeiaym <cassiopeiaym@users.noreply.github.com>',
    'Section: utils',
    'Priority: optional',
    'Depends: adb, android-sdk-platform-tools-common, python3 (>= 3.10), systemd, libc6 (>= 2.28), libstdc++6, libgcc-s1',
    'Recommends: python3-gi, gir1.2-gtk-3.0',
    'Description: Orca Activity Deck USB bridge for Ubuntu',
    ' User service, command-line controls, and a GTK launcher for Android USB connections.',
    ''
  ].join('\n'));

  const output = join(root, 'release/ubuntu-usb-bridge');
  await mkdir(output, { recursive: true });
  const artifact = join(output, `orca-activity-deck-usb-bridge_${version}_${architecture}.deb`);
  execFileSync('dpkg-deb', ['--root-owner-group', '-Zxz', '-z3', '--build', staging, artifact], { stdio: 'inherit' });
  console.log(artifact);
} finally {
  await rm(staging, { recursive: true, force: true });
}
