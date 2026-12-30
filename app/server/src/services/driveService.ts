import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import type { FileEntityType, FileRegistryEntry } from '../types/models';
import { currentYearMonth, genId, safeFileSegment } from '../utils/security';
import { alertService } from './alertService';

interface UploadParams {
  entityType: FileEntityType;
  entityId: string;
  supplierId: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
  ordenCarga?: string;
  remision?: string;
}

export class DriveService {
  private cachedAccessToken: string | null = null;
  private tokenExpiresAt = 0;
  private folderCache = new Map<string, string>();

  public isGoogleDriveConfigured(): boolean {
    return Boolean(
      env.googleDriveClientId && env.googleDriveClientSecret && env.googleDriveRefreshToken
    );
  }

  private async getAccessToken(): Promise<string> {
    if (this.cachedAccessToken && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.cachedAccessToken;
    }
    const body = new URLSearchParams({
      client_id: env.googleDriveClientId,
      client_secret: env.googleDriveClientSecret,
      refresh_token: env.googleDriveRefreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Error OAuth2 Google Drive (${res.status}): ${txt}`);
    }
    const data = (await res.json()) as { access_token: string; expires_in: number };
    this.cachedAccessToken = data.access_token;
    this.tokenExpiresAt = Date.now() + (data.expires_in || 3600) * 1000;
    return this.cachedAccessToken;
  }

  private async ensureFolder(name: string, parentId?: string): Promise<string> {
    const cacheKey = `${parentId || 'ROOT'}::${name}`;
    const existingCached = this.folderCache.get(cacheKey);
    if (existingCached) return existingCached;

    const token = await this.getAccessToken();
    const safeName = name.replace(/'/g, "\\'");
    const queryParts = [
      `name = '${safeName}'`,
      "mimeType = 'application/vnd.google-apps.folder'",
      'trashed = false',
    ];
    if (parentId) queryParts.push(`'${parentId}' in parents`);

    const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      queryParts.join(' and ')
    )}&fields=files(id,name)&pageSize=1`;

    const searchRes = await fetch(searchUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (searchRes.ok) {
      const json = (await searchRes.json()) as { files?: Array<{ id: string }> };
      if (json.files && json.files[0]?.id) {
        this.folderCache.set(cacheKey, json.files[0].id);
        return json.files[0].id;
      }
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    if (!createRes.ok) {
      const txt = await createRes.text();
      throw new Error(`Error creando carpeta en Google Drive '${name}': ${txt}`);
    }
    const created = (await createRes.json()) as { id: string };
    this.folderCache.set(cacheKey, created.id);
    return created.id;
  }

  private async uploadToGoogleDrive(
    folderSegments: string[],
    storedFileName: string,
    mimeType: string,
    buffer: Buffer
  ): Promise<string> {
    let parentId: string | undefined;
    for (const seg of folderSegments) {
      parentId = await this.ensureFolder(seg, parentId);
    }

    const token = await this.getAccessToken();
    const boundary = `emg_boundary_${Date.now()}`;
    const metadata = JSON.stringify({
      name: storedFileName,
      parents: parentId ? [parentId] : undefined,
    });

    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      'utf8'
    );
    const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const multipartBody = Buffer.concat([prefix, buffer, suffix]);

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Error subiendo archivo a Google Drive: ${txt}`);
    }
    const data = (await res.json()) as { id: string };
    return data.id;
  }

  public async storeFile(params: UploadParams): Promise<FileRegistryEntry> {
    const now = new Date();
    const ym = currentYearMonth(now);
    const ext = path.extname(params.originalName || '').toLowerCase() || '.bin';
    const ts = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
    const ocPart = params.ordenCarga ? `Ord_${safeFileSegment(params.ordenCarga)}_` : '';
    const remPart = params.remision ? `Rem_${safeFileSegment(params.remision)}_` : '';
    const baseClean = safeFileSegment(path.basename(params.originalName || 'archivo', ext));
    const randSuffix = crypto.randomBytes(3).toString('hex');
    const storedFileName =
      ocPart || remPart
        ? `${ocPart}${remPart}${ts}_${randSuffix}${ext}`
        : `${baseClean}_${ts}_${randSuffix}${ext}`;

    const folderSegments = [
      env.googleDriveRootFolderName,
      params.entityType,
      safeFileSegment(params.supplierId),
      ym,
    ];
    const drivePath = `/${folderSegments.join('/')}/${storedFileName}`;

    let storageProvider: 'google_drive' | 'local' = 'local';
    let driveFileId: string | undefined;
    let localPath: string | undefined;

    if (this.isGoogleDriveConfigured()) {
      try {
        driveFileId = await this.uploadToGoogleDrive(
          folderSegments,
          storedFileName,
          params.mimeType || 'application/octet-stream',
          params.buffer
        );
        storageProvider = 'google_drive';
      } catch (err) {
        console.warn('[DriveService] Fallo Google Drive, usando fallback local:', (err as Error).message);
        void alertService.notify({
          severity: 'MEDIUM',
          category: 'DRIVE_UPLOAD_FALLBACK',
          title: 'Fallo subida a Google Drive — fallback local activado',
          message: (err as Error).message,
          details: { entityType: params.entityType, supplierId: params.supplierId, storedFileName },
        });
      }
    }

    if (storageProvider === 'local') {
      const targetDir = path.join(
        env.localUploadsDir,
        params.entityType,
        safeFileSegment(params.supplierId),
        ym
      );
      fs.mkdirSync(targetDir, { recursive: true });
      localPath = path.join(targetDir, storedFileName);
      fs.writeFileSync(localPath, params.buffer);
    }

    return {
      id: genId('file'),
      entityType: params.entityType,
      entityId: params.entityId,
      supplierId: params.supplierId,
      originalName: params.originalName,
      storedFileName,
      mimeType: params.mimeType || 'application/octet-stream',
      sizeBytes: params.buffer.length,
      yearMonth: ym,
      storageProvider,
      driveFileId,
      drivePath,
      localPath,
      fs02SyncStatus: 'PENDING',
      createdAt: now.toISOString(),
    };
  }

  public async readFileBuffer(entry: FileRegistryEntry): Promise<Buffer> {
    if (entry.storageProvider === 'google_drive' && entry.driveFileId && this.isGoogleDriveConfigured()) {
      const token = await this.getAccessToken();
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(entry.driveFileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) {
        throw new Error(`No se pudo descargar de Google Drive (${res.status}).`);
      }
      const arr = await res.arrayBuffer();
      return Buffer.from(arr);
    }

    if (entry.localPath && fs.existsSync(entry.localPath)) {
      return fs.readFileSync(entry.localPath);
    }
    throw new Error(`Archivo no encontrado en almacenamiento (${entry.id}).`);
  }

  public async deleteFile(entry: FileRegistryEntry): Promise<{ deleted: boolean; provider: string }> {
    if (entry.storageProvider === 'google_drive' && entry.driveFileId && this.isGoogleDriveConfigured()) {
      const token = await this.getAccessToken();
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(entry.driveFileId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok && res.status !== 404) {
        const txt = await res.text();
        void alertService.notify({
          severity: 'MEDIUM',
          category: 'DRIVE_DELETE_FAILED',
          title: 'Fallo borrando archivo en Google Drive',
          message: `Status ${res.status}: ${txt.slice(0, 300)}`,
          details: { driveFileId: entry.driveFileId, fileId: entry.id },
        });
        throw new Error(`Error eliminando archivo en Google Drive (${res.status}): ${txt}`);
      }
      return { deleted: true, provider: 'google_drive' };
    }

    if (entry.localPath && fs.existsSync(entry.localPath)) {
      fs.unlinkSync(entry.localPath);
      return { deleted: true, provider: 'local' };
    }
    return { deleted: false, provider: entry.storageProvider };
  }
}

export const driveService = new DriveService();
