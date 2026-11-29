import { readFileSync } from 'node:fs';
import { startUsbBridge, type BridgeMode } from './server.ts';

async function main(): Promise<void> {
  const modeEnv = process.env.ORCA_BRIDGE_MODE ?? 'demo';
  if (modeEnv !== 'demo' && modeEnv !== 'live' && modeEnv !== 'remote') {
    throw new Error(`Unsupported ORCA_BRIDGE_MODE: ${modeEnv}`);
  }
  const mode: BridgeMode = modeEnv;
  const port = Number(process.env.ORCA_BRIDGE_PORT ?? '18765');
  const pairingCode = process.env.ORCA_BRIDGE_PAIRING_FILE
    ? readFileSync(process.env.ORCA_BRIDGE_PAIRING_FILE, 'utf8').trim()
    : process.env.ORCA_BRIDGE_PAIRING_CODE;

  const running = await startUsbBridge({
    host: '127.0.0.1',
    port,
    mode,
    pairingCode,
    allowLiveWrites: process.env.ORCA_BRIDGE_ENABLE_WRITES === '1',
    bridgeToken: process.env.ORCA_BRIDGE_TOKEN || undefined
  });

  console.log(`Orca Activity Deck USB bridge listening at ${running.url} (mode=${mode}, writes=${running.writesEnabled})`);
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
