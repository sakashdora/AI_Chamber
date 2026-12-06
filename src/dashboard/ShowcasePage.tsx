import { lazy, Suspense, useEffect, useState } from 'react';
import { Activity, AlertTriangle, Crosshair, DoorOpen, Droplets, Pause, Play, Repeat2, RotateCcw, ShieldCheck } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { useEcosystemClient } from '../api/ecosystemClient';
import { CanvasErrorBoundary } from '../components/CanvasErrorBoundary';
import type { ChamberEquipmentFocus } from '../components/ChamberViewport3D';
import type { ShowcaseFrame, ShowcaseScene, ShowcaseScore, ShowcaseUpdate } from '../types/showcase';
import { actionReference, equipmentDescription } from './chamberObservations';
import './showcase.css';

const AutomationChamber = lazy(() => import('./AutomationChamber'));
const SCENES = [
  { id: 'humidity', name: 'Humidity recovery', icon: Droplets },
  { id: 'door', name: 'Door safety hold', icon: DoorOpen },
] as const;

type Playback = 'live' | 'paused' | 'replay';

async function readRun(response: Response): Promise<ShowcaseUpdate> {
  const data = await response.json() as ShowcaseUpdate;
  if (!response.ok) throw new Error(data.error || 'Could not connect to the showcase.');
  return data;
}

export function ShowcasePage({ client }: { client: ReturnType<typeof useEcosystemClient> }) {
  const [run, setRun] = useState<ShowcaseUpdate>();
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [playback, setPlayback] = useState<Playback>('live');
  const [position, setPosition] = useState(0);
  const [locate, setLocate] = useState(0);
  const frames = run?.frames ?? [];
  const visibleIndex = playback === 'live' ? frames.length - 1 : Math.min(position, frames.length - 1);
  const frame = frames[visibleIndex];
  const activeScene = frame?.scene ?? 'humidity';
  const sceneStart = frames.findIndex((entry) => entry.scene === activeScene);
  const doorStart = frames.findIndex((entry) => entry.scene === 'door');
  const sceneEnd = activeScene === 'humidity' && doorStart >= 0 ? doorStart - 1 : frames.length - 1;

  useEffect(() => {
    if (!run || run.status !== 'running') return;
    const controller = new AbortController();
    let timer: number;
    let cursor = run.cursor;
    const id = run.id;
    async function poll() {
      try {
        const response = await fetch(`/api/showcase/${id}?after=${cursor}`, { cache: 'no-store', signal: controller.signal });
        if (response.status === 404) {
          setRun((current) => current?.id === id ? { ...current, status: 'failed', error: 'The run expired. Start a new run.' } : current);
          return;
        }
        const update = await readRun(response);
        if (controller.signal.aborted) return;
        cursor = update.cursor;
        setProblem(undefined);
        setRun((current) => current?.id === id
          ? { ...current, ...update, initial: current.initial, frames: [...current.frames, ...update.frames] }
          : current);
        if (update.status !== 'running') return;
      } catch {
        if (controller.signal.aborted) return;
        setProblem('Telemetry interrupted. Showing the last recorded frame.');
      }
      timer = window.setTimeout(poll, 500);
    }
    timer = window.setTimeout(poll, 400);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [run?.id, run?.status]);

  useEffect(() => {
    if (playback !== 'replay') return;
    if (position >= sceneEnd) {
      setPlayback('paused');
      return;
    }
    const next = frames[position + 1];
    const event = next && frames[position]?.elapsed === next.elapsed;
    const timer = window.setTimeout(() => setPosition(position + 1), event ? 720 : 290);
    return () => window.clearTimeout(timer);
  }, [playback, position, sceneEnd]);

  async function startRun() {
    setStarting(true);
    setProblem(undefined);
    try {
      const response = await fetch('/api/showcase', { method: 'POST' });
      const started = await readRun(response);
      setPlayback('live');
      setPosition(0);
      setLocate(0);
      setRun(started);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Could not start the simulator.');
    } finally {
      setStarting(false);
    }
  }

  function selectScene(scene: ShowcaseScene) {
    const index = frames.findIndex((item) => item.scene === scene);
    if (index < 0) return;
    setPosition(index);
    setPlayback('paused');
  }

  const focus = frame ? focusFor(frame) : undefined;
  const initial = run?.initial;
  const snapshot = initial && frame ? {
    ...initial, serverTimestamp: frame.timestamp, shelfReadings: frame.shelves,
    aiDecisionLogs: frame.decision ? [frame.decision] : [], commandHistory: frame.command ? [frame.command] : [],
    simulationState: {
      ...initial.simulationState, simTimeSec: frame.elapsed, environment: frame.environment, controls: frame.controls,
      alerts: frame.alerts, hygiene: { ...initial.simulationState.hygiene, doorOpen: frame.doorOpen, doorOpenSinceSec: frame.doorOpenSinceSec },
    },
  } : undefined;
  const event = frames.slice(Math.max(0, sceneStart), visibleIndex + 1).reverse().find((entry) => entry.event)?.event;

  return (
    <div className="dash-stack showcase">
      <section className="dash-panel showcase-toolbar" aria-label="Showcase playback">
        <div className="showcase-run-label">
          <span className="dash-badge amber">Isolated simulation</span>
          {run && <small>Run {run.id.slice(0, 8).toUpperCase()} · {run.status === 'complete' ? 'Complete' : run.status === 'failed' ? 'Stopped' : 'Recording'}</small>}
        </div>
        <div className="dash-btn-row">
          {run && frame && <>
            {playback === 'paused' ? (
              <button type="button" className="dash-btn" onClick={() => setPlayback('live')}><Play size={15} /> Follow live</button>
            ) : (
              <button type="button" className="dash-btn" onClick={() => { setPosition(visibleIndex); setPlayback('paused'); }}><Pause size={15} /> Pause</button>
            )}
            <button type="button" className="dash-btn" onClick={() => { setPosition(sceneStart); setPlayback('replay'); }}>
              <Repeat2 size={15} /> Replay scene
            </button>
          </>}
          <button type="button" className="dash-btn primary" disabled={starting || run?.status === 'running'} onClick={() => void startRun()}>
            {run ? <RotateCcw size={15} /> : <Play size={15} />}
            {starting ? 'Starting…' : run ? 'Run again' : 'Start showcase'}
          </button>
        </div>
      </section>

      {(problem || run?.error) && <p className="dash-alert-strip danger" role="status"><AlertTriangle size={16} />{problem ?? run?.error}</p>}

      {!frame && <section className="dash-panel showcase-start">
        <h2>Follow an AI decision from sensor to equipment</h2>
        <p>Watch the four-tray chamber recover from low humidity, then see how safety holds outputs when the door opens.</p>
        <div className="showcase-scene-grid">
          {SCENES.map(({ id, name, icon: Icon }) => <div key={id}><Icon size={20} /><strong>{name}</strong></div>)}
        </div>
      </section>}

      {frame && run && snapshot && <>
        <div className="showcase-scrubber">
          <div className="dash-btn-row" aria-label="Showcase scenes">
            {SCENES.map(({ id, name, icon: Icon }) => <button type="button" key={id} className="dash-btn small"
              aria-pressed={activeScene === id} disabled={!frames.some((entry) => entry.scene === id)} onClick={() => selectScene(id)}>
              <Icon size={14} />{name}
            </button>)}
          </div>
          <label><span>Recorded timeline</span><input type="range" min={0} max={frames.length - 1} value={visibleIndex}
            aria-valuetext={`${activeScene === 'humidity' ? 'Humidity recovery' : 'Door safety hold'} at ${frame.elapsed} seconds`}
            onChange={(e) => { setPosition(Number(e.target.value)); setPlayback('paused'); }} /></label>
          <span className="showcase-clock"><strong>{frame.elapsed}s</strong> {playback === 'live' && run.status === 'complete' ? 'Recorded' : playback === 'live' && problem ? 'Last recorded' : playback === 'live' ? 'Live' : playback === 'replay' ? 'Replay' : 'Paused'}</span>
        </div>

        <div className="automation-grid showcase-workspace">
          <section className="dash-panel automation-chamber" aria-labelledby="showcase-model-heading">
            <header className="automation-panel-head">
              <h2 id="showcase-model-heading">Four-tray chamber</h2>
              <span>{frame.doorOpen ? 'Door open' : 'Door sealed'} · {frame.environment.humidity.toFixed(1)}% RH</span>
              <button type="button" className="dash-btn small automation-open" disabled={!focus} onClick={() => setLocate((n) => n + 1)}><Crosshair size={14} /> Locate in 3D</button>
            </header>
            <CanvasErrorBoundary>
              <Suspense fallback={<div className="automation-viewport automation-viewport-loading" role="status">Loading 3D chamber…</div>}>
                <AutomationChamber client={{ ...client, snapshot }} locateRequest={locate} equipmentFocus={focus}
                  liveChangeLabel={event} presentationPaused={playback === 'paused'} />
              </Suspense>
            </CanvasErrorBoundary>
            <div className="showcase-trays" aria-label="Four tray estimates">
              {frame.shelves.map((shelf) => <div key={shelf.level}><strong>Tray {shelf.level}</strong><span>{shelf.humidityPct}% RH · {shelf.temperatureC}°C</span></div>)}
            </div>
          </section>
          <ShowcaseTrace frame={frame} />
        </div>

        <section className="dash-panel automation-summary showcase-trend" aria-labelledby="showcase-trend-heading">
          <header className="automation-panel-head">
            <h2 id="showcase-trend-heading">{activeScene === 'humidity' ? 'Humidity recovery trend' : 'Door pressure trend'}</h2>
            <span>{activeScene === 'humidity' ? `Recipe band ${run.recipe.humidityMin}–${run.recipe.humidityMax}% RH` : 'Chamber pressure · Pa'}</span>
          </header>
          <ShowcaseTrend frame={frame} series={frames.slice(0, visibleIndex + 1).filter((entry) => entry.scene === activeScene)} recipe={run.recipe} />
        </section>

        <Scorecard run={run} />
      </>}
    </div>
  );
}

function focusFor(frame: ShowcaseFrame): ChamberEquipmentFocus | undefined {
  if (frame.scene === 'door') return { objectId: 'door-left', label: 'Chamber door', detail: frame.doorOpen ? 'Open · Safety hold' : 'Sealed', confirmed: !frame.doorOpen };
  const request = frame.decision?.actionRequested;
  const equipment = request && equipmentDescription(request.actuator);
  if (!equipment || !request) return undefined;
  const active = request.actuator === 'spray_once' ? frame.environment.sprayOnceActive : frame.controls[request.actuator];
  return { objectId: equipment.objectId, objectIndex: equipment.objectIndex, label: equipment.label,
    detail: `${active ? 'On' : 'Off'} · ${actionReference(frame.decision!.id)}`, confirmed: frame.command?.status === 'ACKED' && active === request.targetValue };
}

function ShowcaseTrace({ frame }: { frame: ShowcaseFrame }) {
  const { decision, command } = frame;
  const action = decision?.actionRequested;
  const equipment = action ? equipmentDescription(action.actuator) : undefined;
  const applied = action && Object.hasOwn(command?.requestedPatch ?? {}, action.actuator)
    ? command?.requestedPatch[action.actuator] : undefined;
  const held = frame.doorOpen;
  const alerts = frame.alerts.filter((alert) => !alert.resolved).slice(0, 4);
  return (
    <section className="dash-panel automation-summary showcase-trace" aria-labelledby="showcase-trace-heading">
      <header className="automation-panel-head"><h2 id="showcase-trace-heading">AI, safeguards and alerts</h2>{decision && <span>{actionReference(decision.id)}</span>}</header>
      <dl>
        <div><dt><Activity size={15} /> Sensor evidence</dt><dd>{frame.environment.humidity.toFixed(1)}% RH · {frame.environment.pressureDiffPa.toFixed(1)} Pa</dd></div>
        <div><dt><Activity size={15} /> AI recommendation</dt><dd>{decision?.recommendation ?? 'Monitoring sensor readings'}</dd>
          {action && <small>Requested {equipment?.label ?? action.actuator} {showValue(action.targetValue)}</small>}</div>
        <div><dt><ShieldCheck size={15} /> Safety outcome</dt><dd>{held ? 'Door interlock holds climate outputs' : command?.safetyApproved ? 'Approved' : decision?.safetyStatus === 'PENDING' ? 'Checking' : decision?.safetyStatus === 'BLOCKED' ? 'Blocked' : 'Monitoring'}</dd>
          <small>{held ? 'Close and latch the door to resume.' : command?.safetyNote ?? decision?.safetyReason}</small></div>
        <div><dt><Crosshair size={15} /> Equipment feedback</dt><dd>{held ? 'Misting, heating and cooling held' : command?.status === 'ACKED' ? `Simulator acknowledged${applied === undefined ? '' : ` · Applied ${showValue(applied)}`}` : command?.status === 'SENT' ? 'Awaiting acknowledgement' : command?.status === 'REJECTED' ? 'Command rejected' : 'No command dispatched'}</dd>
          {held && <small>Humidifier {frame.controls.ultrasonicHumidifierOn ? 'On' : 'Off'} · Heating {frame.controls.heatingOn ? 'On' : 'Off'} · Cooling {frame.controls.coolingOn ? 'On' : 'Off'}</small>}
          {!held && frame.scene === 'door' && <small>Door sealed. Automatic controls evaluate the current recipe.</small>}
        </div>
      </dl>
      <div className="showcase-alerts">
        <h3>Active alerts</h3>
        {alerts.length ? alerts.map((alert) => <div key={alert.id} data-critical={alert.level === 'CRITICAL'}>
          <AlertTriangle size={14} /><span><strong>{alert.title}</strong><small>{alert.level} · {alert.recommendedAction}</small></span>
        </div>) : <p>No active alerts.</p>}
      </div>
    </section>
  );
}

function showValue(value: unknown) {
  return typeof value === 'boolean' ? value ? 'On' : 'Off' : String(value);
}

function ShowcaseTrend({ frame, series, recipe }: { frame: ShowcaseFrame; series: ShowcaseFrame[]; recipe: ShowcaseUpdate['recipe'] }) {
  const humidity = frame.scene === 'humidity';
  const value = (entry: ShowcaseFrame) => humidity ? entry.environment.humidity : entry.environment.pressureDiffPa;
  const points = [...new Map(series.map((entry) => [entry.elapsed, { second: entry.elapsed, value: value(entry) }])).values()];
  const domain: [number, number] = humidity ? [Math.min(65, ...points.map((p) => p.value)), Math.max(100, recipe.humidityMax)] : [0, Math.max(15, ...points.map((p) => p.value))];
  return (
    <div className="automation-chart" role="img" aria-label={`${humidity ? 'Humidity' : 'Pressure'} during the displayed scene`}>
      <ResponsiveContainer width="100%" height="100%"><LineChart data={points} margin={{ top: 10, right: 16, left: 0, bottom: 3 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="second" tickFormatter={(seconds) => `${seconds}s`} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <YAxis width={37} domain={domain} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
        <Tooltip labelFormatter={(seconds) => `Simulated ${seconds}s`} formatter={(v) => [`${v}${humidity ? '% RH' : ' Pa'}`, humidity ? 'Humidity' : 'Pressure']}
          contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
        {humidity && <ReferenceArea y1={recipe.humidityMin} y2={recipe.humidityMax} fill="var(--accent)" fillOpacity={0.13} />}
        <Line dataKey="value" stroke="var(--accent-strong)" strokeWidth={2} dot={false} isAnimationActive={false} />
        <ReferenceDot x={frame.elapsed} y={value(frame)} r={5} fill="var(--warn)" stroke="var(--surface)" />
      </LineChart></ResponsiveContainer>
    </div>
  );
}

function Scorecard({ run }: { run: ShowcaseUpdate }) {
  const metrics: Array<{ key: keyof ShowcaseScore; label: string; unit: string; precision?: number }> = [
    { key: 'recoverySeconds', label: 'Stable humidity recovery', unit: 's' },
    { key: 'inRangePercent', label: 'Time within humidity range', unit: '%', precision: 1 },
    { key: 'waterLiters', label: 'Modeled water used', unit: ' L', precision: 3 },
    { key: 'humidifierSeconds', label: 'Humidification runtime', unit: 's' },
    { key: 'heatingSeconds', label: 'Heating runtime', unit: 's' },
    { key: 'coolingSeconds', label: 'Cooling runtime', unit: 's' },
    { key: 'exhaustSeconds', label: 'Exhaust fan runtime', unit: 's' },
  ];
  return (
    <section className="dash-panel showcase-score" aria-labelledby="showcase-score-heading">
      <div className="dash-panel-head"><div><h2 id="showcase-score-heading">Baseline comparison</h2>
        <p>{run.recipe.name} · {run.recipe.windowSeconds}s simulated window · Stable after {run.recipe.steadySeconds}s in range</p></div></div>
      {run.scores ? <div className="dash-table-wrap"><table className="dash-table">
        <thead><tr><th>Measure</th><th>AI advises</th><th>AI can act</th><th>Difference</th></tr></thead>
        <tbody>{metrics.map(({ key, label, unit, precision = 0 }) => {
          const baseline = run.scores!.baseline[key];
          const ai = run.scores!.ai[key];
          const difference = baseline === null || ai === null ? null : Number((ai - baseline).toFixed(precision));
          const suffix = key === 'inRangePercent' ? ' percentage points' : unit;
          const format = (value: number | null) => value === null ? 'Target not reached' : `${value.toFixed(precision)}${unit}`;
          return <tr key={key}><th scope="row">{label}</th><td>{format(baseline)}</td><td>{format(ai)}</td>
            <td>{difference === null ? (baseline === ai ? 'Same outcome' : 'Different recovery outcomes') : difference === 0 ? 'Same' : `${difference > 0 ? '+' : ''}${difference.toFixed(precision)}${suffix}`}</td></tr>;
        })}</tbody>
      </table></div> : <p className="dash-empty">The scorecard appears when both humidity runs finish.</p>}
    </section>
  );
}
