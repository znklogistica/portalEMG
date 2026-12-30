import { useEffect, useState, type FormEvent } from 'react';
import {
  Users,
  SlidersHorizontal,
  Megaphone,
  Inbox,
  HardDrive,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Trash2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Download,
  ChevronLeft,
  ChevronRight,
  Mail,
} from 'lucide-react';
import type {
  AdminFileEntry,
  Announcement,
  AuditLog,
  AuthUser,
  Complaint,
  CrRequest,
  DocType,
  DocsEnforcementMode,
  FileSummary,
  OcrEngine,
  PaginationMeta,
  Precaptura,
  Surcharge,
  SupplierDocument,
  SystemSettings,
} from '../types';

interface AdminOcrValidation {
  executed?: boolean;
  engine?: string;
  status?: string;
  autoRejected?: boolean;
  detectedRemisiones?: string[];
  declaredRemisiones?: string[];
  missingRemisiones?: string[];
  message?: string;
}

interface AdminCfdiCrValidation {
  matchedInXml?: boolean;
  matchedInPdfOcr?: boolean;
  ocrExecuted?: boolean;
  expectedContrarecibo?: string;
  message?: string;
}

interface AdminCrRequest extends CrRequest {
  ocrValidation?: AdminOcrValidation;
}

interface AdminPrecaptura extends Precaptura {
  cfdiCrValidation?: AdminCfdiCrValidation;
}
import { DOC_TYPES_LIST, DOC_TYPE_LABELS } from '../types';
import { apiFetch, asArray, formatCurrency, formatDate, formatDateTime, getToken } from '../api';
import { Badge, statusTone } from '../components/Badge';

type AdminTab = 'users' | 'settings' | 'announcements' | 'inboxes' | 'sync';
type InboxSubTab = 'cr' | 'precapturas' | 'surcharges' | 'documents' | 'complaints';

const DEFAULT_PAGINATION: PaginationMeta = { page: 1, pageSize: 25, total: 0, totalPages: 1 };

function AdminPager({
  meta,
  onPageChange,
}: {
  meta: PaginationMeta;
  onPageChange: (next: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
      <span>
        {meta.total} registro{meta.total === 1 ? '' : 's'} · {meta.pageSize}/pág.
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={meta.page <= 1}
          onClick={() => onPageChange(Math.max(1, meta.page - 1))}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Anterior
        </button>
        <span className="font-semibold text-slate-800">
          Página {meta.page} de {Math.max(1, meta.totalPages)}
        </span>
        <button
          type="button"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPageChange(meta.page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium disabled:opacity-40"
        >
          Siguiente
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function readPagination(raw: unknown, fallbackLen: number, page: number): PaginationMeta {
  if (raw && typeof raw === 'object' && 'pagination' in raw) {
    const p = (raw as { pagination?: Partial<PaginationMeta> }).pagination;
    if (p && typeof p.total === 'number') {
      return {
        page: Number(p.page || page),
        pageSize: Number(p.pageSize || 25),
        total: Number(p.total),
        totalPages: Math.max(1, Number(p.totalPages || 1)),
      };
    }
  }
  return { page, pageSize: 25, total: fallbackLen, totalPages: 1 };
}

export function AdminPanelPage() {
  const [tab, setTab] = useState<AdminTab>('users');
  const [inboxTab, setInboxTab] = useState<InboxSubTab>('cr');

  const [users, setUsers] = useState<AuthUser[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [crList, setCrList] = useState<AdminCrRequest[]>([]);
  const [precapturas, setPrecapturas] = useState<AdminPrecaptura[]>([]);
  const [surcharges, setSurcharges] = useState<Surcharge[]>([]);
  const [docs, setDocs] = useState<SupplierDocument[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [fileSummary, setFileSummary] = useState<FileSummary | null>(null);
  const [filesList, setFilesList] = useState<AdminFileEntry[]>([]);
  const [filesStatusFilter, setFilesStatusFilter] = useState<'ALL' | 'PENDIENTE' | 'RESPALDADO'>('ALL');
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [alerts, setAlerts] = useState<AuditLog[]>([]);
  const [alertEmailTo, setAlertEmailTo] = useState('jonatan.hidalgo@grupogondi.com');
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [sendingTestAlert, setSendingTestAlert] = useState(false);

  const [crPage, setCrPage] = useState(1);
  const [precPage, setPrecPage] = useState(1);
  const [surPage, setSurPage] = useState(1);
  const [docPage, setDocPage] = useState(1);
  const [cmpPage, setCmpPage] = useState(1);
  const [filesPage, setFilesPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [alertsPage, setAlertsPage] = useState(1);

  const [crMeta, setCrMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [precMeta, setPrecMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [surMeta, setSurMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [docMeta, setDocMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [cmpMeta, setCmpMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [filesMeta, setFilesMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [auditMeta, setAuditMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [alertsMeta, setAlertsMeta] = useState<PaginationMeta>(DEFAULT_PAGINATION);
  const [purgingId, setPurgingId] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ tone: 'emerald' | 'rose'; msg: string } | null>(null);

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annType, setAnnType] = useState<'info' | 'warning' | 'urgent' | 'success'>('info');
  const [annRequireAck, setAnnRequireAck] = useState(true);

  // New complaint form
  const [compSupplierId, setCompSupplierId] = useState('400002105');
  const [compFolio, setCompFolio] = useState('');
  const [compCategory, setCompCategory] = useState('Retraso en entrega');
  const [compDesc, setCompDesc] = useState('');
  const [compDue, setCompDue] = useState('');

  // Inline CR edit
  const [crDrafts, setCrDrafts] = useState<Record<string, { assignedCr: string; status: string }>>({});

  const notify = (tone: 'emerald' | 'rose', msg: string) => {
    setToast({ tone, msg });
    setTimeout(() => setToast(null), 4000);
  };

  const loadAll = async (overrides?: {
    crPage?: number;
    precPage?: number;
    surPage?: number;
    docPage?: number;
    cmpPage?: number;
    filesPage?: number;
    auditPage?: number;
    alertsPage?: number;
    filesStatus?: 'ALL' | 'PENDIENTE' | 'RESPALDADO';
  }) => {
    setLoading(true);
    const pCr = overrides?.crPage ?? crPage;
    const pPrec = overrides?.precPage ?? precPage;
    const pSur = overrides?.surPage ?? surPage;
    const pDoc = overrides?.docPage ?? docPage;
    const pCmp = overrides?.cmpPage ?? cmpPage;
    const pFiles = overrides?.filesPage ?? filesPage;
    const pAudit = overrides?.auditPage ?? auditPage;
    const pAlerts = overrides?.alertsPage ?? alertsPage;
    const fStatus = overrides?.filesStatus ?? filesStatusFilter;
    const filesQs = new URLSearchParams({ page: String(pFiles), pageSize: '25' });
    if (fStatus !== 'ALL') filesQs.set('status', fStatus);

    try {
      const [u, s, a, cr, pr, su, d, co, fs, fl, al, secAl] = await Promise.all([
        apiFetch<unknown>('/api/admin/users'),
        apiFetch<SystemSettings>('/api/admin/settings'),
        apiFetch<unknown>('/api/admin/announcements'),
        apiFetch<unknown>(`/api/admin/cr-requests?page=${pCr}&pageSize=25`),
        apiFetch<unknown>(`/api/admin/precapturas?page=${pPrec}&pageSize=25`),
        apiFetch<unknown>(`/api/admin/surcharges?page=${pSur}&pageSize=25`),
        apiFetch<unknown>(`/api/admin/documents?page=${pDoc}&pageSize=25`),
        apiFetch<unknown>(`/api/admin/complaints?page=${pCmp}&pageSize=25`),
        apiFetch<FileSummary>('/api/admin/files/summary'),
        apiFetch<unknown>(`/api/admin/files?${filesQs.toString()}`).catch(() => null),
        apiFetch<unknown>(`/api/admin/audit-logs?page=${pAudit}&pageSize=25`),
        apiFetch<unknown>(`/api/admin/alerts?page=${pAlerts}&pageSize=25`).catch(() => null),
      ]);
      setUsers(asArray<AuthUser>(u, 'users'));
      setSettings(s);
      setAnnouncements(asArray<Announcement>(a, 'announcements'));
      const crArr = asArray<AdminCrRequest>(cr, 'items');
      setCrList(crArr);
      setCrMeta(readPagination(cr, crArr.length, pCr));
      const precArr = asArray<AdminPrecaptura>(pr, 'items');
      setPrecapturas(precArr);
      setPrecMeta(readPagination(pr, precArr.length, pPrec));
      const surArr = asArray<Surcharge>(su, 'items');
      setSurcharges(surArr);
      setSurMeta(readPagination(su, surArr.length, pSur));
      const docArr = asArray<SupplierDocument>(d, 'items');
      setDocs(docArr);
      setDocMeta(readPagination(d, docArr.length, pDoc));
      const cmpArr = asArray<Complaint>(co, 'items');
      setComplaints(cmpArr);
      setCmpMeta(readPagination(co, cmpArr.length, pCmp));
      setFileSummary(fs);
      if (fl) {
        const flArr = asArray<AdminFileEntry>(fl, 'items');
        setFilesList(flArr);
        setFilesMeta(readPagination(fl, flArr.length, pFiles));
        if (typeof fl === 'object' && 'summary' in fl) {
          const sum = (fl as { summary?: FileSummary }).summary;
          if (sum) setFileSummary(sum);
        }
      }
      const alArr = asArray<AuditLog>(al, 'items');
      setAuditLogs(alArr);
      setAuditMeta(readPagination(al, alArr.length, pAudit));
      if (secAl && typeof secAl === 'object') {
        const secObj = secAl as {
          alertEmailTo?: string;
          smtpConfigured?: boolean;
        };
        if (secObj.alertEmailTo) setAlertEmailTo(secObj.alertEmailTo);
        if (typeof secObj.smtpConfigured === 'boolean') {
          setSmtpConfigured(secObj.smtpConfigured);
        }
        const secArr = asArray<AuditLog>(secAl, 'items');
        setAlerts(secArr);
        setAlertsMeta(readPagination(secAl, secArr.length, pAlerts));
      }
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al cargar datos de administración.');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadAdminFile = async (entry: AdminFileEntry) => {
    try {
      const token = getToken();
      const resp = await fetch(
        `/api/admin/files/${encodeURIComponent(entry.id)}/download`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        throw new Error(txt || `Error HTTP ${resp.status} al descargar archivo.`);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = entry.originalName || `${entry.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('emerald', `Archivo descargado: ${entry.originalName}`);
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'No se pudo descargar el archivo.');
    }
  };

  const handlePurgeAdminFile = async (entry: AdminFileEntry) => {
    const ok = window.confirm(
      `¿Confirmas que ya respaldaste "${entry.originalName}" en tu servidor local?\n\nEsta acción eliminará el archivo de la nube y lo marcará como "Respaldado".`
    );
    if (!ok) return;
    setPurgingId(entry.id);
    try {
      await apiFetch(`/api/admin/files/${encodeURIComponent(entry.id)}/purge`, {
        method: 'POST',
      });
      notify('emerald', `Archivo "${entry.originalName}" purgado y marcado como Respaldado.`);
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'No se pudo purgar el archivo.');
    } finally {
      setPurgingId(null);
    }
  };

  const handleSendTestAlert = async () => {
    setSendingTestAlert(true);
    try {
      const resp = await apiFetch<{ emailed?: boolean; alertEmailTo?: string }>(
        '/api/admin/alerts/test',
        { method: 'POST' }
      );
      notify(
        'emerald',
        resp.emailed
          ? `Alerta de prueba enviada por correo a ${resp.alertEmailTo || alertEmailTo}.`
          : `Alerta de prueba registrada en bitácora (SMTP no configurado aún para ${resp.alertEmailTo || alertEmailTo}).`
      );
      await loadAll({ alertsPage: 1 });
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'No se pudo enviar la alerta de prueba.');
    } finally {
      setSendingTestAlert(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleUserAction = async (uid: string, action: 'approve' | 'reject') => {
    try {
      await apiFetch(`/api/admin/users/${encodeURIComponent(uid)}/${action}`, {
        method: 'POST',
      });
      notify('emerald', action === 'approve' ? 'Usuario aprobado.' : 'Usuario rechazado.');
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'No se pudo actualizar el usuario.');
    }
  };

  const handleSaveSettings = async () => {
    if (!settings) return;
    try {
      const updated = await apiFetch<SystemSettings>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          docsEnforcementMode: settings.docsEnforcementMode,
          requiredDocTypes: settings.requiredDocTypes,
          blockOnOverdueComplaints: settings.blockOnOverdueComplaints,
          enforceOcDirectoryLock: settings.enforceOcDirectoryLock,
          ocrValidation: settings.ocrValidation,
        }),
      });
      setSettings(updated);
      notify('emerald', 'Configuración operativa y de gastos guardada.');
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al guardar configuración.');
    }
  };

  const handleResetOcr = async () => {
    try {
      await apiFetch('/api/admin/settings/ocr-reset', { method: 'POST' });
      notify('emerald', 'Contador mensual OCR/IA reiniciado.');
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'No se pudo reiniciar el contador.');
    }
  };

  const toggleRequiredDoc = (dt: DocType) => {
    if (!settings) return;
    const exists = settings.requiredDocTypes.includes(dt);
    const next = exists
      ? settings.requiredDocTypes.filter((t) => t !== dt)
      : [...settings.requiredDocTypes, dt];
    setSettings({ ...settings, requiredDocTypes: next });
  };

  const handleCreateAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const severity =
        annType === 'urgent' ? 'critical' : annType === 'warning' ? 'warning' : 'info';
      await apiFetch('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: annTitle.trim(),
          body: annBody.trim(),
          severity,
          requireAck: annRequireAck,
          active: true,
        }),
      });
      setAnnTitle('');
      setAnnBody('');
      notify('emerald', 'Anuncio publicado.');
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al crear anuncio.');
    }
  };

  const handleToggleAnnouncement = async (a: Announcement) => {
    try {
      await apiFetch(`/api/admin/announcements/${encodeURIComponent(a.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !a.active }),
      });
      notify('emerald', a.active ? 'Anuncio desactivado.' : 'Anuncio activado.');
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al actualizar anuncio.');
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await apiFetch(`/api/admin/announcements/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      notify('emerald', 'Anuncio eliminado.');
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al eliminar anuncio.');
    }
  };

  const handleUpdateCr = async (cr: CrRequest) => {
    const draft = crDrafts[cr.id] || {
      assignedCr: cr.contrareciboAsignado || '',
      status: cr.status,
    };
    try {
      await apiFetch(`/api/admin/cr-requests/${encodeURIComponent(cr.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          contrareciboAsignado: draft.assignedCr,
          status: draft.status,
        }),
      });
      notify('emerald', `CR actualizado (${cr.ordenCarga}).`);
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al actualizar CR.');
    }
  };

  const handleSimpleStatusPatch = async (
    endpoint: string,
    body: Record<string, string>,
    label: string
  ) => {
    try {
      await apiFetch(endpoint, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      notify('emerald', `${label} actualizado.`);
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al actualizar estatus.');
    }
  };

  const handleCreateComplaint = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/complaints', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: compSupplierId.trim(),
          folio: compFolio.trim() || undefined,
          categoria: compCategory.trim(),
          descripcion: compDesc.trim(),
          fechaCompromiso: compDue || undefined,
          severidad: 'MEDIA',
          estatus: 'ABIERTA',
        }),
      });
      setCompFolio('');
      setCompDesc('');
      setCompDue('');
      notify('emerald', 'Queja registrada y asignada al proveedor.');
      await loadAll();
    } catch (err) {
      notify('rose', err instanceof Error ? err.message : 'Error al crear queja.');
    }
  };

  const pendingUsersCount = users.filter((u) => u.status === 'pending_approval').length;

  const ocrUsed = settings?.ocrValidation.monthlyCallsUsed || 0;
  const ocrLimit = Math.max(1, settings?.ocrValidation.monthlyCallLimit || 1);
  const ocrPct = Math.min(100, Math.round((ocrUsed / ocrLimit) * 100));
  const ocrCost =
    settings?.ocrValidation.estimatedMonthlyCostUsd ??
    ocrUsed * (settings?.ocrValidation.estimatedCostPerCallUsd || 0.0015);

  const TABS: Array<{
    key: AdminTab;
    label: string;
    icon: typeof Users;
    badge?: number;
  }> = [
    { key: 'users', label: 'Accesos Pendientes', icon: Users, badge: pendingUsersCount || undefined },
    { key: 'settings', label: 'Control Operativo y Gastos', icon: SlidersHorizontal },
    { key: 'announcements', label: 'Anuncios', icon: Megaphone },
    { key: 'inboxes', label: 'Bandejas', icon: Inbox },
    { key: 'sync', label: 'Sync Access / FS02', icon: HardDrive },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Panel de Administración EMG
          </h2>
          <p className="text-xs text-slate-500">
            Gobierno del portal, políticas de cumplimiento, control de gasto OCR/IA y auditoría FS02.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Recargar todo
        </button>
      </div>

      {toast && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            toast.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {toast.tone === 'emerald' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : (
            <XCircle className="h-4 w-4 text-rose-600" />
          )}
          {toast.msg}
        </div>
      )}

      {/* Tabs principales */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-[#0f172a] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
              {t.badge ? (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {t.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ACCESOS PENDIENTES */}
      {tab === 'users' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-200 px-6 py-4">
            <h3 className="text-sm font-bold text-slate-900">
              Usuarios y Solicitudes de Acceso
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Usuario</th>
                  <th className="px-4 py-3">Proveedor</th>
                  <th className="px-4 py-3">Rol</th>
                  <th className="px-4 py-3">Estatus</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {u.displayName}
                      </p>
                      <p className="text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {u.supplierId ? `${u.supplierId} ${u.supplierName ? `— ${u.supplierName}` : ''}` : 'Interno EMG'}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{u.role}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(u.status)}>{u.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {u.status === 'pending_approval' ? (
                        <div className="inline-flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleUserAction(u.uid, 'approve')}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUserAction(u.uid, 'reject')}
                            className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                          >
                            Rechazar
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CONTROL OPERATIVO Y GASTOS */}
      {tab === 'settings' && settings && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Política Documental + Bloqueo Quejas */}
          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Política de Documentación y Quejas
            </h3>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Modo de Expediente Documental
              </label>
              <select
                value={settings.docsEnforcementMode}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    docsEnforcementMode: e.target.value as DocsEnforcementMode,
                  })
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
              >
                <option value="OPTIONAL">OPTIONAL — Opcional (sin bloqueo)</option>
                <option value="SOFT_WARNING">SOFT_WARNING — Con aviso preventivo</option>
                <option value="MANDATORY">MANDATORY — Obligatorio (bloquea CR/Precapturas)</option>
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium text-slate-700">
                Tipos de documento requeridos
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                {DOC_TYPES_LIST.filter((d) => d !== 'OTRO').map((dt) => {
                  const checked = settings.requiredDocTypes.includes(dt);
                  return (
                    <label
                      key={dt}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                        checked
                          ? 'border-[#1e3a5f]/40 bg-[#1e3a5f]/5 font-semibold text-[#1e3a5f]'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRequiredDoc(dt)}
                        className="rounded border-slate-300"
                      />
                      {DOC_TYPE_LABELS[dt]}
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Bloqueo por Quejas Vencidas
                </p>
                <p className="text-[11px] text-slate-500">
                  Impide enviar CR o precapturas si el proveedor tiene quejas con SLA vencido.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.blockOnOverdueComplaints}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    blockOnOverdueComplaints: e.target.checked,
                  })
                }
                className="h-5 w-5 accent-[#1e3a5f]"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Candado de Padrón de Órdenes de Carga (ordencargas)
                </p>
                <p className="text-[11px] text-slate-500">
                  Valida que la OC exista, pertenezca al proveedor, no esté cancelada y no tenga CR asignado ni solicitud duplicada.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.enforceOcDirectoryLock !== false}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    enforceOcDirectoryLock: e.target.checked,
                  })
                }
                className="h-5 w-5 accent-[#1e3a5f]"
              />
            </label>

            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f172a] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1e3a5f]"
            >
              <Save className="h-4 w-4" />
              Guardar configuración
            </button>
          </div>

          {/* Control de Gastos OCR / IA */}
          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Control de Gastos OCR / IA
                </h3>
              </div>
              <Badge tone={settings.ocrValidation.enabled ? 'emerald' : 'slate'}>
                {settings.ocrValidation.enabled ? 'ACTIVO' : 'DESACTIVADO'}
              </Badge>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Validación OCR/IA encendida (activada por defecto)
                </p>
                <p className="text-[11px] text-slate-500">
                  Exclusivo para Admin (0% visible para el proveedor). Si se apaga, no ejecuta lectura automática de evidencias.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.ocrValidation.enabled}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    ocrValidation: {
                      ...settings.ocrValidation,
                      enabled: e.target.checked,
                    },
                  })
                }
                className="h-5 w-5 accent-emerald-600"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Motor OCR / IA
                </label>
                <select
                  value={settings.ocrValidation.engine}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      ocrValidation: {
                        ...settings.ocrValidation,
                        engine: e.target.value as OcrEngine,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#1e3a5f]"
                >
                  <option value="google_vision_v1">Google Vision API v1</option>
                  <option value="gemini_vision">Gemini Vision</option>
                  <option value="local_heuristic">Heurística Local ($0)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Límite mensual de llamadas
                </label>
                <input
                  type="number"
                  min={1}
                  value={settings.ocrValidation.monthlyCallLimit}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      ocrValidation: {
                        ...settings.ocrValidation,
                        monthlyCallLimit: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-[#1e3a5f]"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Auto-Rechazo por discrepancia de remisiones
                </p>
                <p className="text-[11px] text-slate-500">
                  Rechaza automáticamente el CR si faltan remisiones en la evidencia.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.ocrValidation.autoRejectOnMismatch}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    ocrValidation: {
                      ...settings.ocrValidation,
                      autoRejectOnMismatch: e.target.checked,
                    },
                  })
                }
                className="h-5 w-5 accent-amber-600"
              />
            </label>

            {/* Barra de consumo mensual */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  Consumo mensual ({settings.ocrValidation.lastResetMonth})
                </span>
                <span className="font-bold text-[#1e3a5f]">
                  {ocrUsed} / {ocrLimit} llamadas ({ocrPct}%)
                </span>
              </div>
              <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all ${
                    ocrPct >= 90
                      ? 'bg-rose-500'
                      : ocrPct >= 70
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                  style={{ width: `${ocrPct}%` }}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Costo estimado:{' '}
                  <strong className="text-slate-900">
                    ${ocrCost.toFixed(4)} USD
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => void handleResetOcr()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reiniciar contador
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#1e3a5f] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0f172a]"
            >
              <Save className="h-4 w-4" />
              Guardar ajustes OCR/IA
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: ANUNCIOS */}
      {tab === 'announcements' && (
        <div className="grid gap-6 lg:grid-cols-5">
          <form
            onSubmit={handleCreateAnnouncement}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Publicar Nuevo Anuncio
            </h3>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Título *
              </label>
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Ej. Mantenimiento programado"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Mensaje *
              </label>
              <textarea
                required
                rows={4}
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Contenido del comunicado..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={annType}
                onChange={(e) =>
                  setAnnType(
                    e.target.value as 'info' | 'warning' | 'urgent' | 'success'
                  )
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="info">Informativo</option>
                <option value="warning">Aviso</option>
                <option value="urgent">Urgente</option>
                <option value="success">Éxito / Mejora</option>
              </select>
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={annRequireAck}
                  onChange={(e) => setAnnRequireAck(e.target.checked)}
                />
                Exigir lectura
              </label>
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f172a] py-2.5 text-xs font-semibold text-white hover:bg-[#1e3a5f]"
            >
              <Plus className="h-4 w-4" />
              Publicar Anuncio
            </button>
          </form>

          <div className="space-y-3 lg:col-span-3">
            {announcements.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
                No hay anuncios registrados.
              </div>
            ) : (
              announcements.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">
                          {a.title}
                        </h4>
                        <Badge tone={a.active ? 'emerald' : 'slate'}>
                          {a.active ? 'Activo' : 'Inactivo'}
                        </Badge>
                        {a.requireAck && <Badge tone="amber">Requiere ACK</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-slate-600 whitespace-pre-line">
                        {a.body}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {formatDateTime(a.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleAnnouncement(a)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {a.active ? 'Desactivar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAnnouncement(a.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Eliminar anuncio"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: BANDEJAS */}
      {tab === 'inboxes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['cr', `CR (${crList.length})`],
                ['precapturas', `Precapturas (${precapturas.length})`],
                ['surcharges', `Excedentes (${surcharges.length})`],
                ['documents', `Documentos (${docs.length})`],
                ['complaints', `Quejas (${complaints.length})`],
              ] as Array<[InboxSubTab, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setInboxTab(k)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  inboxTab === k
                    ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {inboxTab === 'cr' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Proveedor / OC</th>
                      <th className="px-4 py-3">Remisión</th>
                      <th className="px-4 py-3">Validación OCR/IA</th>
                      <th className="px-4 py-3">CR Asignado</th>
                      <th className="px-4 py-3">Estatus</th>
                      <th className="px-4 py-3 text-right">Guardar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {crList.map((cr) => {
                      const draft = crDrafts[cr.id] || {
                        assignedCr: cr.contrareciboAsignado || '',
                        status: cr.status,
                      };
                      return (
                        <tr key={cr.id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">
                              {cr.ordenCarga}
                            </p>
                            <p className="text-slate-500">{cr.supplierId}</p>
                          </td>
                          <td className="px-4 py-3">{cr.remisionPrincipal}</td>
                          <td className="px-4 py-3">
                            {cr.ocrValidation?.executed ? (
                              <Badge
                                tone={
                                  cr.ocrValidation.autoRejected ? 'rose' : 'emerald'
                                }
                              >
                                {cr.ocrValidation.status || (cr.ocrValidation.autoRejected ? 'AUTO_REJECTED' : 'OK')}
                              </Badge>
                            ) : (
                              <span className="text-slate-400">Manual / OFF</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              value={draft.assignedCr}
                              onChange={(e) =>
                                setCrDrafts((prev) => ({
                                  ...prev,
                                  [cr.id]: {
                                    ...draft,
                                    assignedCr: e.target.value,
                                  },
                                }))
                              }
                              placeholder="CR-XXXX"
                              className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <select
                              value={draft.status}
                              onChange={(e) =>
                                setCrDrafts((prev) => ({
                                  ...prev,
                                  [cr.id]: { ...draft, status: e.target.value },
                                }))
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              <option value="PENDIENTE">PENDIENTE</option>
                              <option value="EN_REVISION">EN_REVISION</option>
                              <option value="ASIGNADO">ASIGNADO</option>
                              <option value="RECHAZADO">RECHAZADO</option>
                              <option value="RECHAZADO_OCR">RECHAZADO_OCR</option>
                            </select>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void handleUpdateCr(cr)}
                              className="rounded-lg bg-[#1e3a5f] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0f172a]"
                            >
                              Guardar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <AdminPager
                meta={crMeta}
                onPageChange={(next) => {
                  setCrPage(next);
                  void loadAll({ crPage: next });
                }}
              />
            </div>
          )}

          {inboxTab === 'precapturas' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Proveedor / UUID</th>
                      <th className="px-4 py-3">Validación CR (XML/OCR)</th>
                      <th className="px-4 py-3">Total</th>
                      <th className="px-4 py-3">Estatus</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {precapturas.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3">
                          <p className="font-mono text-[11px] font-semibold">
                            {p.uuid}
                          </p>
                          <p className="text-slate-500">
                            Prov: {p.supplierId} · CR: {p.contrarecibo || '—'}
                            {p.numeroDocumento52 ? ` · Doc. #52: ${p.numeroDocumento52}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          {p.cfdiCrValidation ? (
                            <div className="space-y-0.5 text-[11px]">
                              <Badge
                                tone={
                                  p.cfdiCrValidation.matchedInXml ||
                                  p.cfdiCrValidation.matchedInPdfOcr
                                    ? 'emerald'
                                    : 'rose'
                                }
                              >
                                XML:{p.cfdiCrValidation.matchedInXml ? 'OK' : 'NO'} · PDF:{p.cfdiCrValidation.ocrExecuted ? (p.cfdiCrValidation.matchedInPdfOcr ? 'OK' : 'NO') : 'OFF'}
                              </Badge>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#1e3a5f]">
                          {formatCurrency(p.total, p.moneda)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={statusTone(p.status)}>{p.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleSimpleStatusPatch(
                                `/api/admin/precapturas/${encodeURIComponent(p.id)}`,
                                { status: 'VALIDADA' },
                                'Precaptura'
                              )
                            }
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSimpleStatusPatch(
                                `/api/admin/precapturas/${encodeURIComponent(p.id)}`,
                                { status: 'RECHAZADA' },
                                'Precaptura'
                              )
                            }
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Rechazar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AdminPager
                meta={precMeta}
                onPageChange={(next) => {
                  setPrecPage(next);
                  void loadAll({ precPage: next });
                }}
              />
            </div>
          )}

          {inboxTab === 'surcharges' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Proveedor / OC</th>
                      <th className="px-4 py-3">Monto</th>
                      <th className="px-4 py-3">Estatus</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {surcharges.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold">
                            {s.ordenCarga || '—'} (Prov: {s.supplierId})
                          </p>
                          <p className="text-slate-500">{s.justificacion}</p>
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#1e3a5f]">
                          {formatCurrency(s.montoSolicitado)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={statusTone(s.status)}>{s.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleSimpleStatusPatch(
                                `/api/admin/surcharges/${encodeURIComponent(s.id)}`,
                                { status: 'AUTORIZADO' },
                                'Excedente'
                              )
                            }
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSimpleStatusPatch(
                                `/api/admin/surcharges/${encodeURIComponent(s.id)}`,
                                { status: 'RECHAZADO' },
                                'Excedente'
                              )
                            }
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Rechazar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AdminPager
                meta={surMeta}
                onPageChange={(next) => {
                  setSurPage(next);
                  void loadAll({ surPage: next });
                }}
              />
            </div>
          )}

          {inboxTab === 'documents' && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Proveedor</th>
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3">Vigencia</th>
                      <th className="px-4 py-3">Estatus</th>
                      <th className="px-4 py-3 text-right">Validar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {docs.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3">{d.supplierId}</td>
                        <td className="px-4 py-3 font-semibold">
                          {DOC_TYPE_LABELS[d.tipo] || d.tipo}
                        </td>
                        <td className="px-4 py-3">{formatDate(d.fechaVigencia)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={statusTone(d.validityStatus || d.reviewStatus)}>
                            {d.validityStatus || d.reviewStatus}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleSimpleStatusPatch(
                                `/api/admin/documents/${encodeURIComponent(d.id)}`,
                                { reviewStatus: 'APROBADO' },
                                'Documento'
                              )
                            }
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSimpleStatusPatch(
                                `/api/admin/documents/${encodeURIComponent(d.id)}`,
                                { reviewStatus: 'RECHAZADO' },
                                'Documento'
                              )
                            }
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Rechazar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AdminPager
                meta={docMeta}
                onPageChange={(next) => {
                  setDocPage(next);
                  void loadAll({ docPage: next });
                }}
              />
            </div>
          )}

          {inboxTab === 'complaints' && (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateComplaint}
                className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-2 lg:grid-cols-5"
              >
                <input
                  type="text"
                  required
                  value={compSupplierId}
                  onChange={(e) => setCompSupplierId(e.target.value)}
                  placeholder="ID Proveedor"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={compFolio}
                  onChange={(e) => setCompFolio(e.target.value)}
                  placeholder="Folio (opcional)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  required
                  value={compCategory}
                  onChange={(e) => setCompCategory(e.target.value)}
                  placeholder="Categoría"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="date"
                  value={compDue}
                  onChange={(e) => setCompDue(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#0f172a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a5f]"
                >
                  + Crear Queja
                </button>
                <input
                  type="text"
                  required
                  value={compDesc}
                  onChange={(e) => setCompDesc(e.target.value)}
                  placeholder="Descripción de la queja..."
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs sm:col-span-2 lg:col-span-5"
                />
              </form>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Folio / Prov</th>
                        <th className="px-4 py-3">Descripción</th>
                        <th className="px-4 py-3">SLA</th>
                        <th className="px-4 py-3">Estatus</th>
                        <th className="px-4 py-3 text-right">Cerrar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {complaints.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3">
                            <p className="font-mono font-bold">{c.folio}</p>
                            <p className="text-slate-500">{c.supplierId}</p>
                          </td>
                          <td className="max-w-xs px-4 py-3 text-slate-600">
                            {c.descripcion}
                          </td>
                          <td className="px-4 py-3">
                            {formatDate(c.fechaCompromiso)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={statusTone(c.estatus)}>{c.estatus}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                void handleSimpleStatusPatch(
                                  `/api/admin/complaints/${encodeURIComponent(c.id)}`,
                                  { estatus: 'CERRADA' },
                                  'Queja'
                                )
                              }
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Cerrar
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <AdminPager
                  meta={cmpMeta}
                  onPageChange={(next) => {
                    setCmpPage(next);
                    void loadAll({ cmpPage: next });
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: SYNC ACCESS / FS02 & BITÁCORA */}
      {tab === 'sync' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <p className="text-xs font-medium text-slate-500">
                Total Archivos Registrados
              </p>
              <p className="mt-2 text-3xl font-extrabold text-slate-900">
                {fileSummary?.total ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-xs">
              <p className="text-xs font-medium text-amber-800">
                Pendientes de Respaldo / FS02
              </p>
              <p className="mt-2 text-3xl font-extrabold text-amber-700">
                {fileSummary?.pendingCount ?? 0}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-xs">
              <p className="text-xs font-medium text-emerald-800">
                Respaldados / Purgados de Nube
              </p>
              <p className="mt-2 text-3xl font-extrabold text-emerald-700">
                {fileSummary?.respaldadoCount ?? fileSummary?.syncedCount ?? 0}
              </p>
            </div>
          </div>

          {/* Respaldo y Almacenamiento Admin */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Respaldo y Almacenamiento (Exclusivo Admin)
                </h3>
                <p className="text-xs text-slate-500">
                  Descarga los PDFs pendientes a tu servidor local y purga la nube
                  para mantener el costo en $0.
                </p>
              </div>
              <div className="flex gap-1.5">
                {(['ALL', 'PENDIENTE', 'RESPALDADO'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setFilesStatusFilter(st);
                      setFilesPage(1);
                      void loadAll({ filesStatus: st, filesPage: 1 });
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      filesStatusFilter === st
                        ? 'border-[#0f172a] bg-[#0f172a] text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {st === 'ALL' ? 'Todos' : st === 'PENDIENTE' ? 'Pendientes' : 'Respaldados'}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Archivo / Entidad</th>
                    <th className="px-4 py-3">Proveedor</th>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Respaldo</th>
                    <th className="px-4 py-3 text-right">Acciones Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filesList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        Sin archivos para mostrar con este filtro.
                      </td>
                    </tr>
                  ) : (
                    filesList.map((f) => {
                      const isBackedUp = f.backupStatus === 'RESPALDADO' || f.purgedFromCloud;
                      return (
                        <tr key={f.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">
                              {f.originalName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {f.entityType} · {f.sizeBytes ? `${Math.max(1, Math.round(f.sizeBytes / 1024))} KB` : '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-slate-700">{f.supplierId}</td>
                          <td className="px-4 py-3 text-slate-500">
                            {formatDateTime(f.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={isBackedUp ? 'emerald' : 'amber'}>
                              {isBackedUp ? 'Respaldado' : 'Pendiente'}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {isBackedUp ? (
                              <span className="text-[11px] text-slate-400">
                                Purgado de nube
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadAdminFile(f)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#1e3a5f]/30 bg-[#1e3a5f]/5 px-2.5 py-1 text-[11px] font-semibold text-[#1e3a5f] hover:bg-[#1e3a5f]/15"
                                >
                                  <Download className="h-3 w-3" />
                                  Descargar PDF
                                </button>
                                <button
                                  type="button"
                                  disabled={purgingId === f.id}
                                  onClick={() => void handlePurgeAdminFile(f)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  {purgingId === f.id
                                    ? 'Purgando...'
                                    : 'Eliminar de Nube y marcar "Respaldado"'}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <AdminPager
              meta={filesMeta}
              onPageChange={(next) => {
                setFilesPage(next);
                void loadAll({ filesPage: next });
              }}
            />
          </div>

          {/* Alertas de Seguridad y Notificaciones por Correo */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1e3a5f]/10 text-[#1e3a5f]">
                  <Mail className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Alertas de Seguridad y Notificaciones por Correo
                  </h3>
                  <p className="text-xs text-slate-500">
                    Destinatario:{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      {alertEmailTo}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={smtpConfigured ? 'emerald' : 'amber'}>
                  {smtpConfigured ? 'SMTP Activo' : 'Solo bitácora (falta SMTP)'}
                </Badge>
                <button
                  type="button"
                  disabled={sendingTestAlert}
                  onClick={() => void handleSendTestAlert()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f172a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {sendingTestAlert ? 'Enviando...' : 'Enviar alerta de prueba'}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Alerta</th>
                    <th className="px-4 py-3">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {alerts.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                        Sin alertas de seguridad registradas.
                      </td>
                    </tr>
                  ) : (
                    alerts.map((al) => {
                      const det =
                        al.details && typeof al.details === 'object'
                          ? (al.details as { title?: string; message?: string; severity?: string })
                          : null;
                      return (
                        <tr key={al.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                            {formatDateTime(al.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-mono font-semibold text-rose-700">
                              {al.action}
                            </p>
                            {det?.severity && (
                              <Badge tone={det.severity === 'CRITICAL' ? 'rose' : 'amber'}>
                                {det.severity}
                              </Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <p className="font-semibold">{det?.title || '—'}</p>
                            <p className="text-slate-500">{det?.message || ''}</p>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <AdminPager
              meta={alertsMeta}
              onPageChange={(next) => {
                setAlertsPage(next);
                void loadAll({ alertsPage: next });
              }}
            />
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="border-b border-slate-200 px-6 py-4">
              <h3 className="text-sm font-bold text-slate-900">
                Bitácora de Auditoría
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Acción</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Entidad</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                        Sin eventos registrados todavía.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 text-slate-500">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-[#1e3a5f]">
                          {log.action}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {log.actorEmail || log.actorUid || 'sistema'}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {log.entityType || '—'} {log.entityId ? `#${log.entityId}` : ''}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <AdminPager
              meta={auditMeta}
              onPageChange={(next) => {
                setAuditPage(next);
                void loadAll({ auditPage: next });
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
