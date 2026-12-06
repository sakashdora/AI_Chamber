import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Droplets,
  ExternalLink,
  Lightbulb,
  Lock,
  LogOut,
  ShieldAlert,
  Sprout,
  Wind,
} from 'lucide-react';
import { TRIAL_ACCOUNTS } from '../auth/trialAccounts';
import { useChamber } from '../context/ChamberContext';
import { CanvasErrorBoundary } from './CanvasErrorBoundary';
import { ChamberViewport3D } from './ChamberViewport3D';
import { ContaminationStatusLabel } from './StatusText';

export function ChamberMonitorApp() {
  const {
    state,
    activeBatch,
    activeStageTarget,
    overallHygieneStatus,
    ecosystemSnapshot,
    wsConnected,
    backendConnected,
    auth,
    syncError,
    clearSyncError,
    login,
    logout,
  } = useChamber();

  const [telemetryOpen, setTelemetryOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 768
  );
  const [loginOpen, setLoginOpen] = useState(false);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');
  const [loginErr, setLoginErr] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const env = state.environment;
  const ctrl = state.controls;
  const latestAi = ecosystemSnapshot?.aiDecisionLogs?.[0] ?? null;
  const dataTag = ecosystemSnapshot?.dataSourceTag ?? 'SIMULATED';
  const openAlerts = state.alerts.filter((a) => !a.resolved);

  async function performLogin(user: string, pass: string) {
    setLoginErr('');
    setSigningIn(true);
    try {
      await login(user, pass);
      setLoginOpen(false);
      clearSyncError();
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Sign-in failed.');
      setLoginOpen(true);
    } finally {
      setSigningIn(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    await performLogin(username, password);
  }

  return (
    <div className="relative w-screen h-screen bg-[#0c1116] text-[#eef2f5] overflow-hidden">
      {/* Full-screen preserved 3D Chamber Twin */}
      <CanvasErrorBoundary fallbackTitle="3D Chamber Viewport Unavailable">
        <ChamberViewport3D mode="chamber" />
      </CanvasErrorBoundary>

      {/* Top-Center Shared Ecosystem Bar */}
      <div className="pointer-events-none fixed top-2 right-2 left-2 md:left-1/2 md:right-auto md:-translate-x-1/2 z-30 flex flex-wrap items-center justify-end md:justify-center gap-1.5 md:max-w-[96vw]">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 md:gap-2 border border-[#243442] bg-[#0c141c]/90 backdrop-blur-md px-2.5 md:px-3 py-1 md:py-1.5 text-[10px] md:text-[11px] font-mono-tabular shadow-xl">
          <span
            className={`px-1.5 py-0.5 font-bold ${
              dataTag === 'LIVE_DEVICE'
                ? 'bg-[#133325] text-[#4ade80]'
                : dataTag === 'SIMULATED'
                  ? 'bg-[#2b200e] text-[#fbbf24]'
                  : 'bg-[#361518] text-[#f87171]'
            }`}
          >
            {dataTag === 'SIMULATED'
              ? 'LIVE DIGITAL TWIN'
              : dataTag === 'LIVE_DEVICE'
                ? 'LIVE HARDWARE'
                : 'HARDWARE OFFLINE'}
          </span>

          <span className={wsConnected || backendConnected ? 'text-[#7be0ad]' : 'text-[#f87171]'}>
            {wsConnected ? '● WS SYNC' : backendConnected ? '● HTTP SYNC' : '○ LOCAL'}
          </span>

          {ecosystemSnapshot?.emergencyStop && (
            <span className="bg-[#dc2626] px-1.5 py-0.5 font-bold text-white animate-pulse">
              E-STOP ACTIVE
            </span>
          )}

          {auth ? (
            <span className="inline-flex items-center gap-1.5 text-[#cbd5e1]">
              <Lock className="h-3 w-3 text-[#38b77c]" />
              <span>
                {auth.username} ({auth.role})
              </span>
              <button
                type="button"
                onClick={logout}
                className="text-[#94a3b8] hover:text-white"
                title="Sign out"
              >
                <LogOut className="h-3 w-3" />
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className="inline-flex items-center gap-1 border border-[#2e9e6b]/60 bg-[#13291f] px-2 py-0.5 text-[#7be0ad] hover:bg-[#1a3a2b]"
            >
              <Lock className="h-3 w-3" />
              <span>Admin / Operator Sign In</span>
            </button>
          )}

          <a
            href="/dashboard"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 bg-[#2e9e6b] px-2.5 py-0.5 font-semibold text-[#06120c] hover:bg-[#38b77c]"
          >
            <BrainCircuit className="h-3 w-3" />
            <span>AI Control Dashboard</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Sync / RBAC Notice Banner */}
      {syncError && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 border border-[#b45309] bg-[#2a1c0b]/95 px-3 py-1.5 text-xs text-[#fde68a] shadow-xl">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{syncError}</span>
          {!auth && (
            <button
              type="button"
              onClick={() => setLoginOpen(true)}
              className="bg-[#f59e0b] px-2 py-0.5 text-[11px] font-semibold text-[#1b1204]"
            >
              Sign In
            </button>
          )}
          <button type="button" onClick={clearSyncError} className="text-[#cbd5e1] hover:text-white">
            ×
          </button>
        </div>
      )}

      {/* Left Shared Telemetry, Production & AI Action Card */}
      <div className="pointer-events-auto fixed top-[5.75rem] md:top-16 left-2 md:left-4 z-20 w-[min(335px,calc(100vw-1rem))] border border-[#22303c] bg-[#0d151d]/90 backdrop-blur-md shadow-2xl">
        <button
          type="button"
          onClick={() => setTelemetryOpen((o) => !o)}
          className="w-full flex items-center justify-between px-3 py-2 border-b border-[#1d2a36] text-[11px] font-mono-tabular"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#7be0ad]">
            <Activity className="h-3.5 w-3.5" />
            <span>SHARED TELEMETRY &amp; AI STATE</span>
          </span>
          {telemetryOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        {telemetryOpen && (
          <div className="p-3 space-y-2.5 text-[11px] max-h-[calc(100vh-14rem)] overflow-y-auto">
            {/* Production & Hygiene */}
            <div className="flex items-center justify-between border-b border-[#1b2733] pb-2">
              <div className="flex items-center gap-1.5">
                <Sprout className="h-3.5 w-3.5 text-[#38b77c]" />
                <div>
                  <span className="font-semibold text-white block">{activeStageTarget.shortName}</span>
                  <span className="text-[10px] font-mono-tabular text-[#8ea0b2]">
                    {activeBatch.id} · {activeBatch.growthProgress}%
                  </span>
                </div>
              </div>
              <ContaminationStatusLabel status={overallHygieneStatus} />
            </div>

            {/* Live Sensor Grid */}
            <div className="grid grid-cols-2 gap-1.5 font-mono-tabular text-[10px]">
              <div className="border border-[#1d2a36] bg-[#111b24] px-2 py-1">
                <span className="text-[#7f93a6] block">TEMP / RH</span>
                <strong className="text-[#eef2f5]">
                  {env.temperature.toFixed(1)}°C · {env.humidity.toFixed(1)}%
                </strong>
              </div>
              <div className="border border-[#1d2a36] bg-[#111b24] px-2 py-1">
                <span className="text-[#7f93a6] block">CO₂ / ΔP</span>
                <strong className="text-[#eef2f5]">
                  {env.co2} ppm · +{env.pressureDiffPa.toFixed(1)} Pa
                </strong>
              </div>
              <div className="border border-[#1d2a36] bg-[#111b24] px-2 py-1">
                <span className="text-[#7f93a6] block">SUBSTRATE MOIST / pH</span>
                <strong className="text-[#7be0ad]">
                  {env.substrateMoisture.toFixed(1)}% · pH {env.substratePh.toFixed(2)}
                </strong>
              </div>
              <div className="border border-[#1d2a36] bg-[#111b24] px-2 py-1">
                <span className="text-[#7f93a6] block">WATER / FEED PAN</span>
                <strong className="text-[#93c5fd]">
                  {env.waterTankLevelPct.toFixed(0)}% · {env.feedingPanLevelPct.toFixed(0)}%
                </strong>
              </div>
            </div>

            {/* Active Actuators */}
            <div className="space-y-1 text-[10px] font-mono-tabular">
              <div className="flex items-center justify-between text-[#8ea0b2]">
                <span className="inline-flex items-center gap-1">
                  <Wind className="h-3 w-3" /> Airflow ({env.airflowM3h} m³/h)
                </span>
                <span className="text-[#7be0ad]">{env.esp32VentState}</span>
              </div>
              <div className="flex items-center justify-between text-[#8ea0b2]">
                <span className="inline-flex items-center gap-1">
                  <Droplets className="h-3 w-3" /> Humidifier / Feed
                </span>
                <span className="text-[#93c5fd]">
                  {ctrl.ultrasonicHumidifierOn || ctrl.mistingOn ? 'MIST ON' : 'IDLE'} ·{' '}
                  {ctrl.feedingPumpOn ? 'FEEDING' : 'PAN HOLD'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#8ea0b2]">
                <span className="inline-flex items-center gap-1">
                  <Lightbulb className="h-3 w-3" /> Lights &amp; UV-C
                </span>
                <span className="text-[#f5b65b]">
                  {ctrl.lightingOn ? 'WHT' : '—'} / {ctrl.redLightOn ? '660nm' : '—'} /{' '}
                  {ctrl.uvAirSterilizerOn ? 'UV-AIR' : '—'}
                </span>
              </div>
            </div>

            {/* AI Action Explanation */}
            <div className="border border-[#2e9e6b]/45 bg-[#0f1f18] p-2 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono-tabular">
                <span className="font-bold text-[#7be0ad] inline-flex items-center gap-1">
                  <BrainCircuit className="h-3 w-3" /> AI ACTION ENGINE
                </span>
                <span className="text-[#8ea0b2]">
                  {latestAi
                    ? `${latestAi.provider === 'groq' ? 'Neural AI' : 'Safeguard'} · ${latestAi.hardwareAck}`
                    : 'MONITORING'}
                </span>
              </div>
              {latestAi ? (
                <>
                  <p className="font-semibold text-[#eef2f5] leading-snug">{latestAi.recommendation}</p>
                  <p className="text-[10px] text-[#b4c3d0] leading-snug">{latestAi.explanation}</p>
                </>
              ) : (
                <p className="text-[10px] text-[#b4c3d0]">
                  Connected to shared backend. Live telemetry and AI actuation decisions synchronize across
                  both Chamber and Dashboard.
                </p>
              )}
            </div>

            {openAlerts.length > 0 && (
              <div className="border border-[#7f1d1d] bg-[#2a1215] px-2 py-1.5 text-[10px] text-[#fca5a5] flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {openAlerts.length} active alert(s): {openAlerts[0].title}
                </span>
              </div>
            )}

            {!auth && (
              <div className="border border-[#243442] bg-[#0a1118] p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono-tabular">
                  <span className="font-bold text-[#7be0ad] inline-flex items-center gap-1">
                    <Lock className="h-3 w-3" /> TRIAL SHOWCASE SIGN IN
                  </span>
                  <button
                    type="button"
                    onClick={() => setLoginOpen(true)}
                    className="text-[#94a3b8] hover:text-white underline"
                  >
                    Form
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {TRIAL_ACCOUNTS.map((acct) => (
                    <div
                      key={acct.username}
                      className="flex items-center justify-between gap-2 border border-[#1f2e3c] bg-[#0f1720] px-2 py-1 text-[10px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#e2e8f0]">{acct.roleLabel}</div>
                        <div className="font-mono-tabular text-[#94a3b8] truncate">
                          {acct.username} / {acct.password}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={signingIn}
                        onClick={() => {
                          setUsername(acct.username);
                          setPassword(acct.password);
                          void performLogin(acct.username, acct.password);
                        }}
                        className="shrink-0 bg-[#2e9e6b] px-2 py-1 text-[10px] font-semibold text-[#06120c] hover:bg-[#38b77c] disabled:opacity-50"
                      >
                        Sign In
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sign-in Modal for Operator/Admin Actions */}
      {loginOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Admin and Operator sign in"
        >
          <form
            onSubmit={handleLogin}
            className="w-full max-w-md border border-[#283746] bg-[#0f1720] p-5 space-y-3 shadow-2xl"
          >
            <h2 className="text-sm font-bold text-white">Admin / Operator Sign In</h2>
            <p className="text-xs text-[#94a3b8]">
              Trial showcase accounts sync controls in real time with the AI Dashboard.
            </p>
            <div className="border border-[#243442] bg-[#0a1016] p-2.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#7be0ad]">
                Trial Showcase Credentials
              </div>
              {TRIAL_ACCOUNTS.map((acct) => (
                <div
                  key={acct.username}
                  className="flex items-center justify-between gap-2 border border-[#1d2b38] bg-[#0f1720] p-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-white">
                      {acct.roleLabel}{' '}
                      <span className="font-mono-tabular text-[11px] font-normal text-[#7be0ad]">
                        ({acct.username} / {acct.password})
                      </span>
                    </div>
                    <div className="text-[11px] text-[#94a3b8]">{acct.summary}</div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUsername(acct.username);
                        setPassword(acct.password);
                      }}
                      className="border border-[#2b3b4a] bg-[#16212c] px-2 py-1 text-[11px] text-[#cbd5e1] hover:bg-[#1e2d3b]"
                    >
                      Fill
                    </button>
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => {
                        setUsername(acct.username);
                        setPassword(acct.password);
                        void performLogin(acct.username, acct.password);
                      }}
                      className="bg-[#2e9e6b] px-2 py-1 text-[11px] font-semibold text-[#06120c] hover:bg-[#38b77c] disabled:opacity-50"
                    >
                      Sign In
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {loginErr && <p className="text-xs text-[#f87171]">{loginErr}</p>}
            <label className="block text-xs space-y-1">
              <span className="text-[#94a3b8]">Username</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
                className="w-full border border-[#2b3b4a] bg-[#0a1016] px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="block text-xs space-y-1">
              <span className="text-[#94a3b8]">Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                className="w-full border border-[#2b3b4a] bg-[#0a1016] px-2.5 py-1.5 text-white"
              />
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={signingIn}
                className="bg-[#2e9e6b] px-3 py-1.5 text-xs font-semibold text-[#06120c] hover:bg-[#38b77c] disabled:opacity-50"
              >
                {signingIn ? 'Signing In…' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => setLoginOpen(false)}
                className="border border-[#2b3b4a] px-2.5 py-1.5 text-xs text-[#94a3b8]"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
