import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowRight, Bell, Box, BrainCircuit, Camera, ChevronDown, CircleGauge, Cloud, Droplets,
  FlaskConical, LayoutDashboard, Maximize2, Play, RotateCcw, Settings, SlidersHorizontal, Sprout, Thermometer, Waves,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useChamber } from '../context/ChamberContext';
import { useDeviceTelemetry } from '../hardware/useDeviceTelemetry';
import { automationDecision } from '../simulation/automation';
import { ANOMALY_CUTOFF, detectAnomaly } from '../simulation/chamberModel';
import type { DemoScenarioId, NavSection, TelemetryPoint } from '../types/chamber';
import { playAlarmPulse } from '../utils/alarmSound';
import { AgentConsole, TrayVision } from './AgentPanels';
import { CanvasErrorBoundary } from './CanvasErrorBoundary';
import { alertTone, clockTime, Empty, EventList, Panel, StatusPill } from './DashboardUi';
import { AlertsPanel, BatchesPanel, ReportsPanel, SettingsPanel } from './OperationsPanels';
import './dashboard.css';

const Twin = lazy(() => import('./ChamberViewport3D').then((module) => ({ default: module.ChamberViewport3D })));
const Hmi = lazy(() => import('./TouchscreenHmiModal').then((module) => ({ default: module.TouchscreenHmiModal })));

const pages = [
  { id: 'overview', label: 'Overview', title: 'Chamber overview', info: 'Environmental telemetry and automation for Chamber 01.', icon: LayoutDashboard },
  { id: 'chamber3d', label: 'Digital twin', title: 'Digital twin', info: 'Explore the cultivation chamber and its simulated equipment.', icon: Box, simulation: true },
  { id: 'technology', label: 'Agent console', title: 'Agent console', info: 'Investigate model flags, forecast the chamber and ask about current conditions.', icon: BrainCircuit },
  { id: 'batches', label: 'Batches', title: 'Cultivation batches', info: 'Track shelf assignments, stage recipes and simulation progress.', icon: FlaskConical, simulation: true },
  { id: 'contamination', label: 'Tray vision', title: 'Tray vision', info: 'Run local image segmentation on a sample or a tray photograph.', icon: Camera },
  { id: 'alerts', label: 'Alerts', title: 'Alerts', info: 'Review active alarms, operator actions and recovered conditions.', icon: Bell, simulation: true },
  { id: 'resources', label: 'Reports', title: 'Reports and maintenance', info: 'Review operations and export telemetry or workflow records.', icon: Activity },
  { id: 'settings', label: 'Settings', title: 'Settings', info: 'Configure the data source and the digital twin.', icon: Settings },
] satisfies Array<{ id: NavSection; label: string; title: string; info: string; icon: typeof Activity; simulation?: boolean }>;

const metrics = [
  { id: 'temperature', title: 'Temperature', unit: '°C', axis: '°C', color: '#168669', icon: Thermometer },
  { id: 'humidity', title: 'Relative humidity', unit: '%', axis: '% RH', color: '#2a77b3', icon: Droplets },
  { id: 'co2', title: 'CO₂ level', unit: 'ppm', axis: 'ppm', color: '#9b6d20', icon: Cloud },
  { id: 'pressureDiffPa', title: 'Chamber pressure', unit: 'Pa', axis: 'Pa', color: '#327b75', icon: Waves },
] as const;

const scenarios: Array<{ id: DemoScenarioId; label: string }> = [
  { id: 'door_breach', label: 'Door breach' },
  { id: 'hepa_degraded', label: 'HEPA degradation' },
  { id: 'water_low', label: 'Low reservoir' },
  { id: 'nominal', label: 'Restore nominal operation' },
];

type ChartReading = Pick<TelemetryPoint, 'time' | 'temperature' | 'humidity' | 'co2' | 'pressureDiffPa'>;

function TwinViewport({ embedded = false }: { embedded?: boolean }) {
  return <div className={embedded ? 'ops-twin-preview' : 'ops-twin-full'}>
    <CanvasErrorBoundary fallbackTitle="3D chamber unavailable">
      <Suspense fallback={<p className="ops-twin-loading">Loading 3D chamber…</p>}>
        <Twin mode={embedded ? 'preview' : 'chamber'} embedded={embedded} />
      </Suspense>
    </CanvasErrorBoundary>
  </div>;
}

function TelemetryPanel({ history, simulation }: { history: ChartReading[]; simulation: boolean }) {
  const [selected, setSelected] = useState<0 | 1 | 2 | 3>(0);
  const metric = metrics[selected];
  return <Panel title="Environmental trends" subtitle={simulation ? 'Recent digital twin readings' : 'Recent validated device packets'}
    action={<div className="ops-segment ops-metric-tabs" aria-label="Chart metric">
      {['Temp', 'RH', 'CO₂', 'ΔP'].map((label, index) => <button key={label} aria-pressed={selected === index} onClick={() => setSelected(index as typeof selected)}>{label}</button>)}
    </div>}>
    {history.length ? <div className="ops-chart" role="img" aria-label={metric.title + ' trend over ' + history.length + ' samples in ' + metric.axis}>
      <ResponsiveContainer width="100%" height="100%" minWidth={1}>
        <AreaChart data={history} margin={{ left: 6, right: 17, top: 12, bottom: 0 }}>
          <defs><linearGradient id="metric-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={metric.color} stopOpacity={0.18} /><stop offset="100%" stopColor={metric.color} stopOpacity={0.015} /></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="#e7eeea" />
          <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#5e736b', fontSize: 10 }} minTickGap={32} tickMargin={10} />
          <YAxis domain={[(min: number) => Math.floor(min - Math.max(1, Math.abs(min) * 0.07)), (max: number) => Math.ceil(max + Math.max(1, Math.abs(max) * 0.07))]} allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#5e736b', fontSize: 10 }} width={39} />
          <Tooltip formatter={(value) => [value + ' ' + metric.axis, metric.title]} contentStyle={{ borderRadius: 8, border: '1px solid #dce9e1', fontSize: 12 }} />
          <Area type="monotone" dataKey={metric.id} name={metric.title} stroke={metric.color} fill="url(#metric-fill)" strokeWidth={2.4} isAnimationActive={false} dot={history.length === 1} />
        </AreaChart>
      </ResponsiveContainer>
    </div> : <Empty>Waiting for valid device readings.</Empty>}
  </Panel>;
}

function ControlPanel({ showConsole, showHmi }: { showConsole: () => void; showHmi: () => void }) {
  const { state, activeStageTarget, setAgentEnabled, toggleDoor, refillWaterTank } = useChamber();
  const automatic = state.agent.enabled && state.controls.autoControlEnabled;
  const decision = automationDecision(state, activeStageTarget);
  const anomaly = detectAnomaly(state.environment, activeStageTarget);
  const hold = automatic && !decision.key.startsWith('recipe');
  const { environment, controls } = state;
  return <Panel title="Automation agent" subtitle="Local controller and anomaly monitor" className="ops-agent-card" action={<span className="ops-agent-icon"><BrainCircuit size={22} /></span>}>
    <div className="ops-agent-body">
      <div className="ops-agent-state">
        <div><StatusPill tone={hold ? 'amber' : automatic ? 'green' : 'muted'}>{automatic ? hold ? 'Interlock active' : 'Automation active' : 'Manual mode'}</StatusPill><h3>{decision.title}</h3><p>{decision.detail}</p></div>
        <button className="ops-switch" type="button" role="switch" aria-label="Recipe automation" aria-checked={automatic} onClick={() => setAgentEnabled(!automatic)}><span /></button>
      </div>
      <div className="ops-agent-metric"><span><Activity size={15} /> Model deviation</span><strong className={anomaly.flagged ? 'warn-text' : ''}>{anomaly.score.toFixed(2)} <small>/ {ANOMALY_CUTOFF.toFixed(2)}</small></strong></div>
      <div className="ops-agent-metric"><span><SlidersHorizontal size={15} /> Ventilation</span><strong>{environment.esp32VentState === 'PURGING_CO2' ? 'CO₂ purge' : controls.hepaBlowerOn ? controls.freshAirInletPct + '% intake' : 'Blower idle'}</strong></div>
      <div className="ops-actions">
        {state.hygiene.doorOpen && <button className="ops-button primary" onClick={() => toggleDoor()}>Close simulated door</button>}
        {environment.waterTankLevelPct <= 2 && <button className="ops-button primary" onClick={refillWaterTank}>Refill simulated tank</button>}
        <button className="ops-button" onClick={showHmi}>Open HMI</button>
        <button className="ops-link" onClick={showConsole}>Agent console <ArrowRight size={15} /></button>
      </div>
    </div>
  </Panel>;
}

function Overview({ device, navigate, openHmi }: {
  device: ReturnType<typeof useDeviceTelemetry>; navigate: (id: NavSection) => void; openHmi: () => void;
}) {
  const { state, activeStageTarget, activeBatch, shelfReadings } = useChamber();
  const simulation = state.operatingMode === 'simulation';
  const packet = device.packet;
  const { environment } = state;
  const display = simulation ? environment : packet && {
    temperature: packet.temperatureC, humidity: packet.humidityPct, co2: packet.co2Ppm,
    pressureDiffPa: packet.pressureDiffPa,
  };
  const labels = simulation ? [
    'Target ' + activeStageTarget.tempTarget + ' °C',
    'Target ' + activeStageTarget.humidityTarget + '% RH',
    'Ventilation threshold ' + activeStageTarget.co2Target + ' ppm',
    state.hygiene.doorOpen ? 'Chamber door open' : 'Chamber door closed',
  ] : metrics.map(() => device.status === 'current' ? 'Validated reading' : device.status === 'stale' ? 'Stale · last valid reading' : 'Waiting for device');
  const history = simulation ? state.telemetryHistory : device.history.map((reading) => ({
    time: clockTime(reading.timestamp), temperature: reading.temperatureC, humidity: reading.humidityPct,
    co2: reading.co2Ppm, pressureDiffPa: reading.pressureDiffPa,
  }));
  const openAlerts = state.alerts.filter((alert) => !alert.resolved);
  const critical = openAlerts.filter((alert) => alert.level === 'CRITICAL').length;
  return <div className="ops-stack">
    <div className="ops-kpis">
      {metrics.map(({ id, title, unit, icon: Icon }, index) => <section className="ops-kpi" key={id}>
        <div className="ops-kpi-label"><span className={'ops-kpi-icon metric-' + index}><Icon size={17} /></span><h2>{title}</h2></div>
        <div className={'ops-kpi-value ' + (!simulation && device.status === 'stale' ? 'ops-stale' : '')}>
          {display ? display[id].toLocaleString('en-IN', { minimumFractionDigits: index === 2 ? 0 : 1, maximumFractionDigits: index === 2 ? 0 : 1 }) : '—'} <span>{unit}</span>
        </div>
        <p>{labels[index]}</p>
      </section>)}
    </div>
    <div className="ops-grid-main">
      <TelemetryPanel history={history} simulation={simulation} />
      {simulation ? <ControlPanel showConsole={() => navigate('technology')} showHmi={openHmi} /> :
        <Panel title="Device health" subtitle={packet?.deviceId ?? 'REST gateway'}>
          <div className="ops-panel-body ops-stack">
            <StatusPill tone={device.status === 'current' ? 'green' : 'amber'}>{device.status === 'current' ? 'Current telemetry' : device.status}</StatusPill>
            <p className="ops-note">{device.message}</p>
            {packet && <div className="ops-readout-grid">
              <div><span>Reservoir</span><strong>{packet.waterLevelPct.toFixed(1)}%</strong></div>
              <div><span>Door status</span><strong>{packet.doorClosed ? 'Closed' : 'Open'}</strong></div>
              <div><span>Airflow</span><strong>{packet.airflowM3h} m³/h</strong></div>
              <div><span>Last valid sample</span><strong>{clockTime(packet.timestamp)}</strong></div>
            </div>}
            <button className="ops-link" onClick={() => navigate('settings')}>Gateway settings <ArrowRight size={16} /></button>
          </div>
        </Panel>}
    </div>
    {simulation && <>
      <div className="ops-grid-main">
        <Panel title="Chamber digital twin" subtitle={'UH-001 · ' + shelfReadings.length + ' shelf zones'} action={<button className="ops-button" onClick={() => navigate('chamber3d')}><Maximize2 size={15} />Open twin</button>}>
          <TwinViewport embedded />
          <div className="ops-twin-caption"><span><span className="ops-dot" /> Simulated chamber</span><span>Drag to orbit · Scroll to zoom</span></div>
        </Panel>
        <div className="ops-stack">
          <Panel title="Active batch" subtitle={activeBatch.id + ' · Shelf ' + (activeBatch.rackIndex + 1)} action={<button className="ops-icon-button" aria-label="Open batch register" onClick={() => navigate('batches')}><ArrowRight size={18} /></button>}>
            <div className="ops-panel-body ops-batch-summary">
              <strong>{activeBatch.name.replace(/ — Shelf \d+$/, '')}</strong>
              <p>{activeStageTarget.name} <span>{activeBatch.growthProgress}%</span></p>
              <progress value={activeBatch.growthProgress} max="100" aria-label="Active batch progress" />
            </div>
          </Panel>
          <Panel title="Open alarms" subtitle={critical ? critical + ' critical condition' + (critical > 1 ? 's' : '') : openAlerts.length + ' awaiting review'} action={<button className="ops-icon-button" aria-label="Open alarm register" onClick={() => navigate('alerts')}><ArrowRight size={18} /></button>}>
            {openAlerts.length ? <ul className="ops-mini-alerts">
              {[...openAlerts].sort((a, b) => Number(b.level === 'CRITICAL') - Number(a.level === 'CRITICAL')).slice(0, 3).map((alert) => <li key={alert.id}>
                <StatusPill tone={alertTone(alert.level)}>{alert.level.toLowerCase()}</StatusPill><span>{alert.title}</span>
              </li>)}
            </ul> : <Empty>No open alarms.</Empty>}
          </Panel>
        </div>
      </div>
      <Panel title="Recent workflow activity" subtitle="Changes recorded by the operator and the chamber loop" action={<button className="ops-link" onClick={() => navigate('technology')}>Full audit <ArrowRight size={15} /></button>}>
        <EventList events={state.agent.journal.slice(0, 5)} />
      </Panel>
    </>}
  </div>;
}

export function ChamberDashboard() {
  const { state, setActiveNav, applyDemoScenario } = useChamber();
  const [hmiOpen, setHmiOpen] = useState(false);
  const [scenario, setScenario] = useState<DemoScenarioId>('door_breach');
  const [scenarioFeedback, setScenarioFeedback] = useState('');
  const simulation = state.operatingMode === 'simulation';
  const endpoint = !simulation && state.deviceConfig.protocol === 'REST Polling' ? state.deviceConfig.endpointUrl : '';
  const device = useDeviceTelemetry(endpoint);
  const page = pages.find((item) => item.id === state.activeNav && (!('simulation' in item) || simulation)) ?? pages[0];
  const alarmCount = state.alerts.filter((alert) => !alert.resolved).length;
  const previousAlerts = useRef(state.alerts);

  useEffect(() => {
    const newAlerts = state.alerts.filter((alert) =>
      !alert.resolved && !previousAlerts.current.some((previous) => previous.id === alert.id)
    );
    previousAlerts.current = state.alerts;
    if (!simulation || !state.controls.audibleAlarmEnabled || state.controls.alarmMuted) return;
    if (newAlerts.some((alert) => alert.level === 'CRITICAL')) playAlarmPulse('CRITICAL');
    else if (newAlerts.some((alert) => alert.level === 'WARNING')) playAlarmPulse('WARNING');
  }, [simulation, state.alerts, state.controls.audibleAlarmEnabled, state.controls.alarmMuted]);

  function navigate(id: NavSection) {
    setActiveNav(id);
    window.scrollTo(0, 0);
  }

  function runScenario() {
    applyDemoScenario(scenario);
    setScenarioFeedback((scenarios.find((item) => item.id === scenario)?.label ?? 'Scenario') + ' applied to the digital twin.');
    if (page.id !== 'overview' && page.id !== 'technology' && page.id !== 'alerts') navigate('overview');
  }

  let content;
  switch (page.id) {
    case 'technology': content = <AgentConsole key={state.operatingMode} packet={device.status === 'current' ? device.packet : null} />; break;
    case 'contamination': content = <TrayVision />; break;
    case 'alerts': content = <AlertsPanel />; break;
    case 'batches': content = <BatchesPanel />; break;
    case 'chamber3d': content = <TwinViewport />; break;
    case 'resources': content = <ReportsPanel device={device} />; break;
    case 'settings': content = <SettingsPanel device={device} />; break;
    default: content = <Overview device={device} navigate={navigate} openHmi={() => setHmiOpen(true)} />;
  }

  return <div className="ops-shell">
    <aside className="ops-sidebar">
      <button className="ops-brand" onClick={() => navigate('overview')}><span className="ops-brand-mark"><Sprout size={23} strokeWidth={2.3} /></span><span>Urban Hyphae<small>Chamber operations</small></span></button>
      <nav className="ops-nav" aria-label="Chamber dashboard">
        {pages.filter((item) => !('simulation' in item) || simulation).map(({ id, label, icon: Icon }) => <button
          key={id} aria-current={page.id === id ? 'page' : undefined} onClick={() => navigate(id)}>
          <Icon size={18} /><span>{label}</span>{id === 'alerts' && alarmCount > 0 && <small>{alarmCount}</small>}
        </button>)}
      </nav>
      <div className="ops-sidebar-foot">
        <span className="ops-side-device"><CircleGauge size={19} /></span>
        <div><strong>Chamber 01</strong><small>{simulation ? 'Local digital twin' : 'Read-only gateway'}</small></div>
      </div>
    </aside>
    <main className="ops-main">
      <header className="ops-topbar">
        <div className="ops-breadcrumb"><span>Chamber 01</span><ArrowDownRight size={14} /><strong>{page.label}</strong></div>
        <div className="ops-topbar-tools">
          <StatusPill tone={simulation ? 'muted' : device.status === 'current' ? 'green' : 'amber'}>{simulation ? 'Simulation' : device.status === 'current' ? 'Live device' : device.status === 'stale' ? 'Stale telemetry' : 'Gateway ' + device.status}</StatusPill>
          {simulation && <button className="ops-icon-button" aria-label="View alerts" onClick={() => navigate('alerts')}><Bell size={19} />{alarmCount > 0 && <i />}</button>}
        </div>
      </header>
      <div className="ops-workspace">
        <div className="ops-page-heading">
          <div><h1>{page.title}</h1><p>{page.info}</p></div>
          {simulation && <div className="ops-scenario">
            <label className="ops-visually-hidden" htmlFor="demo-scenario">Demo scenario</label>
            <div className="ops-select-wrap"><select id="demo-scenario" value={scenario} onChange={(event) => setScenario(event.target.value as DemoScenarioId)}>
              {scenarios.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
            </select><ChevronDown size={15} /></div>
            <button className="ops-button primary" onClick={runScenario}>{scenario === 'nominal' ? <RotateCcw size={15} /> : <Play size={15} />}{scenario === 'nominal' ? 'Restore' : 'Run scenario'}</button>
            <span aria-live="polite" className="ops-visually-hidden">{scenarioFeedback}</span>
          </div>}
        </div>
        {content}
      </div>
    </main>
    {hmiOpen && simulation && <Suspense fallback={<div role="status" className="ops-modal-loading">Loading chamber HMI…</div>}><Hmi open onClose={() => setHmiOpen(false)} /></Suspense>}
  </div>;
}
