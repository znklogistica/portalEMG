import React from 'react';

type BadgeTone = 'slate' | 'emerald' | 'amber' | 'rose' | 'blue' | 'navy';

const TONE_CLASSES: Record<BadgeTone, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
  blue: 'bg-sky-50 text-sky-700 border-sky-200',
  navy: 'bg-[#1e3a5f]/10 text-[#1e3a5f] border-[#1e3a5f]/20',
};

export function Badge({
  children,
  tone = 'slate',
  className = '',
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function statusTone(status?: string): BadgeTone {
  const s = (status || '').toUpperCase();
  if (
    s.includes('APROB') ||
    s.includes('VIGENTE') ||
    s.includes('CERRAD') ||
    s.includes('RESUELT') ||
    s.includes('ASIGNAD') ||
    s.includes('ACTIVE') ||
    s.includes('COMPLET') ||
    s.includes('SYNC') ||
    s.includes('OK') ||
    s === 'PAGADA' ||
    s === 'PAGADO'
  ) {
    return 'emerald';
  }
  if (
    s.includes('RECHAZ') ||
    s.includes('VENCID') ||
    s.includes('ERROR') ||
    s.includes('URGENT') ||
    s.includes('CANCEL') ||
    s.includes('DISAB') ||
    s.includes('BLOQUE')
  ) {
    return 'rose';
  }
  if (
    s.includes('POR_VENCER') ||
    s.includes('PEND') ||
    s.includes('REVISION') ||
    s.includes('REVISIÓN') ||
    s.includes('PROCESO') ||
    s.includes('WARN') ||
    s.includes('OBSERV') ||
    s.includes('ABIERT')
  ) {
    return 'amber';
  }
  if (s.includes('INFO') || s.includes('RECIB') || s.includes('ENVIAD')) {
    return 'blue';
  }
  return 'slate';
}
