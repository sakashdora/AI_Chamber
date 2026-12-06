import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertOctagon,
  Bot,
  Box,
  BrainCircuit,
  Cpu,
  Droplets,
  ExternalLink,
  FlaskConical,
  LayoutDashboard,
  Layers,
  Lock,
  LogOut,
  Menu,
  Moon,
  Play,
  Power,
  ShieldAlert,
  SlidersHorizontal,
  Sprout,
  Sun,
  Thermometer,
  Waves,
  Wind,
  Workflow,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useEcosystemClient, type ExtendedScenarioId } from '../api/ecosystemClient';
import { TRIAL_ACCOUNTS } from '../auth/trialAccounts';
import { getStageTarget } from '../simulation/species';
import { downloadCsvFile } from '../utils/exportCsv';
import {
  AiAssistantPage,
  AiIntelligencePage,
  AutomationControlsPage,
  HardwareManagementPage,
} from './AiPages';
import { FlowchartsPage } from './FlowchartsPage';
import { TrayObservationPage } from './TrayObservationPage';
import { ShowcasePage } from './ShowcasePage';
import { useChamberObservations } from './chamberObservations';
import {
  ContaminationAnomalyPage,
  NutritionSubstratePage,
  ProductionManagementPage,
} from './ProductionPages';
import './dashboardApp.css';

type DashboardPageId =
  | 'overview'
  | 'sensors'
  | 'ai_center'
  | 'controls'
  | 'production'
  | 'nutrition'
  | 'contamination'
  | 'flowcharts'
  | 'hardware'
  | 'assistant'
  | 'trays'
  | 'showcase';

const NAV_ITEMS: Array<{
  id: DashboardPageId;
  num: string;
  label: string;
  title: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'overview',
    num: '01',
    label: 'AI Overview',
    title: 'AI Operations Overview',
    subtitle: 'Chamber health, AI decision loop, live climate KPIs & stage progress',
    icon: LayoutDashboard,
  },
  {
    id: 'sensors',
    num: '02',
    label: 'Live Sensors',
    title: 'Live Sensor Monitoring',
    subtitle: 'Multi-parameter time-series telemetry, shelf zones & calibration timestamps',
    icon: Activity,
  },
  {
    id: 'ai_center',
    num: '03',
    label: 'AI Intelligence',
    title: 'AI Intelligence Center',
    subtitle: 'Configured AI orchestration engine, anomaly baseline & audited decision logs',
    icon: BrainCircuit,
  },
  {
    id: 'controls',
    num: '04',
    label: 'Automation & Controls',
    title: 'Automation & Controls',
    subtitle: 'Safety-interlocked actuator control, operating limits, E-Stop & hardware acks',
    icon: SlidersHorizontal,
  },
  {
    id: 'production',
    num: '05',
    label: 'Production',
    title: 'Production Management',
    subtitle: 'Batches, configurable stage target ranges, playback & harvest tracking',
    icon: FlaskConical,
  },
  {
    id: 'nutrition',
    num: '06',
    label: 'Nutrition & Substrate',
    title: 'Nutrition & Substrate Management',
    subtitle: 'Inventory, NPK/pH telemetry, schedules & human-approved dosing gate',
    icon: Droplets,
  },
  {
    id: 'contamination',
    num: '07',
    label: 'Contamination & Risk',
    title: 'Contamination & Anomaly Detection',
    subtitle: 'Environmental risk alerts, tray vision cues & human-verified inspections',
    icon: ShieldAlert,
  },
  {
    id: 'flowcharts',
    num: '08',
    label: 'Process Flowcharts',
    title: 'Workflow & Process Flowcharts',
    subtitle: '8 interactive technical system workflows with I/O, feedback & error paths',
    icon: Workflow,
  },
  {
    id: 'hardware',
    num: '09',
    label: 'Hardware & Pi',
    title: 'Hardware & Device Management',
    subtitle: 'Raspberry Pi edge status, sensors, actuators, calibration & offline guard',
    icon: Cpu,
  },
  {
    id: 'assistant',
    num: '10',
    label: 'AI Assistant',
    title: 'AI Operations Assistant',
    subtitle: 'Natural-language Q&A grounded strictly in verified backend telemetry & logs',
    icon: Bot,
  },
  {
    id: 'trays',
    num: '11',
    label: 'Tray Observation',
    title: 'Tray Observation',
    subtitle: 'Inspect each shelf in 3D and track its estimated environment',
    icon: Layers,
  },
  {
    id: 'showcase',
    num: '12',
    label: 'Live AI Showcase',
    title: 'Live AI Showcase',
    subtitle: 'Follow AI decisions, safety holds and baseline results in the four-tray simulator',
    icon: Play,
  },
];

const CONDITION_PROFILES: Array<{ id: ExtendedScenarioId; label: string }> = [
  { id: 'humidity_low', label: 'Profile: Low Humidity Recovery (68% RH)' },
  { id: 'co2_spike', label: 'Profile: Elevated CO₂ Purge (1,950 ppm)' },
  { id: 'temp_high', label: 'Profile: Thermal Cooling Response (31.8 °C)' },
  { id: 'door_breach', label: 'Check: Door Access Pressure Loss' },
  { id: 'hepa_degraded', label: 'Check: HEPA ΔP Load Warning' },
  { id: 'water_low', label: 'Check: Low Reservoir Interlock' },
  { id: 'nominal', label: 'Restore Nominal AI Targets' },
];

export function DashboardApp() {
  const client = useEcosystemClient();
  const { snapshot, wsConnected, backendConnected, backendError, auth } = client;
  const observations = useChamberObservations(snapshot, wsConnected);

  const [page, setPage] = useState<DashboardPageId>(() => new URLSearchParams(window.location.search).get('view') === 'showcase' ? 'showcase' : 'overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [selectedScenario, setSelectedScenario] = useState<ExtendedScenarioId>('humidity_low');
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');
  const [loginErr, setLoginErr] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  function runAction(fn: () => Promise<unknown>) {
    fn()
      .then(() => {
        setToast({ kind: 'ok', text: 'Synchronized with shared backend.' });
      })
      .catch((err) => {
        setToast({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Action rejected by backend.',
        });
      });
  }

  async function performLogin(user: string, pass: string) {
    setLoginErr('');
    setSigningIn(true);
    try {
      await client.login(user, pass);
      setLoginOpen(false);
      setToast({ kind: 'ok', text: `Signed in as ${user}.` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      setLoginErr(msg);
      setToast({ kind: 'err', text: msg });
      setLoginOpen(true);
    } finally {
      setSigningIn(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    await performLogin(username, password);
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === page) ?? NAV_ITEMS[0];

  if (!snapshot) {
    return (
      <div className="dash-loading" data-theme={theme}>
        <div className="dash-loading-card">
          <Cpu size={28} />
          <h1>Urban Hyphae AI Control Center</h1>
          <p>{backendError || 'Connecting to shared backend WebSocket & SQLite state…'}</p>
        </div>
      </div>
    );
  }

  const { simulationState: sim, hardwareStatus: hw } = snapshot;
  const env = sim.environment;
  const ctrl = sim.controls;
  const activeBatch = sim.batches.find((b) => b.id === sim.activeBatchId) ?? sim.batches[0];
  const activeStage = getStageTarget(sim.speciesProfiles[activeBatch.speciesId], activeBatch.stage);
  const openAlerts = sim.alerts.filter((a) => !a.resolved);
  const latestDecision = snapshot.aiDecisionLogs[0];
  const isOperator = auth?.role === 'operator' || auth?.role === 'administrator';

  const healthScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        100 -
          openAlerts.filter((a) => a.level === 'CRITICAL').length * 28 -
          openAlerts.filter((a) => a.level === 'WARNING').length * 10 -
          (snapshot.anomalyFlagged ? 12 : 0) -
          (snapshot.emergencyStop ? 40 : 0)
      )
    )
  );

  return (
    <div className="dash-shell" data-theme={theme} data-page={page}>
      <aside className={`dash-sidebar ${mobileNavOpen ? 'is-open' : ''}`}>
        <div className="dash-brand">
          <span className="dash-brand-mark">
            <BrainCircuit size={20} />
          </span>
          <div>
            <strong>URBAN HYPHAE</strong>
            <small>AI CONTROL CENTER</small>
          </div>
          <button
            type="button"
            className="dash-mobile-close"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="dash-nav" aria-label="AI Dashboard Pages">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={page === item.id ? 'page' : undefined}
                onClick={() => {
                  setPage(item.id);
                  setMobileNavOpen(false);
                }}
                className={page === item.id ? 'is-active' : ''}
              >
                <span className="dash-nav-num mono">{item.num}</span>
                <Icon size={16} />
                <span>{item.label}</span>
                {item.id === 'contamination' && openAlerts.length > 0 && (
                  <small className="dash-nav-count">{openAlerts.length}</small>
                )}
              </button>
            );
          })}
        </nav>

        <div className="dash-sidebar-footer">
          <a href="/chamber" target="_blank" rel="noreferrer" className="dash-chamber-link">
            <Box size={16} />
            <span>Open 3D Chamber (App A)</span>
            <ExternalLink size={13} />
          </a>
        </div>
      </aside>

      <main className="dash-main">
        <header className="dash-topbar">
          <div className="dash-top-status">
            <button
              type="button"
              className="dash-btn small dash-mobile-menu-btn"
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((o) => !o)}
            >
              <Menu size={15} />
              <span>Menu</span>
            </button>
            <span
              className={`dash-badge ${
                snapshot.dataSourceTag === 'LIVE_DEVICE'
                  ? 'green'
                  : snapshot.dataSourceTag === 'SIMULATED'
                    ? 'amber'
                    : 'red'
              }`}
            >
              {snapshot.dataSourceTag === 'SIMULATED'
                ? 'LIVE CHAMBER STREAM · DIGITAL TWIN'
                : snapshot.dataSourceTag === 'LIVE_DEVICE'
                  ? 'LIVE HARDWARE (RASPBERRY PI)'
                  : 'HARDWARE OFFLINE (LAST KNOWN)'}
            </span>
            <span className={`dash-badge ${wsConnected || backendConnected ? 'green' : 'red'}`}>
              {wsConnected ? 'WS SYNC LIVE' : backendConnected ? 'HTTP SYNC LIVE' : 'RECONNECTING'}
            </span>
            <span className="dash-badge green mono">
              {snapshot.activeAiProvider === 'groq' ? 'AI ENGINE: CONFIGURED' : 'AI: SAFEGUARD'}
            </span>
          </div>

          <div className="dash-top-actions">
            <button
              type="button"
              className="dash-btn small"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle industrial theme"
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>

            {auth ? (
              <div className="dash-auth-pill">
                <Lock size={13} />
                <span>
                  {auth.displayName} ({auth.role})
                </span>
                <button
                  type="button"
                  onClick={client.logout}
                  className="dash-icon-btn"
                  title="Sign out"
                >
                  <LogOut size={13} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="dash-btn small primary"
                onClick={() => setLoginOpen(true)}
              >
                <Lock size={13} /> Sign In (Admin / Operator)
              </button>
            )}

            <button
              type="button"
              className="dash-btn small danger"
              disabled={!isOperator || snapshot.emergencyStop}
              onClick={() =>
                runAction(() =>
                  client.triggerEmergencyStop(true, 'Topbar Emergency Stop activated')
                )
              }
            >
              <Power size={14} /> {snapshot.emergencyStop ? 'E-STOP ACTIVE' : 'E-STOP'}
            </button>
          </div>
        </header>

        {!auth && (
          <div className="dash-trial-strip">
            <div className="dash-trial-label">
              <Lock size={14} />
              <span>
                <strong>Trial Showcase Access:</strong> Choose a role to unlock live chamber controls
                and RBAC actions
              </span>
            </div>
            <div className="dash-trial-actions">
              {TRIAL_ACCOUNTS.map((acct) => (
                <button
                  key={acct.username}
                  type="button"
                  className="dash-btn small"
                  disabled={signingIn}
                  onClick={() => {
                    setUsername(acct.username);
                    setPassword(acct.password);
                    void performLogin(acct.username, acct.password);
                  }}
                >
                  <span>
                    Sign in as <strong>{acct.roleLabel}</strong>
                  </span>
                  <code className="mono">
                    {acct.username} / {acct.password}
                  </code>
                </button>
              ))}
            </div>
          </div>
        )}

        {snapshot.emergencyStop && (
          <div className="dash-alert-strip danger">
            <AlertOctagon size={18} />
            <span>
              <strong>MASTER EMERGENCY STOP ACTIVE:</strong> All chamber outputs are locked OFF (
              {snapshot.emergencyStopReason}). Go to Automation &amp; Controls as Administrator to
              reset.
            </span>
          </div>
        )}

        {toast && (
          <div className={`dash-toast ${toast.kind}`} role="status">
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)}>
              Dismiss
            </button>
          </div>
        )}

        <div className="dash-content">
          <div className="dash-page-head">
            <div>
              <h1>{activeNav.title}</h1>
              <p>{activeNav.subtitle}</p>
            </div>

            {sim.operatingMode === 'simulation' && page !== 'showcase' && (
              <div className="dash-demo-bar">
                <select
                  aria-label="Select condition profile"
                  value={selectedScenario}
                  onChange={(e) => setSelectedScenario(e.target.value as ExtendedScenarioId)}
                >
                  {CONDITION_PROFILES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="dash-btn primary"
                  disabled={!isOperator}
                  title={isOperator ? 'Apply environmental condition profile' : 'Sign in as Operator or Admin'}
                  onClick={() => runAction(() => client.runScenario(selectedScenario))}
                >
                  <Play size={14} /> Apply Profile
                </button>
              </div>
            )}
          </div>

          {/* PAGE 1: AI OVERVIEW */}
          {page === 'overview' && (
            <div className="dash-stack">
              <div className="dash-kpi-grid">
                <article className="dash-kpi-card">
                  <span>
                    <Thermometer size={14} /> Temperature
                  </span>
                  <strong className="mono">{env.temperature.toFixed(1)} °C</strong>
                  <small>
                    Target {activeStage.tempTarget}°C ({activeStage.tempMin}–{activeStage.tempMax}°C)
                  </small>
                </article>
                <article className="dash-kpi-card">
                  <span>
                    <Droplets size={14} /> Relative Humidity
                  </span>
                  <strong className="mono">{env.humidity.toFixed(1)} %</strong>
                  <small>
                    Target {activeStage.humidityTarget}% ({activeStage.humidityMin}–{activeStage.humidityMax}%)
                  </small>
                </article>
                <article className="dash-kpi-card">
                  <span>
                    <Wind size={14} /> CO₂ Concentration
                  </span>
                  <strong className="mono">{env.co2} ppm</strong>
                  <small>
                    Target {activeStage.co2Target} ppm · Max {activeStage.co2Max} ppm
                  </small>
                </article>
                <article className="dash-kpi-card">
                  <span>
                    <Waves size={14} /> Positive Pressure &amp; Health
                  </span>
                  <strong className="mono">
                    +{env.pressureDiffPa.toFixed(1)} Pa · {healthScore}/100
                  </strong>
                  <small>
                    HEPA ΔP {env.hepaFilterDpPa} Pa · Door {sim.hygiene.doorOpen ? 'OPEN' : 'SEALED'}
                  </small>
                </article>
              </div>

              <div className="dash-grid-two">
                <section className="dash-panel">
                  <div className="dash-panel-head">
                    <div>
                      <h2>Live Chamber Trend ({snapshot.dataSourceTag})</h2>
                      <p>Synchronized 3-second telemetry buffer shared with 3D Twin</p>
                    </div>
                  </div>
                  <div className="dash-chart">
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart data={sim.telemetryHistory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Area
                          type="monotone"
                          dataKey="humidity"
                          name="RH %"
                          stroke="#38bdf8"
                          fill="#38bdf822"
                          isAnimationActive={false}
                        />
                        <Area
                          type="monotone"
                          dataKey="temperature"
                          name="Temp °C"
                          stroke="#34d399"
                          fill="#34d39922"
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="dash-panel">
                  <div className="dash-panel-head">
                    <div>
                      <h2>Latest AI Decision &amp; Hardware State</h2>
                      <p>Controller: {hw.controllerId} ({hw.connectionStatus})</p>
                    </div>
                    <button
                      type="button"
                      className="dash-btn small primary"
                      disabled={!isOperator}
                      onClick={() =>
                        runAction(() => client.runAiAnalysis('Overview Quick Check', true))
                      }
                    >
                      Run AI Check
                    </button>
                  </div>

                  {latestDecision ? (
                    <div className="dash-stack-sm">
                      <div className="dash-btn-row">
                        <span className="dash-badge green">
                          {latestDecision.provider === 'groq' ? 'Neural AI Engine' : 'Deterministic Safeguard'}
                        </span>
                        <span className="dash-badge muted">{latestDecision.safetyStatus}</span>
                        <span className="dash-badge green">{latestDecision.hardwareAck}</span>
                      </div>
                      <strong>{latestDecision.recommendation}</strong>
                      <p className="dash-small">{latestDecision.explanation}</p>
                      <small className="mono dash-muted">
                        Observed: {latestDecision.observedResult}
                      </small>
                    </div>
                  ) : (
                    <p className="dash-empty">
                      AI orchestration engine is active. Click Run AI Check to inspect the latest
                      autonomous verification trace.
                    </p>
                  )}

                  <div className="dash-subbox dash-mt-md">
                    <div className="dash-panel-head">
                      <h4>
                        <Sprout size={14} /> AI-Managed Production Lifecycle
                      </h4>
                      <span className={`dash-badge ${sim.isPlayingGrowth ? 'green' : 'muted'}`}>
                        {sim.isPlayingGrowth ? 'AUTONOMOUS GROWTH ACTIVE' : 'STAGE HOLD'}
                      </span>
                    </div>
                    <div className="dash-kv-grid">
                      <div>
                        <span>Active Batch &amp; Stage</span>
                        <strong>
                          {activeBatch.id} · Stage {activeStage.stage}: {activeStage.shortName} (
                          {activeBatch.growthProgress}%)
                        </strong>
                      </div>
                      <div>
                        <span>Active Actuators</span>
                        <strong className="mono">
                          {[
                            ctrl.ultrasonicHumidifierOn && 'Humidifier',
                            ctrl.heatingOn && 'Heat',
                            ctrl.coolingOn && 'Cool',
                            ctrl.exhaustFanOn && 'Exhaust',
                            ctrl.hepaBlowerOn && 'HEPA',
                            ctrl.uvAirSterilizerOn && 'UV-C Air',
                          ]
                            .filter(Boolean)
                            .join(', ') || 'All Idle'}
                        </strong>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* PAGE 2: LIVE SENSOR MONITORING */}
          {page === 'sensors' && (
            <div className="dash-stack">
              <div className="dash-grid-two">
                <section className="dash-panel">
                  <div className="dash-panel-head">
                    <div>
                      <h2>Temperature &amp; Relative Humidity</h2>
                      <p>Last sample: {new Date(snapshot.serverTimestamp).toLocaleTimeString()}</p>
                    </div>
                    <button
                      type="button"
                      className="dash-btn small"
                      onClick={() =>
                        downloadCsvFile(
                          'chamber-sensor-history.csv',
                          ['Timestamp', 'Temp_C', 'RH_Pct', 'CO2_ppm', 'Pressure_Pa', 'HEPA_dP_Pa', 'Airflow_m3h'],
                          sim.dataLogger.map((r) => [
                            r.timestamp,
                            r.tempC,
                            r.rhPct,
                            r.co2Ppm,
                            r.chamberDpPa,
                            r.hepaDpPa,
                            r.airflowM3h,
                          ])
                        )
                      }
                    >
                      Export CSV
                    </button>
                  </div>
                  <div className="dash-chart">
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart data={sim.telemetryHistory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Area type="monotone" dataKey="temperature" stroke="#34d399" fill="#34d39922" isAnimationActive={false} />
                        <Area type="monotone" dataKey="humidity" stroke="#38bdf8" fill="#38bdf822" isAnimationActive={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="dash-panel">
                  <div className="dash-panel-head">
                    <div>
                      <h2>CO₂ (ppm) &amp; Differential Pressure (Pa)</h2>
                      <p>NDIR CO₂ + SDP810 positive containment tracking</p>
                    </div>
                  </div>
                  <div className="dash-chart">
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart data={sim.telemetryHistory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Area type="monotone" dataKey="co2" stroke="#f59e0b" fill="#f59e0b22" isAnimationActive={false} />
                        <Area type="monotone" dataKey="pressureDiffPa" stroke="#a78bfa" fill="#a78bfa22" isAnimationActive={false} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              </div>

              <section className="dash-panel">
                <div className="dash-panel-head">
                  <div>
                    <h2>Per-Shelf Microclimate &amp; Substrate Sensors</h2>
                    <p>Spatial readings across all active shelf levels ({sim.viewport.chamberModel})</p>
                  </div>
                </div>
                <div className="dash-table-wrap">
                  <table className="dash-table">
                    <thead>
                      <tr>
                        <th>Shelf Zone</th>
                        <th>Sensor Nodes</th>
                        <th>Temp (°C)</th>
                        <th>RH (%)</th>
                        <th>CO₂ (ppm)</th>
                        <th>Airflow (m/s)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.shelfReadings.map((r) => (
                        <tr key={r.level}>
                          <td><strong>{r.label}</strong></td>
                          <td className="mono">{r.sensorIds}</td>
                          <td className="mono">{r.temperatureC.toFixed(1)}</td>
                          <td className="mono">{r.humidityPct.toFixed(1)}</td>
                          <td className="mono">{r.co2Ppm}</td>
                          <td className="mono">{r.airflowMs.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {page === 'ai_center' && (
            <AiIntelligencePage
              snapshot={snapshot}
              auth={auth}
              onRunAiAnalysis={client.runAiAnalysis}
              onSetAiConfig={client.setAiConfig}
              runAction={runAction}
            />
          )}

          {page === 'controls' && (
            <AutomationControlsPage
              snapshot={snapshot}
              client={client}
              changes={observations.changes}
              onOpenTrays={() => setPage('trays')}
              auth={auth}
              onSendControl={client.sendControl}
              onEmergencyStop={client.triggerEmergencyStop}
              onToggleDoor={client.toggleDoor}
              onRefillReservoir={client.refillReservoir}
              runAction={runAction}
            />
          )}

          {page === 'trays' && <TrayObservationPage snapshot={snapshot} client={client} samples={observations.samples} />}
          {page === 'showcase' && <ShowcasePage client={client} />}

          {page === 'production' && (
            <ProductionManagementPage
              snapshot={snapshot}
              auth={auth}
              onSetActiveBatch={client.setActiveBatch}
              onCreateBatch={client.createBatch}
              onSetBatchProgress={client.setBatchProgress}
              onTogglePlayback={client.togglePlayback}
              onIsolateBatch={client.isolateBatch}
              onHarvestBatch={client.harvestBatch}
              onUpdateStageTarget={client.updateStageTarget}
              runAction={runAction}
            />
          )}

          {page === 'nutrition' && (
            <NutritionSubstratePage
              snapshot={snapshot}
              auth={auth}
              onDispenseNutrient={client.dispenseNutrient}
              onRefillReservoir={client.refillReservoir}
              runAction={runAction}
            />
          )}

          {page === 'contamination' && (
            <ContaminationAnomalyPage
              snapshot={snapshot}
              auth={auth}
              onRecordInspection={client.recordInspection}
              onAckAlert={client.ackAlert}
              onResolveAlert={client.resolveAlert}
              runAction={runAction}
            />
          )}

          {page === 'flowcharts' && <FlowchartsPage snapshot={snapshot} />}

          {page === 'hardware' && (
            <HardwareManagementPage
              snapshot={snapshot}
              auth={auth}
              onSetOperatingMode={client.setOperatingMode}
              runAction={runAction}
            />
          )}

          {page === 'assistant' && (
            <AiAssistantPage snapshot={snapshot} onAsk={client.askAiAssistant} />
          )}
        </div>
      </main>

      {loginOpen && (
        <div className="dash-modal-backdrop" role="dialog" aria-modal="true" aria-label="Sign in">
          <form className="dash-modal" onSubmit={handleLogin}>
            <h2>Admin / Operator Sign In</h2>
            <p>
              Commands, E-Stop resets, mode switching, and nutrient dosing are protected by backend
              RBAC. Select a trial showcase account below or enter credentials manually.
            </p>
            <div className="dash-trial-box">
              <div className="dash-trial-box-title">Trial Showcase Credentials</div>
              {TRIAL_ACCOUNTS.map((acct) => (
                <div key={acct.username} className="dash-trial-row">
                  <div className="dash-trial-row-info">
                    <strong>
                      {acct.roleLabel}{' '}
                      <code className="mono">
                        ({acct.username} / {acct.password})
                      </code>
                    </strong>
                    <small>{acct.summary}</small>
                  </div>
                  <div className="dash-trial-row-btns">
                    <button
                      type="button"
                      className="dash-btn small"
                      onClick={() => {
                        setUsername(acct.username);
                        setPassword(acct.password);
                      }}
                    >
                      Fill
                    </button>
                    <button
                      type="button"
                      className="dash-btn small primary"
                      disabled={signingIn}
                      onClick={() => {
                        setUsername(acct.username);
                        setPassword(acct.password);
                        void performLogin(acct.username, acct.password);
                      }}
                    >
                      Sign In
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {loginErr && <p className="dash-err">{loginErr}</p>}
            <label className="dash-field">
              <span>Username</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label className="dash-field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <div className="dash-btn-row">
              <button type="submit" className="dash-btn primary" disabled={signingIn}>
                {signingIn ? 'Signing In…' : 'Sign In'}
              </button>
              <button type="button" className="dash-btn" onClick={() => setLoginOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
