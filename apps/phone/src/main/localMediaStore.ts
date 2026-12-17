import fs from 'node:fs';
import path from 'node:path';
import {
  bytesToBase64,
  validateMediaHeader,
  type LocalMediaRecord,
  type LocalMediaStore,
  type MediaMime,
} from '@liberty-connect/protocol';

export interface CropBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface LocalMediaMeta {
  mediaId: string;
  mime: MediaMime;
  width: number;
  height: number;
  byteLength: number;
  sha256: string;
  savedAt: number;
  label: string;
  favorite: boolean;
  rotationDeg: 0 | 90 | 180 | 270;
  cropBox: CropBox | null;
  trashedAt: number | null;
}

export interface LocalMediaListItem extends LocalMediaMeta {
  dataUrl: string;
}

const MAX_LOCAL_MEDIA_BYTES = 2 * 1024 * 1024;

export class DiskLocalMediaStore implements LocalMediaStore {
  private readonly mediaDir: string;
  private readonly indexPath: string;
  private indexCache: Map<string, LocalMediaMeta> | null = null;

  constructor(userDataDir: string) {
    this.mediaDir = path.join(userDataDir, 'media');
    this.indexPath = path.join(this.mediaDir, 'index.json');
  }

  private loadIndex(): Map<string, LocalMediaMeta> {
    if (this.indexCache) return this.indexCache;
    const map = new Map<string, LocalMediaMeta>();
    if (fs.existsSync(this.indexPath)) {
      try {
        const list = JSON.parse(fs.readFileSync(this.indexPath, 'utf8')) as LocalMediaMeta[];
        for (const item of list) {
          map.set(item.mediaId, item);
        }
      } catch {
        // Ignore corrupt index
      }
    }
    this.indexCache = map;
    return map;
  }

  private persistIndex(): void {
    const map = this.loadIndex();
    fs.mkdirSync(this.mediaDir, { recursive: true });
    fs.writeFileSync(this.indexPath, JSON.stringify([...map.values()], null, 2), 'utf8');
  }

  private safeMediaFilePath(mediaId: string): string {
    const safeId = mediaId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.mediaDir, `${safeId}.bin`);
  }

  async save(record: LocalMediaRecord, label = 'Captured Photo'): Promise<void> {
    const checked = validateMediaHeader(record.bytes, { maxBytes: MAX_LOCAL_MEDIA_BYTES });
    fs.mkdirSync(this.mediaDir, { recursive: true });
    fs.writeFileSync(this.safeMediaFilePath(record.mediaId), record.bytes);

    const index = this.loadIndex();
    const existing = index.get(record.mediaId);
    index.set(record.mediaId, {
      mediaId: record.mediaId,
      mime: checked.mime,
      width: checked.width,
      height: checked.height,
      byteLength: checked.byteLength,
      sha256: checked.sha256,
      savedAt: record.savedAt,
      label: existing?.label ?? label,
      favorite: existing?.favorite ?? false,
      rotationDeg: existing?.rotationDeg ?? 0,
      cropBox: existing?.cropBox ?? null,
      trashedAt: existing?.trashedAt ?? null,
    });
    this.persistIndex();
  }

  async saveFromBytes(mediaId: string, bytes: Uint8Array, label: string, savedAt = Date.now()): Promise<LocalMediaMeta> {
    const checked = validateMediaHeader(bytes, { maxBytes: MAX_LOCAL_MEDIA_BYTES });
    await this.save(
      {
        mediaId,
        mime: checked.mime,
        width: checked.width,
        height: checked.height,
        byteLength: checked.byteLength,
        sha256: checked.sha256,
        bytes,
        savedAt,
      },
      label,
    );
    return this.loadIndex().get(mediaId)!;
  }

  async get(mediaId: string): Promise<LocalMediaRecord | null> {
    const meta = this.loadIndex().get(mediaId);
    if (!meta) return null;
    const filePath = this.safeMediaFilePath(mediaId);
    if (!fs.existsSync(filePath)) return null;
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    return {
      mediaId: meta.mediaId,
      mime: meta.mime,
      width: meta.width,
      height: meta.height,
      byteLength: meta.byteLength,
      sha256: meta.sha256,
      bytes,
      savedAt: meta.savedAt,
    };
  }

  listAll(): LocalMediaListItem[] {
    const index = this.loadIndex();
    const out: LocalMediaListItem[] = [];
    for (const meta of index.values()) {
      const filePath = this.safeMediaFilePath(meta.mediaId);
      if (!fs.existsSync(filePath)) continue;
      const bytes = new Uint8Array(fs.readFileSync(filePath));
      out.push({
        ...meta,
        dataUrl: `data:${meta.mime};base64,${bytesToBase64(bytes)}`,
      });
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  }

  toggleFavorite(mediaId: string): LocalMediaMeta | null {
    const index = this.loadIndex();
    const meta = index.get(mediaId);
    if (!meta) return null;
    const updated = { ...meta, favorite: !meta.favorite };
    index.set(mediaId, updated);
    this.persistIndex();
    return updated;
  }

  rotate(mediaId: string): LocalMediaMeta | null {
    const index = this.loadIndex();
    const meta = index.get(mediaId);
    if (!meta) return null;
    const nextRot = ((meta.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270;
    const updated = { ...meta, rotationDeg: nextRot };
    index.set(mediaId, updated);
    this.persistIndex();
    return updated;
  }

  setCrop(mediaId: string, cropBox: CropBox | null): LocalMediaMeta | null {
    const index = this.loadIndex();
    const meta = index.get(mediaId);
    if (!meta) return null;
    const updated = { ...meta, cropBox };
    index.set(mediaId, updated);
    this.persistIndex();
    return updated;
  }

  softDelete(mediaId: string, now = Date.now()): LocalMediaMeta | null {
    const index = this.loadIndex();
    const meta = index.get(mediaId);
    if (!meta) return null;
    const updated = { ...meta, trashedAt: now };
    index.set(mediaId, updated);
    this.persistIndex();
    return updated;
  }

  restore(mediaId: string): LocalMediaMeta | null {
    const index = this.loadIndex();
    const meta = index.get(mediaId);
    if (!meta) return null;
    const updated = { ...meta, trashedAt: null };
    index.set(mediaId, updated);
    this.persistIndex();
    return updated;
  }

  permanentDelete(mediaId: string): boolean {
    const index = this.loadIndex();
    const existed = index.delete(mediaId);
    const filePath = this.safeMediaFilePath(mediaId);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    this.persistIndex();
    return existed;
  }

  exportToFile(mediaId: string, destPath: string): void {
    const filePath = this.safeMediaFilePath(mediaId);
    if (!fs.existsSync(filePath)) {
      throw new Error('Media file not found locally.');
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(filePath, destPath);
  }
}
