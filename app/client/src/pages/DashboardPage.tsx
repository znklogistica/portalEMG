import {
  ReceiptText,
  FileCode2,
  CircleDollarSign,
  HardDriveUpload,
  FolderCheck,
  AlertOctagon,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import type { DashboardData, PageKey } from '../types';
import { DOC_TYPE_LABELS } from '../types';
import { formatDate } from '../api';
import { Badge } from '../components/Badge';

interface DashboardPageProps {
  data: DashboardData | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onNavigate: (page: PageKey) => void;
}

export function DashboardPage({
  data,
  loading,
  error,
  onRefresh,
  onNavigate,
}: DashboardPageProps) {
  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2.5 text-sm text-slate-500">
          <RefreshCw className="h-4 w-4 animate-spin text-[#1e3a5f]" />
          Cargando resumen operativo...
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const { stats, compliance, complaintsAlert, supplier } = data;

  const modeLabel =
    compliance.mode === 'MANDATORY'
      ? 'Obligatorio'
      : compliance.mode === 'SOFT_WARNING'
      ? 'Con aviso'
      : 'Opcional';

  const modeTone =
    compliance.mode === 'MANDATORY'
      ? 'rose'
      : compliance.mode === 'SOFT_WARNING'
      ? 'amber'
      : 'emerald';

  return (
    <div className="space-y-6">
      {/* Encabezado de bienvenida */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#0f172a] to-[#1e3a5f] p-6 text-white shadow-sm sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-amber-300">
            Resumen Operativo EMG
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">
            {supplier?.name || 'Vista Administrativa'}
          </h2>
          <p className="mt-1 text-sm text-slate-300">
            {supplier
              ? `ID Proveedor: ${supplier.supplierId}${supplier.rfc ? ` · RFC: ${supplier.rfc}` : ''}`
              : 'Monitoreo consolidado del portal de proveedores.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar datos
        </button>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('contrarrecibos')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-[#1e3a5f]/40 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              CR Solicitados
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1e3a5f]/10 text-[#1e3a5f]">
              <ReceiptText className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {stats.crTotal}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats.crPending} pendiente{stats.crPending === 1 ? '' : 's'} de asignación
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('precapturas')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-[#1e3a5f]/40 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Precapturas CFDI
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FileCode2 className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {stats.precapturasTotal}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Facturas XML/PDF registradas
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('excedentes')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-[#1e3a5f]/40 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Excedentes
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <CircleDollarSign className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {stats.surchargesTotal}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Solicitudes de cargos adicionales
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('expediente')}
          className="group rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-[#1e3a5f]/40 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Pendientes FS02 / Docs
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <HardDriveUpload className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {stats.filesPendingFs02}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Archivos en cola hacia red FS02
          </p>
        </button>
      </div>

      {/* Semáforo Documental y Alerta de Quejas SLA */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1e3a5f]/10 text-[#1e3a5f]">
                <FolderCheck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Semáforo de Expediente Documental
                </h3>
                <p className="text-xs text-slate-500">
                  Cumplimiento de vigencia SUA, CSF y anexos
                </p>
              </div>
            </div>
            <Badge tone={modeTone}>Modo: {modeLabel}</Badge>
          </div>

          <div
            className={`mt-4 flex items-start gap-3 rounded-xl border p-4 ${
              compliance.isCompliant
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : compliance.mode === 'MANDATORY'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {compliance.isCompliant ? (
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            )}
            <div className="text-xs leading-relaxed">
              <p className="font-bold">
                {compliance.isCompliant
                  ? 'Expediente al corriente'
                  : `Faltan ${compliance.missingDocTypes.length} documento(s) requerido(s)`}
              </p>
              {compliance.missingDocTypes.length > 0 && (
                <p className="mt-1">
                  Pendientes:{' '}
                  {compliance.missingDocTypes
                    .map((t) => DOC_TYPE_LABELS[t] || t)
                    .join(', ')}
                </p>
              )}
              <p className="mt-1 opacity-85">
                {compliance.mode === 'MANDATORY'
                  ? 'La política actual exige documentación vigente para crear solicitudes de CR o precapturas.'
                  : compliance.mode === 'SOFT_WARNING'
                  ? 'El portal muestra aviso preventivo, pero aún permite enviar solicitudes.'
                  : 'La carga de expediente es opcional en esta etapa.'}
              </p>
            </div>
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate('expediente')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1e3a5f] hover:underline"
            >
              Ir a Expediente Documental
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                  complaintsAlert.overdueCount > 0
                    ? 'bg-rose-50 text-rose-600'
                    : complaintsAlert.openCount > 0
                    ? 'bg-amber-50 text-amber-600'
                    : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                <AlertOctagon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Alerta de Quejas y SLA
                </h3>
                <p className="text-xs text-slate-500">
                  Seguimiento de quejas sincronizadas desde prov_quejas
                </p>
              </div>
            </div>
            <Badge
              tone={
                complaintsAlert.overdueCount > 0
                  ? 'rose'
                  : complaintsAlert.openCount > 0
                  ? 'amber'
                  : 'emerald'
              }
            >
              {complaintsAlert.openCount} abierta{complaintsAlert.openCount === 1 ? '' : 's'}
            </Badge>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <p className="text-xl font-extrabold text-slate-900">
                {complaintsAlert.openCount}
              </p>
              <p className="text-[11px] font-medium text-slate-500">Abiertas</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <p
                className={`text-xl font-extrabold ${
                  complaintsAlert.overdueCount > 0
                    ? 'text-rose-600'
                    : 'text-slate-900'
                }`}
              >
                {complaintsAlert.overdueCount}
              </p>
              <p className="text-[11px] font-medium text-slate-500">Vencidas</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <p className="truncate text-sm font-bold text-slate-900 pt-1">
                {complaintsAlert.nextDueDate
                  ? formatDate(complaintsAlert.nextDueDate)
                  : 'Sin fecha'}
              </p>
              <p className="text-[11px] font-medium text-slate-500">
                Próximo SLA
              </p>
            </div>
          </div>

          {complaintsAlert.blocked && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              Bloqueo operativo activo: responde las quejas vencidas para volver
              a solicitar contrarrecibos o precapturas.
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate('quejas')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1e3a5f] hover:underline"
            >
              Atender quejas
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
