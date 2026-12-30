import type { DocumentTypeCode } from '../config/catalogs';
import { repository } from '../storage/repository';
import type { Complaint, DocValidityStatus, SupplierDocument } from '../types/models';
import { genId } from '../utils/security';

export function computeDocValidity(fechaVigencia?: string): DocValidityStatus {
  if (!fechaVigencia) return 'VIGENTE';
  const exp = new Date(`${fechaVigencia.slice(0, 10)}T23:59:59Z`);
  if (Number.isNaN(exp.getTime())) return 'VIGENTE';
  const diffDays = (exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  if (diffDays < 0) return 'VENCIDO';
  if (diffDays <= 15) return 'POR_VENCER';
  return 'VIGENTE';
}

export function refreshDocumentValidity(doc: SupplierDocument): SupplierDocument {
  doc.validityStatus = computeDocValidity(doc.fechaVigencia);
  return doc;
}

export function computeSupplierCompliance(supplierId: string) {
  const db = repository.getState();
  const settings = db.systemSettings;
  const docs = db.documents
    .filter((d) => d.supplierId === supplierId)
    .map(refreshDocumentValidity);

  const missingDocTypes: DocumentTypeCode[] = [];
  for (const requiredType of settings.requiredDocTypes) {
    const valid = docs.some(
      (d) =>
        d.tipo === requiredType &&
        d.validityStatus !== 'VENCIDO' &&
        d.reviewStatus !== 'RECHAZADO'
    );
    if (!valid) missingDocTypes.push(requiredType);
  }

  return {
    mode: settings.docsEnforcementMode,
    requiredDocTypes: settings.requiredDocTypes,
    missingDocTypes,
    isCompliant: missingDocTypes.length === 0,
    blocked: settings.docsEnforcementMode === 'MANDATORY' && missingDocTypes.length > 0,
    docs,
  };
}

export function computeComplaintsAlert(supplierId: string) {
  const db = repository.getState();
  const settings = db.systemSettings;
  const today = new Date().toISOString().slice(0, 10);

  const items: Complaint[] = db.complaints
    .filter((c) => c.supplierId === supplierId)
    .map((c) => {
      if (c.estatus === 'ABIERTA' && c.fechaCompromiso && c.fechaCompromiso < today) {
        c.estatus = 'VENCIDA';
      }
      return c;
    });

  const openItems = items.filter((c) => c.estatus === 'ABIERTA' || c.estatus === 'VENCIDA');
  const overdueItems = items.filter((c) => c.estatus === 'VENCIDA');
  const nextDueDate = openItems
    .map((c) => c.fechaCompromiso)
    .filter(Boolean)
    .sort()[0] || null;

  return {
    openCount: openItems.length,
    overdueCount: overdueItems.length,
    blockOnOverdueComplaints: settings.blockOnOverdueComplaints,
    blocked: settings.blockOnOverdueComplaints && overdueItems.length > 0,
    nextDueDate,
    items,
  };
}

export function checkOperationalLocks(supplierId: string): {
  allowed: boolean;
  code?: string;
  message?: string;
  compliance: ReturnType<typeof computeSupplierCompliance>;
  complaintsAlert: ReturnType<typeof computeComplaintsAlert>;
} {
  const compliance = computeSupplierCompliance(supplierId);
  const complaintsAlert = computeComplaintsAlert(supplierId);

  if (compliance.blocked) {
    return {
      allowed: false,
      code: 'DOCS_MANDATORY_MISSING',
      message: `Expediente incompleto o vencido. Documentos requeridos faltantes: ${compliance.missingDocTypes.join(', ')}.`,
      compliance,
      complaintsAlert,
    };
  }

  if (complaintsAlert.blocked) {
    return {
      allowed: false,
      code: 'OVERDUE_COMPLAINTS_BLOCK',
      message: `Tienes ${complaintsAlert.overdueCount} queja(s) vencida(s) sin respuesta. Responde en el módulo de Quejas para desbloquear operaciones.`,
      compliance,
      complaintsAlert,
    };
  }

  return { allowed: true, compliance, complaintsAlert };
}

export function addAuditLog(params: {
  actorUid?: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: Record<string, unknown>;
}): void {
  const db = repository.getState();
  db.auditLogs.unshift({
    id: genId('aud'),
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    details: params.details,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs.length = 500;
  }
}

export function getSupplierName(supplierId?: string): string | undefined {
  if (!supplierId) return undefined;
  return repository.getState().suppliers.find((s) => s.supplierId === supplierId)?.name;
}
