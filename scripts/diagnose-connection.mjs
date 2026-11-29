import { execFileSync } from 'node:child_process';
import { createConnection } from 'node:net';

function runCommand(bin, args) {
  try {
    return {
      ok: true,
      out: execFileSync(bin, args, { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    };
  } catch (error) {
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '').trim() : '';
    return { ok: false, out: stderr || (error instanceof Error ? error.message : String(error)) };
  }
}

function classifyHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === '127.0.0.1' || host === '::1' || host === '[::1]' || host === 'localhost') return 'loopback (same machine only)';
  if (host.endsWith('.ts.net')) return 'Tailscale MagicDNS';
  if (host.startsWith('[fd7a:115c:a1e0:') || host.startsWith('fd7a:115c:a1e0:')) return 'Tailscale IPv6';
  const parts = host.split('.');
  if (parts.length === 4 && parts.every(p => /^[0-9]{1,3}$/.test(p))) {
    const [a, b] = parts.map(Number);
    if (a === 100 && b >= 64 && b <= 127) return 'Tailscale IPv4 (100.64.0.0/10)';
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'Private LAN IPv4';
    return 'Public IPv4 (blocked by Android remote transport)';
  }
  return 'Hostname (non-Tailscale)';
}

function parseLinkMetadata(raw) {
  const trimmed = raw.trim();
  let b64 = trimmed;
  if (trimmed.toLowerCase().startsWith('orca://')) {
    const u = new URL(trimmed);
    b64 = u.searchParams.get('code') ?? u.hash.slice(1);
  }
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
  const endpoint = new URL(parsed.endpoint);
  return {
    scope: parsed.scope ?? 'unknown',
    endpoint: endpoint.href,
    host: endpoint.host,
    hostname: endpoint.hostname,
    port: Number(endpoint.port || (endpoint.protocol === 'wss:' ? 443 : 80)),
    classification: classifyHost(endpoint.hostname)
  };
}

function probeTcp(host, port) {
  return new Promise(resolve => {
    const cleanHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
    const socket = createConnection({ host: cleanHost, port, timeout: 3000 });
    const done = (ok, reason) => {
      socket.destroy();
      resolve({ ok, reason });
    };
    socket.once('connect', () => done(true, 'reachable'));
    socket.once('timeout', () => done(false, 'timeout (3s)'));
    socket.once('error', err => done(false, err.code || err.message));
  });
}

const args = process.argv.slice(2);
const flagValue = name => {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
};

console.log('=== Orca Activity Deck Connection Diagnostics ===');

const tsIp4 = runCommand('tailscale', ['ip', '-4']);
const tsIp6 = runCommand('tailscale', ['ip', '-6']);
console.log(`Tailscale IPv4: ${tsIp4.ok ? tsIp4.out.split(/\r?\n/)[0] : `unavailable (${tsIp4.out})`}`);
console.log(`Tailscale IPv6: ${tsIp6.ok ? tsIp6.out.split(/\r?\n/)[0] : 'unavailable'}`);

const orcaBin = process.platform === 'linux' ? 'orca-ide' : 'orca';
const orcaVer = runCommand(orcaBin, ['--version']);
console.log(`Local Orca CLI (${orcaBin}): ${orcaVer.ok ? orcaVer.out : 'not found on PATH'}`);

const adbDevices = runCommand('adb', ['devices']);
if (adbDevices.ok) {
  const ready = adbDevices.out.split(/\r?\n/).slice(1).map(l => l.trim()).filter(Boolean);
  console.log(`ADB devices: ${ready.length ? ready.join(', ') : 'none connected'}`);
  const rev = runCommand('adb', ['reverse', '--list']);
  console.log(`ADB reverse rules: ${rev.ok && rev.out ? rev.out : 'none'}`);
} else {
  console.log('ADB: not found or daemon unavailable');
}

const linkArg = flagValue('--link');
if (linkArg) {
  try {
    const info = parseLinkMetadata(linkArg);
    console.log('\nPairing link inspection (secret token omitted):');
    console.log(`  scope:          ${info.scope}${info.scope === 'runtime' ? ' (OK for Widget)' : ' (NOT supported — issue a runtime link)'}`);
    console.log(`  endpoint:       ${info.endpoint}`);
    console.log(`  classification: ${info.classification}`);
    const tcp = await probeTcp(info.hostname, info.port);
    console.log(`  TCP reachability: ${tcp.ok ? 'OK' : `FAILED (${tcp.reason})`}`);
    if (info.classification.startsWith('loopback')) {
      console.log('  Hint: This link points to loopback. Use --address <TailscaleIP:port> when running orca pair, or enter your Tailscale IP:port in the app override field.');
    }
  } catch (error) {
    console.log(`\nPairing link inspection FAILED: ${error instanceof Error ? error.message : String(error)}`);
    console.log('Hint: Bare IPs are not pairing links. Issue a runtime link via "orca-ide pair --address <TailscaleIP:6768>" or Orca Settings -> Remote Orca Servers.');
  }
}

const targetArg = flagValue('--target');
if (targetArg) {
  try {
    const url = new URL(`ws://${targetArg}`);
    const port = Number(url.port || 6768);
    const tcp = await probeTcp(url.hostname, port);
    console.log(`\nTCP probe (${url.hostname}:${port}, ${classifyHost(url.hostname)}): ${tcp.ok ? 'OK' : `FAILED (${tcp.reason})`}`);
  } catch {
    console.log(`\nInvalid --target value: ${targetArg} (expected host:port, e.g. 100.64.1.20:6768)`);
  }
}
