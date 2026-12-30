import { Router } from 'express';
import { requireIntegrationAuth } from '../middleware/auth';
import { addAuditLog, getSupplierName, refreshDocumentValidity } from '../services/domainHelpers';
import { driveService } from '../services/driveService';
import { repository } from '../storage/repository';
import { genId } from '../utils/security';

const router = Router();
router.use(requireIntegrationAuth);

// 1. Padrón Fleteros + prov_correos -> portal
router.post('/suppliers/sync', async (req, res) => {
  const payload = Array.isArray(req.body) ? req.body : req.body?.suppliers;
  if (!Array.isArray(payload)) {
    res.status(400).json({ error: 'Se espera un arreglo en body o body.suppliers.' });
    return;
  }

  const db = repository.getState();
  const now = new Date().toISOString();
  let created = 0;
  let updated = 0;

  for (const raw of payload) {
    const supplierId = String(raw?.supplierId || '').trim();
    if (!supplierId) continue;

    const authorizedEmails: string[] = Array.isArray(raw.authorizedEmails)
      ? Array.from(
          new Set(
            raw.authorizedEmails
              .map((e: unknown) => String(e).trim().toLowerCase())
              .filter((e: string) => Boolean(e))
          )
        )
      : [];

    const existing = db.suppliers.find((s) => s.supplierId === supplierId);
    if (existing) {
      existing.name = String(raw.name ?? existing.name).trim();
      existing.commercialName = String(raw.commercialName ?? existing.commercialName).trim();
      existing.rfc = String(raw.rfc ?? existing.rfc).trim().toUpperCase();
      existing.active = raw.active !== undefined ? Boolean(raw.active) : existing.active;
      existing.sinRetencion =
        raw.sinRetencion !== undefined ? Boolean(raw.sinRetencion) : existing.sinRetencion;
      existing.generaCcp = raw.generaCcp !== undefined ? Boolean(raw.generaCcp) : existing.generaCcp;
      if (Array.isArray(raw.authorizedEmails)) {
        existing.authorizedEmails = authorizedEmails;
      }
      existing.updatedAt = now;
      updated += 1;
    } else {
      db.suppliers.push({
        supplierId,
        name: String(raw.name || supplierId).trim(),
        commercialName: String(raw.commercialName || raw.name || supplierId).trim(),
        rfc: String(raw.rfc || '').trim().toUpperCase(),
        active: raw.active !== undefined ? Boolean(raw.active) : true,
        sinRetencion: Boolean(raw.sinRetencion),
        generaCcp: raw.generaCcp !== undefined ? Boolean(raw.generaCcp) : true,
        authorizedEmails,
        updatedAt: now,
      });
      created += 1;
    }
  }

  addAuditLog({
    actorEmail: 'access_integration',
    actorRole: 'integration',
    action: 'INTEGRATION_SUPPLIERS_SYNC',
    entityType: 'supplier',
    details: { received: payload.length, created, updated },
  });
  await repository.save();

  res.json({ ok: true, received: payload.length, created, updated });
});

// 1b. Padrón de Órdenes de Carga (ordencargas -> ordenes_carga_directory)
router.post('/ordencargas/sync', async (req, res) => {
  const payload = Array.isArray(req.body)
    ? req.body
    : Array.isArray(req.body?.items)
      ? req.body.items
      : req.body?.ordenesCarga;
  if (!Array.isArray(payload)) {
    res.status(400).json({ error: 'Se espera un arreglo en body.items o body.' });
    return;
  }

  const db = repository.getState();
  const now = new Date().toISOString();
  let synced = 0;

  for (const raw of payload) {
    const ordenCargaId = String(raw?.ordenCargaId ?? raw?.ID ?? raw?.id ?? '').trim();
    const supplierId = String(
      raw?.supplierId ?? raw?.id_proveedor ?? raw?.['transp_razsoc:Id Proveedor'] ?? ''
    ).trim();
    if (!ordenCargaId || !supplierId) continue;

    const estatus = String(raw?.estatus ?? 'Activado').trim();
    const contrarecibo =
      raw?.contrarecibo !== undefined && raw?.contrarecibo !== null
        ? String(raw.contrarecibo).trim()
        : '';
    const fechaCarga =
      raw?.fechaCarga || raw?.fecha_carga
        ? String(raw.fechaCarga || raw.fecha_carga).trim().slice(0, 10)
        : undefined;
    const destino =
      raw?.destino || raw?.['destino:n_destin']
        ? String(raw.destino || raw['destino:n_destin']).trim()
        : undefined;
    const placaTrailer =
      raw?.placaTrailer || raw?.placa_trailer
        ? String(raw.placaTrailer || raw.placa_trailer).trim()
        : undefined;
    const tipoUnidad = raw?.tipoUnidad ? String(raw.tipoUnidad).trim() : undefined;

    const existing = db.ordenesCarga.find((o) => o.ordenCargaId === ordenCargaId);
    if (existing) {
      existing.supplierId = supplierId;
      existing.estatus = estatus;
      existing.contrarecibo = contrarecibo;
      if (fechaCarga !== undefined) existing.fechaCarga = fechaCarga;
      if (destino !== undefined) existing.destino = destino;
      if (placaTrailer !== undefined) existing.placaTrailer = placaTrailer;
      if (tipoUnidad !== undefined) existing.tipoUnidad = tipoUnidad;
      existing.syncedAt = now;
    } else {
      db.ordenesCarga.push({
        ordenCargaId,
        supplierId,
        estatus,
        contrarecibo,
        fechaCarga,
        destino,
        placaTrailer,
        tipoUnidad,
        syncedAt: now,
      });
    }
    synced += 1;
  }

  addAuditLog({
    actorEmail: 'access_integration',
    actorRole: 'integration',
    action: 'INTEGRATION_ORDENCARGAS_SYNC',
    entityType: 'orden_carga',
    details: { received: payload.length, synced, total: db.ordenesCarga.length },
  });
  await repository.save();

  res.json({ ok: true, synced, total: db.ordenesCarga.length });
});

// 2. Solicita_tu_contrarrecibo_Respuestas
router.get('/cr-requests', (req, res) => {
  const pendingSync = String(req.query?.pendingSync || '').toLowerCase() === 'true';
  let items = repository.getState().crRequests;
  if (pendingSync) {
    items = items.filter((c) => c.accessSyncStatus === 'PENDING' && c.status !== 'RECHAZADO_OCR');
  }
  res.json({ items });
});

router.post('/cr-requests/:id/ack', async (req, res) => {
  const item = repository.getState().crRequests.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Solicitud CR no encontrada.' });
    return;
  }
  const now = new Date().toISOString();
  item.accessSyncStatus = 'SYNCED';
  item.accessSyncedAt = now;
  if (req.body?.contrareciboAsignado) {
    item.contrareciboAsignado = String(req.body.contrareciboAsignado).trim();
    item.status = 'ASIGNADO';
  } else if (req.body?.status) {
    item.status = req.body.status;
  }
  item.updatedAt = now;

  addAuditLog({
    actorEmail: 'access_integration',
    actorRole: 'integration',
    action: 'INTEGRATION_CR_ACK',
    entityType: 'cr_request',
    entityId: item.id,
    details: { contrareciboAsignado: item.contrareciboAsignado, status: item.status },
  });
  await repository.save();

  res.json({ ok: true, item });
});

// 3. Precapturas (c_facturas)
router.get('/precapturas', (_req, res) => {
  res.json({ items: repository.getState().precapturas });
});

router.post('/precapturas/:id/status', async (req, res) => {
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
  res.json({ ok: true, item });
});

// 4. Expediente documental (prov_documentos)
router.get('/documents', (req, res) => {
  const pendingSync = String(req.query?.pendingSync || '').toLowerCase() === 'true';
  let items = repository.getState().documents.map(refreshDocumentValidity);
  if (pendingSync) {
    items = items.filter((d) => d.accessSyncStatus === 'PENDING');
  }
  res.json({ items });
});

router.post('/documents/:id/ack', async (req, res) => {
  const item = repository.getState().documents.find((d) => d.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Documento no encontrado.' });
    return;
  }
  const now = new Date().toISOString();
  item.accessSyncStatus = 'SYNCED';
  item.accessSyncedAt = now;
  if (req.body?.reviewStatus) item.reviewStatus = req.body.reviewStatus;
  if (req.body?.reviewComment !== undefined) item.reviewComment = String(req.body.reviewComment);
  item.updatedAt = now;
  await repository.save();
  res.json({ ok: true, item });
});

// 5. Quejas (prov_quejas)
router.post('/complaints/sync', async (req, res) => {
  const payload = Array.isArray(req.body) ? req.body : req.body?.complaints;
  if (!Array.isArray(payload)) {
    res.status(400).json({ error: 'Se espera un arreglo en body o body.complaints.' });
    return;
  }

  const db = repository.getState();
  const now = new Date().toISOString();
  let created = 0;
  let updated = 0;

  for (const raw of payload) {
    const folio = String(raw?.folio || '').trim();
    const supplierId = String(raw?.supplierId || raw?.id_proveedor || '').trim();
    if (!folio || !supplierId) continue;

    const existing = db.complaints.find((c) => c.folio === folio);
    const fechaCompromiso = String(raw.fechaCompromiso || raw.fecha_compromiso || now.slice(0, 10)).slice(0, 10);
    if (existing) {
      existing.descripcion = String(raw.descripcion ?? existing.descripcion);
      existing.fechaCompromiso = fechaCompromiso;
      if (raw.estatus) existing.estatus = raw.estatus;
      existing.accessSyncedAt = now;
      existing.updatedAt = now;
      updated += 1;
    } else {
      db.complaints.unshift({
        id: genId('cmp'),
        folio,
        supplierId,
        supplierName: String(raw.nombreProveedor || raw.nombre_proveedor || getSupplierName(supplierId) || supplierId),
        fechaIncidente: String(raw.fechaIncidente || raw.fecha_incidente || now.slice(0, 10)).slice(0, 10),
        categoria: String(raw.categoria || 'SERVICIO'),
        subtipoMotivo: String(raw.subtipoMotivo || raw.subtipo_motivo || 'General'),
        severidad: (raw.severidad || 'MEDIA') as 'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA',
        puntosPenalizacion: Number(raw.puntosPenalizacion || raw.puntos_penalizacion || 0),
        idOrden: raw.idOrden || raw.id_orden || undefined,
        contrarecibo: raw.contrarecibo || undefined,
        remision: raw.remision || undefined,
        descripcion: String(raw.descripcion || ''),
        fechaCompromiso,
        estatus: (fechaCompromiso < now.slice(0, 10) ? 'VENCIDA' : 'ABIERTA') as 'ABIERTA' | 'VENCIDA',
        accessSyncedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      created += 1;
    }
  }

  await repository.save();
  res.json({ ok: true, received: payload.length, created, updated });
});

router.get('/complaints/responses', (_req, res) => {
  const items = repository
    .getState()
    .complaints.filter((c) => c.estatus === 'RESPONDIDA' || Boolean(c.causaRaiz));
  res.json({ items });
});

// 6. Cola de archivos hacia \\ggemg-fs02
router.get('/files/pending-fs02', (_req, res) => {
  const items = repository.getState().fileRegistry.filter((f) => f.fs02SyncStatus === 'PENDING');
  res.json({ items });
});

router.get('/files/:id/download', async (req, res) => {
  const entry = repository.getState().fileRegistry.find((f) => f.id === req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'Archivo no encontrado en registro.' });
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

router.post('/files/:id/mark-fs02', async (req, res) => {
  const entry = repository.getState().fileRegistry.find((f) => f.id === req.params.id);
  if (!entry) {
    res.status(404).json({ error: 'Archivo no encontrado en registro.' });
    return;
  }
  const now = new Date().toISOString();
  entry.fs02SyncStatus = 'SYNCED';
  entry.fs02Path = req.body?.fs02Path ? String(req.body.fs02Path).trim() : undefined;
  entry.fs02SyncedAt = now;

  addAuditLog({
    actorEmail: 'fs02_sync_script',
    actorRole: 'integration',
    action: 'FILE_MARKED_FS02_SYNCED',
    entityType: 'file_registry',
    entityId: entry.id,
    details: { fs02Path: entry.fs02Path },
  });
  await repository.save();

  res.json({ ok: true, item: entry });
});

export default router;
