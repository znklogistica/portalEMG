import { useCallback, useEffect, useState } from 'react';
import {
  PROVIDER_DEFAULT_POSITIONS,
  PROVIDER_POSITION_IDS,
  type Announcement,
  type AuthUser,
  type DashboardData,
  type PageKey,
  type PositionCatalogItem,
} from './types';
import { apiFetch, asArray, clearAuth, getStoredUser, getToken } from './api';
import { Layout } from './components/Layout';
import { AnnouncementModal } from './components/AnnouncementModal';
import { LoginRegisterPage } from './pages/LoginRegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { ContrarrecibosPage } from './pages/ContrarrecibosPage';
import { PrecapturaPage } from './pages/PrecapturaPage';
import { ExcedentesPage } from './pages/ExcedentesPage';
import { ExpedientePage } from './pages/ExpedientePage';
import { QuejasPage } from './pages/QuejasPage';
import { AdminPanelPage } from './pages/AdminPanelPage';

const DEFAULT_POSITIONS: PositionCatalogItem[] = PROVIDER_DEFAULT_POSITIONS;

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => {
    const token = getToken();
    return token ? getStoredUser<AuthUser>() : null;
  });
  const [activePage, setActivePage] = useState<PageKey>(() => {
    const stored = getToken() ? getStoredUser<AuthUser>() : null;
    return stored?.role === 'emg_admin' ? 'admin' : 'contrarrecibos';
  });

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [positionsCatalog, setPositionsCatalog] =
    useState<PositionCatalogItem[]>(DEFAULT_POSITIONS);
  const [pendingAnnouncements, setPendingAnnouncements] = useState<Announcement[]>([]);

  const handleLogout = useCallback(() => {
    clearAuth();
    setUser(null);
    setDashboard(null);
    setPendingAnnouncements([]);
    setActivePage('dashboard');
  }, []);

  const loadPortalContext = useCallback(async () => {
    if (!getToken()) return;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const [dash, catalogs, anns] = await Promise.all([
        apiFetch<DashboardData>('/api/portal/dashboard'),
        apiFetch<unknown>('/api/portal/catalogs').catch(() => null),
        apiFetch<unknown>('/api/portal/announcements').catch(() => null),
      ]);

      setDashboard(dash);

      if (catalogs && typeof catalogs === 'object') {
        const obj = catalogs as Record<string, unknown>;
        const list = asArray<PositionCatalogItem>(
          obj.positions || catalogs
        ).filter((p) =>
          (PROVIDER_POSITION_IDS as readonly number[]).includes(Number(p.id))
        );
        if (list.length > 0) {
          setPositionsCatalog(list);
        }
      }

      const pendingFromDash = Array.isArray(dash.pendingAckAnnouncements)
        ? dash.pendingAckAnnouncements
        : [];
      if (pendingFromDash.length > 0) {
        setPendingAnnouncements(pendingFromDash);
      } else if (anns) {
        const allAnns = asArray<Announcement>(anns, 'announcements');
        setPendingAnnouncements(
          allAnns.filter((a) => a.active && a.requireAck && !a.acknowledged && !a.acked)
        );
      } else {
        setPendingAnnouncements([]);
      }
    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 401) {
        handleLogout();
        return;
      }
      setDashboardError(
        err instanceof Error ? err.message : 'No se pudo cargar el portal.'
      );
    } finally {
      setDashboardLoading(false);
    }
  }, [handleLogout]);

  useEffect(() => {
    if (user) {
      void loadPortalContext();
    }
  }, [user, loadPortalContext]);

  const handleLoginSuccess = (loggedUser: AuthUser) => {
    setUser(loggedUser);
    setActivePage(loggedUser.role === 'emg_admin' ? 'admin' : 'contrarrecibos');
  };

  const handleAnnouncementAcked = (id: string) => {
    setPendingAnnouncements((prev) => prev.filter((a) => a.id !== id));
  };

  if (!user) {
    return <LoginRegisterPage onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <>
      <AnnouncementModal
        announcements={pendingAnnouncements}
        onAcknowledged={handleAnnouncementAcked}
      />
      <Layout
        user={user}
        activePage={activePage}
        onNavigate={setActivePage}
        onLogout={handleLogout}
        pendingAnnouncementsCount={pendingAnnouncements.length}
        overdueComplaintsCount={dashboard?.complaintsAlert.overdueCount || 0}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            data={dashboard}
            loading={dashboardLoading}
            error={dashboardError}
            onRefresh={() => void loadPortalContext()}
            onNavigate={setActivePage}
          />
        )}
        {activePage === 'contrarrecibos' && (
          <ContrarrecibosPage
            defaultEmail={user.email}
            dashboard={dashboard}
            positionsCatalog={positionsCatalog}
            onDataChanged={() => void loadPortalContext()}
          />
        )}
        {activePage === 'precapturas' && (
          <PrecapturaPage
            positionsCatalog={positionsCatalog}
            onDataChanged={() => void loadPortalContext()}
          />
        )}
        {activePage === 'excedentes' && (
          <ExcedentesPage
            positionsCatalog={positionsCatalog}
            onDataChanged={() => void loadPortalContext()}
          />
        )}
        {activePage === 'expediente' && (
          <ExpedientePage
            dashboard={dashboard}
            onDataChanged={() => void loadPortalContext()}
          />
        )}
        {activePage === 'quejas' && (
          <QuejasPage onDataChanged={() => void loadPortalContext()} />
        )}
        {activePage === 'admin' && user.role === 'emg_admin' && (
          <AdminPanelPage />
        )}
      </Layout>
    </>
  );
}
