import { useState, type FormEvent } from 'react';
import {
  Activity,
  Bot,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  HardDrive,
  Play,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { useEcosystemClient } from '../api/ecosystemClient';
import { AutomationWorkspace } from './AutomationWorkspace';
import type { LiveEquipmentChange } from './chamberObservations';
import type {
  AiProviderId,
  AuthSession,
  EcosystemSnapshot,
  EnvironmentState,
  EquipmentControls,
  OperatingMode,
} from '../types/chamber';

type ActionRunner = (fn: () => Promise<unknown>) => void;

export function AiIntelligencePage({
  snapshot,
  auth,
  onRunAiAnalysis,
  onSetAiConfig,
  runAction,
}: {
  snapshot: EcosystemSnapshot;
  auth: AuthSession | null;
  onRunAiAnalysis: (trigger: string, executeIfSafe: boolean) => Promise<unknown>;
  onSetAiConfig: (cfg: { provider?: AiProviderId; autoAiOrchestration?: boolean }) => Promise<unknown>;
  runAction: ActionRunner;
}) {
  const isAdmin = auth?.role === 'administrator';
  const isOperator = auth?.role === 'operator' || isAdmin;
  const activeProvider =
    snapshot.aiProviders.find((p) => p.id === snapshot.activeAiProvider) ?? snapshot.aiProviders[0];

  return (
    <div className="dash-stack">
      <div className="dash-grid-two">
        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>AI Orchestration Engine</h2>
              <p>Backend-hosted model routing with deterministic safety gating</p>
            </div>
            <span className={`dash-badge ${activeProvider.configured ? 'green' : 'amber'}`}>
              {activeProvider.configured ? 'Provider Ready' : 'Key Missing (Fallback Active)'}
            </span>
          </div>

          <div className="dash-stack-sm">
            <div className="dash-kv-grid">
              <div>
                <span>Active Provider</span>
                <strong>{activeProvider.label}</strong>
              </div>
              <div>
                <span>Model ID</span>
                <strong className="mono">{activeProvider.model}</strong>
              </div>
              <div>
                <span>Last Latency</span>
                <strong className="mono">
                  {activeProvider.lastLatencyMs !== null ? `${activeProvider.lastLatencyMs} ms` : '—'}
                </strong>
              </div>
              <div>
                <span>Auto AI Loop</span>
                <strong>
                  {snapshot.autoAiOrchestration
                    ? 'Active (60s Deviation + Stage/Fault Triggers)'
                    : 'Manual Only'}
                </strong>
              </div>
            </div>

            <div className="dash-provider-list">
              {snapshot.aiProviders.map((prov) => {
                const selected = prov.id === snapshot.activeAiProvider;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    disabled={!isAdmin}
                    title={isAdmin ? 'Select active AI provider' : 'Administrator sign-in required'}
                    onClick={() => runAction(() => onSetAiConfig({ provider: prov.id }))}
                    className={`dash-provider-row ${selected ? 'is-selected' : ''}`}
                  >
                    <div>
                      <strong>{prov.label}</strong>
                      <small className="mono">{prov.model}</small>
                    </div>
                    <span className={`dash-badge ${prov.configured ? 'green' : 'muted'}`}>
                      {prov.configured ? 'Configured & Ready' : 'Standby'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="dash-btn-row">
              <button
                type="button"
                className="dash-btn primary"
                disabled={!isOperator}
                onClick={() =>
                  runAction(() => onRunAiAnalysis('Manual AI Intelligence Scan', true))
                }
              >
                <Play size={15} /> Run AI Analysis &amp; Safety Check
              </button>
              <button
                type="button"
                className="dash-btn"
                disabled={!isAdmin}
                onClick={() =>
                  runAction(() =>
                    onSetAiConfig({ autoAiOrchestration: !snapshot.autoAiOrchestration })
                  )
                }
              >
                {snapshot.autoAiOrchestration ? 'Pause Auto AI Loop' : 'Resume Auto AI Loop'}
              </button>
            </div>
            {!isAdmin && (
              <p className="dash-hint">
                Sign in as Administrator to switch AI providers; Operator can trigger on-demand AI runs.
              </p>
            )}
          </div>
        </section>

        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Anomaly Baseline &amp; Evidence</h2>
              <p>Gaussian multi-sensor residual monitor (advisory only)</p>
            </div>
            <span className={`dash-badge ${snapshot.anomalyFlagged ? 'amber' : 'green'}`}>
              {snapshot.anomalyFlagged ? 'Anomaly Flagged' : 'Within Baseline'}
            </span>
          </div>

          <div className="dash-stack-sm">
            <div className="dash-score-banner">
              <strong className="mono">{snapshot.anomalyScore.toFixed(2)}</strong>
              <div>
                <span>Composite Deviation Score</span>
                <small className="block">Alert Threshold: {snapshot.anomalyCutoff.toFixed(2)}</small>
              </div>
            </div>

            <div className="dash-bars">
              {snapshot.anomalyDrivers.map((d) => (
                <div key={d.name} className="dash-bar-row">
                  <span>{d.name}</span>
                  <div className="dash-bar-track">
                    <div
                      className={`dash-bar-fill ${d.score > 2.2 ? 'warn' : ''}`}
                      style={{ width: `${Math.min(100, (d.score / 5) * 100)}%` }}
                    />
                  </div>
                  <strong className="mono">{d.score.toFixed(2)}</strong>
                </div>
              ))}
            </div>

            <p className="dash-hint">
              AI recommendations never bypass deterministic safety limits. Critical hardware actions require
              safety approval and hardware acknowledgement.
            </p>
          </div>
        </section>
      </div>

      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h2>AI Decision &amp; Execution Audit Log</h2>
            <p>
              Complete trace: input readings → target ranges → AI reasoning → safety validation → hardware
              acknowledgement → observed result
            </p>
          </div>
          <span className="dash-badge muted mono">{snapshot.aiDecisionLogs.length} RECORDS</span>
        </div>

        {snapshot.aiDecisionLogs.length === 0 ? (
          <p className="dash-empty">
            No AI decisions recorded yet. Click &ldquo;Run AI Analysis &amp; Safety Check&rdquo; or allow the
            autonomous AI cycle to run.
          </p>
        ) : (
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Time &amp; Source</th>
                  <th>Stage &amp; Inputs</th>
                  <th>AI Recommendation &amp; Explanation</th>
                  <th>Action &amp; Safety</th>
                  <th>Hardware Ack &amp; Result</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.aiDecisionLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="mono">
                      <div>{new Date(log.timestamp).toLocaleTimeString()}</div>
                      <span className={`dash-badge ${log.source === 'LIVE_DEVICE' ? 'green' : 'muted'}`}>
                        {log.source}
                      </span>
                      <small className="block">
                        {log.provider === 'groq' ? 'Neural AI Engine' : 'Deterministic Safeguard'}
                      </small>
                    </td>
                    <td>
                      <strong>{log.stageName}</strong>
                      <div className="mono dash-small">
                        {log.inputReadings.temperature.toFixed(1)}°C (tgt {log.targetRanges.tempTarget}°C) ·{' '}
                        {log.inputReadings.humidity.toFixed(1)}% (tgt {log.targetRanges.humidityTarget}%) ·{' '}
                        {log.inputReadings.co2} ppm
                      </div>
                    </td>
                    <td>
                      <span
                        className={`dash-badge ${
                          log.riskLevel === 'CRITICAL'
                            ? 'red'
                            : log.riskLevel === 'HIGH' || log.riskLevel === 'MODERATE'
                              ? 'amber'
                              : 'green'
                        }`}
                      >
                        {log.riskLevel} · {(log.confidence * 100).toFixed(0)}% conf
                      </span>
                      <div className="dash-mt-xs">
                        <strong>{log.recommendation}</strong>
                      </div>
                      <p className="dash-small">{log.explanation}</p>
                    </td>
                    <td>
                      <div className="mono">
                        {log.actionRequested
                          ? `${log.actionRequested.actuator} = ${String(log.actionRequested.targetValue)}`
                          : 'No actuation requested'}
                      </div>
                      <span
                        className={`dash-badge ${
                          log.safetyStatus === 'APPROVED'
                            ? 'green'
                            : log.safetyStatus === 'BLOCKED'
                              ? 'red'
                              : 'muted'
                        }`}
                      >
                        {log.safetyStatus}
                      </span>
                      <small className="block">{log.safetyReason}</small>
                    </td>
                    <td>
                      <span
                        className={`dash-badge ${
                          log.hardwareAck === 'HARDWARE_ACKED' || log.hardwareAck === 'SIMULATED_ACK'
                            ? 'green'
                            : log.hardwareAck === 'REJECTED' || log.hardwareAck === 'TIMEOUT'
                              ? 'red'
                              : 'muted'
                        }`}
                      >
                        {log.hardwareAck}
                      </span>
                      <small className="block">{log.hardwareAckMessage}</small>
                      <small className="block dash-muted">{log.observedResult}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function AutomationControlsPage({
  snapshot,
  client,
  changes,
  onOpenTrays,
  auth,
  onSendControl,
  onEmergencyStop,
  onToggleDoor,
  onRefillReservoir,
  runAction,
}: {
  snapshot: EcosystemSnapshot;
  client: ReturnType<typeof useEcosystemClient>;
  changes: LiveEquipmentChange[];
  onOpenTrays: () => void;
  auth: AuthSession | null;
  onSendControl: (
    patch: Partial<EquipmentControls> & { sprayOnceMode?: EnvironmentState['sprayAgentMode'] },
    reason: string
  ) => Promise<unknown>;
  onEmergencyStop: (active: boolean, reason: string) => Promise<unknown>;
  onToggleDoor: () => Promise<unknown>;
  onRefillReservoir: (target: 'water' | 'feeding_pan') => Promise<unknown>;
  runAction: ActionRunner;
}) {
  const { simulationState: sim, emergencyStop } = snapshot;
  const { controls: ctrl, environment: env, hygiene } = sim;
  const isOperator = auth?.role === 'operator' || auth?.role === 'administrator';
  const isAdmin = auth?.role === 'administrator';

  const [tempSp, setTempSp] = useState(ctrl.tempSetpoint);
  const [rhSp, setRhSp] = useState(ctrl.humidityTarget);
  const [co2Sp, setCo2Sp] = useState(ctrl.co2TargetPpm);

  const actuatorSwitches: Array<{
    key: keyof EquipmentControls;
    label: string;
    detail: string;
    active: boolean;
  }> = [
    {
      key: 'ultrasonicHumidifierOn',
      label: 'Ultrasonic Piezo Humidifier',
      detail: `${env.ultrasonicMistOutputMlHr} mL/hr · Tank ${env.waterTankLevelPct.toFixed(0)}%`,
      active: ctrl.ultrasonicHumidifierOn,
    },
    {
      key: 'mistingOn',
      label: 'High-Rate Chamber Misting',
      detail: 'Interlocked on door & tank > 2%',
      active: ctrl.mistingOn,
    },
    {
      key: 'heatingOn',
      label: 'PTC Heating Element',
      detail: `Setpoint ${ctrl.tempSetpoint.toFixed(1)}°C`,
      active: ctrl.heatingOn,
    },
    {
      key: 'coolingOn',
      label: 'Refrigeration Cooling Loop',
      detail: 'Mutually exclusive with heating',
      active: ctrl.coolingOn,
    },
    {
      key: 'hepaBlowerOn',
      label: 'H13/H14 HEPA Supply Fan',
      detail: `${ctrl.freshAirInletPct}% fresh-air inlet`,
      active: ctrl.hepaBlowerOn,
    },
    {
      key: 'exhaustFanOn',
      label: 'Filtered Exhaust Fan',
      detail: `ESP32 Vent: ${env.esp32VentState}`,
      active: ctrl.exhaustFanOn,
    },
    {
      key: 'circulationFansOn',
      label: 'Plenum Circulation Fans',
      detail: `Speed ${ctrl.circulationFanSpeedPct}%`,
      active: ctrl.circulationFansOn,
    },
    {
      key: 'sprinklerOn',
      label: 'Overhead Brass Sprinklers',
      detail: `Flow ${env.sprinklerFlowLpm.toFixed(1)} L/min (Door closed)`,
      active: ctrl.sprinklerOn,
    },
    {
      key: 'lightingOn',
      label: 'Full-Spectrum White LED',
      detail: `${env.lightLux} lux interior`,
      active: ctrl.lightingOn,
    },
    {
      key: 'redLightOn',
      label: '660 nm Red Grow Spectrum',
      detail: 'Photomorphogenesis / priming bar',
      active: ctrl.redLightOn,
    },
    {
      key: 'uvAirSterilizerOn',
      label: 'Shielded 254 nm UV-C Inlet',
      detail: env.airSterilized ? 'Air Sterilized' : 'Standby',
      active: ctrl.uvAirSterilizerOn,
    },
    {
      key: 'uvCavitySanitizeOn',
      label: 'Cavity UV-C Sanitization',
      detail: 'Interlocked: Door closed only',
      active: ctrl.uvCavitySanitizeOn,
    },
  ];

  return (
    <div className="dash-stack">
      <AutomationWorkspace snapshot={snapshot} client={client} changes={changes} onOpenTrays={onOpenTrays} controls={
        <>
          <button
            type="button"
            className="dash-btn small"
            disabled={!isOperator || emergencyStop}
            onClick={() =>
              runAction(() =>
                onSendControl(
                  { autoControlEnabled: !ctrl.autoControlEnabled },
                  ctrl.autoControlEnabled ? 'Switched to Manual Mode' : 'Enabled Automatic Mode'
                )
              )
            }
          >
            <SlidersHorizontal size={15} />
            {ctrl.autoControlEnabled ? 'Switch to manual' : 'Enable automatic mode'}
          </button>

          {emergencyStop && (
            <button
              type="button"
              className="dash-btn primary"
              disabled={!isAdmin}
              title={isAdmin ? 'Clear E-Stop' : 'Requires Administrator'}
              onClick={() =>
                runAction(() => onEmergencyStop(false, 'Administrator cleared Emergency Stop'))
              }
            >
              <ShieldCheck size={15} /> Reset E-Stop (Admin)
            </button>
          )}
        </>
      } />

      <div className="dash-grid-two">
        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Actuator Relay &amp; Output Control</h2>
              <p>Every toggle routes through SafetyEngine → Hardware Adapter → Ack</p>
            </div>
            <span className="dash-badge muted mono">{snapshot.dataSourceTag}</span>
          </div>

          <div className="dash-actuator-grid">
            {actuatorSwitches.map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={!isOperator || emergencyStop}
                onClick={() =>
                  runAction(() =>
                    onSendControl(
                      { [item.key]: !item.active },
                      `Dashboard toggle ${item.label} -> ${!item.active ? 'ON' : 'OFF'}`
                    )
                  )
                }
                className={`dash-actuator-tile ${item.active ? 'is-on' : ''}`}
              >
                <div className="dash-actuator-head">
                  <strong>{item.label}</strong>
                  <span className={`dash-badge ${item.active ? 'green' : 'muted'}`}>
                    {item.active ? 'ON' : 'OFF'}
                  </span>
                </div>
                <small>{item.detail}</small>
              </button>
            ))}
          </div>

          <div className="dash-btn-row dash-mt-sm">
            <button
              type="button"
              className="dash-btn"
              disabled={!isOperator || emergencyStop || env.sprayOnceActive}
              onClick={() =>
                runAction(() =>
                  onSendControl(
                    { sprayOnceMode: 'hydration_mist' },
                    'One-shot hydration mist spray cycle'
                  )
                )
              }
            >
              {env.sprayOnceActive ? `Spraying (${env.sprayOnceRemainingSec.toFixed(0)}s)` : '1-Shot Tray Mist'}
            </button>
            <button
              type="button"
              className="dash-btn"
              disabled={!isOperator}
              onClick={() => runAction(() => onToggleDoor())}
            >
              {hygiene.doorOpen ? 'Close Chamber Door' : 'Open Chamber Door'}
            </button>
            <button
              type="button"
              className="dash-btn"
              disabled={!isOperator}
              onClick={() => runAction(() => onRefillReservoir('water'))}
            >
              Refill Water Tank (100%)
            </button>
          </div>
        </section>

        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Target Setpoints &amp; Limits</h2>
              <p>Validated against safe mycelium production operating bounds</p>
            </div>
          </div>

          <div className="dash-stack-sm">
            <label className="dash-field">
              <span>Temperature Setpoint ({tempSp.toFixed(1)} °C · Limit 10–35 °C)</span>
              <div className="dash-input-row">
                <input
                  type="number"
                  step="0.5"
                  min={10}
                  max={35}
                  value={tempSp}
                  onChange={(e) => setTempSp(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="dash-btn primary"
                  disabled={!isOperator || emergencyStop}
                  onClick={() =>
                    runAction(() =>
                      onSendControl({ tempSetpoint: tempSp }, `Updated temperature setpoint to ${tempSp}°C`)
                    )
                  }
                >
                  Apply
                </button>
              </div>
            </label>

            <label className="dash-field">
              <span>Relative Humidity Target ({rhSp.toFixed(0)} % · Limit 40–98 %)</span>
              <div className="dash-input-row">
                <input
                  type="number"
                  step="1"
                  min={40}
                  max={98}
                  value={rhSp}
                  onChange={(e) => setRhSp(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="dash-btn primary"
                  disabled={!isOperator || emergencyStop}
                  onClick={() =>
                    runAction(() =>
                      onSendControl({ humidityTarget: rhSp }, `Updated humidity target to ${rhSp}%`)
                    )
                  }
                >
                  Apply
                </button>
              </div>
            </label>

            <label className="dash-field">
              <span>CO₂ Purge Threshold ({co2Sp} ppm · Limit 400–5,000 ppm)</span>
              <div className="dash-input-row">
                <input
                  type="number"
                  step="50"
                  min={400}
                  max={5000}
                  value={co2Sp}
                  onChange={(e) => setCo2Sp(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="dash-btn primary"
                  disabled={!isOperator || emergencyStop}
                  onClick={() =>
                    runAction(() =>
                      onSendControl({ co2TargetPpm: co2Sp }, `Updated CO₂ threshold to ${co2Sp} ppm`)
                    )
                  }
                >
                  Apply
                </button>
              </div>
            </label>

            <label className="dash-field">
              <span>Fresh Air Inlet Damper ({ctrl.freshAirInletPct}%)</span>
              <input
                type="range"
                min={0}
                max={100}
                disabled={!isOperator || emergencyStop}
                value={ctrl.freshAirInletPct}
                onChange={(e) =>
                  runAction(() =>
                    onSendControl(
                      { freshAirInletPct: Number(e.target.value) },
                      `Adjusted fresh-air damper to ${e.target.value}%`
                    )
                  )
                }
              />
            </label>
          </div>
        </section>
      </div>

      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h2>Command History &amp; Hardware Acknowledgements</h2>
            <p>Every operator and AI command with safety gate status and Pi/simulator confirmation</p>
          </div>
          <span className="dash-badge muted mono">{snapshot.commandHistory.length} COMMANDS</span>
        </div>

        {snapshot.commandHistory.length === 0 ? (
          <p className="dash-empty">No actuator commands dispatched yet.</p>
        ) : (
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor / Role</th>
                  <th>Actuator</th>
                  <th>Reason &amp; Safety Check</th>
                  <th>Status &amp; Hardware Ack</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.commandHistory.map((cmd) => (
                  <tr key={cmd.id}>
                    <td className="mono">{new Date(cmd.timestamp).toLocaleTimeString()}</td>
                    <td>
                      <strong>{cmd.actor}</strong>
                      <small className="block mono">{cmd.role}</small>
                    </td>
                    <td className="mono">{cmd.actuator}</td>
                    <td>
                      <div>{cmd.reason}</div>
                      <small className={cmd.safetyApproved ? 'dash-ok' : 'dash-err'}>
                        {cmd.safetyNote}
                      </small>
                    </td>
                    <td>
                      <span
                        className={`dash-badge ${
                          cmd.status === 'ACKED'
                            ? 'green'
                            : cmd.status === 'REJECTED' || cmd.status === 'TIMEOUT'
                              ? 'red'
                              : 'amber'
                        }`}
                      >
                        {cmd.status}
                      </span>
                      <small className="block">{cmd.ackDetail}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function HardwareManagementPage({
  snapshot,
  auth,
  onSetOperatingMode,
  runAction,
}: {
  snapshot: EcosystemSnapshot;
  auth: AuthSession | null;
  onSetOperatingMode: (mode: OperatingMode) => Promise<unknown>;
  runAction: ActionRunner;
}) {
  const hw = snapshot.hardwareStatus;
  const isAdmin = auth?.role === 'administrator';

  return (
    <div className="dash-stack">
      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h2>Raspberry Pi &amp; Hardware Gateway Status</h2>
            <p>{hw.adapterName}</p>
          </div>
          <div className="dash-btn-row">
            <span
              className={`dash-badge ${
                hw.connectionStatus === 'ONLINE'
                  ? 'green'
                  : hw.connectionStatus === 'SIMULATED'
                    ? 'muted'
                    : 'red'
              }`}
            >
              {hw.connectionStatus === 'ONLINE' || hw.connectionStatus === 'SIMULATED' ? (
                <Wifi size={13} />
              ) : (
                <WifiOff size={13} />
              )}
              {hw.connectionStatus}
            </span>
          </div>
        </div>

        <div className="dash-kv-grid">
          <div>
            <span>Controller ID</span>
            <strong className="mono">{hw.controllerId}</strong>
          </div>
          <div>
            <span>Transport Protocol</span>
            <strong>{hw.protocol}</strong>
          </div>
          <div>
            <span>Last Heartbeat</span>
            <strong className="mono">
              {hw.lastHeartbeatAt ? new Date(hw.lastHeartbeatAt).toLocaleString() : 'Never'}
            </strong>
          </div>
          <div>
            <span>Last Valid Packet</span>
            <strong className="mono">
              {hw.lastValidPacketAt ? new Date(hw.lastValidPacketAt).toLocaleString() : 'Never'}
            </strong>
          </div>
        </div>

        {hw.offlineReason && (
          <div className="dash-alert-strip warn dash-mt-sm">
            <WifiOff size={16} />
            <span>
              <strong>Offline / Stale Guard Active:</strong> {hw.offlineReason} Last known values are
              preserved with timestamp and never presented as live telemetry.
            </span>
          </div>
        )}

        <div className="dash-btn-row dash-mt-sm">
          <button
            type="button"
            className={`dash-btn ${hw.mode === 'simulation' ? 'primary' : ''}`}
            disabled={!isAdmin || hw.mode === 'simulation'}
            onClick={() => runAction(() => onSetOperatingMode('simulation'))}
          >
            <Cpu size={15} /> Live Digital Twin Stream
          </button>
          <button
            type="button"
            className={`dash-btn ${hw.mode === 'real_device' ? 'primary' : ''}`}
            disabled={!isAdmin || hw.mode === 'real_device'}
            onClick={() => runAction(() => onSetOperatingMode('real_device'))}
          >
            <HardDrive size={15} /> Real Raspberry Pi Mode
          </button>
        </div>
        {!isAdmin && (
          <p className="dash-hint">
            Administrator role is required to switch between Live Digital Twin Stream and Real Raspberry Pi Hardware Mode.
          </p>
        )}
      </section>

      <div className="dash-grid-two">
        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Connected Sensors &amp; Calibration</h2>
              <p>Bus mapping, calibration offsets, and live health</p>
            </div>
          </div>
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Sensor</th>
                  <th>Bus &amp; Calibration</th>
                  <th>Health</th>
                </tr>
              </thead>
              <tbody>
                {hw.sensors.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.name}</strong>
                      <small className="block">{s.model}</small>
                    </td>
                    <td>
                      <div className="mono dash-small">{s.interfaceBus}</div>
                      <small className="block">{s.calibrationOffset}</small>
                    </td>
                    <td>
                      <span
                        className={`dash-badge ${
                          s.health === 'ONLINE'
                            ? 'green'
                            : s.health === 'SIMULATED'
                              ? 'muted'
                              : 'red'
                        }`}
                      >
                        {s.health}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Connected Actuators &amp; Interlocks</h2>
              <p>Relay/PWM channels and hardware safety interlocks</p>
            </div>
          </div>
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Actuator</th>
                  <th>Channel &amp; State</th>
                  <th>Health</th>
                </tr>
              </thead>
              <tbody>
                {hw.actuators.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.name}</strong>
                      <small className="block">{a.interlocks.join(' · ')}</small>
                    </td>
                    <td>
                      <div className="mono dash-small">{a.interfaceChannel}</div>
                      <strong className="mono dash-small">{a.currentState}</strong>
                    </td>
                    <td>
                      <span
                        className={`dash-badge ${
                          a.health === 'ONLINE'
                            ? 'green'
                            : a.health === 'INTERLOCKED'
                              ? 'amber'
                              : a.health === 'SIMULATED'
                                ? 'muted'
                                : 'red'
                        }`}
                      >
                        {a.health}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

const ASSISTANT_SUGGESTIONS = [
  'What is happening inside the chamber?',
  'Why is humidity increasing?',
  'What is the current production stage?',
  'Why did the fan activate?',
  'Is the environment suitable for the current production stage?',
  'What is the next recommended action?',
  'What problems have been detected?',
];

export function AiAssistantPage({
  snapshot,
  onAsk,
}: {
  snapshot: EcosystemSnapshot;
  onAsk: (question: string) => Promise<{
    answer: string;
    evidence: string[];
    providerUsed: AiProviderId;
    modelUsed: string;
    latencyMs: number;
  }>;
}) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<
    Array<{
      question: string;
      answer: string;
      evidence: string[];
      providerUsed: string;
      modelUsed: string;
      latencyMs: number;
    }>
  >([]);

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const res = await onAsk(trimmed);
      setMessages((prev) => [{ question: trimmed, ...res }, ...prev]);
      setInput('');
    } finally {
      setBusy(false);
    }
  }

  function handleForm(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(input);
  }

  return (
    <div className="dash-stack">
      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h2>Grounded Chamber AI Assistant</h2>
            <p>
              Answers strictly from live backend telemetry, stage targets, AI decision logs, and
              recorded events ({snapshot.dataSourceTag})
            </p>
          </div>
          <span className="dash-badge green mono">
            <Bot size={14} /> {snapshot.activeAiProvider}
          </span>
        </div>

        <div className="dash-chip-wrap">
          {ASSISTANT_SUGGESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="dash-chip"
              disabled={busy}
              onClick={() => void submitQuestion(q)}
            >
              {q}
            </button>
          ))}
        </div>

        <form className="dash-chat-form" onSubmit={handleForm}>
          <input
            type="text"
            value={input}
            maxLength={400}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about chamber telemetry, actuators, stage suitability, alerts, or next action…"
          />
          <button type="submit" className="dash-btn primary" disabled={busy || !input.trim()}>
            <Send size={15} /> {busy ? 'Analyzing…' : 'Ask AI'}
          </button>
        </form>

        <div className="dash-chat-history">
          {messages.length === 0 ? (
            <div className="dash-empty">
              <BrainCircuit size={28} />
              <p>
                Ask any operational question above. Responses never fabricate live hardware readings
                and clearly identify SIMULATED vs LIVE_DEVICE state.
              </p>
            </div>
          ) : (
            messages.map((m, idx) => (
              <article key={idx} className="dash-chat-card">
                <div className="dash-chat-q">
                  <strong>{m.question}</strong>
                  <span className="mono dash-small">
                    {m.providerUsed} · {m.modelUsed} · {m.latencyMs}ms
                  </span>
                </div>
                <p>{m.answer}</p>
                <div className="dash-chat-evidence">
                  {m.evidence.map((ev, i) => (
                    <span key={i} className="dash-badge muted">
                      <CheckCircle2 size={12} /> {ev}
                    </span>
                  ))}
                </div>
              </article>
            ))
          )}
        </div>
      </section>

      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h3>Recent Grounding Context Snapshot</h3>
            <p>Exact live state passed to the AI engine</p>
          </div>
          <Activity size={16} />
        </div>
        <div className="dash-kv-grid">
          <div>
            <span>Data Source</span>
            <strong>{snapshot.dataSourceTag}</strong>
          </div>
          <div>
            <span>Climate</span>
            <strong className="mono">
              {snapshot.simulationState.environment.temperature.toFixed(1)}°C ·{' '}
              {snapshot.simulationState.environment.humidity.toFixed(1)}% RH ·{' '}
              {snapshot.simulationState.environment.co2} ppm
            </strong>
          </div>
          <div>
            <span>Open Alerts</span>
            <strong>{snapshot.simulationState.alerts.filter((a) => !a.resolved).length}</strong>
          </div>
          <div>
            <span>Recorded AI Decisions</span>
            <strong>{snapshot.aiDecisionLogs.length}</strong>
          </div>
        </div>
      </section>
    </div>
  );
}
