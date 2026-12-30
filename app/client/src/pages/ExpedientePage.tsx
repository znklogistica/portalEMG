import { useEffect, useState, useRef, type FormEvent } from 'react';
import {
  FolderCheck,
  UploadCloud,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import type { DashboardData, DocType, SupplierDocument } from '../types';
import { DOC_TYPES_LIST, DOC_TYPE_LABELS } from '../types';
import { apiFetch, asArray, formatDate } from '../api';
import { Badge, statusTone } from '../components/Badge';
import { validatePdfFile } from '../utils/fileValidation';

interface ExpedientePageProps {
  dashboard: DashboardData | null;
  onDataChanged: () => void;
}

export function ExpedientePage({
  dashboard,
  onDataChanged,
}: ExpedientePageProps) {
  const [docs, setDocs] = useState<SupplierDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [type, setType] = useState<DocType>('SUA_LISTADO');
  const [expirationDate, setExpirationDate] = useState('');
  const [comments, setComments] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadDocs = async () => {
    setLoading(true);
    try {
      const resp = await apiFetch<unknown>('/api/portal/documents');
      setDocs(asArray<SupplierDocument>(resp, 'documents'));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al cargar expediente.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDocs();
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const pdfErr = validatePdfFile(file);
    if (!file || pdfErr) {
      setError(pdfErr || 'Selecciona el archivo PDF del documento.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const fd = new FormData();
      fd.append('tipo', type);
      fd.append('fechaVigencia', expirationDate);
      fd.append('comentario', comments.trim());
      fd.append('file', file);

      await apiFetch('/api/portal/documents', {
        method: 'POST',
        body: fd,
      });

      setSuccess(`Documento ${DOC_TYPE_LABELS[type]} cargado correctamente.`);
      setExpirationDate('');
      setComments('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await loadDocs();
      onDataChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo subir el documento.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const mode = dashboard?.compliance.mode || 'OPTIONAL';
  const modeBanner =
    mode === 'MANDATORY'
      ? {
          cls: 'border-rose-200 bg-rose-50 text-rose-800',
          title: 'Política actual: OBLIGATORIO',
          desc: 'Debes mantener vigentes todos los documentos requeridos para poder registrar solicitudes de contrarrecibo o precapturas.',
          Icon: AlertTriangle,
        }
      : mode === 'SOFT_WARNING'
      ? {
          cls: 'border-amber-200 bg-amber-50 text-amber-800',
          title: 'Política actual: CON AVISO PREVENTIVO',
          desc: 'El portal notifica los documentos faltantes o por vencer, pero aún permite operar con normalidad.',
          Icon: AlertTriangle,
        }
      : {
          cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
          title: 'Política actual: OPCIONAL',
          desc: 'Puedes anticipar la carga de tu expediente documental SUA, CSF, Opinión 32-D y pólizas en cualquier momento.',
          Icon: ShieldCheck,
        };

  const ModeIcon = modeBanner.Icon;

  return (
    <div className="space-y-6">
      <div
        className={`flex items-start gap-3 rounded-2xl border p-4 ${modeBanner.cls}`}
      >
        <ModeIcon className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="text-xs leading-relaxed">
          <p className="text-sm font-bold">{modeBanner.title}</p>
          <p className="mt-0.5">{modeBanner.desc}</p>
          {dashboard?.compliance.requiredDocTypes &&
            dashboard.compliance.requiredDocTypes.length > 0 && (
              <p className="mt-1 font-medium">
                Documentos requeridos:{' '}
                {dashboard.compliance.requiredDocTypes
                  .map((t) => DOC_TYPE_LABELS[t] || t)
                  .join(', ')}
              </p>
            )}
        </div>
      </div>

      {/* Formulario de carga */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1e3a5f]/10 text-[#1e3a5f]">
            <FolderCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Subir Documento al Expediente
            </h2>
            <p className="text-xs text-slate-500">
              Sincronizado con la tabla{' '}
              <span className="font-mono text-[11px]">prov_documentos</span> en Access.
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tipo de documento *
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DocType)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
            >
              {DOC_TYPES_LIST.map((dt) => (
                <option key={dt} value={dt}>
                  {DOC_TYPE_LABELS[dt]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Fecha de vigencia *
            </label>
            <input
              type="date"
              required
              value={expirationDate}
              onChange={(e) => setExpirationDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Archivo (solo PDF, máx. 10 MB) *
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100">
              <UploadCloud className="h-4 w-4 text-[#1e3a5f]" />
              <span className="truncate">
                {file ? file.name : 'Seleccionar archivo PDF...'}
              </span>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,application/pdf"
                required
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  if (!f) {
                    setFile(null);
                    return;
                  }
                  const err = validatePdfFile(f);
                  if (err) {
                    setError(err);
                    setFile(null);
                    e.target.value = '';
                    return;
                  }
                  setError(null);
                  setFile(f);
                }}
              />
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Comentario
            </label>
            <input
              type="text"
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Periodo / observaciones"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
            />
          </div>

          <div className="flex justify-end md:col-span-2 lg:col-span-4">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f172a] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e3a5f] disabled:opacity-60"
            >
              <UploadCloud className="h-4 w-4" />
              {submitting ? 'Subiendo...' : 'Subir Documento'}
            </button>
          </div>
        </form>
      </div>

      {/* Tabla de documentos */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            Documentos Cargados
          </h3>
          <button
            type="button"
            onClick={() => void loadDocs()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Archivo</th>
                <th className="px-4 py-3">Vigencia</th>
                <th className="px-4 py-3">Semáforo</th>
                <th className="px-4 py-3">Comentario</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {docs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    {loading
                      ? 'Cargando documentos...'
                      : 'Aún no hay documentos cargados en tu expediente.'}
                  </td>
                </tr>
              ) : (
                docs.map((doc) => {
                  const validity = doc.validityStatus || doc.reviewStatus;
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {DOC_TYPE_LABELS[doc.tipo] || doc.tipo}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {doc.fileName || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {formatDate(doc.fechaVigencia)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(validity)}>{validity}</Badge>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {doc.comentario || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
