import { lazy, Suspense, useState } from 'react';
import { ArrowUpRight, CameraOff, Crosshair, Droplets, Layers, Thermometer, Waves, Wind } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { useEcosystemClient } from '../api/ecosystemClient';
import { CanvasErrorBoundary } from '../components/CanvasErrorBoundary';
import type { EcosystemSnapshot } from '../types/chamber';
import type { TrayMetric, TraySample } from './chamberObservations';
import './automation.css';

const AutomationChamber = lazy(() => import('./AutomationChamber'));

const METRICS = [
  { key: 'humidityPct', label: 'Humidity', unit: '% RH', precision: 1, icon: Droplets },
  { key: 'temperatureC', label: 'Temperature', unit: '°C', precision: 1, icon: Thermometer },
  { key: 'co2Ppm', label: 'CO₂', unit: 'ppm', precision: 0, icon: Waves },
  { key: 'airflowMs', label: 'Air speed', unit: 'm/s', precision: 2, icon: Wind },
] satisfies Array<{ key: TrayMetric; label: string; unit: string; precision: number; icon: typeof Droplets }>;

function timeLabel(at: number) {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function TrayObservationPage({ snapshot, client, samples }: {
  snapshot: EcosystemSnapshot;
  client: ReturnType<typeof useEcosystemClient>;
  samples: TraySample[];
}) {
  const { batches, activeBatchId, visualInspections, speciesProfiles } = snapshot.simulationState;
  const { shelfReadings, dataSourceTag } = snapshot;
  const [level, setLevel] = useState<number | null>(null);
  const [locateRequest, setLocateRequest] = useState(1);
  const [metricKey, setMetricKey] = useState<TrayMetric>('humidityPct');
  const activeLevel = (batches.find((batch) => batch.id === activeBatchId)?.rackIndex ?? 0) + 1;
  const reading = shelfReadings.find((shelf) => shelf.level === (level ?? activeLevel)) ?? shelfReadings[0];
  const stale = !client.wsConnected || dataSourceTag === 'OFFLINE_LAST_KNOWN';
  const lastSample = samples.at(-1)?.at;
  const latestReading = stale ? samples.at(-1)?.readings.find((shelf) => shelf.level === reading?.level) ?? reading : reading;
  const batch = batches.find((item) => item.rackIndex === (reading?.level ?? 0) - 1);
  const stage = batch ? speciesProfiles[batch.speciesId]?.stages.find((item) => item.stage === batch.stage) : undefined;
  const inspection = batch ? visualInspections.find((item) => item.batchId === batch.id) : undefined;
  const metric = METRICS.find((item) => item.key === metricKey) ?? METRICS[0];
  const trend = samples.flatMap((sample) => {
    const tray = sample.readings.find((shelf) => shelf.level === reading?.level);
    return tray ? [{ at: sample.at, value: tray[metricKey] }] : [];
  });

  function locateTray(nextLevel: number) {
    setLevel(nextLevel);
    setLocateRequest((request) => request + 1);
  }

  if (!reading || !latestReading) return <p className="dash-empty">No trays are available for this chamber.</p>;

  return (
    <div className="dash-stack tray-observation">
      <div className="tray-selector" aria-label="Tray selection">
        {shelfReadings.map((shelf) => {
          const assigned = batches.find((item) => item.rackIndex === shelf.level - 1);
          return (
            <button key={shelf.level} type="button" aria-pressed={shelf.level === reading.level}
              onClick={() => locateTray(shelf.level)}>
              <span><Layers size={15} /> Tray {shelf.level}</span>
              <strong>{assigned?.name ?? 'Unassigned'}</strong>
              <small>{assigned?.id ?? shelf.label}</small>
            </button>
          );
        })}
      </div>

      <div className="automation-grid tray-workspace">
        <section className="dash-panel automation-chamber" aria-labelledby="tray-view-heading">
          <header className="automation-panel-head">
            <h2 id="tray-view-heading">Tray {reading.level} in 3D</h2>
            <span className="automation-sync" data-live={!stale}>{stale ? 'Last known' : 'State synced'}</span>
            <button type="button" className="dash-btn small automation-open" onClick={() => locateTray(reading.level)}>
              <Crosshair size={14} /> Center tray
            </button>
          </header>
          <CanvasErrorBoundary>
            <Suspense fallback={<div className="automation-viewport automation-viewport-loading" role="status">Loading tray view…</div>}>
              <AutomationChamber client={client} locateRequest={locateRequest} onTraySelect={locateTray}
                equipmentFocus={{ objectId: `tray-level-${reading.level}`, label: `Tray ${reading.level}`,
                  detail: batch?.id ?? 'Unassigned', confirmed: false, tray: true }} />
            </Suspense>
          </CanvasErrorBoundary>
          <div className="tray-viewport-footer"><CameraOff size={15} /> Digital twin <span>Tray camera feed unavailable</span></div>
        </section>

        <section className="dash-panel automation-summary tray-details" aria-labelledby="tray-readings-heading">
          <header className="automation-panel-head">
            <h2 id="tray-readings-heading">Tray {reading.level} readings</h2>
            {lastSample !== undefined && <time dateTime={new Date(lastSample).toISOString()}>{timeLabel(lastSample)}</time>}
          </header>
          <div className="tray-readings-source">
            {stale ? 'Last known shelf estimates' : dataSourceTag === 'SIMULATED' ? 'Simulated shelf estimates' : 'Shelf estimates from live chamber telemetry'}
          </div>
          <div className="tray-metrics" aria-label="Select chart metric">
            {METRICS.map(({ key, label, unit, precision, icon: Icon }) => (
              <button type="button" key={key} aria-pressed={key === metricKey} onClick={() => setMetricKey(key)}>
                <span><Icon size={15} /> {label}</span>
                <strong>{latestReading[key].toFixed(precision)} <small>{unit}</small></strong>
                <ArrowUpRight className="tray-metric-arrow" size={14} aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="tray-batch">
            <h3>Batch and inspection</h3>
            {batch ? (
              <>
                <strong>{batch.name} <small>{batch.id}</small></strong>
                <div className="tray-progress-label"><span>{stage?.shortName ?? `Stage ${batch.stage}`}</span><span>{batch.growthProgress.toFixed(0)}%</span></div>
                <progress aria-label="Recorded batch growth progress" value={batch.growthProgress} max={100} />
                <p>{inspection ? `${inspection.verdict} · ${inspection.source}` : 'No inspection recorded for this batch.'}</p>
              </>
            ) : <p>No batch assigned to this tray.</p>}
          </div>
        </section>
      </div>

      <section className="dash-panel automation-summary tray-trend" aria-labelledby="tray-trend-heading">
        <header className="automation-panel-head">
          <h2 id="tray-trend-heading">Tray {reading.level} {metric.label.toLowerCase()} trend</h2>
          <span>{trend.length} recent samples · {metric.unit}</span>
        </header>
        {trend.length < 2 ? <p className="dash-empty">Waiting for the next telemetry sample.</p> : (
          <div className="automation-chart" role="img" aria-label={`Tray ${reading.level} ${metric.label} history in ${metric.unit}`}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend} margin={{ top: 8, right: 25, bottom: 3, left: 5 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis type="number" dataKey="at" domain={['dataMin', 'dataMax']} tickFormatter={timeLabel} minTickGap={38}
                  tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <YAxis width={42} domain={['dataMin', 'dataMax']} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
                <Tooltip labelFormatter={(value) => timeLabel(Number(value))}
                  formatter={(value) => [`${String(value)} ${metric.unit}`, metric.label]}
                  contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }} />
                <Line dataKey="value" stroke="var(--accent-strong)" strokeWidth={2.4} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
