import { useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Droplets,
  FlaskConical,
  Pause,
  Play,
  Plus,
  ScanLine,
  ShieldAlert,
  Sprout,
  Upload,
} from 'lucide-react';
import { getStageTarget } from '../simulation/species';
import { isAssigned } from '../simulation/chamberLayout';
import {
  analyzeTray,
  makeTraySample,
  TRAY_SAMPLES,
  VISION_MODEL_VERSION,
  VISION_TRAINING_COUNT,
  type TraySample,
} from '../simulation/visionModel';
import type {
  AuthSession,
  CultivationBatch,
  EcosystemSnapshot,
  GrowthStageId,
  InspectionVerdict,
  SpeciesId,
  StageEnvironmentTarget,
  VisualIndicatorType,
} from '../types/chamber';

type ActionRunner = (fn: () => Promise<unknown>) => void;

export function ProductionManagementPage({
  snapshot,
  auth,
  onSetActiveBatch,
  onCreateBatch,
  onSetBatchProgress,
  onTogglePlayback,
  onIsolateBatch,
  onHarvestBatch,
  onUpdateStageTarget,
  runAction,
}: {
  snapshot: EcosystemSnapshot;
  auth: AuthSession | null;
  onSetActiveBatch: (id: string) => Promise<unknown>;
  onCreateBatch: (p: {
    name: string;
    speciesId: SpeciesId;
    rackIndex: number;
    blockCount: number;
    substrateType: string;
    substrateQuantityKg: number;
    substrateMoisturePct: number;
    supplementType: string;
    supplementQuantityKg: number;
    pasteurizationStatus: CultivationBatch['pasteurizationStatus'];
  }) => Promise<unknown>;
  onSetBatchProgress: (id: string, progress: number) => Promise<unknown>;
  onTogglePlayback: (playing?: boolean, speed?: number) => Promise<unknown>;
  onIsolateBatch: (id: string, reason?: string) => Promise<unknown>;
  onHarvestBatch: (id: string) => Promise<unknown>;
  onUpdateStageTarget: (
    speciesId: SpeciesId,
    stageId: GrowthStageId,
    patch: Partial<StageEnvironmentTarget>
  ) => Promise<unknown>;
  runAction: ActionRunner;
}) {
  const { simulationState: sim, shelfReadings } = snapshot;
  const activeBatch = sim.batches.find((b) => b.id === sim.activeBatchId) ?? sim.batches[0];
  const activeProfile = sim.speciesProfiles[activeBatch.speciesId];
  const activeStage = getStageTarget(activeProfile, activeBatch.stage);
  const isOperator = auth?.role === 'operator' || auth?.role === 'administrator';
  const isAdmin = auth?.role === 'administrator';

  const [showCreate, setShowCreate] = useState(false);
  const [newSpecies, setNewSpecies] = useState<SpeciesId>('ganoderma');
  const [editTemp, setEditTemp] = useState(activeStage.tempTarget);
  const [editRh, setEditRh] = useState(activeStage.humidityTarget);
  const [editCo2, setEditCo2] = useState(activeStage.co2Target);

  function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    runAction(() =>
      onCreateBatch({
        name: String(fd.get('name')),
        speciesId: newSpecies,
        rackIndex: Number(fd.get('rackIndex')),
        blockCount: Number(fd.get('blockCount')),
        substrateType: String(fd.get('substrateType')),
        substrateQuantityKg: Number(fd.get('substrateKg')),
        substrateMoisturePct: Number(fd.get('moisturePct')),
        supplementType: 'Unsupplemented Control',
        supplementQuantityKg: 0,
        pasteurizationStatus: 'Sterilized (121°C / 90m)',
      })
    );
    setShowCreate(false);
  }

  return (
    <div className="dash-stack">
      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h2>Cultivation Batches &amp; Shelf Assignments</h2>
            <p>
              Configurable stage workflows (Substrate Prep → Inoculation → Incubation → Colonization →
              Maturation / Optional Fruiting → Harvest)
            </p>
          </div>
          <button
            type="button"
            className="dash-btn primary"
            disabled={!isOperator}
            onClick={() => setShowCreate((v) => !v)}
          >
            <Plus size={15} /> {showCreate ? 'Cancel' : 'New Batch'}
          </button>
        </div>

        {showCreate && (
          <form className="dash-form-grid dash-mb-md" onSubmit={handleCreate}>
            <label className="dash-field">
              <span>Batch Name</span>
              <input name="name" required maxLength={80} placeholder="Ganoderma Leather Trial F" />
            </label>
            <label className="dash-field">
              <span>Species Protocol</span>
              <select
                value={newSpecies}
                onChange={(e) => setNewSpecies(e.target.value as SpeciesId)}
              >
                {Object.values(sim.speciesProfiles).map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.commonName} ({sp.scientificName})
                  </option>
                ))}
              </select>
            </label>
            <label className="dash-field">
              <span>Shelf / Tier</span>
              <select name="rackIndex" defaultValue="0">
                {shelfReadings.map((s) => (
                  <option key={s.level} value={s.level - 1}>
                    Shelf {s.level}
                  </option>
                ))}
              </select>
            </label>
            <label className="dash-field">
              <span>Substrate Type</span>
              <input name="substrateType" required defaultValue="Autoclaved Sawdust + Rice Straw" />
            </label>
            <label className="dash-field">
              <span>Units</span>
              <input name="blockCount" type="number" min={1} max={100} defaultValue={1} required />
            </label>
            <label className="dash-field">
              <span>Substrate Mass (kg)</span>
              <input name="substrateKg" type="number" step="0.1" min={0.5} defaultValue={4.0} required />
            </label>
            <label className="dash-field">
              <span>Initial Moisture (%)</span>
              <input name="moisturePct" type="number" min={30} max={85} defaultValue={65} required />
            </label>
            <div className="dash-field dash-align-end">
              <button type="submit" className="dash-btn primary">
                Register Batch
              </button>
            </div>
          </form>
        )}

        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>
                <th>Batch</th>
                <th>Species &amp; Shelf</th>
                <th>Current Stage</th>
                <th>Progress</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {sim.batches.map((b) => {
                const prof = sim.speciesProfiles[b.speciesId];
                const st = getStageTarget(prof, b.stage);
                const selected = b.id === activeBatch.id;
                const assigned = isAssigned(b, sim.viewport.chamberModel);
                return (
                  <tr key={b.id} className={selected ? 'is-selected' : ''}>
                    <td>
                      <button
                        type="button"
                        className="dash-link-btn"
                        disabled={!assigned || !isOperator}
                        onClick={() => runAction(() => onSetActiveBatch(b.id))}
                      >
                        {b.name}
                      </button>
                      <small className="block mono">{b.id}</small>
                    </td>
                    <td>
                      <div>{prof.commonName}</div>
                      <small className="mono">{assigned ? `Shelf ${b.rackIndex + 1}` : 'Unassigned'} · {b.substrateType}</small>
                    </td>
                    <td>
                      <strong>Stage {st.stage}: {st.shortName}</strong>
                      <small className="block">{st.zone}</small>
                    </td>
                    <td>
                      <div className="dash-progress-cell">
                        <progress max={100} value={b.growthProgress} />
                        <span className="mono">{b.growthProgress}%</span>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`dash-badge ${
                          b.isolated
                            ? 'red'
                            : b.harvested
                              ? 'muted'
                              : b.contaminationStatus === 'Normal'
                                ? 'green'
                                : 'amber'
                        }`}
                      >
                        {b.harvested ? 'Harvested' : b.contaminationStatus}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="dash-grid-two">
        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Active Stage Protocol &amp; Timeline</h2>
              <p>
                {activeProfile.commonName} ({activeProfile.scientificName}) · {activeProfile.roleLabel}
              </p>
            </div>
            <Sprout size={18} />
          </div>

          <div className="dash-stack-sm">
            <div className="dash-kv-grid">
              <div>
                <span>Active Stage</span>
                <strong>{activeStage.name}</strong>
              </div>
              <div>
                <span>Target Climate</span>
                <strong className="mono">
                  {activeStage.tempTarget}°C · {activeStage.humidityTarget}% RH · {activeStage.co2Target} ppm
                </strong>
              </div>
            </div>

            <p className="dash-small">{activeStage.description}</p>
            <p className="dash-hint">{activeProfile.trialCaution}</p>

            <label className="dash-field">
              <span>Batch Lifecycle Scrubber ({activeBatch.growthProgress}%)</span>
              <input
                type="range"
                min={0}
                max={100}
                disabled={!isOperator || activeBatch.harvested || activeBatch.isolated}
                value={activeBatch.growthProgress}
                onChange={(e) =>
                  runAction(() => onSetBatchProgress(activeBatch.id, Number(e.target.value)))
                }
              />
            </label>

            <div className="dash-btn-row">
              <button
                type="button"
                className="dash-btn primary"
                disabled={!isOperator || activeBatch.harvested || activeBatch.isolated}
                onClick={() => runAction(() => onTogglePlayback(!sim.isPlayingGrowth))}
              >
                {sim.isPlayingGrowth ? <Pause size={15} /> : <Play size={15} />}
                {sim.isPlayingGrowth ? 'Pause Growth' : 'Play Growth'}
              </button>
              <button
                type="button"
                className="dash-btn"
                disabled={!isOperator}
                onClick={() => runAction(() => onIsolateBatch(activeBatch.id))}
              >
                {activeBatch.isolated ? 'Release Isolation' : 'Isolate Batch'}
              </button>
              <button
                type="button"
                className="dash-btn"
                disabled={
                  !isOperator ||
                  activeBatch.harvested ||
                  activeBatch.isolated ||
                  activeBatch.growthProgress < 84
                }
                onClick={() => runAction(() => onHarvestBatch(activeBatch.id))}
              >
                Record Harvest
              </button>
            </div>

            {isAdmin && (
              <div className="dash-subbox">
                <h4>Configure Stage {activeStage.stage} Targets (Admin)</h4>
                <div className="dash-form-grid compact">
                  <label className="dash-field">
                    <span>Temp (°C)</span>
                    <input
                      type="number"
                      step="0.5"
                      value={editTemp}
                      onChange={(e) => setEditTemp(Number(e.target.value))}
                    />
                  </label>
                  <label className="dash-field">
                    <span>RH (%)</span>
                    <input
                      type="number"
                      step="1"
                      value={editRh}
                      onChange={(e) => setEditRh(Number(e.target.value))}
                    />
                  </label>
                  <label className="dash-field">
                    <span>CO₂ (ppm)</span>
                    <input
                      type="number"
                      step="50"
                      value={editCo2}
                      onChange={(e) => setEditCo2(Number(e.target.value))}
                    />
                  </label>
                  <div className="dash-field dash-align-end">
                    <button
                      type="button"
                      className="dash-btn primary"
                      onClick={() =>
                        runAction(() =>
                          onUpdateStageTarget(activeBatch.speciesId, activeStage.stage, {
                            tempTarget: editTemp,
                            humidityTarget: editRh,
                            co2Target: editCo2,
                          })
                        )
                      }
                    >
                      Save Targets
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Stage Target Matrix &amp; Harvest History</h2>
              <p>All stages for {activeProfile.commonName} + completed harvests</p>
            </div>
            <FlaskConical size={18} />
          </div>

          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Stage</th>
                  <th>Temp (°C)</th>
                  <th>RH (%)</th>
                  <th>CO₂ Max</th>
                  <th>ΔP Min</th>
                </tr>
              </thead>
              <tbody>
                {activeProfile.stages.map((st) => (
                  <tr key={st.stage} className={st.stage === activeStage.stage ? 'is-selected' : ''}>
                    <td>
                      <strong>{st.stage}. {st.shortName}</strong>
                      <small className="block">{st.progressRange[0]}–{st.progressRange[1]}%</small>
                    </td>
                    <td className="mono">{st.tempMin}–{st.tempMax} ({st.tempTarget})</td>
                    <td className="mono">{st.humidityMin}–{st.humidityMax} ({st.humidityTarget})</td>
                    <td className="mono">{st.co2Max} ppm</td>
                    <td className="mono">+{st.pressureDiffMinPa} Pa</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 className="dash-mt-md">Completed Harvest History</h4>
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Date &amp; Batch</th>
                  <th>Species</th>
                  <th>Yield &amp; BE%</th>
                  <th>Grade</th>
                </tr>
              </thead>
              <tbody>
                {sim.harvestRecords.map((h) => (
                  <tr key={h.id}>
                    <td className="mono">
                      {h.date} · {h.batchId}
                    </td>
                    <td>{h.speciesName}</td>
                    <td className="mono">
                      {h.weightKg} kg ({h.biologicalEfficiencyPct}%)
                    </td>
                    <td>
                      <span className="dash-badge green">{h.qualityGrade}</span>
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

export function NutritionSubstratePage({
  snapshot,
  auth,
  onDispenseNutrient,
  onRefillReservoir,
  runAction,
}: {
  snapshot: EcosystemSnapshot;
  auth: AuthSession | null;
  onDispenseNutrient: (p: {
    batchId: string;
    nutrientId: string;
    quantity: number;
    humanApproved: boolean;
    notes: string;
  }) => Promise<unknown>;
  onRefillReservoir: (target: 'water' | 'feeding_pan') => Promise<unknown>;
  runAction: ActionRunner;
}) {
  const { simulationState: sim } = snapshot;
  const env = sim.environment;
  const isOperator = auth?.role === 'operator' || auth?.role === 'administrator';

  const [selectedBatchId, setSelectedBatchId] = useState(sim.activeBatchId);
  const [selectedNutrientId, setSelectedNutrientId] = useState(
    snapshot.nutrientInventory[0]?.id ?? 'nut-malt'
  );
  const [quantity, setQuantity] = useState(0.45);
  const [humanApproved, setHumanApproved] = useState(false);
  const [notes, setNotes] = useState('Scheduled Stage 5 hydration & broth feed');

  const selectedNutrient = snapshot.nutrientInventory.find((n) => n.id === selectedNutrientId);

  function handleDispense(e: FormEvent) {
    e.preventDefault();
    runAction(async () => {
      await onDispenseNutrient({
        batchId: selectedBatchId,
        nutrientId: selectedNutrientId,
        quantity,
        humanApproved,
        notes,
      });
      setHumanApproved(false);
    });
  }

  return (
    <div className="dash-stack">
      <div className="dash-kpi-grid">
        <div className="dash-kpi-card">
          <span>Substrate Moisture</span>
          <strong className="mono">{env.substrateMoisture.toFixed(1)}%</strong>
          <small>Target window 60–68%</small>
        </div>
        <div className="dash-kpi-card">
          <span>Substrate N-P-K (mg/kg)</span>
          <strong className="mono">
            {env.nitrogenMgKg} / {env.phosphorusMgKg} / {env.potassiumMgKg}
          </strong>
          <small>Bed chemistry probe</small>
        </div>
        <div className="dash-kpi-card">
          <span>Substrate pH</span>
          <strong className="mono">{env.substratePh.toFixed(2)}</strong>
          <small>Optimal 5.0 – 7.4</small>
        </div>
        <div className="dash-kpi-card">
          <span>Water &amp; Feeding Pan</span>
          <strong className="mono">
            {env.waterTankLevelPct.toFixed(0)}% / {env.feedingPanLevelPct.toFixed(0)}%
          </strong>
          <div className="dash-btn-row dash-mt-xs">
            <button
              type="button"
              className="dash-btn small"
              disabled={!isOperator}
              onClick={() => runAction(() => onRefillReservoir('water'))}
            >
              Refill Water
            </button>
            <button
              type="button"
              className="dash-btn small"
              disabled={!isOperator}
              onClick={() => runAction(() => onRefillReservoir('feeding_pan'))}
            >
              Refill Pan
            </button>
          </div>
        </div>
      </div>

      <div className="dash-grid-two">
        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Human-Approved Nutrient Dispensing</h2>
              <p>
                Automated LLM-only dispensing is strictly disabled; calibrated recipe confirmation &amp;
                safety interlocks are mandatory.
              </p>
            </div>
            <Droplets size={18} />
          </div>

          <form className="dash-stack-sm" onSubmit={handleDispense}>
            <div className="dash-form-grid">
              <label className="dash-field">
                <span>Target Batch</span>
                <select
                  value={selectedBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                >
                  {sim.batches.filter((b) => isAssigned(b, sim.viewport.chamberModel)).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.id} — {b.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="dash-field">
                <span>Nutrient / Solution</span>
                <select
                  value={selectedNutrientId}
                  onChange={(e) => setSelectedNutrientId(e.target.value)}
                >
                  {snapshot.nutrientInventory.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.quantity} {n.unit} avail)
                    </option>
                  ))}
                </select>
              </label>

              <label className="dash-field">
                <span>Calibrated Quantity ({selectedNutrient?.unit ?? 'L'})</span>
                <input
                  type="number"
                  step="0.05"
                  min={0.05}
                  max={1000}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                />
              </label>

              <label className="dash-field">
                <span>Protocol Note</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={120}
                />
              </label>
            </div>

            <label className="dash-check">
              <input
                type="checkbox"
                checked={humanApproved}
                onChange={(e) => setHumanApproved(e.target.checked)}
              />
              <span>
                I verify the recipe quantity, feeding pan readiness ({env.feedingPanLevelPct.toFixed(0)}%),
                and door seal, and explicitly authorize this{' '}
                {sim.operatingMode === 'simulation' ? 'simulated' : 'physical'} dispense command.
              </span>
            </label>

            <button
              type="submit"
              className="dash-btn primary"
              disabled={!isOperator || !humanApproved}
            >
              Execute Approved Feeding Command
            </button>
          </form>
        </section>

        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Recommended Feeding Schedule</h2>
              <p>Stage-driven nutrient &amp; hydration guidelines</p>
            </div>
          </div>
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Batch / Stage</th>
                  <th>Solution &amp; Dose</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.feedingSchedules.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong className="mono">{s.batchId}</strong> · Stage {s.stageNumber}
                      <small className="block">{s.rationale}</small>
                    </td>
                    <td className="mono">
                      {s.nutrientName}
                      <small className="block">
                        {s.recommendedQty} {s.unit} / {s.intervalHours}h
                      </small>
                    </td>
                    <td>
                      <span
                        className={`dash-badge ${
                          s.status === 'Due' ? 'amber' : s.status === 'On Hold' ? 'red' : 'green'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="dash-grid-two">
        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Nutrient &amp; Consumable Inventory</h2>
              <p>Stock levels, lot traceability, and minimum thresholds</p>
            </div>
          </div>
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Item &amp; Lot</th>
                  <th>Category</th>
                  <th>Stock</th>
                  <th>Min</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.nutrientInventory.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.name}</strong>
                      <small className="block mono">Lot {item.lotNumber}</small>
                    </td>
                    <td>{item.category}</td>
                    <td className="mono">
                      <strong>
                        {item.quantity} {item.unit}
                      </strong>
                    </td>
                    <td className="mono">
                      {item.minThreshold} {item.unit}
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
              <h2>Feeding History</h2>
              <p>Audited human-approved dosing records &amp; hardware acks</p>
            </div>
          </div>
          {snapshot.feedingHistory.length === 0 ? (
            <p className="dash-empty">No feeding events recorded yet.</p>
          ) : (
            <div className="dash-table-wrap">
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>Time &amp; Batch</th>
                    <th>Nutrient &amp; Qty</th>
                    <th>Approver &amp; Ack</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.feedingHistory.map((f) => (
                    <tr key={f.id}>
                      <td className="mono">
                        {new Date(f.timestamp).toLocaleTimeString()} · {f.batchId}
                      </td>
                      <td>
                        <strong>{f.nutrientName}</strong>
                        <small className="block mono">
                          {f.quantity} {f.unit} ({f.mode})
                        </small>
                      </td>
                      <td>
                        <div>{f.approvedBy}</div>
                        <small className="block">{f.hardwareAck}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function ContaminationAnomalyPage({
  snapshot,
  auth,
  onRecordInspection,
  onAckAlert,
  onResolveAlert,
  runAction,
}: {
  snapshot: EcosystemSnapshot;
  auth: AuthSession | null;
  onRecordInspection: (p: {
    cameraId: string;
    batchId: string;
    rackLabel: string;
    indicator: VisualIndicatorType;
    verdict: InspectionVerdict;
    inspectorName: string;
    notes: string;
    correctiveAction: string;
    confirmedByHuman: boolean;
  }) => Promise<unknown>;
  onAckAlert: (id: string) => Promise<unknown>;
  onResolveAlert: (id: string, note: string) => Promise<unknown>;
  runAction: ActionRunner;
}) {
  const { simulationState: sim } = snapshot;
  const isOperator = auth?.role === 'operator' || auth?.role === 'administrator';

  // Local Tray Vision segmentation state
  const fileRef = useRef<HTMLInputElement>(null);
  const [visionResult, setVisionResult] = useState<{
    title: string;
    source: string;
    coverage: number;
    unusual: number;
    origUrl: string;
    maskUrl: string;
  } | null>(null);
  const [visionErr, setVisionErr] = useState('');

  const [inspBatch, setInspBatch] = useState(sim.activeBatchId);
  const [indicator, setIndicator] = useState<VisualIndicatorType>('Green mold-like patches');
  const [verdict, setVerdict] = useState<InspectionVerdict>('Requires manual inspection');
  const [confirmedByHuman, setConfirmedByHuman] = useState(false);
  const [notes, setNotes] = useState('');

  function frameToUrl(w: number, h: number, data: Uint8ClampedArray) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    const img = ctx.createImageData(w, h);
    img.data.set(data);
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  function runSample(sample: TraySample) {
    setVisionErr('');
    const frame = makeTraySample(sample);
    const out = analyzeTray(frame);
    setVisionResult({
      title: TRAY_SAMPLES[sample],
      source: 'Synthetic Sample',
      coverage: out.coveragePct,
      unusual: out.unusualPct,
      origUrl: frameToUrl(frame.width, frame.height, frame.data),
      maskUrl: frameToUrl(frame.width, frame.height, out.mask),
    });
  }

  async function handleUpload(e: FormEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    setVisionErr('');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const scale = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const frame = ctx.getImageData(0, 0, c.width, c.height);
      const out = analyzeTray(frame);
      setVisionResult({
        title: file.name,
        source: 'Uploaded Tray Photo',
        coverage: out.coveragePct,
        unusual: out.unusualPct,
        origUrl: frameToUrl(frame.width, frame.height, frame.data),
        maskUrl: frameToUrl(frame.width, frame.height, out.mask),
      });
    } catch {
      setVisionErr('Could not decode tray image. Use JPEG, PNG, or WebP.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function submitInspection(e: FormEvent) {
    e.preventDefault();
    runAction(() =>
      onRecordInspection({
        cameraId: 'CAM-01',
        batchId: inspBatch,
        rackLabel: 'Chamber Inspection Review',
        indicator,
        verdict,
        inspectorName: auth?.displayName || 'Operator',
        notes: notes || 'Logged via Contamination & Anomaly Detection console.',
        correctiveAction:
          verdict === 'Confirmed by human inspection'
            ? 'Isolate affected tray immediately and sanitize shelf rails.'
            : 'Inspect visually through double-glazed viewing window.',
        confirmedByHuman,
      })
    );
    setNotes('');
    setConfirmedByHuman(false);
  }

  return (
    <div className="dash-stack">
      <div className="dash-alert-strip info">
        <ShieldAlert size={16} />
        <span>
          <strong>Scientific Integrity Guard:</strong> Environmental sensors and color-based vision
          models detect deviations and visual cues only. Biological contamination is never claimed
          unless confirmed by human physical inspection.
        </span>
      </div>

      <div className="dash-grid-two">
        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Tray Surface &amp; Color Anomaly Vision</h2>
              <p>
                {VISION_MODEL_VERSION} · {VISION_TRAINING_COUNT} synthetic training pixels
              </p>
            </div>
            <Camera size={18} />
          </div>

          <div className="dash-btn-row dash-mb-sm">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={handleUpload}
            />
            <button
              type="button"
              className="dash-btn primary"
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={15} /> Upload Tray Photo
            </button>
            {(Object.keys(TRAY_SAMPLES) as TraySample[]).map((s) => (
              <button key={s} type="button" className="dash-btn" onClick={() => runSample(s)}>
                {TRAY_SAMPLES[s]}
              </button>
            ))}
          </div>

          {visionErr && <p className="dash-err">{visionErr}</p>}

          {visionResult ? (
            <div className="dash-stack-sm">
              <div className="dash-vision-pair">
                <figure>
                  <img src={visionResult.origUrl} alt="Tray sample input" />
                  <figcaption>
                    {visionResult.source} · {visionResult.title}
                  </figcaption>
                </figure>
                <figure>
                  <img src={visionResult.maskUrl} alt="Segmentation mask" />
                  <figcaption>Mint = Pale Growth · Amber = Unusual Color Cue</figcaption>
                </figure>
              </div>
              <div className="dash-kv-grid">
                <div>
                  <span>Visible Coverage</span>
                  <strong className="mono">{visionResult.coverage.toFixed(1)}%</strong>
                </div>
                <div>
                  <span>Unusual Color Cue</span>
                  <strong className="mono">{visionResult.unusual.toFixed(1)}%</strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="dash-empty">
              <ScanLine size={28} />
              <p>Select a synthetic tray sample or upload a tray photo for local pixel inspection.</p>
            </div>
          )}
        </section>

        <section className="dash-panel">
          <div className="dash-panel-head">
            <div>
              <h2>Record Contamination Inspection</h2>
              <p>Human-verified inspection gate before marking Confirmed Contamination</p>
            </div>
          </div>

          <form className="dash-stack-sm" onSubmit={submitInspection}>
            <div className="dash-form-grid">
              <label className="dash-field">
                <span>Batch</span>
                <select value={inspBatch} onChange={(e) => setInspBatch(e.target.value)}>
                  {sim.batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.id} ({isAssigned(b, sim.viewport.chamberModel) ? `Shelf ${b.rackIndex + 1}` : 'Unassigned'})
                    </option>
                  ))}
                </select>
              </label>
              <label className="dash-field">
                <span>Observed Visual Cue</span>
                <select
                  value={indicator}
                  onChange={(e) => setIndicator(e.target.value as VisualIndicatorType)}
                >
                  <option value="None">None</option>
                  <option value="Green mold-like patches">Green mold-like patches</option>
                  <option value="Black or unusual discoloration">Black or unusual discoloration</option>
                  <option value="Abnormal substrate growth">Abnormal substrate growth</option>
                  <option value="Unusual fungal formations">Unusual fungal formations</option>
                  <option value="Suspicious sheet surface texture">
                    Suspicious sheet surface texture
                  </option>
                </select>
              </label>
              <label className="dash-field">
                <span>Inspection Verdict</span>
                <select
                  value={verdict}
                  onChange={(e) => setVerdict(e.target.value as InspectionVerdict)}
                >
                  <option value="Normal appearance">Normal appearance</option>
                  <option value="Requires manual inspection">Requires manual inspection</option>
                  <option value="Potential contamination">Potential contamination</option>
                  <option value="Confirmed by human inspection">
                    Confirmed by human inspection
                  </option>
                </select>
              </label>
              <label className="dash-field">
                <span>Inspector Notes</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Observations from shelf inspection…"
                />
              </label>
            </div>

            <label className="dash-check">
              <input
                type="checkbox"
                checked={confirmedByHuman}
                onChange={(e) => setConfirmedByHuman(e.target.checked)}
              />
              <span>
                Direct human physical inspection performed (required to confirm biological
                contamination; otherwise verdict downgrades to &ldquo;Requires manual inspection&rdquo;).
              </span>
            </label>

            <button type="submit" className="dash-btn primary" disabled={!isOperator}>
              Log Inspection Record
            </button>
          </form>
        </section>
      </div>

      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h2>Active Risk Alerts &amp; Inspection History</h2>
            <p>Overall Hygiene Status: {snapshot.overallHygieneStatus}</p>
          </div>
          <AlertTriangle size={18} />
        </div>

        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead>
              <tr>
                <th>Level &amp; Time</th>
                <th>Alert</th>
                <th>Recommended Action</th>
                <th>Operator Control</th>
              </tr>
            </thead>
            <tbody>
              {sim.alerts.filter((a) => !a.resolved).map((a) => (
                <tr key={a.id}>
                  <td>
                    <span
                      className={`dash-badge ${
                        a.level === 'CRITICAL' ? 'red' : a.level === 'WARNING' ? 'amber' : 'muted'
                      }`}
                    >
                      {a.level}
                    </span>
                    <small className="block mono">{a.timestamp}</small>
                  </td>
                  <td>
                    <strong>{a.title}</strong>
                    <small className="block">{a.description}</small>
                  </td>
                  <td className="dash-small">{a.recommendedAction}</td>
                  <td>
                    <div className="dash-btn-row">
                      <button
                        type="button"
                        className="dash-btn small"
                        disabled={!isOperator || a.acknowledged}
                        onClick={() => runAction(() => onAckAlert(a.id))}
                      >
                        <Check size={13} /> {a.acknowledged ? 'Acked' : 'Ack'}
                      </button>
                      {!a.id.startsWith('rule-') && a.acknowledged && (
                        <button
                          type="button"
                          className="dash-btn small"
                          disabled={!isOperator}
                          onClick={() =>
                            runAction(() => onResolveAlert(a.id, 'Cleared after operator review.'))
                          }
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
