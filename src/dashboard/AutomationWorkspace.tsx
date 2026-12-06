import { lazy, Suspense, useRef, useState, type ReactNode } from 'react';
import { Activity, ArrowRight, Check, Crosshair, Droplets, ExternalLink, Layers, LockKeyhole, ShieldCheck } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { useEcosystemClient } from '../api/ecosystemClient';
import { CanvasErrorBoundary } from '../components/CanvasErrorBoundary';
import type { ChamberEquipmentFocus } from '../components/ChamberViewport3D';
import type { AiDecisionLogEntry, EcosystemSnapshot, EquipmentControls } from '../types/chamber';
import { actionReference, EQUIPMENT, equipmentDescription, sceneTarget, type LiveEquipmentChange } from './chamberObservations';
import './automation.css';

const AutomationChamber = lazy(() => import('./AutomationChamber'));

type Metric = 'humidity' | 'temperature' | 'co2';

const formatTime = (value: string | number) => new Date(value).toLocaleTimeString([], {
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function AutomationWorkspace({ snapshot, client, controls: modeControls, changes, onOpenTrays }: {
  snapshot: EcosystemSnapshot;
  client: ReturnType<typeof useEcosystemClient>;
  controls: ReactNode;
  changes: LiveEquipmentChange[];
  onOpenTrays: () => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const [focus, setFocus] = useState('live');
  const [locateRequest, setLocateRequest] = useState(0);
  const chamberRef = useRef<HTMLElement>(null);
  const { controls, environment, hygiene, viewport, operatingMode } = snapshot.simulationState;
  const decisions = snapshot.aiDecisionLogs;
  const latest = decisions.find((entry) => entry.actionRequested) ?? decisions[0];
  const selected = decisions.find((entry) => entry.id === selectedId);
  const decision = selected ?? latest;
  const request = decision?.actionRequested;
  const command = decision?.commandId
    ? snapshot.commandHistory.find((entry) => entry.id === decision.commandId)
    : undefined;
  const reference = decision ? actionReference(decision.id) : '';
  const equipment = request ? equipmentDescription(request.actuator) : undefined;
  const active = request && equipment ? controls[request.actuator as keyof typeof EQUIPMENT] : undefined;
  const sameSource = decision?.source === (operatingMode === 'simulation' ? 'SIMULATED' : 'LIVE_DEVICE');
  const deviceOffline = snapshot.dataSourceTag === 'OFFLINE_LAST_KNOWN';
  const stale = deviceOffline || !client.wsConnected;
  const acknowledgement = command?.status ?? decision?.hardwareAck;
  const acked = acknowledgement === 'ACKED' || acknowledgement === 'SIMULATED_ACK' || acknowledgement === 'HARDWARE_ACKED';
  const awaiting = acknowledgement === 'PENDING' || acknowledgement === 'SENT';
  const safety = command ? (command.safetyApproved ? 'APPROVED' : 'BLOCKED') : decision?.safetyStatus;
  const target = equipment && sceneTarget(equipment, viewport.chamberModel);
  const currentState = active === undefined ? '' : `${stale ? 'Last known' : 'Current'} ${active ? 'ON' : 'OFF'}`;
  const decisionFocus: ChamberEquipmentFocus | undefined = target && equipment && sameSource ? {
    ...target,
    label: equipment.label,
    detail: `${currentState} · ${reference}`,
    confirmed: acked && !stale && active === request?.targetValue,
  } : undefined;
  const observedChange = focus === 'decision' ? undefined : changes.find((change) => change.id === focus) ?? changes[0];
  const observedLabel = observedChange ? `${observedChange.label} · ${observedChange.from} → ${observedChange.to}` : undefined;
  const equipmentFocus: ChamberEquipmentFocus | undefined = observedChange
    ? observedChange.target && {
      ...observedChange.target,
      label: observedChange.label,
      detail: `${observedChange.from} → ${observedChange.to}${observedChange.aiReference ? ` · ${observedChange.aiReference}` : ''}`,
      confirmed: !stale,
    }
    : decisionFocus;

  const label = equipment?.label ?? request?.actuator;
  const requestLabel = request && typeof request.targetValue === 'boolean'
    ? `Turn ${request.targetValue ? 'on' : 'off'} ${label}` : decision?.recommendation;
  const safetyLabel = safety === 'APPROVED' ? 'Safety approved' : safety === 'BLOCKED' ? 'Safety blocked'
    : safety === 'PENDING' ? 'Safety check pending' : 'Advisory only';
  const ackLabel = acked ? (decision?.source === 'SIMULATED' ? 'Simulator acknowledged' : 'Controller acknowledged')
    : awaiting ? 'Awaiting acknowledgement' : acknowledgement === 'TIMEOUT' ? 'Acknowledgement timed out'
    : acknowledgement === 'REJECTED' && safety !== 'BLOCKED' ? 'Controller rejected command' : 'Command not dispatched';
  const steps = decision ? [
    { title: 'Sensor reading', detail: `${decision.inputReadings.humidity.toFixed(1)}% RH · ${decision.inputReadings.temperature.toFixed(1)}°C · ${decision.inputReadings.co2.toLocaleString()} ppm CO₂`, tone: 'observed' },
    { title: request ? 'AI requested' : 'AI assessment', detail: requestLabel, tone: 'observed' },
    { title: safetyLabel, detail: command?.safetyNote ?? decision.safetyReason, tone: safety === 'APPROVED' ? 'confirmed' : safety === 'BLOCKED' ? 'blocked' : 'neutral' },
    { title: ackLabel, detail: acked && command?.ackTimestamp ? `${requestLabel} · ${formatTime(command.ackTimestamp)}` : command?.ackDetail ?? decision.hardwareAckMessage,
      tone: acked ? 'confirmed' : awaiting ? 'waiting' : acknowledgement === 'REJECTED' || acknowledgement === 'TIMEOUT' ? 'blocked' : 'neutral' },
  ] : [];

  return (
    <>
      <div className="automation-status" aria-label="Chamber safeguards">
        <span><Activity size={16} />{controls.autoControlEnabled ? 'Automatic mode' : 'Manual mode'}</span>
        <span data-caution={hygiene.doorOpen}><LockKeyhole size={16} />{hygiene.doorOpen ? 'Door open' : 'Door sealed'}</span>
        <span data-caution={environment.waterTankLevelPct <= 2}><Droplets size={16} />Water {environment.waterTankLevelPct.toFixed(0)}%</span>
        <span data-caution={snapshot.emergencyStop || stale}><ShieldCheck size={16} />{
          snapshot.emergencyStop ? 'Emergency stop active' : stale ? 'Last known state' : 'Safety checks enabled'
        }</span>
        <div className="automation-mode-controls">{modeControls}</div>
      </div>

      <div className="automation-grid">
        <section ref={chamberRef} className="dash-panel automation-chamber" aria-labelledby="automation-chamber-heading">
          <header className="automation-panel-head">
            <h2 id="automation-chamber-heading">3D chamber</h2>
            <span className="automation-sync" data-live={!stale}>
              {deviceOffline ? 'Last known' : client.wsConnected ? 'State synced' : 'Reconnecting'}
            </span>
            <a href="/chamber" target="_blank" rel="noreferrer" className="automation-open" aria-label="Open full 3D chamber">
              Full view <ExternalLink size={14} />
            </a>
            <button type="button" className="dash-btn small" onClick={onOpenTrays}><Layers size={14} /> Observe trays</button>
          </header>
          <CanvasErrorBoundary>
            <Suspense fallback={<div className="automation-viewport automation-viewport-loading" role="status">Loading 3D chamber…</div>}>
              <AutomationChamber client={client} equipmentFocus={equipmentFocus} locateRequest={locateRequest}
                liveChangeLabel={observedLabel && `${stale ? 'Last observed' : 'Observed change'} · ${observedLabel}`} />
            </Suspense>
          </CanvasErrorBoundary>
        </section>

        <section className="dash-panel automation-trace" aria-labelledby="automation-trace-heading">
          <header className="automation-panel-head">
            <h2 id="automation-trace-heading">AI action trace</h2>
            {decision && <time dateTime={decision.timestamp}>{formatTime(decision.timestamp)}</time>}
          </header>
          {decision ? (
            <>
              <label className="automation-action-select">
                <span className="sr-only">AI decision to inspect</span>
                <select value={selected?.id ?? ''} onChange={(event) => { setSelectedId(event.target.value); setFocus('decision'); }}>
                  <option value="">Latest action · {latest && actionReference(latest.id)}</option>
                  {decisions.map((entry) => <option key={entry.id} value={entry.id}>
                    {actionReference(entry.id)} · {entry.recommendation}
                  </option>)}
                </select>
              </label>
              {request && <p className="automation-action-reason">{request.reason}</p>}
              <ol className="automation-steps" aria-label={`Decision ${reference}`}>
                {steps.map((step) => (
                  <li key={step.title} data-tone={step.tone}>
                    <span className="automation-step-marker" aria-hidden="true">{step.tone === 'confirmed' && <Check size={13} />}</span>
                    <div><strong>{step.title}</strong><p>{step.detail}</p></div>
                  </li>
                ))}
              </ol>
              <div className="automation-locate">
                <button type="button" className="dash-btn" disabled={!decisionFocus}
                  onClick={() => {
                    setFocus('decision');
                    setLocateRequest((count) => count + 1);
                    chamberRef.current?.scrollIntoView({ block: 'nearest' });
                  }}>
                  <Crosshair size={16} /> Locate in 3D
                </button>
                <span>{sameSource ? (decisionFocus ? currentState : request ? 'Location unavailable on this model' : '') : 'Different data source'}</span>
              </div>
            </>
          ) : <p className="dash-empty">AI decisions will appear here after an analysis runs.</p>}
        </section>
      </div>

      <section className="dash-panel automation-summary" aria-labelledby="automation-changes-heading">
        <header className="automation-panel-head">
          <h2 id="automation-changes-heading">Live chamber changes</h2>
          <button type="button" className="dash-btn small automation-open" aria-pressed={focus === 'live'}
            onClick={() => setFocus('live')}>Follow latest change</button>
        </header>
        {changes.length ? (
          <div className="automation-change-list">
            {changes.slice(0, 6).map((change) => (
              <button type="button" key={change.id} aria-pressed={observedChange?.id === change.id}
                onClick={() => {
                  setFocus(change.id);
                  if (change.target) {
                    setLocateRequest((count) => count + 1);
                    chamberRef.current?.scrollIntoView({ block: 'nearest' });
                  }
                }}>
                <strong>{change.label}</strong>
                <span>{change.from} <ArrowRight size={13} /> {change.to}</span>
                <small>{formatTime(change.at)}{change.aiReference && ` · ${change.aiReference}`}{!change.target && ' · No model location'}</small>
              </button>
            ))}
          </div>
        ) : <p className="dash-empty">Watching for equipment and door changes.</p>}
      </section>

      <div className="automation-grid automation-grid-summary">
        <AutomationTrend snapshot={snapshot} metric={equipment?.metric ?? 'humidity'} decision={sameSource ? decision : undefined} stale={stale} />
        <section className="dash-panel automation-summary" aria-labelledby="automation-equipment-heading">
          <header className="automation-panel-head"><h2 id="automation-equipment-heading">Equipment state</h2></header>
          <dl className="automation-equipment-list">
            {Object.entries(EQUIPMENT).filter(([key]) => key !== 'humidifierOn' || request?.actuator === key).map(([key, item]) => {
              const on = controls[key as keyof typeof EQUIPMENT];
              return <div key={key} data-selected={key === request?.actuator && sameSource}>
                <dt>{item.label}</dt><dd data-on={on && !stale}>{on ? 'On' : 'Off'}</dd>
              </div>;
            })}
          </dl>
        </section>
      </div>
    </>
  );
}

function AutomationTrend({ snapshot, metric, decision, stale }: {
  snapshot: EcosystemSnapshot;
  metric: Metric;
  decision?: AiDecisionLogEntry;
  stale: boolean;
}) {
  const { environment, controls, telemetryHistory } = snapshot.simulationState;
  const { title, unit, target } = {
    humidity: { title: 'Humidity trend', unit: '% RH', target: controls.humidityTarget },
    temperature: { title: 'Temperature trend', unit: '°C', target: controls.tempSetpoint },
    co2: { title: 'CO₂ trend', unit: ' ppm', target: controls.co2TargetPpm },
  }[metric];
  const samples = telemetryHistory.flatMap((sample) => sample.timestamp
    ? [{ at: Date.parse(sample.timestamp), value: sample[metric] }] : []);
  const currentAt = Date.parse(snapshot.serverTimestamp);
  const decisionAt = decision?.inputTimestamp ? Date.parse(decision.inputTimestamp) : NaN;
  const showDecision = decision?.actionRequested && Number.isFinite(decisionAt)
    && decisionAt >= (samples[0]?.at ?? currentAt - 180_000);
  const data = [...samples, ...(!stale ? [{ at: currentAt, value: environment[metric] }] : [])];
  if (showDecision && decision) data.push({ at: decisionAt, value: decision.inputReadings[metric] });
  data.sort((a, b) => a.at - b.at);

  return (
    <section className="dash-panel automation-summary" aria-labelledby="automation-trend-heading">
      <header className="automation-panel-head">
        <h2 id="automation-trend-heading">{title}</h2>
        <span>{stale ? 'Last known ' : ''}{environment[metric].toLocaleString()}{unit} · Target {target.toLocaleString()}{unit}</span>
      </header>
      {data.length > 1 ? (
        <div className="automation-chart" role="img" aria-label={`${title}, current ${environment[metric]}${unit}, target ${target}${unit}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 22, right: 24, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis type="number" dataKey="at" domain={([min, max]) => [Math.min(min, max - 30_000), max]} minTickGap={35}
                tickFormatter={formatTime} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
              <YAxis domain={([min, max]) => [Math.floor(Math.min(min, target) - 1), Math.ceil(Math.max(max, target) + 1)]}
                tick={{ fill: 'var(--muted)', fontSize: 11 }} width={46} />
              <Tooltip labelFormatter={(value) => formatTime(Number(value))}
                formatter={(value) => [`${String(value)}${unit}`, title]}
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
              <ReferenceLine y={target} stroke="var(--muted)" strokeDasharray="5 5" />
              <Line type="linear" dataKey="value" stroke="var(--accent-strong)" strokeWidth={2} dot={false} isAnimationActive={false} />
              {showDecision && decision && <ReferenceDot x={decisionAt} y={decision.inputReadings[metric]} r={5}
                fill="var(--warn)" stroke="var(--surface)" ifOverflow="extendDomain"
                label={{ value: actionReference(decision.id), position: 'top', fill: 'var(--warn)', fontSize: 11 }} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : <p className="dash-empty">Waiting for telemetry samples.</p>}
    </section>
  );
}
