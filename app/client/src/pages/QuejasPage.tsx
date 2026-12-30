import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertOctagon,
  Clock,
  CheckCircle2,
  XCircle,
  MessageSquarePlus,
  RefreshCw,
  X,
} from 'lucide-react';
import type { Complaint } from '../types';
import { apiFetch, asArray, formatDate } from '../api';
import { Badge, statusTone } from '../components/Badge';
import { validatePdfFile } from '../utils/fileValidation';

interface QuejasPageProps {
  onDataChanged: () => void;
}

export function QuejasPage({ onDataChanged }: QuejasPageProps) {
  const [items, setItems] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selected, setSelected] = useState<Complaint | null>(null);
  const [causaRaiz, setCausaRaiz] = useState('');
  const [accionCorrectiva, setAccionCorrectiva] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadItems = async () => {
    setLoading(true);
    try {
      const resp = await apiFetch<unknown>('/api/portal/complaints');
      setItems(asArray<Complaint>(resp, 'complaints'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar quejas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadItems();
  }, []);

  const openModal = (q: Complaint) => {
    setSelected(q);
    setCausaRaiz(q.causaRaiz || '');
    setAccionCorrectiva(q.accionCorrectiva || '');
    setEvidenceFile(null);
    setError(null);
  };

  const handleRespond = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (evidenceFile) {
      const pdfErr = validatePdfFile(evidenceFile);
      if (pdfErr) {
        setError(pdfErr);
        return;
      }
    }
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const fd = new FormData();
      fd.append('causaRaiz', causaRaiz.trim());
      fd.append('accionCorrectiva', accionCorrectiva.trim());
      if (evidenceFile) fd.append('evidence', evidenceFile);

      await apiFetch(
        `/api/portal/complaints/${encodeURIComponent(selected.id)}/respond`,
        {
          method: 'POST',
          body: fd,
        }
      );

      setSuccess(`Respuesta enviada para el folio ${selected.folio}.`);
      setSelected(null);
      await loadItems();
      onDataChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo enviar la respuesta.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const slaBadge = (q: Complaint) => {
    const closed =
      String(q.estatus).toUpperCase().includes('CERR') ||
      String(q.estatus).toUpperCase().includes('RESUEL');
    if (closed) return <Badge tone="emerald">Atendida</Badge>;
    if (q.isOverdue) return <Badge tone="rose">SLA Vencido</Badge>;
    if (typeof q.daysRemaining === 'number' && q.daysRemaining <= 3) {
      return (
        <Badge tone="amber">
          <Clock className="h-3 w-3" />
          Vence en {q.daysRemaining}d
        </Badge>
      );
    }
    return (
      <Badge tone="blue">
        <Clock className="h-3 w-3" />
        En plazo
      </Badge>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
            <AlertOctagon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Quejas Formales y Control SLA
            </h2>
            <p className="text-xs text-slate-500">
              Sincronizadas desde{' '}
              <span className="font-mono text-[11px]">prov_quejas</span>. Responde
              con causa raíz y acción correctiva antes de la fecha compromiso.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadItems()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      <div className="grid gap-4">
        {items.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
            {loading
              ? 'Cargando quejas...'
              : 'No tienes quejas formales registradas. ¡Buen desempeño!'}
          </div>
        ) : (
          items.map((q) => (
            <div
              key={q.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#0f172a]">
                      {q.folio}
                    </span>
                    <Badge tone={statusTone(q.estatus)}>{q.estatus}</Badge>
                    {slaBadge(q)}
                    {q.severidad && (
                      <Badge
                        tone={
                          q.severidad.toUpperCase().includes('ALT') ||
                          q.severidad.toUpperCase().includes('CRIT')
                            ? 'rose'
                            : 'slate'
                        }
                      >
                        Severidad: {q.severidad}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-500">
                    {q.categoria || 'Incidencia'}
                    {q.subtipoMotivo ? ` · ${q.subtipoMotivo}` : ''}
                    {q.idOrden ? ` · OC: ${q.idOrden}` : ''}
                    {q.remision ? ` · Rem: ${q.remision}` : ''}
                    {q.contrarecibo ? ` · CR: ${q.contrarecibo}` : ''}
                  </p>
                </div>

                <div className="text-right text-xs">
                  <p className="text-slate-500">Fecha compromiso SLA</p>
                  <p className="font-bold text-slate-900">
                    {formatDate(q.fechaCompromiso)}
                  </p>
                </div>
              </div>

              <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                {q.descripcion}
              </p>

              {(q.causaRaiz || q.accionCorrectiva) && (
                <div className="mt-3 grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-emerald-900">Causa Raíz:</p>
                    <p className="mt-0.5 text-emerald-800">{q.causaRaiz || '—'}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-emerald-900">
                      Acción Correctiva:
                    </p>
                    <p className="mt-0.5 text-emerald-800">
                      {q.accionCorrectiva || '—'}
                    </p>
                  </div>
                </div>
              )}

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => openModal(q)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0f172a]"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  {q.causaRaiz ? 'Actualizar respuesta' : 'Responder queja'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal respuesta */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#0f172a] px-5 py-4 text-white">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-amber-300">
                  Respuesta a Queja
                </p>
                <h3 className="font-mono text-base font-bold">
                  {selected.folio}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleRespond} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Causa Raíz *
                </label>
                <textarea
                  required
                  rows={3}
                  value={causaRaiz}
                  onChange={(e) => setCausaRaiz(e.target.value)}
                  placeholder="Explica qué originó la incidencia..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Acción Correctiva / Plan Preventivo *
                </label>
                <textarea
                  required
                  rows={3}
                  value={accionCorrectiva}
                  onChange={(e) => setAccionCorrectiva(e.target.value)}
                  placeholder="Describe las medidas implementadas para evitar recurrencia..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Evidencia de soporte (opcional, solo PDF, máx. 10 MB)
                </label>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (!f) {
                      setEvidenceFile(null);
                      return;
                    }
                    const err = validatePdfFile(f);
                    if (err) {
                      setError(err);
                      setEvidenceFile(null);
                      e.target.value = '';
                      return;
                    }
                    setError(null);
                    setEvidenceFile(f);
                  }}
                  className="block w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-[#0f172a] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60"
                >
                  {submitting ? 'Subiendo...' : 'Enviar Respuesta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
