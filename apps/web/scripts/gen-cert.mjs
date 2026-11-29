import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';

const hostIp = process.argv[2] ?? '127.0.0.1';
const outDir = path.resolve(process.argv[3] ?? '.certs');
if (!isIP(hostIp)) {
  throw new Error(`Expected a valid IPv4 or IPv6 address, received: ${hostIp}`);
}

mkdirSync(outDir, { recursive: true, mode: 0o700 });
const keyPath = path.join(outDir, 'server.key');
const certPath = path.join(outDir, 'server.crt');
const san = hostIp === '127.0.0.1' ? 'IP:127.0.0.1' : `IP:${hostIp},IP:127.0.0.1`;

execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-days',
    '365',
    '-nodes',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-subj',
    `/CN=${hostIp}`,
    '-addext',
    `subjectAltName=${san}`
  ],
  { stdio: 'inherit' }
);

const fingerprint = execFileSync('openssl', ['x509', '-noout', '-fingerprint', '-sha256', '-in', certPath], {
  encoding: 'utf8'
}).trim();

console.log(`Generated TLS certificate for ${san}`);
console.log(`  cert: ${certPath}`);
console.log(`  key:  ${keyPath}`);
console.log(`  ${fingerprint}`);
