import fs from 'node:fs';
import path from 'node:path';
import type { ClientAssignableRole } from '@liberty-connect/protocol';

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Uint8Array;
  decryptString(encrypted: Uint8Array): string;
}

export interface DiskAdapter {
  read(slot: string): Uint8Array | null;
  write(slot: string, data: Uint8Array): void;
  remove(slot: string): void;
}

export type TabletAgency = 'pd' | 'sheriff' | 'fire' | 'ems' | 'civilian';

export interface TabletPairingCredentials {
  uid: string;
  username: string;
  role: ClientAssignableRole;
  agency?: TabletAgency;
  callsign?: string | null;
  pairingToken: string;
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    databaseURL: string;
    projectId: string;
    appId: string;
  };
}

export interface TabletVaultStatus {
  encryptionAvailable: boolean;
  persistenceMode: 'dpapi' | 'memory_only';
  hasPairingCredentials: boolean;
}

/**
 * Fail-closed Tablet secret vault via OS safeStorage (DPAPI).
 * When OS encryption is unavailable, stores pairing credentials strictly in memory.
 */
export class TabletSecretVault {
  private readonly safeStorage: SafeStorageAdapter;
  private readonly disk: DiskAdapter;
  private pairingMem: TabletPairingCredentials | null = null;
  private static readonly SLOT = 'tablet-pairing.bin';

  constructor(options: { safeStorage: SafeStorageAdapter; disk: DiskAdapter }) {
    this.safeStorage = options.safeStorage;
    this.disk = options.disk;
  }

  setPairingCredentials(creds: TabletPairingCredentials): void {
    this.pairingMem = creds;
    if (!this.safeStorage.isEncryptionAvailable()) {
      return;
    }
    const encrypted = this.safeStorage.encryptString(JSON.stringify(creds));
    this.disk.write(TabletSecretVault.SLOT, encrypted);
  }

  getPairingCredentials(): TabletPairingCredentials | null {
    if (this.pairingMem !== null) {
      return this.pairingMem;
    }
    if (!this.safeStorage.isEncryptionAvailable()) {
      return null;
    }
    const raw = this.disk.read(TabletSecretVault.SLOT);
    if (!raw || raw.byteLength === 0) return null;
    try {
      const json = this.safeStorage.decryptString(raw);
      this.pairingMem = JSON.parse(json) as TabletPairingCredentials;
      return this.pairingMem;
    } catch {
      return null;
    }
  }

  clearPairingCredentials(): void {
    this.pairingMem = null;
    this.disk.remove(TabletSecretVault.SLOT);
  }

  getStatus(): TabletVaultStatus {
    const encryptionAvailable = this.safeStorage.isEncryptionAvailable();
    return {
      encryptionAvailable,
      persistenceMode: encryptionAvailable ? 'dpapi' : 'memory_only',
      hasPairingCredentials: this.getPairingCredentials() !== null,
    };
  }
}

export function createElectronTabletVault(
  userDataDir: string,
  electronSafeStorage: {
    isEncryptionAvailable(): boolean;
    encryptString(plainText: string): Buffer;
    decryptString(encrypted: Buffer): string;
  },
): TabletSecretVault {
  const vaultDir = path.join(userDataDir, 'vault');
  return new TabletSecretVault({
    safeStorage: {
      isEncryptionAvailable: () => electronSafeStorage.isEncryptionAvailable(),
      encryptString: (plain) => electronSafeStorage.encryptString(plain),
      decryptString: (enc) => electronSafeStorage.decryptString(Buffer.from(enc)),
    },
    disk: {
      read: (slot) => {
        const p = path.join(vaultDir, slot);
        if (!fs.existsSync(p)) return null;
        return new Uint8Array(fs.readFileSync(p));
      },
      write: (slot, data) => {
        fs.mkdirSync(vaultDir, { recursive: true });
        fs.writeFileSync(path.join(vaultDir, slot), data);
      },
      remove: (slot) => {
        const p = path.join(vaultDir, slot);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      },
    },
  });
}
