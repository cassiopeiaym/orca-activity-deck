import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { startUsbBridge, type BridgeMode } from './server.ts';
import { connectWithPairingCode } from '../../../packages/orca-adapter/src/index.ts';

async function main(): Promise<void> {
  const modeEnv = process.env.ORCA_BRIDGE_MODE ?? 'demo';
  if (modeEnv !== 'demo' && modeEnv !== 'live' && modeEnv !== 'remote') {
    throw new Error(`Unsupported ORCA_BRIDGE_MODE: ${modeEnv}`);
  }
  const mode: BridgeMode = modeEnv;
  const port = Number(process.env.ORCA_BRIDGE_PORT ?? '18765');
  const credentialFile = mode === 'remote' ? process.env.ORCA_BRIDGE_CREDENTIAL_FILE : undefined;
  const restoring = !!credentialFile && existsSync(credentialFile);
  const offerFile = restoring ? credentialFile : process.env.ORCA_BRIDGE_PAIRING_FILE;
  const pairingCode = mode !== 'remote' ? undefined : offerFile
    ? readFileSync(offerFile, 'utf8').trim()
    : process.env.ORCA_BRIDGE_PAIRING_CODE;

  const running = await startUsbBridge({
    host: '127.0.0.1',
    port,
    mode,
    pairingCode,
    allowLiveWrites: process.env.ORCA_BRIDGE_ENABLE_WRITES === '1',
    allowLiveReplies: process.env.ORCA_BRIDGE_ENABLE_REPLIES === '1',
    pairWithCode: async code => {
      const connected = await connectWithPairingCode(code, restoring);
      if (credentialFile && !restoring) {
        mkdirSync(dirname(credentialFile), { recursive: true, mode: 0o700 });
        const pending = `${credentialFile}.${randomUUID()}`;
        try {
          writeFileSync(pending, connected.savedCode + '\n', { mode: 0o600, flag: 'wx' });
          renameSync(pending, credentialFile);
        } finally {
          rmSync(pending, { force: true });
        }
      }
      return connected;
    },
    bridgeToken: process.env.ORCA_BRIDGE_TOKEN || undefined
  });

  console.log(`Orca Activity Deck USB bridge listening at ${running.url} (mode=${mode})`);
  console.log(`Next on this computer: npm run bridge:adb -- ${running.port}`);
  console.log(`Then open Android app -> USB 브리지 모드 (port ${running.port}).`);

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
