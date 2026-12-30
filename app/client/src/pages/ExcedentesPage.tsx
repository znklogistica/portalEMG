import { useEffect, useState, useRef, type FormEvent } from 'react';
import {
  CircleDollarSign,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Send,
  UploadCloud,
} from 'lucide-react';
import {
  SURCHARGE_POSITION_IDS,
  type CrRequest,
  type EmbarquesResponse,
  type PositionCatalogItem,
  type Surcharge,
} from '../types';
import { apiFetch, asArray, formatCurrency, formatDateTime } from '../api';
import { Badge, statusTone } from '../components/Badge';
import { validatePdfFile } from '../utils/fileValidation';

interface ExcedentesPageProps {
  positionsCatalog: PositionCatalogItem[];
  onDataChanged: () => void;
}

export function ExcedentesPage({
  positionsCatalog,
  onDataChanged,
}: ExcedentesPageProps) {
  const selectOptions = positionsCatalog.filter((p) =>
    (SURCHARGE_POSITION_IDS as readonly number[]).includes(Number(p.id))
  );

  const [items, setItems] = useState<Surcharge[]>([]);
  const [eligibleCrs, setEligibleCrs] = useState<CrRequest[]>([]);
  const [selectedCrId, setSelectedCrId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [tipoPosId, setTipoPosId] = useState<number>(selectOptions[0]?.id || 3);
  const [amount, setAmount] = useState('');
  const [justification, setJustification] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [surResp, embResp] = await Promise.all([
        apiFetch<unknown>('/api/portal/surcharges'),
        apiFetch<EmbarquesResponse>(
          '/api/portal/embarques?status=PENDIENTES&pageSize=100'
        ).catch(() => null),
      ]);
      setItems(asArray<Surcharge>(surResp, 'items'));
      const crs = (embResp?.items || [])
        .map((e) => e.crRequest)
        .filter(
          (cr) =>
            !cr.contrareciboAsignado &&
            (cr.status === 'PENDIENTE' || cr.status === 'EN_REVISION')
        );
      setEligibleCrs(crs);
      if (!selectedCrId && crs.length > 0) {
        setSelectedCrId(crs[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al cargar excedentes.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const selectedCr = eligibleCrs.find((c) => c.id === selectedCrId) || null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCr) {
      setError('Selecciona un embarque con contrarrecibo asignado.');
      return;
    }
    const pdfErr = validatePdfFile(file);
    if (!file || pdfErr) {
      setError(pdfErr || 'Adjunta la evidencia PDF obligatoria.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const fd = new FormData();
      fd.append('crRequestId', selectedCr.id);
      fd.append('contrarecibo', selectedCr.contrareciboAsignado || '');
      fd.append('ordenCarga', selectedCr.ordenCarga);
      fd.append('remision', selectedCr.remisionPrincipal);
      fd.append('tipoPosId', String(tipoPosId));
      fd.append('montoSolicitado', amount.trim());
      fd.append('justificacion', justification.trim());
      fd.append('evidence', file);

      await apiFetch('/api/portal/surcharges', {
        method: 'POST',
        body: fd,
      });

      setSuccess('Solicitud de excedente registrada correctamente.');
      setAmount('');
      setJustification('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo enviar la solicitud de excedente.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <CircleDollarSign className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Solicitar Excedente o Cargo Adicional
            </h2>
            <p className="text-xs text-slate-500">
              Solo disponible para embarques pendientes o en revisión. Los
              contrarrecibos ya contestados no admiten cargos adicionales.
              Conceptos permitidos: Demoras, Maniobras u Otros. Evidencia PDF
              obligatoria.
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="rounded-xl border border-[#1e3a5f]/25 bg-[#1e3a5f]/5 p-4">
            <label className="mb-1.5 block text-xs font-bold text-[#1e3a5f]">
              Embarque pendiente / en revisión (NO contestado) *
            </label>
            {eligibleCrs.length === 0 ? (
              <p className="text-xs text-slate-600">
                No tienes embarques pendientes de contrarrecibo. Los
                contrarrecibos ya contestados no permiten solicitar cargos
                adicionales.
              </p>
            ) : (
              <select
                required
                value={selectedCrId}
                onChange={(e) => setSelectedCrId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
              >
                {eligibleCrs.map((cr) => (
                  <option key={cr.id} value={cr.id}>
                    OC {cr.ordenCarga} — Rem/Folio {cr.remisionPrincipal} ({cr.status})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Concepto *
              </label>
              <select
                value={tipoPosId}
                onChange={(e) => setTipoPosId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
              >
                {selectOptions.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.code} — {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Monto Solicitado (MXN) *
              </label>
              <input
                type="number"
                required
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold outline-none focus:border-[#1e3a5f]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Evidencia de soporte (obligatoria) *
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100">
                <UploadCloud className="h-4 w-4 text-[#1e3a5f]" />
                <span className="truncate">
                  {file ? file.name : 'Seleccionar PDF (máx. 10 MB)...'}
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
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Justificación detallada *
            </label>
            <textarea
              required
              rows={3}
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Describe el motivo del cargo adicional..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || eligibleCrs.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f172a] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e3a5f] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Subiendo...' : 'Enviar Solicitud'}
            </button>
          </div>
        </form>
      </div>

      {/* Tabla seguimiento */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            Seguimiento de Excedentes
          </h3>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Concepto</th>
                <th className="px-4 py-3">CR / OC / Remisión</th>
                <th className="px-4 py-3">Monto</th>
                <th className="px-4 py-3">Justificación</th>
                <th className="px-4 py-3">Estatus</th>
                <th className="px-4 py-3">Fecha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    {loading
                      ? 'Cargando solicitudes...'
                      : 'Aún no hay solicitudes de excedente.'}
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const cat = positionsCatalog.find(
                    (c) => c.id === Number(item.tipoPosId)
                  );
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {item.positionCode || cat?.code || `POS-${item.tipoPosId}`}
                        <p className="font-normal text-slate-500">
                          {item.positionName || cat?.name || ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        <p>{item.ordenCarga || '—'}</p>
                        <p className="text-slate-500">
                          CR: {item.contrarecibo || '—'} · Rem: {item.remision || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#1e3a5f]">
                        {formatCurrency(item.montoSolicitado)}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-slate-600">
                        <p className="line-clamp-2">{item.justificacion}</p>
                        {item.adminComment && (
                          <p className="mt-1 text-[11px] font-medium text-amber-700">
                            EMG: {item.adminComment}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(item.status)}>
                          {item.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateTime(item.createdAt)}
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
