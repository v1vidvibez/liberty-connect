import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ErrorCode, ProtocolError } from '@liberty-connect/protocol';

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

export interface PinHashRecord {
  saltHex: string;
  hashHex: string;
  createdAt: number;
  length?: number | undefined;
}

export interface PhonePairingCredentials {
  uid: string;
  username: string;
  pairingToken: string;
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    databaseURL: string;
    projectId: string;
    appId: string;
  };
}

export interface PhoneVaultStatus {
  encryptionAvailable: boolean;
  persistenceMode: 'dpapi' | 'memory_only';
  hasPairingCredentials: boolean;
}

export function validatePinFormat(pin: string): void {
  if (!/^\d{4,8}$/.test(pin)) {
    throw new ProtocolError(ErrorCode.E_SCHEMA, 'PIN must be 4 to 8 digits.');
  }
}

export function hashPin(pin: string, now: number = Date.now()): PinHashRecord {
  validatePinFormat(pin);
  const salt = randomBytes(16);
  const derived = scryptSync(pin, salt, 32);
  return {
    saltHex: salt.toString('hex'),
    hashHex: derived.toString('hex'),
    createdAt: now,
    length: pin.length,
  };
}

export function verifyPin(pin: string, record: PinHashRecord): boolean {
  if (!/^\d{4,8}$/.test(pin)) {
    return false;
  }
  const salt = Buffer.from(record.saltHex, 'hex');
  const expected = Buffer.from(record.hashHex, 'hex');
  const actual = scryptSync(pin, salt, expected.length);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/**
 * Fail-closed Phone pairing secret vault via OS safeStorage (DPAPI).
 * When OS encryption is unavailable, stores pairing credentials strictly in memory.
 */
export class PhoneSecretVault {
  private readonly safeStorage: SafeStorageAdapter;
  private readonly disk: DiskAdapter;
  private pairingMem: PhonePairingCredentials | null = null;
  private static readonly SLOT = 'phone-pairing.bin';

  constructor(options: { safeStorage: SafeStorageAdapter; disk: DiskAdapter }) {
    this.safeStorage = options.safeStorage;
    this.disk = options.disk;
  }

  setPairingCredentials(creds: PhonePairingCredentials): void {
    this.pairingMem = creds;
    if (!this.safeStorage.isEncryptionAvailable()) {
      // Fail-closed: zero plaintext disk fallback
      return;
    }
    const encrypted = this.safeStorage.encryptString(JSON.stringify(creds));
    this.disk.write(PhoneSecretVault.SLOT, encrypted);
  }

  getPairingCredentials(): PhonePairingCredentials | null {
    if (this.pairingMem !== null) {
      return this.pairingMem;
    }
    if (!this.safeStorage.isEncryptionAvailable()) {
      return null;
    }
    const raw = this.disk.read(PhoneSecretVault.SLOT);
    if (!raw || raw.byteLength === 0) return null;
    try {
      const json = this.safeStorage.decryptString(raw);
      this.pairingMem = JSON.parse(json) as PhonePairingCredentials;
      return this.pairingMem;
    } catch {
      return null;
    }
  }

  clearPairingCredentials(): void {
    this.pairingMem = null;
    this.disk.remove(PhoneSecretVault.SLOT);
  }

  getStatus(): PhoneVaultStatus {
    const encryptionAvailable = this.safeStorage.isEncryptionAvailable();
    return {
      encryptionAvailable,
      persistenceMode: encryptionAvailable ? 'dpapi' : 'memory_only',
      hasPairingCredentials: this.getPairingCredentials() !== null,
    };
  }
}

export class PinLockDiskStore {
  private readonly filePath: string;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'pin-lock.json');
  }

  hasPin(): boolean {
    return this.read() !== null;
  }

  read(): PinHashRecord | null {
    if (!fs.existsSync(this.filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as PinHashRecord;
      if (typeof parsed.saltHex === 'string' && typeof parsed.hashHex === 'string') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  save(record: PinHashRecord): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(record, null, 2), 'utf8');
  }

  clear(): void {
    if (fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
  }
}

export function createElectronPhoneVault(
  userDataDir: string,
  electronSafeStorage: {
    isEncryptionAvailable(): boolean;
    encryptString(plainText: string): Buffer;
    decryptString(encrypted: Buffer): string;
  },
): PhoneSecretVault {
  const vaultDir = path.join(userDataDir, 'vault');
  return new PhoneSecretVault({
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
