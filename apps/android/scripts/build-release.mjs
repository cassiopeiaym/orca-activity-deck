import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const android = fileURLToPath(new URL('../', import.meta.url));
const signingDir = process.env.ORCA_ANDROID_SIGNING_DIR
  ?? join(homedir(), '.local', 'share', 'orca-bot-widget', 'android-signing');
const keyStore = resolve(signingDir, 'release.p12');
const password = resolve(signingDir, 'password');
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const expected = (await readFile(new URL('../release-certificate.sha256', import.meta.url), 'utf8')).trim();

if (!sdk) throw new Error('Set ANDROID_HOME to an Android SDK with Build Tools 35.0.0.');
if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('The release certificate SHA-256 is invalid.');

const keyArgs = ['--ks', keyStore, '--ks-key-alias', 'orca-widget-release', '--ks-pass', `file:${password}`];
const keytool = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'keytool') : 'keytool';
const keyCertificate = execFileSync(keytool, [
  '-exportcert', '-alias', 'orca-widget-release', '-keystore', keyStore, '-storepass:file', password
]);
if (createHash('sha256').update(keyCertificate).digest('hex') !== expected) {
  throw new Error('This keystore does not match the pinned Orca Activity Deck release certificate.');
}

const buildTools = join(sdk, 'build-tools', '35.0.0');
const apksigner = join(buildTools, 'apksigner');
execFileSync(join(android, 'gradlew'), ['--no-daemon', ':app:assembleRelease'], { cwd: android, stdio: 'inherit' });
const builds = join(android, 'app', 'build', 'outputs', 'apk', 'release');
const metadata = JSON.parse(await readFile(join(builds, 'output-metadata.json'), 'utf8'));
const [apk] = metadata.elements;
if (metadata.elements.length !== 1 || apk.outputFile !== 'app-release-unsigned.apk'
  || !/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(apk.versionName)) {
  throw new Error('Expected a single, unsigned Android release APK.');
}

const releases = fileURLToPath(new URL('../../../release/android-signed/', import.meta.url));
await mkdir(releases, { recursive: true });
const staging = await mkdtemp(join(releases, '.signing-'));
try {
  const name = `orca-activity-deck-${apk.versionName}.apk`;
  const signed = join(staging, name);
  const unsigned = join(builds, apk.outputFile);
  execFileSync(join(buildTools, 'zipalign'), ['-c', '-P', '16', '4', unsigned], { stdio: 'inherit' });
  execFileSync(apksigner, [
    'sign', ...keyArgs, '--v4-signing-enabled', 'false', '--out', signed, unsigned
  ], { stdio: 'inherit' });
  const verified = execFileSync(apksigner, ['verify', '--print-certs', signed], { encoding: 'utf8' });
  const signer = verified.match(/^Signer #1 certificate SHA-256 digest: ([a-f0-9]{64})$/m)?.[1];
  if (signer !== expected || verified.includes('Signer #2')) {
    throw new Error('The signed APK does not match the pinned release certificate.');
  }

  const digest = createHash('sha256').update(await readFile(signed)).digest('hex');
  await writeFile(join(staging, 'SHA256SUMS.txt'), `${digest}  ${name}\n`);
  const destination = join(releases, apk.versionName);
  await rename(staging, destination);
  console.log(`Verified release certificate: ${signer}`);
  console.log(join(destination, name));
} finally {
  await rm(staging, { recursive: true, force: true });
}
