import { app, safeStorage } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { connectWithPairingCode, type PairedOrca } from '../../../packages/orca-adapter/src/index.ts';

export type RemoteStatus = { address: string | null; remembered: boolean };

function canStore(): boolean {
  return safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
}

export function pairingPath(): string {
  return path.join(app.getPath('userData'), 'orca-pairing.enc');
}

export class RemoteSession {
  private connection?: PairedOrca;
  private pairing = false;
  private remembered = false;

  get adapter(): PairedOrca['adapter'] {
    if (!this.connection) throw new Error('먼저 Orca 서버를 연결해 주세요.');
    return this.connection.adapter;
  }

  status(): RemoteStatus {
    return { address: this.connection?.address ?? null, remembered: this.remembered };
  }

  async restore(): Promise<void> {
    try {
      const data = readFileSync(pairingPath());
      if (data.length > 32_768) return;
      let code: string;
      if (process.platform === 'darwin') {
        if (!await safeStorage.isAsyncEncryptionAvailable()) return;
        code = (await safeStorage.decryptStringAsync(data)).result;
      } else {
        if (!canStore()) return;
        code = safeStorage.decryptString(data);
      }
      this.connection = await connectWithPairingCode(code, true);
      this.remembered = true;
    } catch {
      // The connection form remains available if the saved credential cannot reconnect.
    }
  }

  async pair(input: unknown, endpointOverride?: unknown): Promise<RemoteStatus> {
    if (this.pairing || this.connection) throw new Error('이미 연결했거나 연결 중입니다.');
    if (typeof input !== 'string' || input.length > 16_384 || !input.trim()) {
      throw new Error('Orca 런타임 페어링 링크를 입력해 주세요.');
    }
    let override: string | undefined;
    if (endpointOverride !== undefined && endpointOverride !== null && endpointOverride !== '') {
      if (typeof endpointOverride !== 'string' || endpointOverride.length > 256) {
        throw new Error('서버 주소 덮어쓰기 형식이 올바르지 않습니다.');
      }
      override = endpointOverride.trim() || undefined;
    }
    this.pairing = true;
    try {
      this.connection = await connectWithPairingCode(input.trim(), false, override);
      this.remembered = await this.store(this.connection.savedCode);
      return this.status();
    } finally {
      this.pairing = false;
    }
  }

  disconnect(): void {
    this.connection = undefined;
    this.remembered = false;
    try { unlinkSync(pairingPath()); } catch { /* Saved pairing file may not exist. */ }
  }

  private async store(code: string): Promise<boolean> {
    let pending: string | undefined;
    try {
      let encrypted: Buffer;
      if (process.platform === 'darwin') {
        if (!await safeStorage.isAsyncEncryptionAvailable()) return false;
        encrypted = await safeStorage.encryptStringAsync(code);
      } else {
        if (!canStore()) return false;
        encrypted = safeStorage.encryptString(code);
      }
      const destination = pairingPath();
      pending = `${destination}.${randomUUID()}`;
      writeFileSync(pending, encrypted, { mode: 0o600, flag: 'wx' });
      renameSync(pending, destination);
      return true;
    } catch {
      if (pending) {
        try { unlinkSync(pending); } catch { /* The file was not written. */ }
      }
      return false;
    }
  }
}
