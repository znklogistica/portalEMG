import { useState } from 'react';
import { BellRing, CheckCircle2, AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import type { Announcement } from '../types';
import { apiFetch, formatDateTime } from '../api';

interface AnnouncementModalProps {
  announcements: Announcement[];
  onAcknowledged: (id: string) => void;
}

export function AnnouncementModal({
  announcements,
  onAcknowledged,
}: AnnouncementModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!announcements.length) return null;

  const current = announcements[0];

  const handleAck = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/api/portal/announcements/${encodeURIComponent(current.id)}/ack`, {
        method: 'POST',
      });
      onAcknowledged(current.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo confirmar la lectura.');
    } finally {
      setSubmitting(false);
    }
  };

  const sev = current.severity || current.type || 'info';
  const isUrgent = sev === 'critical' || sev === 'urgent' || sev === 'warning';
  const Icon =
    sev === 'critical' || sev === 'urgent'
      ? ShieldAlert
      : sev === 'warning'
      ? AlertTriangle
      : sev === 'success'
      ? CheckCircle2
      : Info;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div
          className={`flex items-center gap-3 px-6 py-4 text-white ${
            isUrgent ? 'bg-amber-600' : 'bg-[#1e3a5f]'
          }`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
            <BellRing className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium tracking-wider uppercase text-white/80">
              Comunicado Oficial EMG ({announcements.length} pendiente{announcements.length > 1 ? 's' : ''})
            </p>
            <h2 className="truncate text-lg font-bold">{current.title}</h2>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <Icon
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                sev === 'critical' || sev === 'urgent'
                  ? 'text-rose-600'
                  : sev === 'warning'
                  ? 'text-amber-600'
                  : sev === 'success'
                  ? 'text-emerald-600'
                  : 'text-[#1e3a5f]'
              }`}
            />
            <div className="text-sm leading-relaxed whitespace-pre-line text-slate-700">
              {current.body}
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Publicado: {formatDateTime(current.createdAt)} · Este aviso requiere confirmación de lectura para continuar operando en el portal.
          </p>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleAck}
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0f172a] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1e3a5f] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              {submitting ? 'Confirmando...' : 'Enterado / Confirmar lectura'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
