import fs from 'fs';
import path from 'path';
import { env } from '../config/env';
import type { DatabaseSchema, OrdenCargaRecord, User } from '../types/models';
import { currentYearMonth, hashPassword } from '../utils/security';

function addDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

export function createSeedOrdenesCarga(now = new Date().toISOString()): OrdenCargaRecord[] {
  return [
    {
      ordenCargaId: '52410',
      supplierId: '400002105',
      estatus: 'Activado',
      contrarecibo: '',
      fechaCarga: addDaysIso(-4).slice(0, 10),
      destino: 'MONTERREY, NL',
      placaTrailer: '12-AB-3C',
      tipoUnidad: 'Caja Seca 53',
      syncedAt: now,
    },
    {
      ordenCargaId: '52411',
      supplierId: '400002105',
      estatus: 'Activado',
      contrarecibo: '1892450',
      fechaCarga: addDaysIso(-6).slice(0, 10),
      destino: 'GUADALAJARA, JAL',
      placaTrailer: '45-DE-6F',
      tipoUnidad: 'Caja Seca 53',
      syncedAt: now,
    },
    {
      ordenCargaId: '52412',
      supplierId: '400002105',
      estatus: 'Activado',
      contrarecibo: '',
      fechaCarga: addDaysIso(-1).slice(0, 10),
      destino: 'QUERETARO, QRO',
      placaTrailer: '78-GH-9J',
      tipoUnidad: 'Caja Seca 53',
      syncedAt: now,
    },
    {
      ordenCargaId: '52413',
      supplierId: '400002105',
      estatus: 'Activado',
      contrarecibo: '',
      fechaCarga: addDaysIso(-1).slice(0, 10),
      destino: 'TOLUCA, MEX',
      placaTrailer: '78-GH-9J',
      tipoUnidad: 'Plataforma',
      syncedAt: now,
    },
    {
      ordenCargaId: '52414',
      supplierId: '400002105',
      estatus: 'Activado',
      contrarecibo: '',
      fechaCarga: now.slice(0, 10),
      destino: 'PUEBLA, PUE',
      placaTrailer: '90-KL-1M',
      tipoUnidad: 'Caja Seca 53',
      syncedAt: now,
    },
    {
      ordenCargaId: '52415',
      supplierId: '400002105',
      estatus: 'CANCELADO',
      contrarecibo: '',
      fechaCarga: addDaysIso(-2).slice(0, 10),
      destino: 'LEON, GTO',
      placaTrailer: '12-AB-3C',
      tipoUnidad: 'Caja Seca 53',
      syncedAt: now,
    },
    {
      ordenCargaId: '52999',
      supplierId: '400001994',
      estatus: 'Activado',
      contrarecibo: '',
      fechaCarga: now.slice(0, 10),
      destino: 'SALTILLO, COAH',
      placaTrailer: '33-ZZ-8X',
      tipoUnidad: 'Caja Seca 53',
      syncedAt: now,
    },
  ];
}

function buildSeedUsers(now: string): User[] {
  const users: User[] = [];
  if (env.allowSeedDemoUsers) {
    users.push(
      {
        uid: 'usr_admin_emg',
        email: 'admin@emg.local',
        displayName: 'Administrador EMG Tráfico',
        passwordHash: hashPassword(env.adminInitialPassword || 'AdminEMG2026!'),
        role: 'emg_admin',
        status: 'active',
        createdAt: now,
        updatedAt: now,
        approvedBy: 'system',
        approvedAt: now,
      },
      {
        uid: 'usr_lacus_admin',
        email: 'a.gomez@lacuslogistics.com',
        displayName: 'Alejandra Gómez (Lacus)',
        passwordHash: hashPassword('Proveedor2026!'),
        role: 'provider_admin',
        supplierId: '400002105',
        status: 'active',
        createdAt: now,
        updatedAt: now,
        approvedBy: 'system',
        approvedAt: now,
      }
    );
  } else if (env.adminInitialPassword) {
    users.push({
      uid: 'usr_admin_emg',
      email: 'admin@emg.local',
      displayName: 'Administrador EMG Tráfico',
      passwordHash: hashPassword(env.adminInitialPassword),
      role: 'emg_admin',
      status: 'active',
      createdAt: now,
      updatedAt: now,
      approvedBy: 'system',
      approvedAt: now,
    });
  }
  return users;
}

export function createSeedDatabase(): DatabaseSchema {
  const now = new Date().toISOString();
  const ym = currentYearMonth();

  return {
    suppliers: [
      {
        supplierId: '400002105',
        name: 'TRANSPORTES LACUS SA DE CV',
        commercialName: 'Lacus Logistics',
        rfc: 'TLA180412AB1',
        active: true,
        sinRetencion: false,
        generaCcp: true,
        authorizedEmails: ['a.gomez@lacuslogistics.com', 'aux.administrativo@lacuslogistics.com'],
        updatedAt: now,
      },
      {
        supplierId: '400001994',
        name: 'KLS LOGISTICS SA DE CV',
        commercialName: 'KLS',
        rfc: 'KLS190801CD2',
        active: true,
        sinRetencion: false,
        generaCcp: true,
        authorizedEmails: ['fcontreras@kls-logistics.com'],
        updatedAt: now,
      },
      {
        supplierId: '400002061',
        name: 'AUTO TRANSPORTES JACS SA DE CV',
        commercialName: 'Jacs',
        rfc: 'ATJ150220EF3',
        active: true,
        sinRetencion: false,
        generaCcp: true,
        authorizedEmails: ['acortes@jacs.mx'],
        updatedAt: now,
      },
      {
        supplierId: '400009999',
        name: 'PROVEEDOR INACTIVO PRUEBA SA DE CV',
        commercialName: 'Inactivo',
        rfc: 'PIN000101ZZ0',
        active: false,
        sinRetencion: false,
        generaCcp: false,
        authorizedEmails: ['bloqueado@inactivo.mx'],
        updatedAt: now,
      },
    ],
    ordenesCarga: createSeedOrdenesCarga(now),
    users: buildSeedUsers(now),
    systemSettings: {
      docsEnforcementMode: 'OPTIONAL',
      requiredDocTypes: ['SUA_LISTADO', 'SUA_PAGO', 'CSF'],
      blockOnOverdueComplaints: false,
      enforceOcDirectoryLock: true,
      ocrValidation: {
        enabled: true,
        engine: env.googleVisionApiKey ? 'google_vision_v1' : 'local_heuristic',
        autoRejectOnMismatch: true,
        monthlyCallLimit: 500,
        monthlyCallsUsed: 0,
        estimatedCostPerCallUsd: 0.0015,
        autoDisableOnLimit: true,
        lastResetMonth: ym,
      },
      updatedAt: now,
      updatedBy: 'system',
    },
    announcements: [
      {
        id: 'ann_welcome_001',
        title: 'Bienvenido al Nuevo Portal de Proveedores EMG',
        body: 'Ya puedes solicitar contrarrecibos, realizar precapturas con XML CFDI 4.0, reportar excedentes con evidencia y dar seguimiento a tu expediente y quejas de servicio desde un solo lugar.',
        severity: 'info',
        active: true,
        requireAck: true,
        targetSupplierIds: [],
        ackedBy: [],
        createdAt: now,
        createdBy: 'admin@emg.local',
        updatedAt: now,
      },
    ],
    crRequests: [
      {
        id: 'cr_seed_001',
        supplierId: '400002105',
        supplierName: 'TRANSPORTES LACUS SA DE CV',
        ordenCarga: '52410',
        remisionPrincipal: '82045123',
        remisionesAdicionales: ['82045124'],
        correoCR: 'a.gomez@lacuslogistics.com',
        comentarios: 'Entrega realizada sin novedades en planta destino.',
        evidenceFileName: 'Ord_52410_Rem_82045123.pdf',
        status: 'PENDIENTE',
        accessSyncStatus: 'PENDING',
        ocrValidation: {
          executed: false,
          engine: 'disabled',
          status: 'SKIPPED',
          autoRejected: false,
          detectedRemisiones: [],
          declaredRemisiones: ['82045123', '82045124'],
          missingRemisiones: [],
          message: 'Registro semilla inicial.',
          checkedAt: now,
        },
        createdByUid: 'usr_lacus_admin',
        createdByEmail: 'a.gomez@lacuslogistics.com',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'cr_seed_002',
        supplierId: '400002105',
        supplierName: 'TRANSPORTES LACUS SA DE CV',
        ordenCarga: '52411',
        remisionPrincipal: '82044810',
        remisionesAdicionales: [],
        correoCR: 'a.gomez@lacuslogistics.com',
        comentarios: 'Evidencia sellada recibida en almacén central.',
        evidenceFileName: 'Ord_52411_Rem_82044810.pdf',
        status: 'ASIGNADO',
        contrareciboAsignado: '1892450',
        accessSyncStatus: 'SYNCED',
        accessSyncedAt: now,
        ocrValidation: {
          executed: false,
          engine: 'disabled',
          status: 'SKIPPED',
          autoRejected: false,
          detectedRemisiones: [],
          declaredRemisiones: ['82044810'],
          missingRemisiones: [],
          message: 'Registro semilla inicial.',
          checkedAt: now,
        },
        createdByUid: 'usr_lacus_admin',
        createdByEmail: 'a.gomez@lacuslogistics.com',
        createdAt: addDaysIso(-2),
        updatedAt: addDaysIso(-1),
      },
    ],
    precapturas: [],
    surcharges: [],
    documents: [],
    complaints: [
      {
        id: 'cmp_seed_001',
        folio: 'QJ-2026-0014',
        supplierId: '400002105',
        supplierName: 'TRANSPORTES LACUS SA DE CV',
        fechaIncidente: addDaysIso(-3).slice(0, 10),
        categoria: 'RETARDO EN ENTREGA',
        subtipoMotivo: 'Llegada fuera de cita en cliente',
        severidad: 'MEDIA',
        puntosPenalizacion: 5,
        idOrden: '52411',
        contrarecibo: '1892450',
        remision: '82044810',
        descripcion: 'La unidad se presentó 4 horas después de la cita programada sin notificación previa a torre de control EMG.',
        fechaCompromiso: addDaysIso(3).slice(0, 10),
        estatus: 'ABIERTA',
        accessSyncedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ],
    fileRegistry: [],
    auditLogs: [
      {
        id: 'aud_seed_001',
        actorEmail: 'system',
        actorRole: 'system',
        action: 'SEED_INITIALIZED',
        entityType: 'system',
        details: { storageMode: 'local', yearMonth: ym },
        createdAt: now,
      },
    ],
  };
}

/**
 * Repositorio dual:
 * - STORAGE_MODE=local (default): persistencia JSON atómica en disco (server/data/db.json).
 * - STORAGE_MODE=firestore: colecciones separadas (evita límite 1 MiB) con escrituras en batch (chunks <= 400).
 */
class PortalRepository {
  private db: DatabaseSchema | null = null;
  private firestoreClient: any = null;
  private readonly mode: 'local' | 'firestore';
  private readonly filePath: string;
  private initPromise: Promise<void> | null = null;

  constructor(mode: 'local' | 'firestore' = env.storageMode, filePath: string = env.dataFilePath) {
    this.mode = mode;
    this.filePath = filePath;
  }

  public getMode(): 'local' | 'firestore' {
    return this.mode;
  }

  public async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this._doInit();
    return this.initPromise;
  }

  private async _doInit(): Promise<void> {
    if (this.mode === 'firestore') {
      try {
        const dynamicImport = new Function('mod', 'return import(mod)') as (mod: string) => Promise<any>;
        const fsMod = await dynamicImport('@google-cloud/firestore');
        const Firestore = fsMod.Firestore || fsMod.default?.Firestore;
        this.firestoreClient = new Firestore({
          projectId: env.gcpProjectId || undefined,
          databaseId: env.firestoreDatabaseId || '(default)',
          ignoreUndefinedProperties: true,
        });

        const settingsSnap = await this.firestoreClient.collection('system_settings').doc('global').get();
        if (settingsSnap.exists) {
          this.db = await this.loadFromFirestoreCollections(settingsSnap.data());
          this.applyMigrations(this.db);
        } else {
          this.db = createSeedDatabase();
          await this.saveToFirestoreCollections(this.db);
        }
        return;
      } catch (err) {
        console.warn(
          '[Repository] No se pudo inicializar Firestore (@google-cloud/firestore), usando almacenamiento local:',
          (err as Error).message
        );
      }
    }

    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        this.db = JSON.parse(raw) as DatabaseSchema;
        this.applyMigrations(this.db);
      } catch {
        this.db = createSeedDatabase();
        this.persistLocal();
      }
    } else {
      this.db = createSeedDatabase();
      this.persistLocal();
    }
  }

  private async loadCollection(name: string, maxDocs = 500): Promise<any[]> {
    const snap = await this.firestoreClient.collection(name).limit(maxDocs).get();
    return snap.docs.map((d: any) => d.data());
  }

  private async loadFromFirestoreCollections(systemSettings: any): Promise<DatabaseSchema> {
    const [
      suppliers,
      ordenesCarga,
      users,
      announcements,
      crRequests,
      precapturas,
      surcharges,
      documents,
      complaints,
      fileRegistry,
      auditLogs,
    ] = await Promise.all([
      this.loadCollection('suppliers', 500),
      this.loadCollection('ordenes_carga', 2000),
      this.loadCollection('users', 500),
      this.loadCollection('announcements', 200),
      this.loadCollection('cr_requests', 1000),
      this.loadCollection('precapturas', 1000),
      this.loadCollection('surcharges', 1000),
      this.loadCollection('documents', 1000),
      this.loadCollection('complaints', 1000),
      this.loadCollection('file_registry', 1000),
      this.loadCollection('audit_logs', 500),
    ]);

    return {
      suppliers,
      ordenesCarga,
      users,
      systemSettings,
      announcements,
      crRequests,
      precapturas,
      surcharges,
      documents,
      complaints,
      fileRegistry,
      auditLogs,
    };
  }

  private async saveToFirestoreCollections(state: DatabaseSchema): Promise<void> {
    const ops: Array<{ col: string; id: string; data: any }> = [
      { col: 'system_settings', id: 'global', data: state.systemSettings },
      ...state.suppliers.map((s) => ({ col: 'suppliers', id: s.supplierId, data: s })),
      ...state.ordenesCarga.map((o) => ({ col: 'ordenes_carga', id: o.ordenCargaId, data: o })),
      ...state.users.map((u) => ({ col: 'users', id: u.uid, data: u })),
      ...state.announcements.map((a) => ({ col: 'announcements', id: a.id, data: a })),
      ...state.crRequests.map((c) => ({ col: 'cr_requests', id: c.id, data: c })),
      ...state.precapturas.map((p) => ({ col: 'precapturas', id: p.id, data: p })),
      ...state.surcharges.map((s) => ({ col: 'surcharges', id: s.id, data: s })),
      ...state.documents.map((d) => ({ col: 'documents', id: d.id, data: d })),
      ...state.complaints.map((c) => ({ col: 'complaints', id: c.id, data: c })),
      ...state.fileRegistry.map((f) => ({ col: 'file_registry', id: f.id, data: f })),
      ...state.auditLogs.slice(0, 500).map((a) => ({ col: 'audit_logs', id: a.id, data: a })),
    ];

    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = this.firestoreClient.batch();
      const chunk = ops.slice(i, i + CHUNK_SIZE);
      for (const op of chunk) {
        batch.set(this.firestoreClient.collection(op.col).doc(String(op.id)), op.data, { merge: true });
      }
      await batch.commit();
    }
  }

  private applyMigrations(state: DatabaseSchema): void {
    if (!Array.isArray(state.ordenesCarga)) {
      state.ordenesCarga = createSeedOrdenesCarga();
    }
    if (state.systemSettings && state.systemSettings.enforceOcDirectoryLock === undefined) {
      state.systemSettings.enforceOcDirectoryLock = true;
    }
  }

  public getState(): DatabaseSchema {
    if (!this.db) {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(this.filePath)) {
        this.db = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as DatabaseSchema;
        this.applyMigrations(this.db);
      } else {
        this.db = createSeedDatabase();
        this.persistLocal();
      }
    }
    return this.db;
  }

  public async save(): Promise<void> {
    const state = this.getState();
    if (this.mode === 'firestore' && this.firestoreClient) {
      await this.saveToFirestoreCollections(state);
      return;
    }
    this.persistLocal();
  }

  private persistLocal(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.db, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  public async resetWithSeed(): Promise<void> {
    this.db = createSeedDatabase();
    await this.save();
  }
}

export const repository = new PortalRepository();
