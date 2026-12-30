import { useEffect, useState, type FormEvent } from 'react';
import {
  FileCode2,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Send,
  Upload,
} from 'lucide-react';
import {
  PROVIDER_POSITION_IDS,
  type CfdiParseResult,
  type CrRequest,
  type EmbarquesResponse,
  type PositionCatalogItem,
  type Precaptura,
  type PrecapturaPosition,
} from '../types';
import { apiFetch, asArray, formatCurrency, formatDateTime } from '../api';
import { Badge, statusTone } from '../components/Badge';
import { validatePdfFile, validateXmlFile } from '../utils/fileValidation';

interface PrecapturaPageProps {
  positionsCatalog: PositionCatalogItem[];
  onDataChanged: () => void;
}

export function PrecapturaPage({
  positionsCatalog,
  onDataChanged,
}: PrecapturaPageProps) {
  const allowedPositions = positionsCatalog.filter((p) =>
    (PROVIDER_POSITION_IDS as readonly number[]).includes(Number(p.id))
  );

  const [items, setItems] = useState<Precaptura[]>([]);
  const [eligibleCrs, setEligibleCrs] = useState<CrRequest[]>([]);
  const [selectedCrId, setSelectedCrId] = useState('');
  const [numeroDocumento52, setNumeroDocumento52] = useState('');
  const [loading, setLoading] = useState(true);
  const [parsingXml, setParsingXml] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [xmlFile, setXmlFile] = useState<File | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);

  const [parsed, setParsed] = useState<CfdiParseResult>({
    uuid: '',
    serie: '',
    folio: '',
    fecha: '',
    rfcEmisor: '',
    nombreEmisor: '',
    rfcReceptor: '',
    subtotal: 0,
    iva: 0,
    retencionIva: 0,
    total: 0,
    moneda: 'MXN',
  });

  const [positions, setPositions] = useState<PrecapturaPosition[]>([
    { tipoPosId: 1, cantidad: 1, precioUnitario: 0, importe: 0, comentario: 'Flete principal' },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [precResp, embResp] = await Promise.all([
        apiFetch<unknown>('/api/portal/precapturas'),
        apiFetch<EmbarquesResponse>(
          '/api/portal/embarques?status=CONTESTADOS&pageSize=100'
        ).catch(() => null),
      ]);
      setItems(asArray<Precaptura>(precResp, 'items'));
      const crs = (embResp?.items || [])
        .map((e) => e.crRequest)
        .filter((cr) => Boolean(cr.contrareciboAsignado));
      setEligibleCrs(crs);
      if (!selectedCrId && crs.length > 0) {
        setSelectedCrId(crs[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al cargar precapturas.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const selectedCr = eligibleCrs.find((c) => c.id === selectedCrId) || null;

  const handleXmlChange = async (file: File | null) => {
    if (!file) {
      setXmlFile(null);
      return;
    }
    const xmlErr = validateXmlFile(file);
    if (xmlErr) {
      setError(xmlErr);
      setXmlFile(null);
      return;
    }
    setXmlFile(file);
    setParsingXml(true);
    setError(null);
    setSuccess(null);
    try {
      const fd = new FormData();
      fd.append('xml', file);
      const result = await apiFetch<CfdiParseResult>(
        '/api/portal/precapturas/parse-xml',
        { method: 'POST', body: fd }
      );
      setParsed({
        uuid: result.uuid || '',
        serie: result.serie || '',
        folio: result.folio || '',
        fecha: result.fecha || '',
        rfcEmisor: result.rfcEmisor || '',
        nombreEmisor: result.nombreEmisor || '',
        rfcReceptor: result.rfcReceptor || '',
        subtotal: Number(result.subtotal || 0),
        iva: Number(result.iva || 0),
        retencionIva: Number(result.retencionIva || 0),
        total: Number(result.total || 0),
        moneda: result.moneda || 'MXN',
        metodoPago: result.metodoPago,
        usoCfdi: result.usoCfdi,
      });
      if (result.subtotal > 0) {
        setPositions([
          {
            tipoPosId: 1,
            cantidad: 1,
            precioUnitario: Number(result.subtotal),
            comentario: 'Flete principal (según CFDI)',
            importe: Number(result.subtotal),
          },
        ]);
      }
      setSuccess(
        `XML CFDI 4.0 leído correctamente. UUID: ${result.uuid || 'No detectado'}`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo interpretar el XML.'
      );
    } finally {
      setParsingXml(false);
    }
  };

  const addPosition = () => {
    setPositions((prev) => [
      ...prev,
      {
        tipoPosId: allowedPositions[0]?.id || 1,
        cantidad: 1,
        precioUnitario: 0,
        comentario: '',
        importe: 0,
      },
    ]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCrId) {
      setError('Selecciona un embarque con contrarrecibo asignado.');
      return;
    }
    const doc52 = numeroDocumento52.trim();
    if (!/^52\d{6,12}$/.test(doc52)) {
      setError(
        'El número de documento #52 del portal de proveedores es obligatorio y debe iniciar con 52 (ej. 5200123456).'
      );
      return;
    }
    const xmlErr = validateXmlFile(xmlFile);
    if (!xmlFile || xmlErr) {
      setError(xmlErr || 'Adjunta el archivo XML del CFDI 4.0.');
      return;
    }
    if (pdfFile) {
      const pdfErr = validatePdfFile(pdfFile);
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
      fd.append('crRequestId', selectedCrId);
      fd.append('numeroDocumento52', doc52);
      fd.append('uuid', parsed.uuid.trim());
      fd.append('serie', parsed.serie || '');
      fd.append('folio', parsed.folio || '');
      fd.append('fechaEmision', parsed.fecha || '');
      fd.append('rfcEmisor', parsed.rfcEmisor || '');
      fd.append('nombreEmisor', parsed.nombreEmisor || '');
      fd.append('rfcReceptor', parsed.rfcReceptor || '');
      fd.append('subtotal', String(parsed.subtotal || 0));
      fd.append('iva', String(parsed.iva || 0));
      fd.append('retencionIva', String(parsed.retencionIva || 0));
      fd.append('total', String(parsed.total || 0));
      fd.append('moneda', parsed.moneda || 'MXN');
      fd.append('posiciones', JSON.stringify(positions));
      fd.append('xml', xmlFile);
      if (pdfFile) fd.append('pdf', pdfFile);

      await apiFetch('/api/portal/precapturas', {
        method: 'POST',
        body: fd,
      });

      setSuccess('Precaptura CFDI vinculada y enviada correctamente.');
      setNumeroDocumento52('');
      setXmlFile(null);
      setPdfFile(null);
      setParsed({
        uuid: '',
        serie: '',
        folio: '',
        fecha: '',
        rfcEmisor: '',
        nombreEmisor: '',
        rfcReceptor: '',
        subtotal: 0,
        iva: 0,
        retencionIva: 0,
        total: 0,
        moneda: 'MXN',
      });
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al enviar la precaptura.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const positionsTotal = positions.reduce(
    (acc, p) => acc + (Number(p.importe) || 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <FileCode2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Precaptura de Factura CFDI 4.0
            </h2>
            <p className="text-xs text-slate-500">
              Toda precaptura debe vincularse a un embarque con contrarrecibo
              asignado. El CFDI (XML/PDF) debe mostrar dicho número de CR.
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Selección obligatoria de embarque con CR asignado */}
          <div className="rounded-xl border border-[#1e3a5f]/25 bg-[#1e3a5f]/5 p-4">
            <label className="mb-1.5 block text-xs font-bold text-[#1e3a5f]">
              Embarque con Contrarrecibo asignado *
            </label>
            {eligibleCrs.length === 0 ? (
              <p className="text-xs text-slate-600">
                No tienes embarques con contrarrecibo asignado disponibles. Ve a
                &ldquo;Mis Embarques&rdquo; para solicitar o revisar tus CR.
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
                    CR {cr.contrareciboAsignado} — {cr.ordenCarga} (Rem{' '}
                    {cr.remisionPrincipal})
                  </option>
                ))}
              </select>
            )}
            {selectedCr && (
              <p className="mt-1.5 text-[11px] text-[#1e3a5f]">
                Asegúrate de que tu XML/PDF incluya el contrarrecibo{' '}
                <strong className="font-mono">
                  {selectedCr.contrareciboAsignado}
                </strong>
                .
              </p>
            )}
          </div>

          {/* No. Documento Portal (#52) */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              No. Documento Portal (#52) *
            </label>
            <input
              type="text"
              required
              inputMode="numeric"
              value={numeroDocumento52}
              onChange={(e) => setNumeroDocumento52(e.target.value.replace(/\D/g, ''))}
              placeholder="Ej. 5200123456"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-[#1e3a5f]"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Folio numérico que arroja el portal de proveedores (inicia con 52, único por proveedor).
            </p>
          </div>

          {/* Archivos XML / PDF */}
          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-[#1e3a5f]/40 bg-[#1e3a5f]/5 p-4 transition hover:bg-[#1e3a5f]/10">
              <Upload className="h-5 w-5 text-[#1e3a5f]" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#1e3a5f]">
                  {parsingXml
                    ? 'Analizando XML...'
                    : xmlFile
                    ? xmlFile.name
                    : 'Cargar XML CFDI 4.0 *'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Autollena UUID, RFC, subtotal, IVA y retenciones
                </p>
              </div>
              <input
                type="file"
                accept=".xml,text/xml,application/xml"
                className="hidden"
                onChange={(e) => void handleXmlChange(e.target.files?.[0] || null)}
              />
            </label>

            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 transition hover:border-slate-400">
              <Upload className="h-5 w-5 text-slate-500" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-700">
                  {pdfFile ? pdfFile.name : 'Cargar PDF de Factura (opcional, máx. 10 MB)'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Representación impresa en PDF
                </p>
              </div>
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  if (!f) {
                    setPdfFile(null);
                    return;
                  }
                  const err = validatePdfFile(f);
                  if (err) {
                    setError(err);
                    setPdfFile(null);
                    e.target.value = '';
                    return;
                  }
                  setError(null);
                  setPdfFile(f);
                }}
              />
            </label>
          </div>

          {/* Campos fiscales CFDI */}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                UUID (Folio Fiscal) *
              </label>
              <input
                type="text"
                required
                value={parsed.uuid}
                onChange={(e) => setParsed({ ...parsed, uuid: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-[#1e3a5f]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Serie / Folio
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={parsed.serie || ''}
                  onChange={(e) => setParsed({ ...parsed, serie: e.target.value })}
                  placeholder="Serie"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={parsed.folio || ''}
                  onChange={(e) => setParsed({ ...parsed, folio: e.target.value })}
                  placeholder="Folio"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Fecha Emisión
              </label>
              <input
                type="text"
                value={parsed.fecha || ''}
                onChange={(e) => setParsed({ ...parsed, fecha: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                SubTotal
              </label>
              <input
                type="number"
                step="0.01"
                value={parsed.subtotal}
                onChange={(e) =>
                  setParsed({ ...parsed, subtotal: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                IVA
              </label>
              <input
                type="number"
                step="0.01"
                value={parsed.iva}
                onChange={(e) =>
                  setParsed({ ...parsed, iva: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Retención IVA
              </label>
              <input
                type="number"
                step="0.01"
                value={parsed.retencionIva}
                onChange={(e) =>
                  setParsed({ ...parsed, retencionIva: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Total CFDI *
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={parsed.total}
                onChange={(e) =>
                  setParsed({ ...parsed, total: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#1e3a5f]"
              />
            </div>
          </div>

          {/* Tabla editable de posiciones (SOLO 4 permitidas) */}
          <div className="rounded-xl border border-slate-200 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Posiciones permitidas (Flete, Demoras, Maniobras, Otros)
                </h3>
              </div>
              <button
                type="button"
                onClick={addPosition}
                className="inline-flex items-center gap-1 rounded-lg bg-[#1e3a5f]/10 px-3 py-1.5 text-xs font-semibold text-[#1e3a5f] hover:bg-[#1e3a5f]/20"
              >
                <Plus className="h-3.5 w-3.5" />
                Agregar posición
              </button>
            </div>

            <div className="space-y-2">
              {positions.map((pos, idx) => (
                <div
                  key={idx}
                  className="grid gap-2 rounded-lg bg-slate-50 p-2.5 sm:grid-cols-12 sm:items-center"
                >
                  <select
                    value={pos.tipoPosId}
                    onChange={(e) =>
                      setPositions((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, tipoPosId: Number(e.target.value) }
                            : row
                        )
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-5"
                  >
                    {allowedPositions.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.code} — {cat.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={pos.comentario || ''}
                    onChange={(e) =>
                      setPositions((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, comentario: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Descripción / referencia"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
                  />
                  <input
                    type="number"
                    step="0.01"
                    value={pos.importe}
                    onChange={(e) =>
                      setPositions((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                importe: Number(e.target.value),
                                precioUnitario: Number(e.target.value),
                              }
                            : row
                        )
                      )
                    }
                    placeholder="Importe"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium sm:col-span-2"
                  />
                  <div className="flex justify-end sm:col-span-1">
                    {positions.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPositions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex justify-end text-xs font-semibold text-slate-700">
              Total posiciones:{' '}
              <span className="ml-1.5 text-[#1e3a5f]">
                {formatCurrency(positionsTotal, parsed.moneda)}
              </span>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || eligibleCrs.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f172a] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e3a5f] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Subiendo...' : 'Enviar Precaptura CFDI'}
            </button>
          </div>
        </form>
      </div>

      {/* Historial de precapturas */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3 className="text-sm font-bold text-slate-900">
            Histórico de Precapturas Enviadas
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
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">UUID / Serie-Folio</th>
                <th className="px-4 py-3">CR / Orden</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Posiciones</th>
                <th className="px-4 py-3">Estatus</th>
                <th className="px-4 py-3">Fecha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    {loading
                      ? 'Cargando precapturas...'
                      : 'Aún no has enviado precapturas.'}
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <p className="font-mono text-[11px] font-semibold text-slate-900">
                        {item.uuid}
                      </p>
                      <p className="text-slate-500">
                        {item.numeroDocumento52 ? `Doc. #52: ${item.numeroDocumento52} · ` : ''}
                        {item.serie || ''}{item.serie && item.folio ? '-' : ''}{item.folio || 'Sin folio'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">
                        {item.contrarecibo || '—'}
                      </p>
                      <p className="text-slate-500">{item.ordenCarga || ''}</p>
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#1e3a5f]">
                      {formatCurrency(item.total, item.moneda)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {item.posiciones?.length || 0} pos.
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDateTime(item.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
