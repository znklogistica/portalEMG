import crypto from 'crypto';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { env } from './config/env';
import type { AuthRequest } from './middleware/auth';
import adminRoutes from './routes/adminRoutes';
import authRoutes from './routes/authRoutes';
import integrationRoutes from './routes/integrationRoutes';
import portalRoutes from './routes/portalRoutes';
import { alertService } from './services/alertService';
import { driveService } from './services/driveService';
import { repository } from './storage/repository';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Cabeceras de seguridad HTTP (Helmet)
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      hsts: env.nodeEnv === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
      noSniff: true,
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );

  // CORS estricto: en producción nunca permitir origin:true con credentials:true si CORS_ORIGIN='*'
  const isWildcard = env.corsOrigin.trim() === '*';
  const allowedOrigins = isWildcard
    ? []
    : env.corsOrigin
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);

  if (env.nodeEnv === 'production' && isWildcard) {
    app.use(cors({ origin: false }));
  } else if (isWildcard) {
    app.use(cors({ origin: true, credentials: true }));
  } else {
    app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
          } else {
            callback(new Error('Origen no permitido por política CORS.'));
          }
        },
        credentials: true,
      })
    );
  }

  // Rate Limiting (desactivable únicamente en pruebas con DISABLE_RATE_LIMIT=true)
  if (!env.disableRateLimit) {
    const globalLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Demasiadas solicitudes. Intenta de nuevo en unos minutos.' },
    });
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 15,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (req, res) => {
        void alertService.notify({
          severity: 'HIGH',
          category: 'RATE_LIMIT_AUTH',
          title: 'Exceso de intentos de autenticación (429)',
          message: `IP ${req.ip} superó el límite de 15 req/15 min en ${req.originalUrl}.`,
          details: { ip: req.ip, path: req.originalUrl },
        });
        res.status(429).json({ error: 'Demasiados intentos de acceso. Espera 15 minutos.' });
      },
    });
    const portalUploadLimiter = rateLimit({
      windowMs: 60 * 60 * 1000, // 1 hora
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (req, res) => {
        void alertService.notify({
          severity: 'MEDIUM',
          category: 'RATE_LIMIT_UPLOADS',
          title: 'Límite de subidas por hora alcanzado (429)',
          message: `IP ${req.ip} superó el límite de 30 solicitudes POST/hora en ${req.originalUrl}.`,
          details: { ip: req.ip, path: req.originalUrl },
        });
        res.status(429).json({
          error: 'Has alcanzado el límite de 30 envíos por hora. Intenta de nuevo más tarde.',
        });
      },
    });

    app.use('/api', globalLimiter);
    app.use('/api/auth/login', authLimiter);
    app.use('/api/auth/register', authLimiter);
    app.use('/api/portal', (req, res, next) => {
      if (req.method === 'POST') {
        portalUploadLimiter(req, res, next);
        return;
      }
      next();
    });
  }

  // Captura rawBody para validación HMAC opcional en /api/v1/integration/*
  app.use(
    express.json({
      limit: '10mb',
      verify: (req: AuthRequest, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(express.text({ type: ['application/xml', 'text/xml'], limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Portal de Proveedores EMG API',
      version: '1.0.0',
      storageMode: repository.getMode(),
      driveConfigured: driveService.isGoogleDriveConfigured(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/portal', portalRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/v1/integration', integrationRoutes);

  // Manejo de errores 404 de API
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint de API no encontrado.' });
  });

  // Servir frontend compilado (client/dist) en producción / Cloud Run con SPA fallback
  const clientDistPath = path.resolve(process.cwd(), 'client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  // Error handler global (en producción oculta detalles internos de errores 500)
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'El archivo excede el límite máximo de 10 MB.', code: 'LIMIT_FILE_SIZE' });
      return;
    }
    const status = err?.status || (err?.name === 'MulterError' ? 400 : 500);
    if (status >= 500) {
      const refId = crypto.randomBytes(4).toString('hex');
      console.error(`[Error ${refId}]`, err);
      void alertService.notify({
        severity: 'HIGH',
        category: 'HTTP_500',
        title: `Error interno 500 (ref: ${refId})`,
        message: err?.message || 'Error interno no especificado.',
        details: { refId },
      });
      res.status(status).json({
        error:
          env.nodeEnv === 'production'
            ? `Error interno del servidor (ref: ${refId}).`
            : err?.message || 'Error interno del servidor.',
      });
      return;
    }
    res.status(status).json({
      error: err?.message || 'Solicitud inválida.',
    });
  });

  return app;
}
