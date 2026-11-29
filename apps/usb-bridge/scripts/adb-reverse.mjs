import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const remove = args.includes('--remove');
const portArg = args.find(arg => !arg.startsWith('--')) ?? process.env.ORCA_BRIDGE_PORT ?? '18765';
const port = Number(portArg);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error(`Invalid TCP port (expected 1024-65535): ${portArg}`);
  process.exit(1);
}

const devicesOut = execFileSync('adb', ['devices'], { encoding: 'utf8' });
const readyDevices = devicesOut
  .split(/\r?\n/)
  .slice(1)
  .map(line => line.trim())
  .filter(line => line.endsWith('\tdevice'));

if (readyDevices.length === 0) {
  console.error('No authorized Android USB device found.');
  console.error('Connect the phone with a USB data cable, enable USB debugging, and approve the host prompt.');
  process.exit(1);
}

const spec = `tcp:${port}`;
if (remove) {
  execFileSync('adb', ['reverse', '--remove', spec], { stdio: 'inherit' });
  console.log(`Removed adb reverse rule for ${spec}.`);
} else {
  execFileSync('adb', ['reverse', spec, spec], { stdio: 'inherit' });
  const list = execFileSync('adb', ['reverse', '--list'], { encoding: 'utf8' }).trim();
  console.log(`Configured USB reverse forwarding: phone 127.0.0.1:${port} -> host 127.0.0.1:${port}`);
  if (list) console.log(list);
}
