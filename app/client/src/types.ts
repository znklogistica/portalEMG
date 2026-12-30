export type UserRole = 'emg_admin' | 'provider_admin' | 'provider_user';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  supplierId?: string;
  supplierName?: string;
  status: 'active' | 'pending_approval' | 'rejected' | 'disabled';
  createdAt?: string;
}

export interface Supplier {
  supplierId: string;
  name: string;
  commercialName?: string;
  rfc?: string;
  active: boolean;
  sinRetencion?: boolean;
  generaCcp?: boolean;
  authorizedEmails: string[];
}

export type DocsEnforcementMode = 'OPTIONAL' | 'SOFT_WARNING' | 'MANDATORY';

export type DocType =
  | 'SUA_LISTADO'
  | 'SUA_PAGO'
  | 'CSF'
  | 'OPINION_32D'
  | 'POLIZA_SEGURO'
  | 'ACTA_CONTRATO'
  | 'OTRO';

export type OcrEngine = 'google_vision_v1' | 'gemini_vision' | 'local_heuristic';

export interface OcrSettings {
  enabled: boolean;
  engine: OcrEngine;
  autoRejectOnMismatch: boolean;
  monthlyCallLimit: number;
  monthlyCallsUsed: number;
  estimatedCostPerCallUsd: number;
  autoDisableOnLimit: boolean;
  lastResetMonth: string;
  estimatedMonthlyCostUsd?: number;
}

export interface SystemSettings {
  docsEnforcementMode: DocsEnforcementMode;
  requiredDocTypes: DocType[];
  blockOnOverdueComplaints: boolean;
  enforceOcDirectoryLock?: boolean;
  ocrValidation: OcrSettings;
  updatedAt?: string;
}

export interface OrdenCargaItem {
  ordenCargaId: string;
  supplierId: string;
  estatus: string;
  contrarecibo?: string;
  fechaCarga?: string;
  destino?: string;
  placaTrailer?: string;
  tipoUnidad?: string;
}

export interface PositionCatalogItem {
  id: number;
  code: string;
  name: string;
  authDefault: string;
  isAdditional?: boolean;
}

export const PROVIDER_POSITION_IDS = [1, 3, 5, 6] as const;
export const SURCHARGE_POSITION_IDS = [3, 5, 6] as const;

export const PROVIDER_DEFAULT_POSITIONS: PositionCatalogItem[] = [
  { id: 1, code: 'ZFL1', name: 'Flete', authDefault: 'Autorizado', isAdditional: false },
  { id: 3, code: 'ZDE1', name: 'Demoras', authDefault: 'Consultar', isAdditional: true },
  { id: 5, code: 'ZMA1', name: 'Maniobras', authDefault: 'Autorizado', isAdditional: true },
  { id: 6, code: 'ZOT1', name: 'Otros', authDefault: 'Consultar', isAdditional: true },
];

export interface Announcement {
  id: string;
  title: string;
  body: string;
  severity?: 'info' | 'warning' | 'critical' | string;
  type?: string;
  active: boolean;
  requireAck: boolean;
  createdAt: string;
  acknowledged?: boolean;
  acked?: boolean;
  ackedAt?: string;
}

export interface CrRequest {
  id: string;
  supplierId: string;
  supplierName?: string;
  ordenCarga: string;
  remisionPrincipal: string;
  remisionesAdicionales?: string[];
  correoCR: string;
  comentarios?: string;
  evidenceFileId?: string;
  evidenceFileName?: string;
  evidenceUrl?: string;
  status: string;
  contrareciboAsignado?: string;
  motivoRechazo?: string;
  accessSyncStatus?: 'PENDING' | 'SYNCED' | string;
  createdAt: string;
  updatedAt?: string;
}

export interface PrecapturaPosition {
  tipoPosId: number;
  code?: string;
  name?: string;
  cantidad?: number;
  precioUnitario?: number;
  importe: number;
  comentario?: string;
}

export interface CfdiParseResult {
  uuid: string;
  serie?: string;
  folio?: string;
  fecha?: string;
  rfcEmisor?: string;
  nombreEmisor?: string;
  rfcReceptor?: string;
  nombreReceptor?: string;
  subtotal: number;
  iva: number;
  retencionIva: number;
  total: number;
  moneda?: string;
  metodoPago?: string;
  usoCfdi?: string;
  duplicateUuid?: boolean;
  conceptos?: Array<{
    claveProdServ?: string;
    cantidad?: number;
    descripcion?: string;
    valorUnitario?: number;
    importe?: number;
  }>;
}

export interface Precaptura {
  id: string;
  crRequestId?: string;
  numeroDocumento52?: string;
  supplierId: string;
  supplierName?: string;
  uuid: string;
  serie?: string;
  folio?: string;
  fechaEmision?: string;
  rfcEmisor?: string;
  nombreEmisor?: string;
  rfcReceptor?: string;
  subtotal: number;
  iva: number;
  retencionIva: number;
  total: number;
  moneda?: string;
  contrarecibo?: string;
  ordenCarga?: string;
  remisiones?: string[];
  posiciones: PrecapturaPosition[];
  status: string;
  statusComment?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Surcharge {
  id: string;
  crRequestId?: string;
  supplierId: string;
  supplierName?: string;
  contrarecibo?: string;
  ordenCarga?: string;
  remision?: string;
  tipoPosId: number;
  positionCode?: string;
  positionName?: string;
  montoSolicitado: number;
  justificacion: string;
  evidenceFileId?: string;
  evidenceFileName?: string;
  status: string;
  adminComment?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface EmbarqueTimelineItem {
  date?: string;
  createdAt?: string;
  type?: string;
  title?: string;
  detail?: string;
  description?: string;
  status?: string;
}

export interface EmbarqueResumen {
  id: string;
  crRequest: CrRequest;
  precapturas: Precaptura[];
  surcharges: Surcharge[];
  timeline: EmbarqueTimelineItem[];
}

export interface EmbarquesResponse {
  items: EmbarqueResumen[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  counts: {
    all: number;
    pendientes: number;
    contestados: number;
    rechazados: number;
    sinPrecaptura: number;
    conPrecaptura: number;
  };
}

export interface SupplierDocument {
  id: string;
  supplierId: string;
  supplierName?: string;
  tipo: DocType;
  fileName?: string;
  fileId?: string;
  fechaVigencia?: string;
  comentario?: string;
  validityStatus: 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | string;
  reviewStatus: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | string;
  reviewComment?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Complaint {
  id: string;
  folio: string;
  supplierId: string;
  supplierName?: string;
  fechaIncidente?: string;
  categoria?: string;
  subtipoMotivo?: string;
  severidad?: string;
  puntosPenalizacion?: number;
  idOrden?: string;
  contrarecibo?: string;
  remision?: string;
  descripcion: string;
  fechaCompromiso?: string;
  estatus: string;
  causaRaiz?: string;
  accionCorrectiva?: string;
  responseEvidenceFileName?: string;
  respondedAt?: string;
  isOverdue?: boolean;
  daysRemaining?: number;
  createdAt?: string;
}

export interface DashboardData {
  supplier?: Supplier | null;
  stats: {
    crTotal: number;
    crPending: number;
    precapturasTotal: number;
    surchargesTotal: number;
    filesPendingFs02: number;
  };
  compliance: {
    mode: DocsEnforcementMode;
    requiredDocTypes: DocType[];
    missingDocTypes: DocType[];
    isCompliant: boolean;
    docs: SupplierDocument[];
  };
  complaintsAlert: {
    openCount: number;
    overdueCount: number;
    blockOnOverdueComplaints: boolean;
    blocked: boolean;
    nextDueDate?: string | null;
    items: Complaint[];
  };
  pendingAckAnnouncements: Announcement[];
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface AdminFileEntry {
  id: string;
  entityType: string;
  entityId?: string;
  supplierId: string;
  originalName: string;
  storedFileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  fs02SyncStatus?: string;
  backupStatus?: 'PENDIENTE' | 'RESPALDADO' | string;
  purgedFromCloud?: boolean;
  backedUpAt?: string;
  backedUpBy?: string;
  createdAt: string;
}

export interface FileSummary {
  total: number;
  pendingCount: number;
  syncedCount?: number;
  respaldadoCount?: number;
  purgedCount?: number;
  recentFiles?: AdminFileEntry[];
}

export interface AuditLog {
  id: string;
  action: string;
  actorUid?: string;
  actorEmail?: string;
  actorRole?: string;
  entityType?: string;
  entityId?: string;
  details?: unknown;
  createdAt: string;
}

export type PageKey =
  | 'dashboard'
  | 'contrarrecibos'
  | 'precapturas'
  | 'excedentes'
  | 'expediente'
  | 'quejas'
  | 'admin';

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  SUA_LISTADO: 'SUA Listado',
  SUA_PAGO: 'Pago SUA',
  CSF: 'Constancia de Situación Fiscal (CSF)',
  OPINION_32D: 'Opinión 32-D',
  POLIZA_SEGURO: 'Póliza de Seguro',
  ACTA_CONTRATO: 'Acta Constitutiva / Contrato',
  OTRO: 'Otro Documento',
};

export const DOC_TYPES_LIST: DocType[] = [
  'SUA_LISTADO',
  'SUA_PAGO',
  'CSF',
  'OPINION_32D',
  'POLIZA_SEGURO',
  'ACTA_CONTRATO',
  'OTRO',
];
