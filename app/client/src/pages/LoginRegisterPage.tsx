import { useState, type FormEvent } from 'react';
import {
  Truck,
  ShieldCheck,
  FileCheck2,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  UserPlus,
  LogIn,
} from 'lucide-react';
import type { AuthUser } from '../types';
import { apiFetch, setAuth } from '../api';

interface LoginRegisterPageProps {
  onLoginSuccess: (user: AuthUser) => void;
}

const SHOW_DEMO =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO === 'true';

export function LoginRegisterPage({ onLoginSuccess }: LoginRegisterPageProps) {
  const [tab, setTab] = useState<'login' | 'register'>('login');

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Register state
  const [regSupplierId, setRegSupplierId] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regResult, setRegResult] = useState<{
    status: string;
    autoApproved: boolean;
    message: string;
  } | null>(null);

  const performLogin = async (loginEmail: string, loginPassword: string) => {
    setLoginLoading(true);
    setLoginError(null);
    try {
      const resp = await apiFetch<{ token: string; user: AuthUser }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email: loginEmail, password: loginPassword }),
        }
      );
      setAuth(resp.token, resp.user);
      onLoginSuccess(resp.user);
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'Credenciales inválidas.'
      );
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await performLogin(email.trim(), password);
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setRegError(null);
    setRegResult(null);
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,}$/.test(regPassword)) {
      setRegError(
        'La contraseña debe tener mínimo 10 caracteres, incluyendo al menos una mayúscula, una minúscula y un número.'
      );
      return;
    }
    setRegLoading(true);
    try {
      const resp = await apiFetch<{
        status: string;
        autoApproved: boolean;
        message: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: regSupplierId.trim(),
          displayName: regName.trim(),
          email: regEmail.trim(),
          password: regPassword,
        }),
      });
      setRegResult({
        status: resp.status,
        autoApproved: Boolean(resp.autoApproved),
        message:
          resp.message ||
          (resp.autoApproved
            ? 'Tu cuenta fue aprobada automáticamente. Ya puedes iniciar sesión.'
            : 'Tu solicitud quedó pendiente de aprobación por EMG.'),
      });
    } catch (err) {
      setRegError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar tu solicitud de acceso.'
      );
    } finally {
      setRegLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-[#0f172a] lg:grid-cols-2">
      {/* Panel izquierdo corporativo */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0f172a] via-[#1e3a5f] to-[#0f172a] p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-amber-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400 ring-1 ring-amber-400/30">
            <Truck className="h-6 w-6" />
          </div>
          <div>
            <p className="text-lg font-extrabold tracking-tight">EMG Tráfico</p>
            <p className="text-xs font-medium text-slate-300">
              Portal de Proveedores y Transportistas
            </p>
          </div>
        </div>

        <div className="relative space-y-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
            Operación Digital Integrada con Access y SAP
          </span>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight">
            Gestión ágil de contrarrecibos, CFDI 4.0 y expediente documental.
          </h1>
          <p className="max-w-lg text-sm leading-relaxed text-slate-300">
            Centraliza tus embarques, solicitudes de contrarrecibo y precaptura
            CFDI 4.0 vinculada en un solo lugar, con seguimiento en tiempo real
            a tu expediente documental y quejas SLA.
          </p>

          <div className="grid max-w-lg grid-cols-2 gap-4 pt-2">
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <FileCheck2 className="mb-2 h-5 w-5 text-emerald-400" />
              <p className="text-sm font-semibold">Validación CFDI 4.0</p>
              <p className="mt-1 text-xs text-slate-300">
                Lectura automática de XML y bloqueo de UUID duplicado.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <Clock className="mb-2 h-5 w-5 text-amber-400" />
              <p className="text-sm font-semibold">Control SLA</p>
              <p className="mt-1 text-xs text-slate-300">
                Trazabilidad de vigencia documental y quejas formales.
              </p>
            </div>
          </div>
        </div>

        <div className="relative flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          Acceso protegido mediante registro híbrido vinculado al padrón Fleteros EMG.
        </div>
      </div>

      {/* Panel derecho formulario */}
      <div className="flex items-center justify-center bg-slate-50 p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0f172a] text-amber-400">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-bold text-slate-900">
                Portal de Proveedores EMG
              </p>
              <p className="text-xs text-slate-500">Acceso al sistema</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="mb-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTab('login')}
                className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                  tab === 'login'
                    ? 'bg-white text-[#0f172a] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LogIn className="h-3.5 w-3.5" />
                Iniciar Sesión
              </button>
              <button
                type="button"
                onClick={() => setTab('register')}
                className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition ${
                  tab === 'register'
                    ? 'bg-white text-[#0f172a] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Solicitar Acceso
              </button>
            </div>

            {tab === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Bienvenido de nuevo
                  </h2>
                  <p className="text-xs text-slate-500">
                    Ingresa con tu correo registrado en el portal EMG.
                  </p>
                </div>

                {loginError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{loginError}</span>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Correo electrónico
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="correo@proveedor.com"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Contraseña
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loginLoading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f172a] py-2.5 text-sm font-semibold text-white transition hover:bg-[#1e3a5f] disabled:opacity-60"
                >
                  {loginLoading ? 'Validando acceso...' : 'Entrar al Portal'}
                  <ArrowRight className="h-4 w-4" />
                </button>

                {SHOW_DEMO && (
                  <>
                    <div className="relative py-2">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-200" />
                      </div>
                      <div className="relative flex justify-center">
                        <span className="bg-white px-3 text-[11px] font-medium text-slate-400">
                          Accesos demo rápidos
                        </span>
                      </div>
                    </div>

                    <div className="grid gap-2.5">
                      <button
                        type="button"
                        disabled={loginLoading}
                        onClick={() => {
                          setEmail('a.gomez@lacuslogistics.com');
                          setPassword('Proveedor2026!');
                          void performLogin('a.gomez@lacuslogistics.com', 'Proveedor2026!');
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-[#1e3a5f]/25 bg-[#1e3a5f]/5 px-3.5 py-2.5 text-left text-xs font-semibold text-[#1e3a5f] transition hover:bg-[#1e3a5f]/10 disabled:opacity-60"
                      >
                        <span>Demo Proveedor Lacus (400002105)</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={loginLoading}
                        onClick={() => {
                          setEmail('admin@emg.local');
                          setPassword('AdminEMG2026!');
                          void performLogin('admin@emg.local', 'AdminEMG2026!');
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-left text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-60"
                      >
                        <span>Demo Admin EMG</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Solicitar acceso al portal
                  </h2>
                  <p className="text-xs text-slate-500">
                    Si tu correo ya está autorizado en el padrón EMG, se aprobará
                    automáticamente.
                  </p>
                </div>

                {regError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{regError}</span>
                  </div>
                )}

                {regResult && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3 py-3 text-xs ${
                      regResult.autoApproved
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                    }`}
                  >
                    {regResult.autoApproved ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <div>
                      <p className="font-semibold">
                        {regResult.autoApproved
                          ? 'Acceso Auto-Aprobado'
                          : 'Solicitud Pendiente de Aprobación'}
                      </p>
                      <p className="mt-0.5">{regResult.message}</p>
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    ID Proveedor (Fletero EMG)
                  </label>
                  <input
                    type="text"
                    required
                    value={regSupplierId}
                    onChange={(e) => setRegSupplierId(e.target.value)}
                    placeholder="Ej. 400002105"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Nombre completo
                  </label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Ej. Ana Gómez"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Correo electrónico corporativo
                  </label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="usuario@transportes.com"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Contraseña
                  </label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Mínimo 10 caracteres (Aa1...)"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Debe incluir al menos una mayúscula, una minúscula y un número.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={regLoading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1e3a5f] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0f172a] disabled:opacity-60"
                >
                  {regLoading ? 'Enviando solicitud...' : 'Enviar solicitud de acceso'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
