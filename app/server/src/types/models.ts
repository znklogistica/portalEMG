import type { DocumentTypeCode } from '../config/catalogs';

export type UserRole = 'emg_admin' | 'provider_admin' | 'provider_user';
export type UserStatus = 'active' | 'pending_approval' | 'rejected' | 'disabled';
export type DocsEnforcementMode = 'OPTIONAL' | 'SOFT_WARNING' | 'MANDATORY';
export type OcrEngine = 'google_vision_v1' | 'gemini_vision' | 'local_heuristic';

export interface Supplier {
  supplierId: string;
  name: string;
  commercialName: string;
  rfc: string;
  active: boolean;
  sinRetencion: boolean;
  generaCcp: boolean;
  authorizedEmails: string[];
  updatedAt: string;
}

export interface User {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  supplierId?: string;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectedReason?: string;
}

export interface PublicUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  supplierId?: string;
  supplierName?: string;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface OcrValidationSettings {
  enabled: boolean;
  engine: OcrEngine;
  autoRejectOnMismatch: boolean;
  monthlyCallLimit: number;
  monthlyCallsUsed: number;
  estimatedCostPerCallUsd: number;
  autoDisableOnLimit: boolean;
  lastResetMonth: string; // YYYY-MM
}

export interface OrdenCargaRecord {
  ordenCargaId: string;
  supplierId: string;
  estatus: string;
  contrarecibo?: string;
  fechaCarga?: string;
  destino?: string;
  placaTrailer?: string;
  tipoUnidad?: string;
  syncedAt: string;
}

export interface SystemSettings {
  docsEnforcementMode: DocsEnforcementMode;
  requiredDocTypes: DocumentTypeCode[];
  blockOnOverdueComplaints: boolean;
  enforceOcDirectoryLock: boolean;
  ocrValidation: OcrValidationSettings;
  updatedAt: string;
  updatedBy?: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'critical';
  active: boolean;
  requireAck: boolean;
  targetSupplierIds: string[]; // vacío = todos
  ackedBy: Array<{ uid: string; email: string; supplierId?: string; ackedAt: string }>;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

export interface EvidenceValidationResult {
  executed: boolean;
  engine: OcrEngine | 'disabled';
  status: 'SKIPPED' | 'APPROVED' | 'AUTO_REJECTED' | 'WARNING' | 'LIMIT_REACHED' | 'ERROR';
  autoRejected: boolean;
  detectedRemisiones: string[];
  declaredRemisiones: string[];
  missingRemisiones: string[];
  message: string;
  extractedTextSnippet?: string;
  checkedAt: string;
}

export interface CrRequest {
  id: string;
  supplierId: string;
  supplierName: string;
  ordenCarga: string;
  remisionPrincipal: string;
  remisionesAdicionales: string[];
  correoCR: string;
  comentarios: string;
  evidenceFileId?: string;
  evidenceFileName?: string;
  evidenceUrl?: string;
  status: 'PENDIENTE' | 'EN_REVISION' | 'ASIGNADO' | 'RECHAZADO' | 'RECHAZADO_OCR';
  motivoRechazo?: string;
  contrareciboAsignado?: string;
  accessSyncStatus: 'PENDING' | 'SYNCED';
  accessSyncedAt?: string;
  ocrValidation: EvidenceValidationResult;
  createdByUid: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrecapturaPosition {
  tipoPosId: number;
  code: string;
  name: string;
  cantidad: number;
  precioUnitario: number;
  importe: number;
  comentario?: string;
}

export interface CfdiParsedData {
  uuid: string;
  serie: string;
  folio: string;
  fecha: string;
  rfcEmisor: string;
  nombreEmisor: string;
  rfcReceptor: string;
  nombreReceptor?: string;
  subtotal: number;
  iva: number;
  retencionIva: number;
  total: number;
  moneda: string;
  metodoPago: string;
  usoCfdi: string;
  conceptos: Array<{
    claveProdServ?: string;
    descripcion: string;
    cantidad: number;
    valorUnitario: number;
    importe: number;
  }>;
}

export interface CfdiCrValidationResult {
  matchedInXml: boolean;
  matchedInPdfOcr: boolean;
  ocrExecuted: boolean;
  expectedContrarecibo: string;
  checkedAt: string;
  message: string;
}

export interface Precaptura {
  id: string;
  supplierId: string;
  supplierName: string;
  crRequestId?: string;
  numeroDocumento52: string;
  uuid: string;
  serie: string;
  folio: string;
  fechaEmision: string;
  rfcEmisor: string;
  nombreEmisor: string;
  rfcReceptor: string;
  subtotal: number;
  iva: number;
  retencionIva: number;
  total: number;
  moneda: string;
  metodoPago: string;
  usoCfdi: string;
  contrarecibo?: string;
  ordenCarga?: string;
  remisiones: string[];
  posiciones: PrecapturaPosition[];
  xmlFileId?: string;
  pdfFileId?: string;
  status: 'ENVIADA' | 'VALIDADA' | 'CONTABILIZADA' | 'RECHAZADA';
  statusComment?: string;
  sapDocument?: string;
  cfdiCrValidation?: CfdiCrValidationResult;
  createdByUid: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface SurchargeRequest {
  id: string;
  supplierId: string;
  supplierName: string;
  crRequestId?: string;
  contrarecibo?: string;
  ordenCarga: string;
  remision: string;
  tipoPosId: number;
  positionCode: string;
  positionName: string;
  montoSolicitado: number;
  justificacion: string;
  evidenceFileId: string;
  evidenceFileName: string;
  status: 'PENDIENTE' | 'AUTORIZADO' | 'RECHAZADO';
  adminComment?: string;
  createdByUid: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export type DocValidityStatus = 'VIGENTE' | 'POR_VENCER' | 'VENCIDO';

export interface SupplierDocument {
  id: string;
  supplierId: string;
  supplierName: string;
  tipo: DocumentTypeCode;
  fileId: string;
  fileName: string;
  fechaVigencia?: string;
  comentario?: string;
  validityStatus: DocValidityStatus;
  reviewStatus: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  reviewComment?: string;
  accessSyncStatus: 'PENDING' | 'SYNCED';
  accessSyncedAt?: string;
  createdByUid: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface Complaint {
  id: string;
  folio: string;
  supplierId: string;
  supplierName: string;
  fechaIncidente: string;
  categoria: string;
  subtipoMotivo: string;
  severidad: 'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA';
  puntosPenalizacion: number;
  idOrden?: string;
  contrarecibo?: string;
  remision?: string;
  descripcion: string;
  fechaCompromiso: string;
  estatus: 'ABIERTA' | 'RESPONDIDA' | 'CERRADA' | 'VENCIDA';
  causaRaiz?: string;
  accionCorrectiva?: string;
  responseEvidenceFileId?: string;
  responseEvidenceFileName?: string;
  respondedAt?: string;
  respondedByEmail?: string;
  accessSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type FileEntityType =
  | 'Evidencias_CR'
  | 'Facturas_CFDI'
  | 'Excedentes'
  | 'Expediente_Proveedor'
  | 'Quejas';

export interface FileRegistryEntry {
  id: string;
  entityType: FileEntityType;
  entityId: string;
  supplierId: string;
  originalName: string;
  storedFileName: string;
  mimeType: string;
  sizeBytes: number;
  yearMonth: string; // YYYY-MM
  storageProvider: 'google_drive' | 'local';
  driveFileId?: string;
  drivePath: string;
  localPath?: string;
  fs02SyncStatus: 'PENDING' | 'SYNCED';
  fs02Path?: string;
  fs02SyncedAt?: string;
  backupStatus?: 'PENDIENTE' | 'RESPALDADO';
  purgedFromCloud?: boolean;
  backedUpAt?: string;
  backedUpBy?: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid?: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface DatabaseSchema {
  suppliers: Supplier[];
  ordenesCarga: OrdenCargaRecord[];
  users: User[];
  systemSettings: SystemSettings;
  announcements: Announcement[];
  crRequests: CrRequest[];
  precapturas: Precaptura[];
  surcharges: SurchargeRequest[];
  documents: SupplierDocument[];
  complaints: Complaint[];
  fileRegistry: FileRegistryEntry[];
  auditLogs: AuditLogEntry[];
}
