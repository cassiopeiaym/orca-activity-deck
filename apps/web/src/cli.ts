import { readFileSync } from 'node:fs';
import { loadUsersFromEnv } from './auth.ts';
import { startWebServer, type WebMode } from './server.ts';

async function main(): Promise<void> {
  const modeEnv = process.env.ORCA_WEB_MODE ?? 'demo';
  if (modeEnv !== 'demo' && modeEnv !== 'remote' && modeEnv !== 'live') {
    throw new Error(`Unsupported ORCA_WEB_MODE: ${modeEnv}`);
  }
  const mode: WebMode = modeEnv;
  const host = process.env.ORCA_WEB_HOST ?? '127.0.0.1';
  const port = Number(process.env.ORCA_WEB_PORT ?? '8443');
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('ORCA_WEB_PORT must be a valid TCP port.');
  }
  const certPath = process.env.ORCA_WEB_TLS_CERT;
  const keyPath = process.env.ORCA_WEB_TLS_KEY;
  if (!certPath || !keyPath) {
    throw new Error('Set ORCA_WEB_TLS_CERT and ORCA_WEB_TLS_KEY for HTTPS.');
  }
  const users = loadUsersFromEnv(process.env);
  const running = await startWebServer({
    host,
    port,
    mode,
    tlsCert: readFileSync(certPath),
    tlsKey: readFileSync(keyPath),
    users,
    pairingFile: process.env.ORCA_WEB_PAIRING_FILE || undefined,
    allowLiveWrites: process.env.ORCA_WEB_ENABLE_WRITES === '1'
  });

  console.log(`Orca Activity Deck web server listening at ${running.url} (mode=${mode})`);

  const shutdown = () => {
    void running.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
