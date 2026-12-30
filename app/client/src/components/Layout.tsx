import React, { useState } from 'react';
import {
  LayoutDashboard,
  ReceiptText,
  FileCode2,
  CircleDollarSign,
  FolderCheck,
  AlertOctagon,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Truck,
  Bell,
} from 'lucide-react';
import type { AuthUser, PageKey } from '../types';
import { Badge } from './Badge';

interface LayoutProps {
  user: AuthUser;
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onLogout: () => void;
  pendingAnnouncementsCount?: number;
  overdueComplaintsCount?: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  key: PageKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}> = [
  { key: 'contrarrecibos', label: 'Mis Embarques', icon: ReceiptText },
  { key: 'dashboard', label: 'Resumen', icon: LayoutDashboard },
  { key: 'precapturas', label: 'Precaptura CFDI', icon: FileCode2 },
  { key: 'excedentes', label: 'Excedentes', icon: CircleDollarSign },
  { key: 'expediente', label: 'Expediente', icon: FolderCheck },
  { key: 'quejas', label: 'Quejas y SLA', icon: AlertOctagon },
  { key: 'admin', label: 'Admin EMG', icon: ShieldCheck, adminOnly: true },
];

export function Layout({
  user,
  activePage,
  onNavigate,
  onLogout,
  pendingAnnouncementsCount = 0,
  overdueComplaintsCount = 0,
  children,
}: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === 'emg_admin'
  );

  const roleLabel =
    user.role === 'emg_admin'
      ? 'Admin EMG'
      : user.role === 'provider_admin'
      ? 'Admin Proveedor'
      : 'Usuario Proveedor';

  const currentLabel =
    visibleNav.find((n) => n.key === activePage)?.label || 'Portal de Proveedores';

  const handleSelect = (key: PageKey) => {
    onNavigate(key);
    setSidebarOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Overlay móvil */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Barra lateral fija */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[#0f172a] text-slate-100 transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400 ring-1 ring-amber-400/30">
              <Truck className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-bold tracking-tight text-white">
                EMG Tráfico
              </p>
              <p className="text-[11px] font-medium text-slate-400">
                Portal Proveedores
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Cerrar menú"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="emg-scrollbar flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelect(item.key)}
                className={`group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-[#1e3a5f] text-white shadow-sm ring-1 ring-white/10'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 ${
                      active
                        ? 'text-amber-400'
                        : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  />
                  {item.label}
                </span>
                {item.key === 'quejas' && overdueComplaintsCount > 0 && (
                  <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">
                    {overdueComplaintsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="rounded-xl bg-white/5 p-3">
            <p className="truncate text-xs font-semibold text-white">
              {user.displayName}
            </p>
            <p className="truncate text-[11px] text-slate-400">{user.email}</p>
            {user.supplierId && (
              <p className="mt-1.5 inline-flex items-center rounded-md bg-[#1e3a5f] px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                ID Proveedor: {user.supplierId}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Contenido principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Abrir menú"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-slate-900 sm:text-lg">
                {currentLabel}
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">
                {user.supplierName
                  ? `${user.supplierName} (${user.supplierId})`
                  : 'Administración Central EMG Logística'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {pendingAnnouncementsCount > 0 && (
              <div className="hidden items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200 sm:flex">
                <Bell className="h-3.5 w-3.5" />
                {pendingAnnouncementsCount} aviso{pendingAnnouncementsCount > 1 ? 's' : ''}
              </div>
            )}
            <Badge tone={user.role === 'emg_admin' ? 'amber' : 'navy'}>
              {roleLabel}
            </Badge>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
              title="Salir del portal"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
