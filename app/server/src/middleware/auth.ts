import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { alertService } from '../services/alertService';
import { repository } from '../storage/repository';
import type { User } from '../types/models';
import { verifyHmacSignature, verifyToken } from '../utils/security';

export interface AuthRequest extends Request {
  user?: User;
  rawBody?: string;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autorización requerido.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  try {
    const payload = verifyToken(token);
    const user = repository.getState().users.find((u) => u.uid === payload.uid);
    if (!user) {
      res.status(401).json({ error: 'Usuario no encontrado.' });
      return;
    }
    if (user.status !== 'active') {
      res.status(403).json({ error: `Cuenta en estado '${user.status}'. Acceso restringido.` });
      return;
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado.' });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'No autenticado.' });
    return;
  }
  if (req.user.role !== 'emg_admin') {
    res.status(403).json({ error: 'Se requieren privilegios de administrador EMG.' });
    return;
  }
  next();
}

export function requireSupplierUser(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'No autenticado.' });
    return;
  }
  if (req.user.role === 'emg_admin' && !req.user.supplierId) {
    next();
    return;
  }
  if (!req.user.supplierId) {
    res.status(403).json({ error: 'El usuario no tiene un IdProveedor asignado.' });
    return;
  }
  next();
}

function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function requireIntegrationAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const apiKey = String(req.headers['x-emg-api-key'] || '').trim();
  if (!apiKey || !safeEquals(apiKey, env.integrationApiKey)) {
    void alertService.notify({
      severity: 'HIGH',
      category: 'INVALID_API_KEY',
      title: 'Intento de acceso integración con API Key inválida',
      message: `IP ${req.ip} intentó acceder a ${req.originalUrl} con X-EMG-API-Key inválida o ausente.`,
      details: { ip: req.ip, path: req.originalUrl },
    });
    res.status(401).json({ error: 'Header X-EMG-API-Key inválido o ausente.' });
    return;
  }

  if (env.integrationRequireHmac) {
    const tsHeader = req.headers['x-emg-timestamp'] as string | undefined;
    if (tsHeader) {
      const parsedMs = /^\d+$/.test(tsHeader.trim())
        ? Number(tsHeader.trim()) * (tsHeader.trim().length <= 10 ? 1000 : 1)
        : Date.parse(tsHeader.trim());
      if (Number.isNaN(parsedMs) || Math.abs(Date.now() - parsedMs) > 5 * 60 * 1000) {
        void alertService.notify({
          severity: 'HIGH',
          category: 'HMAC_REPLAY_REJECTED',
          title: 'Solicitud integración rechazada por timestamp fuera de ventana',
          message: `IP ${req.ip} envió X-EMG-Timestamp fuera de la ventana de 5 min en ${req.originalUrl}.`,
          details: { ip: req.ip, path: req.originalUrl, timestamp: tsHeader },
        });
        res.status(401).json({ error: 'Header X-EMG-Timestamp inválido o expirado (> 5 min).' });
        return;
      }
    }

    const sig = req.headers['x-emg-signature'] as string | undefined;
    const rawBody = req.rawBody ?? (req.body ? JSON.stringify(req.body) : '');
    if (!verifyHmacSignature(rawBody, sig, env.integrationHmacSecret)) {
      void alertService.notify({
        severity: 'HIGH',
        category: 'INVALID_HMAC_SIGNATURE',
        title: 'Firma HMAC inválida en integración Access',
        message: `IP ${req.ip} envió firma X-EMG-Signature inválida en ${req.originalUrl}.`,
        details: { ip: req.ip, path: req.originalUrl },
      });
      res.status(401).json({ error: 'Firma HMAC X-EMG-Signature inválida o ausente.' });
      return;
    }
  }
  next();
}
