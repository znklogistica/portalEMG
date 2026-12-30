import { Router } from 'express';
import multer from 'multer';
import {
  DOCUMENT_TYPES,
  PROVIDER_POSITIONS,
  PROVIDER_SURCHARGE_POSITIONS,
  getPositionById,
  isProviderAllowedPosition,
  isProviderSurchargePosition,
  isValidDocumentType,
} from '../config/catalogs';
import { requireAuth, type AuthRequest } from '../middleware/auth';
import { cfdiContainsContrarecibo, parseCfdiXml } from '../services/cfdiParser';
import {
  addAuditLog,
  checkOperationalLocks,
  computeComplaintsAlert,
  computeDocValidity,
  computeSupplierCompliance,
  getSupplierName,
  refreshDocumentValidity,
} from '../services/domainHelpers';
import { driveService } from '../services/driveService';
import { validateCfdiPdfForContrarecibo, validateCrEvidence } from '../services/evidenceValidator';
import { repository } from '../storage/repository';
import type { CrRequest, Precaptura, PrecapturaPosition } from '../types/models';
import { MAX_PDF_BYTES, validatePdfUpload, validateXmlUpload } from '../utils/fileValidation';
import { genId } from '../utils/security';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES },
});

router.use(requireAuth);

function resolveSupplierId(req: AuthRequest): string {
  if (req.user?.supplierId) return req.user.supplierId;
  const fromQuery = String(req.query?.supplierId || req.body?.supplierId || '').trim();
  if (req.user?.role === 'emg_admin' && fromQuery) return fromQuery;
  return '';
}

function parseListField(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
  const str = String(val).trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x).trim()).filter(Boolean);
    } catch {
      // continuar como lista separada por comas
    }
  }
  return str
    .split(/[,;\s\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Sanitización estricta para el proveedor:
 * NUNCA expone ocrValidation, cfdiCrValidation, engine, detectedRemisiones ni términos IA/OCR.
 */
function sanitizeCrForProvider(cr: CrRequest) {
  const { ocrValidation, evidenceUrl: _eUrl, ...rest } = cr;
  const isRejectedAuto = cr.status === 'RECHAZADO_OCR';
  const status = isRejectedAuto ? 'RECHAZADO' : cr.status;
  let motivoRechazo = cr.motivoRechazo;
  if (!motivoRechazo && isRejectedAuto) {
    const missing = ocrValidation?.missingRemisiones || [];
    motivoRechazo =
      missing.length > 0
        ? `La evidencia adjunta no coincide con las remisiones declaradas (${missing.join(', ')}). Verifica que todas las remisiones estén completas y legibles.`
        : 'La evidencia adjunta no coincide con las remisiones declaradas. Verifica que todas las remisiones estén completas y legibles.';
  }
  return {
    ...rest,
    status,
    ...(motivoRechazo ? { motivoRechazo } : {}),
  };
}

function sanitizePrecapturaForProvider(p: Precaptura) {
  const { cfdiCrValidation: _omit, ...rest } = p;
  return rest;
}

function matchCrStatusFilter(
  cr: CrRequest,
  hasPrecaptura: boolean,
  filter: string
): boolean {
  const upper = filter.toUpperCase();
  const effectiveStatus = cr.status === 'RECHAZADO_OCR' ? 'RECHAZADO' : cr.status;
  switch (upper) {
    case 'PENDIENTES':
      return effectiveStatus === 'PENDIENTE' || effectiveStatus === 'EN_REVISION';
    case 'CONTESTADOS':
      return effectiveStatus === 'ASIGNADO';
    case 'RECHAZADOS':
      return effectiveStatus === 'RECHAZADO';
    case 'SIN_PRECAPTURA':
      return effectiveStatus === 'ASIGNADO' && !hasPrecaptura;
    case 'CON_PRECAPTURA':
      return hasPrecaptura;
    case 'ALL':
    default:
      return true;
  }
}

router.get('/catalogs', (_req, res) => {
  res.json({
    positions: PROVIDER_POSITIONS,
    surchargePositions: PROVIDER_SURCHARGE_POSITIONS,
    documentTypes: DOCUMENT_TYPES,
  });
});

router.get('/dashboard', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  const supplier = supplierId
    ? db.suppliers.find((s) => s.supplierId === supplierId) || null
    : null;

  const crList = supplierId
    ? db.crRequests.filter((c) => c.supplierId === supplierId)
    : db.crRequests;
  const precList = supplierId
    ? db.precapturas.filter((p) => p.supplierId === supplierId)
    : db.precapturas;
  const surList = supplierId
    ? db.surcharges.filter((s) => s.supplierId === supplierId)
    : db.surcharges;
  const filesList = supplierId
    ? db.fileRegistry.filter((f) => f.supplierId === supplierId)
    : db.fileRegistry;

  const compliance = supplierId
    ? computeSupplierCompliance(supplierId)
    : {
        mode: db.systemSettings.docsEnforcementMode,
        requiredDocTypes: db.systemSettings.requiredDocTypes,
        missingDocTypes: [],
        isCompliant: true,
        blocked: false,
        docs: [],
      };

  const complaintsAlert = supplierId
    ? computeComplaintsAlert(supplierId)
    : {
        openCount: db.complaints.filter((c) => c.estatus === 'ABIERTA' || c.estatus === 'VENCIDA').length,
        overdueCount: db.complaints.filter((c) => c.estatus === 'VENCIDA').length,
        blockOnOverdueComplaints: db.systemSettings.blockOnOverdueComplaints,
        blocked: false,
        nextDueDate: null,
        items: [],
      };

  const pendingAckAnnouncements = db.announcements.filter((a) => {
    if (!a.active || !a.requireAck) return false;
    if (supplierId && a.targetSupplierIds.length > 0 && !a.targetSupplierIds.includes(supplierId)) {
      return false;
    }
    return !a.ackedBy.some((ack) => ack.uid === req.user!.uid);
  });

  res.json({
    supplier,
    stats: {
      crTotal: crList.length,
      crPending: crList.filter((c) => c.status === 'PENDIENTE' || c.status === 'EN_REVISION').length,
      precapturasTotal: precList.length,
      surchargesTotal: surList.length,
      filesPendingFs02: filesList.filter((f) => f.fs02SyncStatus === 'PENDING').length,
    },
    compliance,
    complaintsAlert,
    pendingAckAnnouncements,
    settingsSummary: {
      docsEnforcementMode: db.systemSettings.docsEnforcementMode,
      blockOnOverdueComplaints: db.systemSettings.blockOnOverdueComplaints,
      enforceOcDirectoryLock: db.systemSettings.enforceOcDirectoryLock,
    },
  });
});

// Padrón de Órdenes de Carga disponibles para solicitar contrarrecibo
router.get('/ordenes-carga', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  if (!supplierId) {
    res.json({ items: [] });
    return;
  }

  const activeRequestedOcs = new Set(
    db.crRequests
      .filter((c) => c.status !== 'RECHAZADO' && c.status !== 'RECHAZADO_OCR')
      .map((c) => String(c.ordenCarga || '').trim())
  );

  const items = db.ordenesCarga.filter((oc) => {
    if (oc.supplierId !== supplierId) return false;
    if (String(oc.estatus || '').toUpperCase() === 'CANCELADO') return false;
    if (String(oc.contrarecibo || '').trim() !== '') return false;
    if (activeRequestedOcs.has(oc.ordenCargaId)) return false;
    return true;
  });

  res.json({ items });
});

// Anuncios
router.get('/announcements', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  const items = db.announcements
    .filter((a) => {
      if (!a.active) return false;
      if (supplierId && a.targetSupplierIds.length > 0 && !a.targetSupplierIds.includes(supplierId)) {
        return false;
      }
      return true;
    })
    .map((a) => ({
      ...a,
      acknowledged: a.ackedBy.some((ack) => ack.uid === req.user!.uid),
    }));
  res.json({ items });
});

router.post('/announcements/:id/ack', async (req: AuthRequest, res) => {
  const db = repository.getState();
  const ann = db.announcements.find((a) => a.id === req.params.id);
  if (!ann) {
    res.status(404).json({ error: 'Anuncio no encontrado.' });
    return;
  }
  const already = ann.ackedBy.some((ack) => ack.uid === req.user!.uid);
  if (!already) {
    ann.ackedBy.push({
      uid: req.user!.uid,
      email: req.user!.email,
      supplierId: req.user!.supplierId,
      ackedAt: new Date().toISOString(),
    });
    await repository.save();
  }
  res.json({ ok: true, id: ann.id, acknowledged: true });
});

/**
 * Vista unificada paginada: Historia del Embarque (CR + Precaptura CFDI + Excedentes + Timeline)
 */
router.get('/embarques', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);

  const statusFilter = String(req.query?.status || 'ALL').trim().toUpperCase();
  const q = String(req.query?.q || '').trim().toLowerCase();
  const dateFrom = String(req.query?.dateFrom || '').trim().slice(0, 10);
  const dateTo = String(req.query?.dateTo || '').trim().slice(0, 10);
  const sort = String(req.query?.sort || 'recent').trim().toLowerCase();
  const page = Math.max(1, Number(req.query?.page || 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query?.pageSize || 25) || 25));

  const baseCrs = supplierId
    ? db.crRequests.filter((c) => c.supplierId === supplierId)
    : db.crRequests;
  const allPrec = supplierId
    ? db.precapturas.filter((p) => p.supplierId === supplierId)
    : db.precapturas;
  const allSur = supplierId
    ? db.surcharges.filter((s) => s.supplierId === supplierId)
    : db.surcharges;

  const built = baseCrs.map((cr) => {
    const linkedPrecapturas = allPrec.filter(
      (p) =>
        p.crRequestId === cr.id ||
        (Boolean(cr.contrareciboAsignado) &&
          p.contrarecibo &&
          p.contrarecibo === cr.contrareciboAsignado)
    );
    const linkedSurcharges = allSur.filter(
      (s) =>
        (s.crRequestId && s.crRequestId === cr.id) ||
        (Boolean(cr.contrareciboAsignado) && s.contrarecibo === cr.contrareciboAsignado) ||
        (s.ordenCarga === cr.ordenCarga && s.remision === cr.remisionPrincipal)
    );

    const sanitizedCr = sanitizeCrForProvider(cr);
    const sanitizedPrecs = linkedPrecapturas.map(sanitizePrecapturaForProvider);

    const timeline: Array<{ type: string; date: string; title: string; detail: string; status: string }> = [
      {
        type: 'CR_SOLICITUD',
        date: cr.createdAt,
        title: 'Solicitud de contrarrecibo registrada',
        detail: `OC ${cr.ordenCarga} · Remisión ${cr.remisionPrincipal}${
          cr.remisionesAdicionales.length ? ` (+${cr.remisionesAdicionales.join(', ')})` : ''
        }`,
        status: sanitizedCr.status,
      },
    ];

    if (cr.contrareciboAsignado) {
      timeline.push({
        type: 'CR_ASIGNADO',
        date: cr.accessSyncedAt || cr.updatedAt,
        title: `Contrarrecibo asignado: ${cr.contrareciboAsignado}`,
        detail: 'Listo para capturar precaptura CFDI vinculada.',
        status: 'ASIGNADO',
      });
    } else if (sanitizedCr.status === 'RECHAZADO') {
      timeline.push({
        type: 'CR_RECHAZADO',
        date: cr.updatedAt,
        title: 'Solicitud rechazada',
        detail: sanitizedCr.motivoRechazo || 'Revisar evidencia y comentarios.',
        status: 'RECHAZADO',
      });
    }

    for (const p of sanitizedPrecs) {
      timeline.push({
        type: 'PRECAPTURA',
        date: p.createdAt,
        title: `Precaptura CFDI ${p.serie ? `${p.serie}-` : ''}${p.folio || p.uuid.slice(0, 8)}`,
        detail: `Doc. #52: ${p.numeroDocumento52} · Total ${p.moneda} ${p.total.toFixed(2)} · UUID ${p.uuid}`,
        status: p.status,
      });
    }

    for (const s of linkedSurcharges) {
      timeline.push({
        type: 'EXCEDENTE',
        date: s.createdAt,
        title: `Excedente ${s.positionCode} (${s.positionName})`,
        detail: `Monto $${s.montoSolicitado.toFixed(2)} · ${s.justificacion}`,
        status: s.status,
      });
    }

    timeline.sort((a, b) => a.date.localeCompare(b.date));

    return {
      rawCr: cr,
      crRequest: sanitizedCr,
      precapturas: sanitizedPrecs,
      surcharges: linkedSurcharges,
      timeline,
      hasPrecaptura: sanitizedPrecs.length > 0,
    };
  });

  // Contadores globales del proveedor (antes de filtrar por status)
  const counts = {
    all: built.length,
    pendientes: built.filter((b) => matchCrStatusFilter(b.rawCr, b.hasPrecaptura, 'PENDIENTES')).length,
    contestados: built.filter((b) => matchCrStatusFilter(b.rawCr, b.hasPrecaptura, 'CONTESTADOS')).length,
    rechazados: built.filter((b) => matchCrStatusFilter(b.rawCr, b.hasPrecaptura, 'RECHAZADOS')).length,
    sinPrecaptura: built.filter((b) => matchCrStatusFilter(b.rawCr, b.hasPrecaptura, 'SIN_PRECAPTURA')).length,
    conPrecaptura: built.filter((b) => matchCrStatusFilter(b.rawCr, b.hasPrecaptura, 'CON_PRECAPTURA')).length,
  };

  let filtered = built.filter((b) => {
    if (!matchCrStatusFilter(b.rawCr, b.hasPrecaptura, statusFilter)) return false;
    const createdDate = b.rawCr.createdAt.slice(0, 10);
    if (dateFrom && createdDate < dateFrom) return false;
    if (dateTo && createdDate > dateTo) return false;
    if (q) {
      const hay = [
        b.rawCr.ordenCarga,
        b.rawCr.remisionPrincipal,
        ...b.rawCr.remisionesAdicionales,
        b.rawCr.contrareciboAsignado || '',
        b.rawCr.comentarios || '',
        ...b.precapturas.map((p) => `${p.uuid} ${p.serie} ${p.folio} ${p.numeroDocumento52 || ''}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === 'oldest') {
      return a.rawCr.createdAt.localeCompare(b.rawCr.createdAt);
    }
    if (sort === 'pending_first') {
      const aPend = a.crRequest.status === 'PENDIENTE' || a.crRequest.status === 'EN_REVISION' ? 0 : 1;
      const bPend = b.crRequest.status === 'PENDIENTE' || b.crRequest.status === 'EN_REVISION' ? 0 : 1;
      if (aPend !== bPend) return aPend - bPend;
      return b.rawCr.createdAt.localeCompare(a.rawCr.createdAt);
    }
    return b.rawCr.createdAt.localeCompare(a.rawCr.createdAt);
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paged = filtered.slice(startIdx, startIdx + pageSize).map((b) => ({
    crRequest: b.crRequest,
    precapturas: b.precapturas,
    surcharges: b.surcharges,
    timeline: b.timeline,
    hasPrecaptura: b.hasPrecaptura,
  }));

  res.json({
    items: paged,
    pagination: {
      page: safePage,
      pageSize,
      total,
      totalPages,
    },
    counts,
  });
});

// Contrarrecibos (compatibilidad, sanitizado para proveedor)
router.get('/cr-requests', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  const items = (
    supplierId ? db.crRequests.filter((c) => c.supplierId === supplierId) : db.crRequests
  ).map(sanitizeCrForProvider);
  res.json({ items });
});

router.post('/cr-requests', upload.single('evidence'), async (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  if (!supplierId) {
    res.status(400).json({ error: 'Se requiere un IdProveedor asociado para registrar CR.' });
    return;
  }

  const lock = checkOperationalLocks(supplierId);
  if (!lock.allowed) {
    res.status(403).json({ error: lock.message, code: lock.code });
    return;
  }

  const ordenCarga = String(req.body?.ordenCarga || '').trim();
  const remisionPrincipal = String(req.body?.remisionPrincipal || '').trim();
  const remisionesAdicionales = parseListField(req.body?.remisionesAdicionales);
  const correoCR = String(req.body?.correoCR || req.user!.email).trim();
  const comentarios = String(req.body?.comentarios || '').trim();
  const file = req.file;

  if (!ordenCarga) {
    res.status(400).json({ error: 'El campo ordenCarga es obligatorio.', field: 'ordenCarga' });
    return;
  }
  if (!remisionPrincipal) {
    res.status(400).json({
      error: 'El campo remisionPrincipal es obligatorio.',
      field: 'remisionPrincipal',
    });
    return;
  }
  if (comentarios.length < 3) {
    res.status(400).json({
      error: 'El campo comentarios es obligatorio (mínimo 3 caracteres).',
      field: 'comentarios',
    });
    return;
  }
  if (!file) {
    res.status(400).json({
      error: 'El archivo de evidencia es obligatorio para solicitar un contrarrecibo.',
      field: 'evidence',
    });
    return;
  }
  const pdfErr = validatePdfUpload(file, 'evidencia de contrarrecibo');
  if (pdfErr) {
    res.status(400).json({ error: pdfErr, field: 'evidence', code: 'INVALID_FILE' });
    return;
  }

  // Candado de padrón de Órdenes de Carga (ordencargas)
  if (db.systemSettings.enforceOcDirectoryLock) {
    const oc = db.ordenesCarga.find((o) => o.ordenCargaId === ordenCarga);
    if (!oc) {
      res.status(404).json({
        error: 'La Orden de Carga no se encontró en el padrón vigente. Verifica el número con Tráfico.',
        code: 'OC_NOT_FOUND',
      });
      return;
    }
    if (oc.supplierId !== supplierId) {
      res.status(403).json({
        error: 'La Orden de Carga no corresponde a tu número de proveedor.',
        code: 'OC_WRONG_SUPPLIER',
      });
      return;
    }
    if (String(oc.estatus || '').toUpperCase() === 'CANCELADO') {
      res.status(400).json({
        error: 'La Orden de Carga se encuentra cancelada y no puede solicitar contrarrecibo.',
        code: 'OC_CANCELLED',
      });
      return;
    }
    if (String(oc.contrarecibo || '').trim() !== '') {
      res.status(409).json({
        error: 'Esta Orden de Carga ya cuenta con un contrarrecibo asignado.',
        code: 'OC_ALREADY_HAS_CR',
      });
      return;
    }
  }

  // Anti-duplicado de solicitud para la misma Orden de Carga
  const existingCrForOc = db.crRequests.find(
    (c) =>
      String(c.ordenCarga || '').trim() === ordenCarga &&
      c.status !== 'RECHAZADO' &&
      c.status !== 'RECHAZADO_OCR'
  );
  if (existingCrForOc) {
    res.status(409).json({
      error: `Ya existe una solicitud activa o contestada para la Orden de Carga ${ordenCarga}. No es posible duplicar solicitudes.`,
      code: 'OC_DUPLICATE_REQUEST',
    });
    return;
  }

  const crId = genId('cr');
  const declaredRemisiones = [remisionPrincipal, ...remisionesAdicionales];

  // Validación interna si está encendida por Admin (invisible para el proveedor)
  const ocrOutcome = await validateCrEvidence({
    settings: db.systemSettings,
    declaredRemisiones,
    fileName: file.originalname || '',
    mimeType: file.mimetype || '',
    buffer: file.buffer,
  });

  const fileEntry = await driveService.storeFile({
    entityType: 'Evidencias_CR',
    entityId: crId,
    supplierId,
    originalName: file.originalname,
    mimeType: file.mimetype,
    buffer: file.buffer,
    ordenCarga,
    remision: remisionPrincipal,
  });
  db.fileRegistry.unshift(fileEntry);

  const now = new Date().toISOString();
  const isRejectedAuto = ocrOutcome.result.autoRejected;
  const motivoRechazo = isRejectedAuto
    ? ocrOutcome.result.missingRemisiones.length > 0
      ? `La evidencia adjunta no coincide con las remisiones declaradas (${ocrOutcome.result.missingRemisiones.join(', ')}). Verifica que todas las remisiones estén completas y legibles.`
      : 'La evidencia adjunta no coincide con las remisiones declaradas. Verifica que todas las remisiones estén completas y legibles.'
    : undefined;

  const item: CrRequest = {
    id: crId,
    supplierId,
    supplierName: getSupplierName(supplierId) || supplierId,
    ordenCarga,
    remisionPrincipal,
    remisionesAdicionales,
    correoCR,
    comentarios,
    evidenceFileId: fileEntry.id,
    evidenceFileName: fileEntry.storedFileName,
    evidenceUrl: fileEntry.drivePath,
    status: isRejectedAuto ? 'RECHAZADO_OCR' : 'PENDIENTE',
    motivoRechazo,
    accessSyncStatus: 'PENDING',
    ocrValidation: ocrOutcome.result,
    createdByUid: req.user!.uid,
    createdByEmail: req.user!.email,
    createdAt: now,
    updatedAt: now,
  };

  db.crRequests.unshift(item);
  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: isRejectedAuto ? 'CR_AUTO_REJECTED_OCR' : 'CR_CREATED',
    entityType: 'cr_request',
    entityId: crId,
    details: {
      supplierId,
      ordenCarga,
      remisionPrincipal,
      ocrStatus: ocrOutcome.result.status,
      missingRemisiones: ocrOutcome.result.missingRemisiones,
    },
  });
  await repository.save();

  if (isRejectedAuto) {
    res.status(422).json({
      error:
        'La evidencia adjunta no coincide con las remisiones declaradas. Verifica que todas las remisiones estén completas y legibles.',
      code: 'EVIDENCE_MISMATCH',
      missingRemisiones: ocrOutcome.result.missingRemisiones,
      item: sanitizeCrForProvider(item),
    });
    return;
  }

  res.status(201).json({
    item: sanitizeCrForProvider(item),
    complianceWarning:
      lock.compliance.mode === 'SOFT_WARNING' && !lock.compliance.isCompliant
        ? `Aviso: te faltan documentos por cargar (${lock.compliance.missingDocTypes.join(', ')}).`
        : null,
  });
});

// Precapturas XML CFDI 4.0
router.post('/precapturas/parse-xml', upload.single('xml'), (req: AuthRequest, res) => {
  try {
    let xmlText = '';
    if (req.file) {
      const xmlErr = validateXmlUpload(req.file);
      if (xmlErr) {
        res.status(400).json({ error: xmlErr, field: 'xml', code: 'INVALID_FILE' });
        return;
      }
      xmlText = req.file.buffer.toString('utf8');
    } else if (typeof req.body === 'string') {
      xmlText = req.body;
    } else if (req.body?.xml) {
      xmlText = String(req.body.xml);
    }
    const parsed = parseCfdiXml(xmlText);
    const db = repository.getState();
    const duplicate = db.precapturas.find(
      (p) => p.uuid.toUpperCase() === parsed.uuid.toUpperCase()
    );
    res.json({
      ...parsed,
      duplicateUuid: Boolean(duplicate),
      existingPrecapturaId: duplicate?.id || null,
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

router.get('/precapturas', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  const items = (
    supplierId ? db.precapturas.filter((p) => p.supplierId === supplierId) : db.precapturas
  ).map(sanitizePrecapturaForProvider);
  res.json({ items });
});

router.post(
  '/precapturas',
  upload.fields([
    { name: 'xml', maxCount: 1 },
    { name: 'pdf', maxCount: 1 },
  ]),
  async (req: AuthRequest, res) => {
    const db = repository.getState();
    const supplierId = resolveSupplierId(req);
    if (!supplierId) {
      res.status(400).json({ error: 'Se requiere un IdProveedor asociado.' });
      return;
    }

    const lock = checkOperationalLocks(supplierId);
    if (!lock.allowed) {
      res.status(403).json({ error: lock.message, code: lock.code });
      return;
    }

    // 1. Vinculación obligatoria a una solicitud CR con contrarrecibo asignado
    const crRequestId = String(req.body?.crRequestId || '').trim();
    if (!crRequestId) {
      res.status(400).json({
        error: 'Debes seleccionar el embarque con contrarrecibo asignado (crRequestId obligatorio).',
        field: 'crRequestId',
      });
      return;
    }

    // 1b. Número de documento #52 del portal de proveedores (obligatorio y único por proveedor)
    const numeroDocumento52 = String(req.body?.numeroDocumento52 || '').trim();
    if (!/^52\d{6,12}$/.test(numeroDocumento52)) {
      res.status(400).json({
        error:
          'El número de documento #52 del portal de proveedores es obligatorio y debe iniciar con 52 (ej. 5200123456).',
        field: 'numeroDocumento52',
      });
      return;
    }

    const dupDoc52 = db.precapturas.find(
      (p) =>
        p.supplierId === supplierId &&
        p.status !== 'RECHAZADA' &&
        p.numeroDocumento52 === numeroDocumento52
    );
    if (dupDoc52) {
      res.status(409).json({
        error: `El número de documento #52 (${numeroDocumento52}) ya está registrado en otra precaptura activa.`,
        code: 'DUPLICATE_DOC_52',
      });
      return;
    }

    const cr = db.crRequests.find((c) => c.id === crRequestId);
    if (!cr || cr.supplierId !== supplierId) {
      res.status(404).json({ error: 'El embarque seleccionado no existe o no pertenece a tu cuenta.' });
      return;
    }
    if (cr.status !== 'ASIGNADO' || !cr.contrareciboAsignado) {
      res.status(400).json({
        error: 'Solo puedes capturar una precaptura para embarques que ya tengan contrarrecibo asignado.',
      });
      return;
    }

    const files = (req.files || {}) as Record<string, Express.Multer.File[]>;
    const xmlFile = files.xml?.[0];
    const pdfFile = files.pdf?.[0];
    if (xmlFile) {
      const xmlErr = validateXmlUpload(xmlFile);
      if (xmlErr) {
        res.status(400).json({ error: xmlErr, field: 'xml', code: 'INVALID_FILE' });
        return;
      }
    }
    if (pdfFile) {
      const pdfErr = validatePdfUpload(pdfFile, 'PDF de factura');
      if (pdfErr) {
        res.status(400).json({ error: pdfErr, field: 'pdf', code: 'INVALID_FILE' });
        return;
      }
    }
    const rawXmlText = xmlFile?.buffer
      ? xmlFile.buffer.toString('utf8')
      : req.body?.xml
        ? String(req.body.xml)
        : '';

    if (!rawXmlText.trim()) {
      res.status(400).json({
        error: 'El archivo XML CFDI 4.0 es obligatorio para registrar la precaptura.',
        field: 'xml',
      });
      return;
    }

    let parsed;
    try {
      parsed = parseCfdiXml(rawXmlText);
    } catch (err) {
      res.status(400).json({ error: `XML inválido: ${(err as Error).message}` });
      return;
    }

    const uuid = parsed.uuid;
    const dup = db.precapturas.find((p) => p.uuid.toUpperCase() === uuid);
    if (dup) {
      res.status(409).json({
        error: `El UUID ${uuid} ya fue precapturado previamente (ID: ${dup.id}).`,
        code: 'DUPLICATE_UUID',
      });
      return;
    }

    // 2. Validar posiciones permitidas para el proveedor: únicamente [1, 3, 5, 6]
    let rawPosiciones: any[] = [];
    if (Array.isArray(req.body?.posiciones)) {
      rawPosiciones = req.body.posiciones;
    } else if (typeof req.body?.posiciones === 'string' && req.body.posiciones.trim()) {
      try {
        rawPosiciones = JSON.parse(req.body.posiciones);
      } catch {
        res.status(400).json({ error: 'Formato inválido en posiciones (JSON esperado).' });
        return;
      }
    }

    const posiciones: PrecapturaPosition[] = [];
    for (const rp of rawPosiciones) {
      const posId = Number(rp.tipoPosId);
      if (!isProviderAllowedPosition(posId)) {
        res.status(400).json({
          error: `Posición no permitida para proveedores (${posId}). Solo se permiten: Flete (1), Demoras (3), Maniobras (5) y Otros (6).`,
          code: 'POSITION_NOT_ALLOWED',
        });
        return;
      }
      const cat = getPositionById(posId)!;
      const cantidad = Number(rp.cantidad || 1);
      const precioUnitario = Number(rp.precioUnitario ?? rp.importe ?? 0);
      const importe = Number((rp.importe ?? cantidad * precioUnitario).toFixed(2));
      posiciones.push({
        tipoPosId: cat.id,
        code: cat.code,
        name: cat.name,
        cantidad,
        precioUnitario,
        importe,
        comentario: rp.comentario ? String(rp.comentario).trim() : undefined,
      });
    }

    // 3. Validación obligatoria de que el CFDI (XML y/o PDF interno) muestre el contrarrecibo asignado
    const expectedCr = cr.contrareciboAsignado;
    const matchedInXml = cfdiContainsContrarecibo(rawXmlText, expectedCr);
    let matchedInPdfOcr = false;
    let ocrExecuted = false;
    let pdfMessage = '';

    if (pdfFile && db.systemSettings.ocrValidation.enabled) {
      const pdfCheck = await validateCfdiPdfForContrarecibo({
        pdfBuffer: pdfFile.buffer,
        fileName: pdfFile.originalname,
        mimeType: pdfFile.mimetype,
        expectedContrarecibo: expectedCr,
        settings: db.systemSettings,
      });
      matchedInPdfOcr = pdfCheck.matched;
      ocrExecuted = pdfCheck.executed;
      pdfMessage = pdfCheck.message;
    }

    const checkedAt = new Date().toISOString();
    const cfdiCrValidation = {
      matchedInXml,
      matchedInPdfOcr,
      ocrExecuted,
      expectedContrarecibo: expectedCr,
      checkedAt,
      message: matchedInXml
        ? `CR ${expectedCr} confirmado en XML.${pdfMessage ? ` ${pdfMessage}` : ''}`
        : matchedInPdfOcr
          ? `CR ${expectedCr} confirmado en PDF.`
          : `CR ${expectedCr} no encontrado en XML${ocrExecuted ? ' ni en PDF' : ''}.`,
    };

    if (!matchedInXml && !matchedInPdfOcr) {
      if (ocrExecuted) {
        await repository.save();
      }
      res.status(422).json({
        error: `El CFDI (XML/PDF) debe mostrar el número de contrarrecibo asignado (${expectedCr}) al que está vinculado.`,
        code: 'CFDI_CR_MISMATCH',
      });
      return;
    }

    const precId = genId('pre');
    let xmlFileId: string | undefined;
    let pdfFileId: string | undefined;

    if (xmlFile) {
      const entry = await driveService.storeFile({
        entityType: 'Facturas_CFDI',
        entityId: precId,
        supplierId,
        originalName: xmlFile.originalname,
        mimeType: xmlFile.mimetype || 'application/xml',
        buffer: xmlFile.buffer,
        ordenCarga: cr.ordenCarga,
        remision: parsed.folio || uuid.slice(0, 8),
      });
      db.fileRegistry.unshift(entry);
      xmlFileId = entry.id;
    }

    if (pdfFile) {
      const entry = await driveService.storeFile({
        entityType: 'Facturas_CFDI',
        entityId: precId,
        supplierId,
        originalName: pdfFile.originalname,
        mimeType: pdfFile.mimetype || 'application/pdf',
        buffer: pdfFile.buffer,
        ordenCarga: cr.ordenCarga,
        remision: parsed.folio || uuid.slice(0, 8),
      });
      db.fileRegistry.unshift(entry);
      pdfFileId = entry.id;
    }

    const item: Precaptura = {
      id: precId,
      supplierId,
      supplierName: getSupplierName(supplierId) || supplierId,
      crRequestId: cr.id,
      numeroDocumento52,
      uuid,
      serie: parsed.serie,
      folio: parsed.folio,
      fechaEmision: parsed.fecha || checkedAt.slice(0, 10),
      rfcEmisor: parsed.rfcEmisor,
      nombreEmisor: parsed.nombreEmisor,
      rfcReceptor: parsed.rfcReceptor,
      subtotal: parsed.subtotal,
      iva: parsed.iva,
      retencionIva: parsed.retencionIva,
      total: parsed.total,
      moneda: parsed.moneda,
      metodoPago: parsed.metodoPago,
      usoCfdi: parsed.usoCfdi,
      contrarecibo: cr.contrareciboAsignado,
      ordenCarga: cr.ordenCarga,
      remisiones: [cr.remisionPrincipal, ...cr.remisionesAdicionales],
      posiciones,
      xmlFileId,
      pdfFileId,
      status: 'ENVIADA',
      cfdiCrValidation,
      createdByUid: req.user!.uid,
      createdByEmail: req.user!.email,
      createdAt: checkedAt,
      updatedAt: checkedAt,
    };

    db.precapturas.unshift(item);
    addAuditLog({
      actorUid: req.user!.uid,
      actorEmail: req.user!.email,
      actorRole: req.user!.role,
      action: 'PRECAPTURA_CREATED',
      entityType: 'precaptura',
      entityId: precId,
      details: {
        supplierId,
        crRequestId: cr.id,
        numeroDocumento52,
        contrarecibo: expectedCr,
        uuid,
        total: item.total,
        posicionesCount: posiciones.length,
        matchedInXml,
        matchedInPdfOcr,
      },
    });
    await repository.save();

    res.status(201).json({ item: sanitizePrecapturaForProvider(item) });
  }
);

// Excedentes / Cargos Adicionales (solo Demoras=3, Maniobras=5, Otros=6)
router.get('/surcharges', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  const items = supplierId
    ? db.surcharges.filter((s) => s.supplierId === supplierId)
    : db.surcharges;
  res.json({ items });
});

router.post('/surcharges', upload.single('evidence'), async (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  if (!supplierId) {
    res.status(400).json({ error: 'Se requiere un IdProveedor asociado.' });
    return;
  }

  const lock = checkOperationalLocks(supplierId);
  if (!lock.allowed) {
    res.status(403).json({ error: lock.message, code: lock.code });
    return;
  }

  if (!req.file) {
    res.status(400).json({ error: 'La evidencia documental es obligatoria para solicitar un excedente.' });
    return;
  }
  const surPdfErr = validatePdfUpload(req.file, 'evidencia de excedente');
  if (surPdfErr) {
    res.status(400).json({ error: surPdfErr, field: 'evidence', code: 'INVALID_FILE' });
    return;
  }

  const tipoPosId = Number(req.body?.tipoPosId);
  if (!isProviderSurchargePosition(tipoPosId)) {
    res.status(400).json({
      error: `Concepto de excedente no permitido (${tipoPosId}). Solo se permiten: Demoras (3), Maniobras (5) y Otros (6).`,
      code: 'POSITION_NOT_ALLOWED',
    });
    return;
  }
  const pos = getPositionById(tipoPosId)!;

  const ordenCarga = String(req.body?.ordenCarga || '').trim();
  const remision = String(req.body?.remision || '').trim();
  const crRequestId = req.body?.crRequestId ? String(req.body.crRequestId).trim() : '';
  const contrareciboInput = req.body?.contrarecibo ? String(req.body.contrarecibo).trim() : '';
  const montoSolicitado = Number(req.body?.montoSolicitado || 0);
  const justificacion = String(req.body?.justificacion || '').trim();

  if (!ordenCarga || !remision || !Number.isFinite(montoSolicitado) || montoSolicitado <= 0 || !justificacion) {
    res.status(400).json({ error: 'Completa OC, remisión, monto mayor a 0 y justificación.' });
    return;
  }

  // Verificar pertenencia de la OC si existe en padrón
  const ocRecord = db.ordenesCarga.find((o) => o.ordenCargaId === ordenCarga);
  if (ocRecord && ocRecord.supplierId !== supplierId) {
    res.status(403).json({
      error: 'La Orden de Carga no corresponde a tu número de proveedor.',
      code: 'OC_WRONG_SUPPLIER',
    });
    return;
  }

  // Bloqueo de adicionales cuando el contrarrecibo ya fue contestado / asignado
  const associatedCr = db.crRequests.find(
    (c) =>
      (crRequestId && c.id === crRequestId) ||
      (contrareciboInput && c.contrareciboAsignado === contrareciboInput) ||
      (c.ordenCarga === ordenCarga && c.supplierId === supplierId)
  );
  if (
    (associatedCr && (associatedCr.status === 'ASIGNADO' || Boolean(associatedCr.contrareciboAsignado))) ||
    (ocRecord && String(ocRecord.contrarecibo || '').trim() !== '')
  ) {
    res.status(403).json({
      error: 'Este contrarrecibo ya fue contestado; no es posible solicitar cargos adicionales.',
      code: 'CR_ALREADY_ANSWERED',
    });
    return;
  }

  const surId = genId('sur');
  const fileEntry = await driveService.storeFile({
    entityType: 'Excedentes',
    entityId: surId,
    supplierId,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    buffer: req.file.buffer,
    ordenCarga,
    remision,
  });
  db.fileRegistry.unshift(fileEntry);

  const now = new Date().toISOString();
  const item = {
    id: surId,
    supplierId,
    supplierName: getSupplierName(supplierId) || supplierId,
    crRequestId: associatedCr?.id || (crRequestId || undefined),
    contrarecibo: contrareciboInput || undefined,
    ordenCarga,
    remision,
    tipoPosId: pos.id,
    positionCode: pos.code,
    positionName: pos.name,
    montoSolicitado: Number(montoSolicitado.toFixed(2)),
    justificacion,
    evidenceFileId: fileEntry.id,
    evidenceFileName: fileEntry.storedFileName,
    status: 'PENDIENTE' as const,
    createdByUid: req.user!.uid,
    createdByEmail: req.user!.email,
    createdAt: now,
    updatedAt: now,
  };

  db.surcharges.unshift(item);
  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'SURCHARGE_CREATED',
    entityType: 'surcharge',
    entityId: surId,
    details: { supplierId, tipoPosId: pos.id, code: pos.code, montoSolicitado: item.montoSolicitado },
  });
  await repository.save();

  res.status(201).json({ item });
});

// Expediente Documental
router.get('/documents', (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  const items = (supplierId
    ? db.documents.filter((d) => d.supplierId === supplierId)
    : db.documents
  ).map(refreshDocumentValidity);
  const compliance = supplierId ? computeSupplierCompliance(supplierId) : null;
  res.json({ items, compliance });
});

router.post('/documents', upload.single('file'), async (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  if (!supplierId) {
    res.status(400).json({ error: 'Se requiere un IdProveedor asociado.' });
    return;
  }

  const tipo = String(req.body?.tipo || '').trim().toUpperCase();
  if (!isValidDocumentType(tipo)) {
    res.status(400).json({ error: `Tipo de documento inválido: ${tipo}` });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'Adjunta el archivo del documento.' });
    return;
  }
  const docPdfErr = validatePdfUpload(req.file, 'documento del expediente');
  if (docPdfErr) {
    res.status(400).json({ error: docPdfErr, field: 'file', code: 'INVALID_FILE' });
    return;
  }

  const fechaVigencia = req.body?.fechaVigencia
    ? String(req.body.fechaVigencia).trim().slice(0, 10)
    : undefined;
  const comentario = req.body?.comentario ? String(req.body.comentario).trim() : undefined;

  const docId = genId('doc');
  const fileEntry = await driveService.storeFile({
    entityType: 'Expediente_Proveedor',
    entityId: docId,
    supplierId,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    buffer: req.file.buffer,
    remision: tipo,
  });
  db.fileRegistry.unshift(fileEntry);

  const now = new Date().toISOString();
  const item = {
    id: docId,
    supplierId,
    supplierName: getSupplierName(supplierId) || supplierId,
    tipo,
    fileId: fileEntry.id,
    fileName: fileEntry.storedFileName,
    fechaVigencia,
    comentario,
    validityStatus: computeDocValidity(fechaVigencia),
    reviewStatus: 'PENDIENTE' as const,
    accessSyncStatus: 'PENDING' as const,
    createdByUid: req.user!.uid,
    createdByEmail: req.user!.email,
    createdAt: now,
    updatedAt: now,
  };

  db.documents.unshift(item);
  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'DOCUMENT_UPLOADED',
    entityType: 'document',
    entityId: docId,
    details: { supplierId, tipo, fechaVigencia, validityStatus: item.validityStatus },
  });
  await repository.save();

  res.status(201).json({
    item,
    compliance: computeSupplierCompliance(supplierId),
  });
});

// Quejas y Desempeño
router.get('/complaints', (req: AuthRequest, res) => {
  const supplierId = resolveSupplierId(req);
  if (supplierId) {
    const alert = computeComplaintsAlert(supplierId);
    res.json({ items: alert.items, alert });
    return;
  }
  const db = repository.getState();
  res.json({ items: db.complaints });
});

router.post('/complaints/:id/respond', upload.single('evidence'), async (req: AuthRequest, res) => {
  const db = repository.getState();
  const supplierId = resolveSupplierId(req);
  const complaint = db.complaints.find((c) => c.id === req.params.id);
  if (!complaint) {
    res.status(404).json({ error: 'Queja no encontrada.' });
    return;
  }
  if (supplierId && complaint.supplierId !== supplierId && req.user!.role !== 'emg_admin') {
    res.status(403).json({ error: 'No tienes permiso para responder esta queja.' });
    return;
  }

  const causaRaiz = String(req.body?.causaRaiz || '').trim();
  const accionCorrectiva = String(req.body?.accionCorrectiva || '').trim();
  if (!causaRaiz || !accionCorrectiva) {
    res.status(400).json({ error: 'Causa raíz y acción correctiva son obligatorias.' });
    return;
  }

  if (req.file) {
    const cmpPdfErr = validatePdfUpload(req.file, 'evidencia de queja');
    if (cmpPdfErr) {
      res.status(400).json({ error: cmpPdfErr, field: 'evidence', code: 'INVALID_FILE' });
      return;
    }
    const fileEntry = await driveService.storeFile({
      entityType: 'Quejas',
      entityId: complaint.id,
      supplierId: complaint.supplierId,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      buffer: req.file.buffer,
      ordenCarga: complaint.idOrden,
      remision: complaint.folio,
    });
    db.fileRegistry.unshift(fileEntry);
    complaint.responseEvidenceFileId = fileEntry.id;
    complaint.responseEvidenceFileName = fileEntry.storedFileName;
  }

  const now = new Date().toISOString();
  complaint.causaRaiz = causaRaiz;
  complaint.accionCorrectiva = accionCorrectiva;
  complaint.estatus = 'RESPONDIDA';
  complaint.respondedAt = now;
  complaint.respondedByEmail = req.user!.email;
  complaint.updatedAt = now;

  addAuditLog({
    actorUid: req.user!.uid,
    actorEmail: req.user!.email,
    actorRole: req.user!.role,
    action: 'COMPLAINT_RESPONDED',
    entityType: 'complaint',
    entityId: complaint.id,
    details: { folio: complaint.folio, supplierId: complaint.supplierId },
  });
  await repository.save();

  res.json({ item: complaint });
});

export default router;
