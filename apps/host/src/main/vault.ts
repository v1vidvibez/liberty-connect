import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Uint8Array;
  decryptString(encrypted: Uint8Array): string;
}

export interface VaultDiskAdapter {
  read(slot: string): Uint8Array | null;
  write(slot: string, data: Uint8Array): void;
  remove(slot: string): void;
}

export interface VaultStatus {
  encryptionAvailable: boolean;
  persistenceMode: 'dpapi' | 'memory_only';
  hasServerKey: boolean;
  hasFirebaseAuth: boolean;
}

export interface FirebaseAuthSecret {
  email?: string | undefined;
  password?: string | undefined;
  mode: 'anonymous' | 'email_password';
}

const SLOTS = {
  serverKey: 'erlc-server-key.bin',
  firebaseAuth: 'firebase-auth.bin',
  inviteHmac: 'invite-hmac.bin',
} as const;

/**
 * Fail-closed Host Secret Vault backed by Windows safeStorage (DPAPI).
 * If OS encryption is unavailable, operates strictly memory-only and NEVER writes plaintext
 * or custom-encrypted files to disk.
 */
export class HostSecretVault {
  private readonly safeStorage: SafeStorageAdapter;
  private readonly disk: VaultDiskAdapter;
  private serverKeyMem: string | null = null;
  private firebaseAuthMem: FirebaseAuthSecret | null = null;
  private inviteHmacMem: string | null = null;

  constructor(options: { safeStorage: SafeStorageAdapter; disk: VaultDiskAdapter }) {
    this.safeStorage = options.safeStorage;
    this.disk = options.disk;
  }

  private get canPersist(): boolean {
    return this.safeStorage.isEncryptionAvailable();
  }

  private writeSlot(slot: string, value: string): void {
    if (!this.canPersist) {
      // Fail-closed: never fall back to plaintext or custom disk encryption
      return;
    }
    const encrypted = this.safeStorage.encryptString(value);
    this.disk.write(slot, encrypted);
  }

  private readSlot(slot: string): string | null {
    if (!this.canPersist) {
      return null;
    }
    const raw = this.disk.read(slot);
    if (!raw || raw.byteLength === 0) {
      return null;
    }
    try {
      return this.safeStorage.decryptString(raw);
    } catch {
      return null;
    }
  }

  setServerKey(key: string): void {
    const trimmed = key.trim();
    if (!trimmed) {
      this.clearServerKey();
      return;
    }
    this.serverKeyMem = trimmed;
    this.writeSlot(SLOTS.serverKey, trimmed);
  }

  getServerKey(): string | null {
    if (this.serverKeyMem !== null) {
      return this.serverKeyMem;
    }
    const loaded = this.readSlot(SLOTS.serverKey);
    if (loaded !== null) {
      this.serverKeyMem = loaded;
    }
    return this.serverKeyMem;
  }

  clearServerKey(): void {
    this.serverKeyMem = null;
    this.disk.remove(SLOTS.serverKey);
  }

  setFirebaseAuthSecret(secret: FirebaseAuthSecret): void {
    this.firebaseAuthMem = secret;
    this.writeSlot(SLOTS.firebaseAuth, JSON.stringify(secret));
  }

  getFirebaseAuthSecret(): FirebaseAuthSecret | null {
    if (this.firebaseAuthMem !== null) {
      return this.firebaseAuthMem;
    }
    const loaded = this.readSlot(SLOTS.firebaseAuth);
    if (loaded !== null) {
      try {
        this.firebaseAuthMem = JSON.parse(loaded) as FirebaseAuthSecret;
      } catch {
        this.firebaseAuthMem = null;
      }
    }
    return this.firebaseAuthMem;
  }

  clearFirebaseAuthSecret(): void {
    this.firebaseAuthMem = null;
    this.disk.remove(SLOTS.firebaseAuth);
  }

  getOrCreateInviteHmacKey(): string {
    if (this.inviteHmacMem !== null) {
      return this.inviteHmacMem;
    }
    const loaded = this.readSlot(SLOTS.inviteHmac);
    if (loaded !== null) {
      this.inviteHmacMem = loaded;
      return loaded;
    }
    const generated = randomBytes(32).toString('hex');
    this.inviteHmacMem = generated;
    this.writeSlot(SLOTS.inviteHmac, generated);
    return generated;
  }

  getStatus(): VaultStatus {
    const encryptionAvailable = this.canPersist;
    return {
      encryptionAvailable,
      persistenceMode: encryptionAvailable ? 'dpapi' : 'memory_only',
      hasServerKey: this.getServerKey() !== null,
      hasFirebaseAuth: this.getFirebaseAuthSecret() !== null,
    };
  }
}

export function createElectronVault(
  userDataDir: string,
  electronSafeStorage: {
    isEncryptionAvailable(): boolean;
    encryptString(plainText: string): Buffer;
    decryptString(encrypted: Buffer): string;
  },
): HostSecretVault {
  const vaultDir = path.join(userDataDir, 'vault');

  const safeStorageAdapter: SafeStorageAdapter = {
    isEncryptionAvailable: () => electronSafeStorage.isEncryptionAvailable(),
    encryptString: (plain) => electronSafeStorage.encryptString(plain),
    decryptString: (encrypted) => electronSafeStorage.decryptString(Buffer.from(encrypted)),
  };

  const diskAdapter: VaultDiskAdapter = {
    read: (slot) => {
      const target = path.join(vaultDir, slot);
      if (!fs.existsSync(target)) return null;
      return new Uint8Array(fs.readFileSync(target));
    },
    write: (slot, data) => {
      fs.mkdirSync(vaultDir, { recursive: true });
      fs.writeFileSync(path.join(vaultDir, slot), data);
    },
    remove: (slot) => {
      const target = path.join(vaultDir, slot);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    },
  };

  return new HostSecretVault({ safeStorage: safeStorageAdapter, disk: diskAdapter });
}
