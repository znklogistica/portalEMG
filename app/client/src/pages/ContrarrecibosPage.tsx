import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  Search,
  Plus,
  X,
  UploadCloud,
  FileText,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Clock,
  ReceiptText,
  FileCode2,
  CircleDollarSign,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PROVIDER_POSITION_IDS,
  SURCHARGE_POSITION_IDS,
  type CfdiParseResult,
  type DashboardData,
  type EmbarqueResumen,
  type EmbarquesResponse,
  type OrdenCargaItem,
  type PositionCatalogItem,
  type PrecapturaPosition,
} from '../types';
import { apiFetch, asArray, formatCurrency, formatDateTime } from '../api';
import { Badge, statusTone } from '../components/Badge';
import { validatePdfFile, validateXmlFile } from '../utils/fileValidation';

interface ContrarrecibosPageProps {
  defaultEmail: string;
  dashboard: DashboardData | null;
  positionsCatalog: PositionCatalogItem[];
  onDataChanged: () => void;
}

type FilterStatus =
  | 'ALL'
  | 'PENDIENTES'
  | 'CONTESTADOS'
  | 'RECHAZADOS'
  | 'SIN_PRECAPTURA'
  | 'CON_PRECAPTURA';

type SortMode = 'recent' | 'pending_first' | 'oldest';

function statusLabel(status?: string): string {
  const s = (status || '').toUpperCase();
  if (s === 'ASIGNADO') return 'Contrarrecibo asignado';
  if (s === 'EN_REVISION') return 'En revisión';
  if (s === 'PENDIENTE') return 'Pendiente de CR';
  if (s.startsWith('RECHAZ')) return 'Rechazada';
  return status || 'Pendiente';
}

export function ContrarrecibosPage({
  defaultEmail,
  dashboard,
  positionsCatalog,
  onDataChanged,
}: ContrarrecibosPageProps) {
  const allowedPrecapturaPositions = positionsCatalog.filter((p) =>
    (PROVIDER_POSITION_IDS as readonly number[]).includes(Number(p.id))
  );
  const allowedSurchargePositions = positionsCatalog.filter((p) =>
    (SURCHARGE_POSITION_IDS as readonly number[]).includes(Number(p.id))
  );

  // List & filters state
  const [data, setData] = useState<EmbarquesResponse>({
    items: [],
    pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 },
    counts: {
      all: 0,
      pendientes: 0,
      contestados: 0,
      rechazados: 0,
      sinPrecaptura: 0,
      conPrecaptura: 0,
    },
  });
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<FilterStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState<SortMode>('recent');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Selected Embarque Drawer
  const [selected, setSelected] = useState<EmbarqueResumen | null>(null);
  const [drawerTab, setDrawerTab] = useState<'historia' | 'precaptura' | 'excedente'>('historia');

  // Available OCs from padrón
  const [availableOcs, setAvailableOcs] = useState<OrdenCargaItem[]>([]);

  // New CR Modal
  const [showNewCrModal, setShowNewCrModal] = useState(false);
  const [ordenCarga, setOrdenCarga] = useState('');
  const [remisionPrincipal, setRemisionPrincipal] = useState('');
  const [remisionesAdicionales, setRemisionesAdicionales] = useState('');
  const [correoCR, setCorreoCR] = useState(defaultEmail);
  const [comentarios, setComentarios] = useState('');
  const [crFile, setCrFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submittingCr, setSubmittingCr] = useState(false);
  const [crFormError, setCrFormError] = useState<string | null>(null);
  const [globalNotice, setGlobalNotice] = useState<{
    tone: 'emerald' | 'rose';
    title: string;
    detail: string;
  } | null>(null);
  const crFileRef = useRef<HTMLInputElement>(null);

  // Inline Precaptura CFDI inside drawer
  const [numeroDocumento52, setNumeroDocumento52] = useState('');
  const [xmlFile, setXmlFile] = useState<File | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [parsingXml, setParsingXml] = useState(false);
  const [submittingPrec, setSubmittingPrec] = useState(false);
  const [precError, setPrecError] = useState<string | null>(null);
  const [precSuccess, setPrecSuccess] = useState<string | null>(null);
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
    { tipoPosId: 1, cantidad: 1, precioUnitario: 0, importe: 0, comentario: 'Flete' },
  ]);

  // Inline Surcharge inside drawer
  const [surPosId, setSurPosId] = useState<number>(
    allowedSurchargePositions[0]?.id || 3
  );
  const [surAmount, setSurAmount] = useState('');
  const [surJustification, setSurJustification] = useState('');
  const [surFile, setSurFile] = useState<File | null>(null);
  const [submittingSur, setSubmittingSur] = useState(false);
  const [surError, setSurError] = useState<string | null>(null);
  const [surSuccess, setSurSuccess] = useState<string | null>(null);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadEmbarques = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('status', statusFilter);
      qs.set('sort', sort);
      qs.set('page', String(page));
      qs.set('pageSize', String(pageSize));
      if (debouncedQuery) qs.set('q', debouncedQuery);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const resp = await apiFetch<EmbarquesResponse>(
        `/api/portal/embarques?${qs.toString()}`
      );
      setData(resp);

      setSelected((prev) => {
        if (!prev) return null;
        return resp.items.find((i) => i.crRequest.id === prev.crRequest.id) || prev;
      });
    } catch (err) {
      setListError(
        err instanceof Error ? err.message : 'Error al cargar tus embarques.'
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, sort, page, pageSize, debouncedQuery, dateFrom, dateTo]);

  const loadAvailableOcs = useCallback(async () => {
    try {
      const resp = await apiFetch<unknown>('/api/portal/ordenes-carga');
      setAvailableOcs(asArray<OrdenCargaItem>(resp, 'items'));
    } catch {
      setAvailableOcs([]);
    }
  }, []);

  useEffect(() => {
    void loadEmbarques();
  }, [loadEmbarques]);

  useEffect(() => {
    void loadAvailableOcs();
  }, [loadAvailableOcs]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (!dropped) return;
    const err = validatePdfFile(dropped);
    if (err) {
      setCrFormError(err);
      setCrFile(null);
      return;
    }
    setCrFormError(null);
    setCrFile(dropped);
  };

  const resetCrModal = () => {
    setOrdenCarga('');
    setRemisionPrincipal('');
    setRemisionesAdicionales('');
    setComentarios('');
    setCrFile(null);
    setCrFormError(null);
    if (crFileRef.current) crFileRef.current.value = '';
  };

  const handleCreateCr = async (e: FormEvent) => {
    e.preventDefault();
    setCrFormError(null);

    if (!ordenCarga.trim()) {
      setCrFormError('La Orden de Carga es obligatoria.');
      return;
    }
    if (!remisionPrincipal.trim()) {
      setCrFormError('La Remisión Principal es obligatoria.');
      return;
    }
    if (comentarios.trim().length < 3) {
      setCrFormError('Agrega comentarios operativos (mínimo 3 caracteres).');
      return;
    }
    const fileErr = !crFile ? 'Debes adjuntar el archivo PDF de evidencia.' : validatePdfFile(crFile);
    if (!crFile || fileErr) {
      setCrFormError(fileErr || 'Selecciona un archivo PDF.');
      return;
    }

    setSubmittingCr(true);
    setGlobalNotice(null);

    try {
      const fd = new FormData();
      fd.append('ordenCarga', ordenCarga.trim());
      fd.append('remisionPrincipal', remisionPrincipal.trim());
      fd.append('remisionesAdicionales', remisionesAdicionales.trim());
      fd.append('correoCR', correoCR.trim());
      fd.append('comentarios', comentarios.trim());
      fd.append('evidence', crFile);

      const resp = await apiFetch<{
        complianceWarning?: string | null;
      }>('/api/portal/cr-requests', {
        method: 'POST',
        body: fd,
      });

      setGlobalNotice({
        tone: 'emerald',
        title: 'Solicitud de contrarrecibo registrada',
        detail:
          resp.complianceWarning ||
          'Tu solicitud quedó registrada y en revisión por Tráfico EMG.',
      });
      setShowNewCrModal(false);
      resetCrModal();
      setPage(1);
      await loadEmbarques();
      onDataChanged();
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'status' in err &&
        (err as { status: number }).status === 422
      ) {
        const msg =
          err instanceof Error
            ? err.message
            : 'La evidencia adjunta no coincide con las remisiones declaradas. Verifica que todas las remisiones estén completas y legibles.';
        setCrFormError(msg);
        setGlobalNotice({
          tone: 'rose',
          title: 'Solicitud rechazada por inconsistencia en evidencia',
          detail: msg,
        });
        await loadEmbarques();
        onDataChanged();
      } else {
        setCrFormError(
          err instanceof Error
            ? err.message
            : 'No se pudo enviar la solicitud de contrarrecibo.'
        );
      }
    } finally {
      setSubmittingCr(false);
    }
  };

  const handleOpenEmbarque = (item: EmbarqueResumen) => {
    setSelected(item);
    setDrawerTab('historia');
    setPrecError(null);
    setPrecSuccess(null);
    setSurError(null);
    setSurSuccess(null);
  };

  const handleXmlChange = async (file: File | null) => {
    if (!file) {
      setXmlFile(null);
      return;
    }
    const xmlErr = validateXmlFile(file);
    if (xmlErr) {
      setPrecError(xmlErr);
      setXmlFile(null);
      return;
    }
    setXmlFile(file);
    setParsingXml(true);
    setPrecError(null);
    setPrecSuccess(null);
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
            importe: Number(result.subtotal),
            comentario: 'Flete según CFDI',
          },
        ]);
      }
      setPrecSuccess(
        result.duplicateUuid
          ? `Atención: el UUID ${result.uuid} ya fue precapturado anteriormente.`
          : `XML leído correctamente. UUID: ${result.uuid}`
      );
    } catch (err) {
      setPrecError(
        err instanceof Error ? err.message : 'No se pudo leer el archivo XML.'
      );
    } finally {
      setParsingXml(false);
    }
  };

  const handleSubmitInlinePrecaptura = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const doc52 = numeroDocumento52.trim();
    if (!/^52\d{6,12}$/.test(doc52)) {
      setPrecError(
        'El número de documento #52 del portal de proveedores es obligatorio y debe iniciar con 52 (ej. 5200123456).'
      );
      return;
    }
    const xmlErr = validateXmlFile(xmlFile);
    if (!xmlFile || xmlErr) {
      setPrecError(xmlErr || 'Adjunta el archivo XML del CFDI 4.0.');
      return;
    }
    if (pdfFile) {
      const pdfErr = validatePdfFile(pdfFile);
      if (pdfErr) {
        setPrecError(pdfErr);
        return;
      }
    }
    setSubmittingPrec(true);
    setPrecError(null);
    setPrecSuccess(null);
    try {
      const fd = new FormData();
      fd.append('crRequestId', selected.crRequest.id);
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

      setPrecSuccess('Precaptura CFDI vinculada al embarque correctamente.');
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
      await loadEmbarques();
      onDataChanged();
    } catch (err) {
      setPrecError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar la precaptura CFDI.'
      );
    } finally {
      setSubmittingPrec(false);
    }
  };

  const handleSubmitInlineSurcharge = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const surFileErr = validatePdfFile(surFile);
    if (!surFile || surFileErr) {
      setSurError(surFileErr || 'Adjunta la evidencia PDF del adicional.');
      return;
    }
    setSubmittingSur(true);
    setSurError(null);
    setSurSuccess(null);
    try {
      const fd = new FormData();
      fd.append('crRequestId', selected.crRequest.id);
      fd.append('contrarecibo', selected.crRequest.contrareciboAsignado || '');
      fd.append('ordenCarga', selected.crRequest.ordenCarga);
      fd.append('remision', selected.crRequest.remisionPrincipal);
      fd.append('tipoPosId', String(surPosId));
      fd.append('montoSolicitado', surAmount.trim());
      fd.append('justificacion', surJustification.trim());
      fd.append('evidence', surFile);

      await apiFetch('/api/portal/surcharges', {
        method: 'POST',
        body: fd,
      });

      setSurSuccess('Solicitud de excedente registrada para este embarque.');
      setSurAmount('');
      setSurJustification('');
      setSurFile(null);
      await loadEmbarques();
      onDataChanged();
    } catch (err) {
      setSurError(
        err instanceof Error
          ? err.message
          : 'No se pudo registrar el excedente.'
      );
    } finally {
      setSubmittingSur(false);
    }
  };

  const filterChips: Array<{
    key: FilterStatus;
    label: string;
    count: number;
    tone?: 'slate' | 'amber' | 'emerald' | 'rose' | 'navy';
  }> = [
    { key: 'ALL', label: 'Todos', count: data.counts.all },
    { key: 'PENDIENTES', label: 'Pendientes de CR', count: data.counts.pendientes, tone: 'amber' },
    { key: 'CONTESTADOS', label: 'Contestados (Con CR)', count: data.counts.contestados, tone: 'emerald' },
    { key: 'RECHAZADOS', label: 'Rechazados', count: data.counts.rechazados, tone: 'rose' },
    { key: 'SIN_PRECAPTURA', label: 'Listos para Precaptura', count: data.counts.sinPrecaptura, tone: 'navy' },
    { key: 'CON_PRECAPTURA', label: 'Con Precaptura', count: data.counts.conPrecaptura, tone: 'emerald' },
  ];

  const docWarning =
    dashboard && !dashboard.compliance.isCompliant
      ? dashboard.compliance.mode === 'MANDATORY'
        ? 'Tu expediente documental está incompleto y la política obligatoria está activa. Regularízalo antes de enviar solicitudes.'
        : dashboard.compliance.mode === 'SOFT_WARNING'
        ? 'Aviso preventivo: te faltan documentos requeridos en tu expediente. Aún puedes operar.'
        : null
      : null;

  const complaintBlocked = dashboard?.complaintsAlert.blocked;
  const selectedHasCr = Boolean(
    selected?.crRequest.contrareciboAsignado &&
      selected.crRequest.status === 'ASIGNADO'
  );
  const selectedCanRequestSurcharge = Boolean(
    selected &&
      !selectedHasCr &&
      (selected.crRequest.status === 'PENDIENTE' ||
        selected.crRequest.status === 'EN_REVISION')
  );

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#0f172a] to-[#1e3a5f] p-5 text-white shadow-sm sm:flex-row sm:items-center">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            Operación Unificada
          </p>
          <h2 className="mt-0.5 text-xl font-bold tracking-tight">
            Mis Embarques (Contrarrecibos y Precaptura)
          </h2>
          <p className="mt-0.5 text-xs text-slate-300">
            Da seguimiento completo desde la solicitud de contrarrecibo hasta la
            precaptura CFDI 4.0 vinculada.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetCrModal();
            setShowNewCrModal(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-sm transition hover:bg-amber-400"
        >
          <Plus className="h-4 w-4" />
          Nueva Solicitud de Contrarrecibo
        </button>
      </div>

      {/* Avisos operativos */}
      {complaintBlocked && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
          <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="font-bold">Envío bloqueado por quejas vencidas</p>
            <p>
              Tienes {dashboard?.complaintsAlert.overdueCount} queja(s) con SLA
              vencido. Atiéndelas en la sección Quejas y SLA para reactivar tus
              solicitudes.
            </p>
          </div>
        </div>
      )}

      {docWarning && (
        <div
          className={`flex items-start gap-3 rounded-2xl border p-4 text-xs ${
            dashboard?.compliance.mode === 'MANDATORY'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="font-medium">{docWarning}</p>
        </div>
      )}

      {globalNotice && (
        <div
          className={`flex items-start justify-between gap-3 rounded-2xl border p-4 text-xs ${
            globalNotice.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {globalNotice.tone === 'emerald' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            )}
            <div>
              <p className="font-bold">{globalNotice.title}</p>
              <p className="mt-0.5">{globalNotice.detail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGlobalNotice(null)}
            className="rounded-lg p-1 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Chips de filtro rápido */}
      <div className="flex flex-wrap gap-2">
        {filterChips.map((chip) => {
          const active = statusFilter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => {
                setStatusFilter(chip.key);
                setPage(1);
              }}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'border-[#0f172a] bg-[#0f172a] text-white shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#1e3a5f]/40 hover:bg-slate-50'
              }`}
            >
              <span>{chip.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {chip.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Barra de búsqueda y filtros */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs md:grid-cols-12 md:items-end">
        <div className="md:col-span-4">
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
            Buscar (OC, Remisión, CR o UUID)
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ej. 52412, 82123456, 1892450..."
              className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-xs outline-none focus:border-[#1e3a5f]"
            />
          </div>
        </div>
        <div className="md:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
            Desde
          </label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs outline-none focus:border-[#1e3a5f]"
          />
        </div>
        <div className="md:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
            Hasta
          </label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs outline-none focus:border-[#1e3a5f]"
          />
        </div>
        <div className="md:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
            Ordenar por
          </label>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortMode);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none focus:border-[#1e3a5f]"
          >
            <option value="recent">Más recientes</option>
            <option value="pending_first">Pendientes primero</option>
            <option value="oldest">Más antiguos</option>
          </select>
        </div>
        <div className="flex items-center justify-end gap-2 md:col-span-2">
          <button
            type="button"
            onClick={() => void loadEmbarques()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {listError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {listError}
        </div>
      )}

      {/* Tabla principal de Embarques */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Orden / Remisión</th>
                <th className="px-4 py-3">Fecha Solicitud</th>
                <th className="px-4 py-3">Estatus CR</th>
                <th className="px-4 py-3">Contrarrecibo</th>
                <th className="px-4 py-3">Precaptura CFDI</th>
                <th className="px-4 py-3">Excedentes</th>
                <th className="px-4 py-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    {loading
                      ? 'Cargando embarques...'
                      : 'No se encontraron embarques con los filtros actuales.'}
                  </td>
                </tr>
              ) : (
                data.items.map((item) => {
                  const cr = item.crRequest;
                  const hasCr = Boolean(cr.contrareciboAsignado && cr.status === 'ASIGNADO');
                  const precCount = item.precapturas?.length || 0;
                  const surCount = item.surcharges?.length || 0;
                  return (
                    <tr
                      key={cr.id}
                      onClick={() => handleOpenEmbarque(item)}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{cr.ordenCarga}</p>
                        <p className="text-slate-500">
                          Rem: {cr.remisionPrincipal}
                          {cr.remisionesAdicionales && cr.remisionesAdicionales.length > 0
                            ? ` (+${cr.remisionesAdicionales.join(', ')})`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {formatDateTime(cr.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(cr.status)}>
                          {statusLabel(cr.status)}
                        </Badge>
                        {cr.motivoRechazo && (
                          <p className="mt-1 max-w-[220px] truncate text-[11px] text-rose-600">
                            {cr.motivoRechazo}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#1e3a5f]">
                        {cr.contrareciboAsignado || '—'}
                      </td>
                      <td className="px-4 py-3">
                        {precCount > 0 ? (
                          <Badge tone="emerald">
                            {precCount} vinculada{precCount > 1 ? 's' : ''}
                          </Badge>
                        ) : hasCr ? (
                          <Badge tone="navy">Lista para precaptura</Badge>
                        ) : (
                          <span className="text-slate-400">Requiere CR</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {surCount > 0 ? (
                          <Badge tone="amber">{surCount}</Badge>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEmbarque(item);
                          }}
                          className="rounded-lg border border-[#1e3a5f]/25 bg-[#1e3a5f]/5 px-2.5 py-1 text-[11px] font-semibold text-[#1e3a5f] hover:bg-[#1e3a5f]/15"
                        >
                          Ver historia
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Mostrar</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            <span>
              por página · {data.pagination.total} registro
              {data.pagination.total === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </button>
            <span className="font-semibold text-slate-800">
              Página {data.pagination.page} de {Math.max(1, data.pagination.totalPages)}
            </span>
            <button
              type="button"
              disabled={page >= data.pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium disabled:opacity-40"
            >
              Siguiente
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Modal Nueva Solicitud de Contrarrecibo */}
      {showNewCrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#0f172a] px-6 py-4 text-white">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-amber-300">
                  Nuevo Embarque
                </p>
                <h3 className="text-base font-bold">
                  Nueva Solicitud de Contrarrecibo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewCrModal(false)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCr} className="space-y-4 p-6">
              <p className="text-xs text-slate-500">
                Los campos Orden de Carga, Remisión Principal, Comentarios y
                Evidencia son obligatorios para enviar tu solicitud.
              </p>

              {crFormError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{crFormError}</span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Orden de Carga *
                  </label>
                  <input
                    type="text"
                    required
                    list="ocs-disponibles-list"
                    value={ordenCarga}
                    onChange={(e) => setOrdenCarga(e.target.value)}
                    placeholder="Ej. 52412"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
                  />
                  <datalist id="ocs-disponibles-list">
                    {availableOcs.map((oc) => (
                      <option key={oc.ordenCargaId} value={oc.ordenCargaId}>
                        {oc.destino ? `OC ${oc.ordenCargaId} — ${oc.destino}` : `OC ${oc.ordenCargaId}`}
                      </option>
                    ))}
                  </datalist>
                  {availableOcs.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-slate-400">Disponibles:</span>
                      {availableOcs.slice(0, 6).map((oc) => (
                        <button
                          key={oc.ordenCargaId}
                          type="button"
                          onClick={() => setOrdenCarga(oc.ordenCargaId)}
                          className="rounded-md border border-[#1e3a5f]/25 bg-[#1e3a5f]/5 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#1e3a5f] hover:bg-[#1e3a5f]/15"
                        >
                          {oc.ordenCargaId}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Remisión o Folio de Evidencia *
                  </label>
                  <input
                    type="text"
                    required
                    value={remisionPrincipal}
                    onChange={(e) => setRemisionPrincipal(e.target.value)}
                    placeholder="Ej. 82145678, OS-901 o folio de entrega"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Remisiones / Folios adicionales (Opcional)
                  </label>
                  <input
                    type="text"
                    value={remisionesAdicionales}
                    onChange={(e) => setRemisionesAdicionales(e.target.value)}
                    placeholder="Separados por coma (ej. 82145679, TR-4521)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Correo para recibir CR *
                  </label>
                  <input
                    type="email"
                    required
                    value={correoCR}
                    onChange={(e) => setCorreoCR(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Comentarios * (mínimo 3 caracteres)
                </label>
                <textarea
                  required
                  minLength={3}
                  rows={2}
                  value={comentarios}
                  onChange={(e) => setComentarios(e.target.value)}
                  placeholder="Indica detalles de la entrega, sello de recibido u observaciones..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e3a5f]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Evidencia de Entrega (solo PDF, máx. 10 MB) *
                </label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => crFileRef.current?.click()}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${
                    dragging
                      ? 'border-[#1e3a5f] bg-[#1e3a5f]/5'
                      : 'border-slate-300 bg-slate-50 hover:border-[#1e3a5f]/60'
                  }`}
                >
                  <input
                    ref={crFileRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      if (!f) {
                        setCrFile(null);
                        return;
                      }
                      const err = validatePdfFile(f);
                      if (err) {
                        setCrFormError(err);
                        setCrFile(null);
                        e.target.value = '';
                        return;
                      }
                      setCrFormError(null);
                      setCrFile(f);
                    }}
                  />
                  {crFile ? (
                    <div className="flex items-center gap-2 text-sm font-medium text-[#1e3a5f]">
                      <FileText className="h-5 w-5" />
                      <span>{crFile.name}</span>
                    </div>
                  ) : (
                    <>
                      <UploadCloud className="mb-2 h-7 w-7 text-slate-400" />
                      <p className="text-xs font-medium text-slate-700">
                        Arrastra tu evidencia PDF aquí o haz clic para seleccionar
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Solo PDF (.pdf), tamaño máximo 10 MB
                      </p>
                    </>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewCrModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingCr}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0f172a] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submittingCr ? 'Subiendo...' : 'Enviar Solicitud'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Drawer Historia del Embarque */}
      {selected && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <div className="emg-scrollbar flex h-full w-full max-w-2xl flex-col overflow-y-auto bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-[#0f172a] px-6 py-4 text-white">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-amber-300">
                  Historia del Embarque
                </p>
                <h3 className="text-lg font-bold">
                  {selected.crRequest.ordenCarga} · Rem{' '}
                  {selected.crRequest.remisionPrincipal}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
              <button
                type="button"
                onClick={() => setDrawerTab('historia')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  drawerTab === 'historia'
                    ? 'bg-[#1e3a5f] text-white'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                Resumen e Historia
              </button>
              {selectedHasCr && (
                <button
                  type="button"
                  onClick={() => setDrawerTab('precaptura')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    drawerTab === 'precaptura'
                      ? 'bg-[#1e3a5f] text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  Capturar Precaptura CFDI
                </button>
              )}
              {selectedCanRequestSurcharge && (
                <button
                  type="button"
                  onClick={() => setDrawerTab('excedente')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    drawerTab === 'excedente'
                      ? 'bg-[#1e3a5f] text-white'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  Solicitar Adicional
                </button>
              )}
            </div>

            <div className="flex-1 space-y-5 p-6">
              {drawerTab === 'historia' && (
                <>
                  {/* 1. Solicitud de Contrarrecibo */}
                  <section className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <ReceiptText className="h-4 w-4 text-[#1e3a5f]" />
                        1. Solicitud de Contrarrecibo
                      </div>
                      <Badge tone={statusTone(selected.crRequest.status)}>
                        {statusLabel(selected.crRequest.status)}
                      </Badge>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">Orden de Carga</dt>
                        <dd className="font-semibold text-slate-900">
                          {selected.crRequest.ordenCarga}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Remisiones</dt>
                        <dd className="font-semibold text-slate-900">
                          {selected.crRequest.remisionPrincipal}
                          {selected.crRequest.remisionesAdicionales?.length
                            ? `, ${selected.crRequest.remisionesAdicionales.join(', ')}`
                            : ''}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-500">Comentarios</dt>
                        <dd className="text-slate-700">
                          {selected.crRequest.comentarios || '—'}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-slate-500">Evidencia adjunta</dt>
                        <dd className="font-medium text-[#1e3a5f]">
                          {selected.crRequest.evidenceFileName || 'Sin archivo'}
                        </dd>
                      </div>
                    </dl>
                    {selected.crRequest.motivoRechazo && (
                      <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                        <strong>Motivo de rechazo:</strong>{' '}
                        {selected.crRequest.motivoRechazo}
                      </div>
                    )}
                  </section>

                  {/* 2. Contrarrecibo Asignado */}
                  <section className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <CheckCircle2
                          className={`h-4 w-4 ${
                            selectedHasCr ? 'text-emerald-600' : 'text-slate-400'
                          }`}
                        />
                        2. Contrarrecibo Asignado
                      </div>
                      {selectedHasCr ? (
                        <span className="rounded-lg bg-emerald-50 px-3 py-1 font-mono text-sm font-extrabold text-emerald-700 ring-1 ring-emerald-200">
                          CR: {selected.crRequest.contrareciboAsignado}
                        </span>
                      ) : (
                        <Badge tone="amber">En espera</Badge>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      {selectedHasCr
                        ? `Tu factura CFDI 4.0 debe mostrar el número de contrarrecibo ${selected.crRequest.contrareciboAsignado}.`
                        : 'Una vez que EMG asigne el contrarrecibo, podrás capturar tu factura CFDI vinculada desde aquí.'}
                    </p>
                  </section>

                  {/* 3. Precapturas CFDI vinculadas */}
                  <section className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <FileCode2 className="h-4 w-4 text-emerald-700" />
                        3. Precaptura CFDI vinculada ({selected.precapturas.length})
                      </div>
                      {selectedHasCr && (
                        <button
                          type="button"
                          onClick={() => setDrawerTab('precaptura')}
                          className="rounded-lg bg-[#0f172a] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1e3a5f]"
                        >
                          Capturar Precaptura CFDI de este embarque
                        </button>
                      )}
                    </div>

                    {selected.precapturas.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-400">
                        Aún no hay facturas CFDI vinculadas a este embarque.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-2">
                        {selected.precapturas.map((p) => (
                          <div
                            key={p.id}
                            className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-semibold text-slate-900">
                                {p.uuid}
                              </span>
                              <Badge tone={statusTone(p.status)}>{p.status}</Badge>
                            </div>
                            <p className="mt-1 text-slate-600">
                              {p.numeroDocumento52 ? (
                                <>
                                  <span className="font-mono font-semibold text-[#1e3a5f]">
                                    Doc. #52: {p.numeroDocumento52}
                                  </span>
                                  {' · '}
                                </>
                              ) : null}
                              Total: <strong>{formatCurrency(p.total, p.moneda)}</strong>{' '}
                              · Posiciones: {p.posiciones?.length || 0}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* 4. Excedentes / Adicionales */}
                  <section className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <CircleDollarSign className="h-4 w-4 text-amber-600" />
                        4. Excedentes / Adicionales ({selected.surcharges.length})
                      </div>
                      {selectedCanRequestSurcharge && (
                        <button
                          type="button"
                          onClick={() => setDrawerTab('excedente')}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          + Solicitar Adicional
                        </button>
                      )}
                    </div>
                    {selectedHasCr && (
                      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                        Contrarrecibo contestado — ya no es posible solicitar cargos adicionales.
                      </div>
                    )}
                    {selected.surcharges.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-400">
                        Sin cargos adicionales registrados en este embarque.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-2">
                        {selected.surcharges.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-slate-900">
                                {s.positionCode} — {s.positionName}
                              </p>
                              <p className="text-slate-500">{s.justificacion}</p>
                            </div>
                            <div className="text-right">
                              <p className="font-bold text-[#1e3a5f]">
                                {formatCurrency(s.montoSolicitado)}
                              </p>
                              <Badge tone={statusTone(s.status)}>{s.status}</Badge>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Timeline cronológico */}
                  {selected.timeline && selected.timeline.length > 0 && (
                    <section className="rounded-2xl border border-slate-200 p-4">
                      <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                        <Clock className="h-3.5 w-3.5" />
                        Línea de tiempo
                      </h4>
                      <ol className="space-y-3 border-l-2 border-slate-200 pl-4 text-xs">
                        {selected.timeline.map((ev, i) => (
                          <li key={i} className="relative">
                            <span className="absolute top-1 -left-[21px] h-2.5 w-2.5 rounded-full bg-[#1e3a5f]" />
                            <p className="font-semibold text-slate-900">
                              {ev.title || ev.type}
                            </p>
                            <p className="text-slate-500">
                              {ev.detail || ev.description}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {formatDateTime(ev.date || ev.createdAt)}
                            </p>
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}
                </>
              )}

              {drawerTab === 'precaptura' && selectedHasCr && (
                <form onSubmit={handleSubmitInlinePrecaptura} className="space-y-4">
                  <div className="rounded-xl border border-[#1e3a5f]/25 bg-[#1e3a5f]/5 p-3 text-xs text-[#1e3a5f]">
                    <strong>Importante:</strong> Tu CFDI 4.0 (XML/PDF) debe mostrar
                    el contrarrecibo asignado{' '}
                    <span className="font-mono font-extrabold">
                      {selected.crRequest.contrareciboAsignado}
                    </span>
                    . Posiciones permitidas: Flete, Demoras, Maniobras u Otros.
                  </div>

                  {precError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                      {precError}
                    </div>
                  )}
                  {precSuccess && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                      {precSuccess}
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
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
                      Número que arroja el portal de proveedores (inicia con 52).
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#1e3a5f]/40 bg-[#1e3a5f]/5 p-3 text-xs">
                      <Upload className="h-4 w-4 text-[#1e3a5f]" />
                      <span className="truncate font-semibold text-[#1e3a5f]">
                        {parsingXml
                          ? 'Leyendo XML...'
                          : xmlFile
                          ? xmlFile.name
                          : 'Subir XML CFDI 4.0 *'}
                      </span>
                      <input
                        type="file"
                        accept=".xml,text/xml,application/xml"
                        className="hidden"
                        onChange={(e) => void handleXmlChange(e.target.files?.[0] || null)}
                      />
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs">
                      <Upload className="h-4 w-4 text-slate-500" />
                      <span className="truncate font-medium text-slate-700">
                        {pdfFile ? pdfFile.name : 'Subir PDF Factura (opcional, máx. 10 MB)'}
                      </span>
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
                            setPrecError(err);
                            setPdfFile(null);
                            e.target.value = '';
                            return;
                          }
                          setPrecError(null);
                          setPdfFile(f);
                        }}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="col-span-2">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        UUID *
                      </label>
                      <input
                        type="text"
                        required
                        value={parsed.uuid}
                        onChange={(e) => setParsed({ ...parsed, uuid: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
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
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Total *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        value={parsed.total}
                        onChange={(e) =>
                          setParsed({ ...parsed, total: Number(e.target.value) })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-[#1e3a5f]"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700">
                        Posiciones (4 permitidas)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPositions((prev) => [
                            ...prev,
                            { tipoPosId: 3, cantidad: 1, precioUnitario: 0, importe: 0, comentario: '' },
                          ])
                        }
                        className="text-xs font-semibold text-[#1e3a5f] hover:underline"
                      >
                        + Agregar
                      </button>
                    </div>
                    {positions.map((pos, idx) => (
                      <div key={idx} className="grid grid-cols-12 items-center gap-2">
                        <select
                          value={pos.tipoPosId}
                          onChange={(e) =>
                            setPositions((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, tipoPosId: Number(e.target.value) } : r
                              )
                            )
                          }
                          className="col-span-5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          {allowedPrecapturaPositions.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.code} — {cat.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          value={pos.importe}
                          onChange={(e) =>
                            setPositions((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      importe: Number(e.target.value),
                                      precioUnitario: Number(e.target.value),
                                    }
                                  : r
                              )
                            )
                          }
                          placeholder="Importe"
                          className="col-span-5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                        />
                        <div className="col-span-2 flex justify-end">
                          {positions.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPositions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 text-slate-400 hover:text-rose-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={submittingPrec}
                    className="w-full rounded-xl bg-[#0f172a] py-2.5 text-xs font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60"
                  >
                    {submittingPrec ? 'Subiendo...' : 'Guardar Precaptura CFDI'}
                  </button>
                </form>
              )}

              {drawerTab === 'excedente' && selectedCanRequestSurcharge && (
                <form onSubmit={handleSubmitInlineSurcharge} className="space-y-4">
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    Conceptos permitidos para adicionales: Demoras, Maniobras u Otros.
                    Evidencia obligatoria.
                  </div>

                  {surError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                      {surError}
                    </div>
                  )}
                  {surSuccess && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                      {surSuccess}
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Concepto *
                    </label>
                    <select
                      value={surPosId}
                      onChange={(e) => setSurPosId(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {allowedSurchargePositions.map((cat) => (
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
                      step="0.01"
                      min="0.01"
                      required
                      value={surAmount}
                      onChange={(e) => setSurAmount(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Justificación *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={surJustification}
                      onChange={(e) => setSurJustification(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Evidencia *
                    </label>
                    <input
                      type="file"
                      required
                      accept=".pdf,application/pdf"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        if (!f) {
                          setSurFile(null);
                          return;
                        }
                        const err = validatePdfFile(f);
                        if (err) {
                          setSurError(err);
                          setSurFile(null);
                          e.target.value = '';
                          return;
                        }
                        setSurError(null);
                        setSurFile(f);
                      }}
                      className="block w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingSur}
                    className="w-full rounded-xl bg-[#0f172a] py-2.5 text-xs font-semibold text-white hover:bg-[#1e3a5f] disabled:opacity-60"
                  >
                    {submittingSur ? 'Subiendo...' : 'Registrar Excedente'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
