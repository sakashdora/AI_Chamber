import { useState, type FormEvent } from 'react';
import { Download, Plug, Plus } from 'lucide-react';
import { useChamber } from '../context/ChamberContext';
import { parseDeviceEndpoint } from '../hardware/iotAdapter';
import type { useDeviceTelemetry } from '../hardware/useDeviceTelemetry';
import type { CultivationBatch, SpeciesId } from '../types/chamber';
import { downloadCsvFile } from '../utils/exportCsv';
import { alertTone, clockTime, Empty, EventList, Panel, StatusPill } from './DashboardUi';

export function AlertsPanel() {
  const { state, acknowledgeAlert, resolveAlert, logAgentEvent } = useChamber();
  const [filter, setFilter] = useState<'open' | 'history'>('open');
  const alerts = state.alerts.filter((alert) => alert.resolved === (filter === 'history'));
  return <Panel title="Alarm register" subtitle="Digital twin conditions and operator acknowledgement" action={
    <div className="ops-segment">
      <button aria-pressed={filter === 'open'} onClick={() => setFilter('open')}>Open</button>
      <button aria-pressed={filter === 'history'} onClick={() => setFilter('history')}>Resolved</button>
    </div>
  }>
    {alerts.length ? <div className="ops-alarm-list">
      {alerts.map((alert) => <article key={alert.id} className="ops-alarm">
        <div className="ops-alarm-meta"><StatusPill tone={alertTone(alert.level)}>{alert.level.toLowerCase()}</StatusPill><span>{alert.category} · {alert.timestamp}</span></div>
        <h3>{alert.title}</h3>
        <p>{alert.description}</p>
        <p><strong>{alert.resolved ? 'Resolution' : 'Operator action'}</strong> {alert.resolved ? alert.resolutionNote : alert.recommendedAction}</p>
        {!alert.resolved && <div className="ops-vision-tools">
          <button className="ops-button" disabled={alert.acknowledged} onClick={() => {
            acknowledgeAlert(alert.id);
            logAgentEvent({ kind: 'operator', title: 'Alarm acknowledged', detail: alert.title });
          }}>{alert.acknowledged ? 'Acknowledged' : 'Acknowledge'}</button>
          {alert.acknowledged && !alert.id.startsWith('rule-') && <button className="ops-button" onClick={() => {
            resolveAlert(alert.id, 'Closed after operator review in simulation.');
            logAgentEvent({ kind: 'operator', title: 'Manual review closed', detail: alert.title });
          }}>Close review</button>}
        </div>}
      </article>)}
    </div> : <Empty>{filter === 'open' ? 'There are no open alarms.' : 'Resolved alarms will appear here.'}</Empty>}
  </Panel>;
}

export function BatchesPanel() {
  const { state, activeBatch, activeStageTarget, shelfReadings, setActiveBatch, createCultivationBatch,
    setBatchProgress, togglePlayGrowth, toggleBatchIsolation, harvestBatch } = useChamber();
  const [creating, setCreating] = useState(false);
  const [editSpecies, setEditSpecies] = useState<SpeciesId>('ganoderma');
  const batches = state.batches;
  const shelfName = (batch: CultivationBatch) => shelfReadings.some((reading) => reading.level === batch.rackIndex + 1) ? 'Shelf ' + (batch.rackIndex + 1) : 'Unassigned';

  function createBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const name = String(values.get('name')).trim();
    const substrate = String(values.get('substrate')).trim();
    if (!name || !substrate) return;
    createCultivationBatch({
      name, speciesId: editSpecies, rackIndex: Number(values.get('shelf')), blockCount: Number(values.get('units')),
      substrateType: substrate, substrateQuantityKg: Number(values.get('mass')),
      substrateMoisturePct: Number(values.get('moisture')),
      supplementType: 'None recorded', supplementQuantityKg: 0, pasteurizationStatus: 'Pending Verification',
    });
    setCreating(false);
  }

  return <div className="ops-stack">
    <Panel title="Batch register" subtitle="Simulated cultivation records by shelf" action={<button className="ops-button primary" onClick={() => setCreating(!creating)}><Plus size={16} />{creating ? 'Close form' : 'New batch'}</button>}>
      {creating && <form className="ops-form-grid ops-panel-body" onSubmit={createBatch}>
        <label>Batch name<input name="name" required maxLength={80} /></label>
        <label>Species<select value={editSpecies} onChange={(event) => setEditSpecies(event.target.value as SpeciesId)}>
          {Object.values(state.speciesProfiles).map((profile) => <option key={profile.id} value={profile.id}>{profile.commonName}</option>)}
        </select></label>
        <label>Shelf<select name="shelf">{shelfReadings.map((row) => <option key={row.level} value={row.level - 1}>Shelf {row.level}</option>)}</select></label>
        <label>Units<input name="units" type="number" min="1" max="200" defaultValue="1" required /></label>
        <label>Substrate type<input name="substrate" required maxLength={80} /></label>
        <label>Substrate mass (kg)<input type="number" name="mass" min="0.1" max="100" step="0.1" defaultValue="3" required /></label>
        <label>Substrate moisture (%)<input type="number" name="moisture" min="0" max="100" defaultValue="60" required /></label>
        <button className="ops-button primary" type="submit">Save simulated batch</button>
      </form>}
      <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>Batch</th><th>Location</th><th>Progress</th><th>Status</th></tr></thead><tbody>
          {batches.map((batch) => <tr key={batch.id} className={batch.id === activeBatch.id ? 'is-selected' : ''}>
            <td><button className="ops-link" onClick={() => setActiveBatch(batch.id)} aria-pressed={batch.id === activeBatch.id}>{batch.name}</button><small>{batch.id}</small></td>
            <td>{shelfName(batch)}</td><td><div className="ops-progress"><progress max="100" value={batch.growthProgress} aria-label={batch.id + ' progress'} /> {batch.growthProgress}%</div></td>
            <td><StatusPill tone={batch.isolated ? 'red' : batch.contaminationStatus === 'Normal' ? 'green' : 'amber'}>{batch.harvested ? 'Harvested' : batch.contaminationStatus}</StatusPill></td>
          </tr>)}
        </tbody>
      </table></div>
    </Panel>
    <div className="ops-grid-two">
      <Panel title="Active recipe" subtitle={activeBatch.id + ' · ' + shelfName(activeBatch)}>
        <div className="ops-panel-body ops-stack">
          <div><strong>{activeStageTarget.name}</strong><p className="ops-note">{activeStageTarget.description}</p></div>
          <div className="ops-readout-grid">
            <div><span>Temperature target</span><strong>{activeStageTarget.tempTarget} °C</strong></div>
            <div><span>Humidity target</span><strong>{activeStageTarget.humidityTarget}%</strong></div>
            <div><span>CO₂ threshold</span><strong>{activeStageTarget.co2Target} ppm</strong></div>
            <div><span>Pressure reference</span><strong>{activeStageTarget.pressureDiffMinPa} Pa</strong></div>
          </div>
          <label className="ops-field">Simulation timeline · {activeBatch.growthProgress}%
            <input type="range" aria-label="Simulation timeline" min="0" max="100" value={activeBatch.growthProgress} disabled={activeBatch.harvested || activeBatch.isolated} onChange={(event) => setBatchProgress(activeBatch.id, Number(event.target.value))} />
          </label>
          <div className="ops-vision-tools">
            <button className="ops-button primary" disabled={activeBatch.harvested || activeBatch.isolated || activeBatch.growthProgress >= 100} onClick={togglePlayGrowth}>{state.isPlayingGrowth ? 'Pause playback' : 'Play growth'}</button>
            <button className="ops-button" onClick={() => toggleBatchIsolation(activeBatch.id)}>{activeBatch.isolated ? 'Release isolation' : 'Isolate batch'}</button>
            <button className="ops-button" disabled={activeBatch.harvested || activeBatch.isolated || activeBatch.growthProgress < 98} onClick={() => harvestBatch(activeBatch.id)}>Record simulated harvest</button>
          </div>
        </div>
      </Panel>
      <Panel title="Shelf telemetry" subtitle="Current sensor estimates by rack position">
        <div className="ops-table-wrap"><table className="ops-table">
          <thead><tr><th>Shelf</th><th>Temp</th><th>RH</th><th>CO₂</th></tr></thead>
          <tbody>{shelfReadings.map((shelf) => <tr key={shelf.level}><td>Shelf {shelf.level}<small>{shelf.sensorIds}</small></td><td>{shelf.temperatureC} °C</td><td>{shelf.humidityPct}%</td><td>{shelf.co2Ppm} ppm</td></tr>)}</tbody>
        </table></div>
      </Panel>
    </div>
  </div>;
}

export function ReportsPanel({ device }: { device: ReturnType<typeof useDeviceTelemetry> }) {
  const { state } = useChamber();
  const simulation = state.operatingMode === 'simulation';
  const active = state.alerts.filter((alert) => !alert.resolved).length;
  const sampleCount = simulation ? state.dataLogger.length : device.history.length;
  function exportReadings() {
    if (!simulation) {
      downloadCsvFile('urban-hyphae-device-telemetry.csv', ['Source', 'Timestamp', 'Device', 'Temperature °C', 'RH %', 'CO₂ ppm', 'Chamber ΔP Pa', 'Airflow m³/h', 'Door closed', 'Tank %'],
        device.history.map((row) => ['LIVE_DEVICE', row.timestamp, row.deviceId, row.temperatureC, row.humidityPct, row.co2Ppm, row.pressureDiffPa, row.airflowM3h, row.doorClosed, row.waterLevelPct]));
      return;
    }
    downloadCsvFile('urban-hyphae-simulated-telemetry.csv', ['Source', 'Timestamp', 'Temperature °C', 'RH %', 'CO₂ ppm', 'Chamber ΔP Pa', 'HEPA ΔP Pa', 'Airflow m³/h', 'Door open', 'Reservoir %'],
      state.dataLogger.map((row) => ['SIMULATED', row.timestamp, row.tempC, row.rhPct, row.co2Ppm, row.chamberDpPa, row.hepaDpPa, row.airflowM3h, row.doorOpen, row.waterPct.toFixed(1)]));
  }
  return <div className="ops-stack">
    <Panel title="Operations report" subtitle={simulation ? 'Automatically updated as the digital twin runs' : 'Validated readings collected in this device session'}>
      <div className="ops-panel-body ops-stack">
        <div className="ops-readout-grid">
          <div><span>Readings available</span><strong>{sampleCount}</strong></div>
          {simulation && <>
            <div><span>Open alarms</span><strong>{active}</strong></div>
            <div><span>Water used by twin</span><strong>{state.environment.waterConsumedLiters.toFixed(2)} L</strong></div>
            <div><span>Completed simulations</span><strong>{state.batches.filter((batch) => batch.harvested).length} harvests</strong></div>
          </>}
        </div>
        <div className="ops-vision-tools">
          <button className="ops-button primary" disabled={!sampleCount} onClick={exportReadings}><Download size={16} />Telemetry CSV</button>
          {simulation && <button className="ops-button" disabled={!state.agent.journal.length} onClick={() => downloadCsvFile(
            'urban-hyphae-workflow-audit.csv', ['UTC Timestamp', 'Type', 'Event', 'Detail'],
            state.agent.journal.map((event) => [event.timestamp, event.kind, event.title, event.detail])
          )}><Download size={16} />Audit CSV</button>}
        </div>
      </div>
    </Panel>
    {simulation && <div className="ops-grid-two">
      <Panel title="Automatic summaries" subtitle="A report is recorded each minute while the digital twin runs">
        {state.agent.journal.some((event) => event.kind === 'report')
          ? <EventList events={state.agent.journal.filter((event) => event.kind === 'report')} />
          : <Empty>The first summary appears after one minute of simulation.</Empty>}
      </Panel>
      <Panel title="Maintenance checklist" subtitle="Operator sign-off for cleaning and inspections"><MaintenanceTasks /></Panel>
    </div>}
  </div>;
}

function MaintenanceTasks() {
  const { state, toggleCleaningTask, logAgentEvent } = useChamber();
  return <ul className="ops-checklist">{state.hygiene.cleaningChecklist.map((task) => <li key={task.id}>
    <label><input type="checkbox" checked={task.completed} onChange={() => {
      toggleCleaningTask(task.id);
      logAgentEvent({ kind: 'operator', title: task.completed ? 'Maintenance item reopened' : 'Maintenance item completed', detail: task.title });
    }} /><span><strong>{task.title}</strong><small>{task.frequency} · {task.area}</small></span></label>
  </li>)}</ul>;
}

export function SettingsPanel({ device }: { device: ReturnType<typeof useDeviceTelemetry> }) {
  const { state, setOperatingMode, setAgentEnabled, setChamberModel, setAmbientProfile, updateDeviceConfig } = useChamber();
  const [url, setUrl] = useState(state.deviceConfig.protocol === 'REST Polling' ? state.deviceConfig.endpointUrl : '');
  const [error, setError] = useState('');
  const simulation = state.operatingMode === 'simulation';

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const endpointUrl = parseDeviceEndpoint(url.trim());
      updateDeviceConfig({ protocol: 'REST Polling', endpointUrl, connected: false, lastHeartbeat: null });
      setOperatingMode('real_device');
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Enter a valid gateway endpoint.');
    }
  }
  return <div className="ops-grid-two">
    <Panel title="Data source" subtitle="Use the simulator or connect a read-only gateway" action={<Plug size={21} className="ops-green-icon" />}>
      <form className="ops-panel-body ops-stack" onSubmit={connect}>
        <label className="ops-field">REST telemetry endpoint<input type="url" placeholder="http://chamber-gateway.local/telemetry" value={url} onChange={(event) => setUrl(event.target.value)} required /></label>
        {error && <p role="alert" className="ops-form-error">{error}</p>}
        <div className="ops-vision-tools">
          <button type="submit" className="ops-button primary" disabled={!simulation && url.trim() === state.deviceConfig.endpointUrl}>Connect gateway</button>
          <button type="button" className="ops-button" onClick={() => setOperatingMode('simulation')} disabled={simulation}>Use digital twin</button>
        </div>
        {!simulation && <p className="ops-note" role="status">{device.message}{device.packet && ' Last valid packet at ' + clockTime(device.packet.timestamp) + '.'}</p>}
        <p className="ops-note">The REST gateway must serve fresh, quality-flagged packets and allow this dashboard origin. The device retains control of its outputs.</p>
      </form>
    </Panel>
    <Panel title="Digital twin settings" subtitle="Configuration for simulation and model demonstrations">
      <div className="ops-panel-body ops-stack">
        <label className="ops-field">Chamber model
          <select value={state.viewport.chamberModel} disabled={!simulation} onChange={(event) => setChamberModel(event.target.value as typeof state.viewport.chamberModel)}>
            <option value="industrial_1642l">Industrial SS304 · 1,642 L</option>
            <option value="client_4x3_2ft">Client 4 × 3 ft · 3-tier concept</option>
            <option value="compact_polycarbonate">Compact polycarbonate · 4 tiers</option>
          </select>
        </label>
        <label className="ops-field">Ambient profile
          <select value={state.ambientProfile} disabled={!simulation} onChange={(event) => setAmbientProfile(event.target.value as typeof state.ambientProfile)}>
            <option value="cleanroom_ac">Air-conditioned cleanroom</option><option value="pilot_shed">Warm pilot shed</option>
          </select>
        </label>
        <label className="ops-check"><input type="checkbox" disabled={!simulation} checked={state.agent.enabled && state.controls.autoControlEnabled} onChange={(event) => setAgentEnabled(event.target.checked)} />Enable recipe automation</label>
      </div>
    </Panel>
  </div>;
}
