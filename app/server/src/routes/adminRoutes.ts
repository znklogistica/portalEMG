import { Router, type Request } from 'express';
import { isValidDocumentType } from '../config/catalogs';
import { env } from '../config/env';
import { requireAdmin, requireAuth, type AuthRequest } from '../middleware/auth';
import { alertService } from '../services/alertService';
import { addAuditLog, getSupplierName, refreshDocumentValidity } from '../services/domainHelpers';
import { driveService } from '../services/driveService';
import { repository } from '../storage/repository';
import type { DocsEnforcementMode, OcrEngine } from '../types/models';
import { currentYearMonth, genId, toPublicUser } from '../utils/security';

const router = Router();
router.use(requireAuth, requireAdmin);

function paginate<T>(list: T[], req: Request) {
  const page = Math.max(1, Number(req.query?.page || 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query?.pageSize || 25) || 25));
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: list.slice(start, start + pageSize),
    pagination: { page: safePage, pageSize, total, totalPages },
  };
}

function serializeSettings() {
  const s = repository.getState().systemSettings;
  const estCost = Number(
    (s.ocrValidation.monthlyCallsUsed * s.ocrValidation.estimatedCostPerCallUsd).toFixed(4)
  );
  return {
    ...s,
    ocrValidation: {
      ...s.ocrValidation,
      estimatedMonthlyCostUsd: estCost,
    },
  };
}

// Usuarios
router.get('/users', (_req, res) => {
  const db = repository.getState();
  const items = db.users.map((u) => toPublicUser(u, getSupplierName(u.supplierId)));
  res.json({ items });
});

router.post('/users/:uid/approve', async (req: AuthRequest, res) => {
  const db = repository.getState();
  const user = db.users.find((u) => u.uid === req.params.uid);
  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }
  const now = new Date().toISOString();
  user.status = 'active';
  user.approvedBy = req.user!.email;
  user.approvedAt = now;
  user.updatedAt = now;

  // Opcional: agregar al padrón de correos autorizados del proveedor
  if (req.body?.addToAuthorizedEmails && user.supplierId) {
    const sup = db.suppliers.find((s) => s.supplierId === user.supplierId);
    if (sup && !sup.authorizedEmails.some((e) => e.toLowerCase() === user.email.toLowerCase())) {
      sup.authorizedEmails.push(user.email);
      sup.updatedAt = now;
    }
  }

  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'USER_APPROVED',
    entityType: 'user',
    entityId: user.uid,
    details: { email: user.email, supplierId: user.supplierId },
  });
  await repository.save();

  res.json({ item: toPublicUser(user, getSupplierName(user.supplierId)) });
});

router.post('/users/:uid/reject', async (req: AuthRequest, res) => {
  const db = repository.getState();
  const user = db.users.find((u) => u.uid === req.params.uid);
  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }
  const now = new Date().toISOString();
  user.status = 'rejected';
  user.rejectedReason = String(req.body?.reason || 'Rechazado por administrador').trim();
  user.updatedAt = now;

  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'USER_REJECTED',
    entityType: 'user',
    entityId: user.uid,
    details: { email: user.email, reason: user.rejectedReason },
  });
  await repository.save();

  res.json({ item: toPublicUser(user, getSupplierName(user.supplierId)) });
});

// Configuración global & control de gastos OCR/IA
router.get('/settings', (_req, res) => {
  res.json(serializeSettings());
});

router.patch('/settings', async (req: AuthRequest, res) => {
  const db = repository.getState();
  const s = db.systemSettings;
  const body = req.body || {};

  if (body.docsEnforcementMode !== undefined) {
    const mode = String(body.docsEnforcementMode) as DocsEnforcementMode;
    if (!['OPTIONAL', 'SOFT_WARNING', 'MANDATORY'].includes(mode)) {
      res.status(400).json({ error: 'docsEnforcementMode inválido.' });
      return;
    }
    s.docsEnforcementMode = mode;
  }

  if (Array.isArray(body.requiredDocTypes)) {
    const validTypes = body.requiredDocTypes
      .map((t: unknown) => String(t).trim().toUpperCase())
      .filter((t: string) => isValidDocumentType(t));
    s.requiredDocTypes = Array.from(new Set(validTypes));
  }

  if (body.blockOnOverdueComplaints !== undefined) {
    s.blockOnOverdueComplaints = Boolean(body.blockOnOverdueComplaints);
  }

  if (body.enforceOcDirectoryLock !== undefined) {
    s.enforceOcDirectoryLock = Boolean(body.enforceOcDirectoryLock);
  }

  if (body.ocrValidation && typeof body.ocrValidation === 'object') {
    const o = body.ocrValidation;
    if (o.enabled !== undefined) s.ocrValidation.enabled = Boolean(o.enabled);
    if (o.engine !== undefined) {
      const eng = String(o.engine) as OcrEngine;
      if (!['google_vision_v1', 'gemini_vision', 'local_heuristic'].includes(eng)) {
        res.status(400).json({ error: 'Motor OCR inválido.' });
        return;
      }
      s.ocrValidation.engine = eng;
    }
    if (o.autoRejectOnMismatch !== undefined) {
      s.ocrValidation.autoRejectOnMismatch = Boolean(o.autoRejectOnMismatch);
    }
    if (o.monthlyCallLimit !== undefined) {
      const limit = Number(o.monthlyCallLimit);
      if (!Number.isFinite(limit) || limit < 0) {
        res.status(400).json({ error: 'monthlyCallLimit inválido.' });
        return;
      }
      s.ocrValidation.monthlyCallLimit = Math.floor(limit);
    }
    if (o.estimatedCostPerCallUsd !== undefined) {
      const cost = Number(o.estimatedCostPerCallUsd);
      if (Number.isFinite(cost) && cost >= 0) {
        s.ocrValidation.estimatedCostPerCallUsd = cost;
      }
    }
    if (o.autoDisableOnLimit !== undefined) {
      s.ocrValidation.autoDisableOnLimit = Boolean(o.autoDisableOnLimit);
    }
  }

  s.updatedAt = new Date().toISOString();
  s.updatedBy = req.user!.email;

  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'SETTINGS_UPDATED',
    entityType: 'system_settings',
    details: {
      docsEnforcementMode: s.docsEnforcementMode,
      blockOnOverdueComplaints: s.blockOnOverdueComplaints,
      enforceOcDirectoryLock: s.enforceOcDirectoryLock,
      ocrEnabled: s.ocrValidation.enabled,
      ocrEngine: s.ocrValidation.engine,
      monthlyCallLimit: s.ocrValidation.monthlyCallLimit,
    },
  });
  await repository.save();

  res.json(serializeSettings());
});

router.post('/settings/ocr-reset', async (req: AuthRequest, res) => {
  const db = repository.getState();
  db.systemSettings.ocrValidation.monthlyCallsUsed = 0;
  db.systemSettings.ocrValidation.lastResetMonth = currentYearMonth();
  db.systemSettings.updatedAt = new Date().toISOString();
  db.systemSettings.updatedBy = req.user!.email;

  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'OCR_COUNTER_RESET',
    entityType: 'system_settings',
  });
  await repository.save();

  res.json(serializeSettings());
});

// Anuncios
router.get('/announcements', (_req, res) => {
  res.json({ items: repository.getState().announcements });
});

router.post('/announcements', async (req: AuthRequest, res) => {
  const title = String(req.body?.title || '').trim();
  const body = String(req.body?.body || '').trim();
  if (!title || !body) {
    res.status(400).json({ error: 'Título y contenido son obligatorios.' });
    return;
  }
  const now = new Date().toISOString();
  const item = {
    id: genId('ann'),
    title,
    body,
    severity: (['info', 'warning', 'critical'].includes(req.body?.severity)
      ? req.body.severity
      : 'info') as 'info' | 'warning' | 'critical',
    active: req.body?.active !== undefined ? Boolean(req.body.active) : true,
    requireAck: req.body?.requireAck !== undefined ? Boolean(req.body.requireAck) : true,
    targetSupplierIds: Array.isArray(req.body?.targetSupplierIds)
      ? req.body.targetSupplierIds.map((x: unknown) => String(x).trim()).filter(Boolean)
      : [],
    ackedBy: [],
    createdAt: now,
    createdBy: req.user!.email,
    updatedAt: now,
  };
  repository.getState().announcements.unshift(item);
  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'ANNOUNCEMENT_CREATED',
    entityType: 'announcement',
    entityId: item.id,
    details: { title },
  });
  await repository.save();
  res.status(201).json({ item });
});

router.patch('/announcements/:id', async (req: AuthRequest, res) => {
  const db = repository.getState();
  const ann = db.announcements.find((a) => a.id === req.params.id);
  if (!ann) {
    res.status(404).json({ error: 'Anuncio no encontrado.' });
    return;
  }
  if (req.body?.title !== undefined) ann.title = String(req.body.title).trim();
  if (req.body?.body !== undefined) ann.body = String(req.body.body).trim();
  if (req.body?.severity !== undefined && ['info', 'warning', 'critical'].includes(req.body.severity)) {
    ann.severity = req.body.severity;
  }
  if (req.body?.active !== undefined) ann.active = Boolean(req.body.active);
  if (req.body?.requireAck !== undefined) ann.requireAck = Boolean(req.body.requireAck);
  ann.updatedAt = new Date().toISOString();
  await repository.save();
  res.json({ item: ann });
});

router.delete('/announcements/:id', async (req: AuthRequest, res) => {
  const db = repository.getState();
  const idx = db.announcements.findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Anuncio no encontrado.' });
    return;
  }
  db.announcements.splice(idx, 1);
  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'ANNOUNCEMENT_DELETED',
    entityType: 'announcement',
    entityId: String(req.params.id),
  });
  await repository.save();
  res.json({ ok: true });
});

// Padrón de Órdenes de Carga (paginado 25/pág.)
router.get('/ordenes-carga', (req, res) => {
  const q = String(req.query?.q || '').trim().toLowerCase();
  const supplierId = String(req.query?.supplierId || '').trim();
  let list = repository.getState().ordenesCarga;
  if (supplierId) {
    list = list.filter((o) => o.supplierId === supplierId);
  }
  if (q) {
    list = list.filter(
      (o) =>
        o.ordenCargaId.toLowerCase().includes(q) ||
        o.supplierId.toLowerCase().includes(q) ||
        (o.contrarecibo || '').toLowerCase().includes(q) ||
        (o.destino || '').toLowerCase().includes(q)
    );
  }
  res.json(paginate(list, req));
});

// Bandejas operativas (paginadas 25/pág. por defecto)
router.get('/cr-requests', (req, res) => {
  res.json(paginate(repository.getState().crRequests, req));
});

router.patch('/cr-requests/:id', async (req: AuthRequest, res) => {
  const item = repository.getState().crRequests.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Solicitud CR no encontrada.' });
    return;
  }
  if (req.body?.status) item.status = req.body.status;
  if (req.body?.contrareciboAsignado !== undefined) {
    item.contrareciboAsignado = String(req.body.contrareciboAsignado).trim();
    if (item.contrareciboAsignado && !req.body?.status) item.status = 'ASIGNADO';
  }
  if (req.body?.comentarios !== undefined) item.comentarios = String(req.body.comentarios);
  item.updatedAt = new Date().toISOString();
  await repository.save();
  res.json({ item });
});

router.get('/precapturas', (req, res) => {
  res.json(paginate(repository.getState().precapturas, req));
});

router.patch('/precapturas/:id', async (req: AuthRequest, res) => {
  const item = repository.getState().precapturas.find((p) => p.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Precaptura no encontrada.' });
    return;
  }
  if (req.body?.status) item.status = req.body.status;
  if (req.body?.statusComment !== undefined) item.statusComment = String(req.body.statusComment);
  if (req.body?.sapDocument !== undefined) item.sapDocument = String(req.body.sapDocument);
  item.updatedAt = new Date().toISOString();
  await repository.save();
  res.json({ item });
});

router.get('/surcharges', (req, res) => {
  res.json(paginate(repository.getState().surcharges, req));
});

router.patch('/surcharges/:id', async (req: AuthRequest, res) => {
  const item = repository.getState().surcharges.find((s) => s.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Excedente no encontrado.' });
    return;
  }
  if (req.body?.status) item.status = req.body.status;
  if (req.body?.adminComment !== undefined) item.adminComment = String(req.body.adminComment);
  item.updatedAt = new Date().toISOString();
  await repository.save();
  res.json({ item });
});

router.get('/documents', (req, res) => {
  res.json(paginate(repository.getState().documents.map(refreshDocumentValidity), req));
});

router.patch('/documents/:id', async (req: AuthRequest, res) => {
  const item = repository.getState().documents.find((d) => d.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Documento no encontrado.' });
    return;
  }
  if (req.body?.reviewStatus) item.reviewStatus = req.body.reviewStatus;
  if (req.body?.reviewComment !== undefined) item.reviewComment = String(req.body.reviewComment);
  item.updatedAt = new Date().toISOString();
  refreshDocumentValidity(item);
  await repository.save();
  res.json({ item });
});

router.get('/complaints', (req, res) => {
  res.json(paginate(repository.getState().complaints, req));
});

router.post('/complaints', async (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = String(req.body?.supplierId || '').trim();
  const descripcion = String(req.body?.descripcion || '').trim();
  const fechaCompromiso = String(req.body?.fechaCompromiso || '').trim().slice(0, 10);
  if (!supplierId || !descripcion || !fechaCompromiso) {
    res.status(400).json({ error: 'supplierId, descripcion y fechaCompromiso son obligatorios.' });
    return;
  }
  const now = new Date().toISOString();
  const item = {
    id: genId('cmp'),
    folio: String(req.body?.folio || `QJ-${new Date().getUTCFullYear()}-${String(db.complaints.length + 1).padStart(4, '0')}`).trim(),
    supplierId,
    supplierName: getSupplierName(supplierId) || supplierId,
    fechaIncidente: String(req.body?.fechaIncidente || now.slice(0, 10)).slice(0, 10),
    categoria: String(req.body?.categoria || 'SERVICIO').trim(),
    subtipoMotivo: String(req.body?.subtipoMotivo || 'Incumplimiento operativo').trim(),
    severidad: (['BAJA', 'MEDIA', 'ALTA', 'CRITICA'].includes(req.body?.severidad)
      ? req.body.severidad
      : 'MEDIA') as 'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA',
    puntosPenalizacion: Number(req.body?.puntosPenalizacion || 5),
    idOrden: req.body?.idOrden ? String(req.body.idOrden).trim() : undefined,
    contrarecibo: req.body?.contrarecibo ? String(req.body.contrarecibo).trim() : undefined,
    remision: req.body?.remision ? String(req.body.remision).trim() : undefined,
    descripcion,
    fechaCompromiso,
    estatus: (fechaCompromiso < now.slice(0, 10) ? 'VENCIDA' : 'ABIERTA') as 'ABIERTA' | 'VENCIDA',
    createdAt: now,
    updatedAt: now,
  };
  db.complaints.unshift(item);
  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'COMPLAINT_CREATED',
    entityType: 'complaint',
    entityId: item.id,
    details: { folio: item.folio, supplierId },
  });
  await repository.save();
  res.status(201).json({ item });
});

router.patch('/complaints/:id', async (req: AuthRequest, res) => {
  const item = repository.getState().complaints.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Queja no encontrada.' });
    return;
  }
  if (req.body?.estatus) item.estatus = req.body.estatus;
  if (req.body?.fechaCompromiso) item.fechaCompromiso = String(req.body.fechaCompromiso).slice(0, 10);
  item.updatedAt = new Date().toISOString();
  await repository.save();
  res.json({ item });
});

// Gestión de almacenamiento, descarga y purga (exclusivo Admin)
router.get('/files', (req, res) => {
  const all = repository.getState().fileRegistry;
  const statusFilter = String(req.query?.status || 'ALL').trim().toUpperCase();
  const normalized = all.map((f) => ({
    ...f,
    backupStatus: f.backupStatus || (f.purgedFromCloud ? 'RESPALDADO' : 'PENDIENTE'),
    purgedFromCloud: Boolean(f.purgedFromCloud),
  }));
  const filtered =
    statusFilter === 'PENDIENTE' || statusFilter === 'RESPALDADO'
      ? normalized.filter((f) => f.backupStatus === statusFilter)
      : normalized;

  const summary = {
    total: normalized.length,
    pendingCount: normalized.filter((f) => f.backupStatus === 'PENDIENTE').length,
    respaldadoCount: normalized.filter((f) => f.backupStatus === 'RESPALDADO').length,
    purgedCount: normalized.filter((f) => f.purgedFromCloud).length,
  };

  const paged = paginate(filtered, req);
  res.json({ ...paged, summary });
});

router.get('/files/:id/download', async (req, res) => {
  const entry = repository.getState().fileRegistry.find((f) => f.id === req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'Archivo no encontrado en registro.' });
    return;
  }
  if (entry.purgedFromCloud) {
    res.status(404).json({ error: 'Este archivo ya fue respaldado y purgado de la nube.' });
    return;
  }
  try {
    const buffer = await driveService.readFileBuffer(entry);
    const safeName = entry.storedFileName.replace(/[\r\n"]/g, '_');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', entry.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(buffer);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

router.post('/files/:id/purge', async (req: AuthRequest, res) => {
  const entry = repository.getState().fileRegistry.find((f) => f.id === req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'Archivo no encontrado en registro.' });
    return;
  }
  try {
    const delResult = await driveService.deleteFile(entry);
    const now = new Date().toISOString();
    entry.backupStatus = 'RESPALDADO';
    entry.purgedFromCloud = true;
    entry.backedUpAt = now;
    entry.backedUpBy = req.user!.email;
    entry.fs02SyncStatus = 'SYNCED';
    entry.fs02SyncedAt = entry.fs02SyncedAt || now;

    addAuditLog({
      actorUid: req.user!.uid,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'FILE_PURGED_MARKED_RESPALDADO',
      entityType: 'file_registry',
      entityId: entry.id,
      details: {
        storedFileName: entry.storedFileName,
        deletedPhysically: delResult.deleted,
        provider: delResult.provider,
      },
    });
    await repository.save();

    res.json({ ok: true, item: entry, deletedPhysically: delResult.deleted });
  } catch (err) {
    void alertService.notify({
      severity: 'HIGH',
      category: 'FILE_PURGE_ERROR',
      title: 'Error purgando archivo de almacenamiento',
      message: (err as Error).message,
      details: { fileId: entry.id, storedFileName: entry.storedFileName },
    });
    res.status(500).json({
      error:
        env.nodeEnv === 'production'
          ? 'Error interno al purgar el archivo.'
          : (err as Error).message,
    });
  }
});

// Resumen de sincronización FS02 + Auditoría
router.get('/files/summary', (_req, res) => {
  const files = repository.getState().fileRegistry;
  const pending = files.filter((f) => f.fs02SyncStatus === 'PENDING');
  const synced = files.filter((f) => f.fs02SyncStatus === 'SYNCED');
  res.json({
    total: files.length,
    pendingCount: pending.length,
    syncedCount: synced.length,
    respaldadoCount: files.filter((f) => f.backupStatus === 'RESPALDADO').length,
    purgedCount: files.filter((f) => f.purgedFromCloud).length,
    recentFiles: files.slice(0, 25),
  });
});

router.get('/audit-logs', (req, res) => {
  res.json(paginate(repository.getState().auditLogs, req));
});

// Alertas de seguridad y notificaciones por correo
router.get('/alerts', (req, res) => {
  const alerts = repository
    .getState()
    .auditLogs.filter((a) => a.entityType === 'security_alert');
  res.json({
    ...paginate(alerts, req),
    alertEmailTo: env.alertEmailTo,
    smtpConfigured: alertService.isSmtpConfigured(),
  });
});

router.post('/alerts/test', async (req: AuthRequest, res) => {
  const result = await alertService.notify({
    severity: 'MEDIUM',
    category: 'TEST',
    title: 'Alerta de prueba del Portal de Proveedores EMG',
    message: `Notificación de prueba disparada manualmente por ${req.user!.email}.`,
    details: { triggeredBy: req.user!.email, timestamp: new Date().toISOString() },
    forceBypassCooldown: true,
  });
  res.json({ ok: true, ...result });
});

export default router;
