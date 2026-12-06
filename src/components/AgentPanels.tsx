import { useRef, useState, type FormEvent } from 'react';
import { ArrowUp, BrainCircuit, Camera, ScanLine, Upload } from 'lucide-react';
import { useChamber } from '../context/ChamberContext';
import type { SensorReadingPacket } from '../hardware/iotAdapter';
import { forecastChamber } from '../simulation/automation';
import { ANOMALY_CUTOFF, ANOMALY_MODEL_VERSION, ANOMALY_TRAINING_COUNT, detectAnomaly } from '../simulation/chamberModel';
import { answerQuestion } from '../simulation/researchAssistant';
import { analyzeTray, makeTraySample, TRAY_SAMPLES, type TraySample, VISION_MODEL_VERSION, VISION_TRAINING_COUNT } from '../simulation/visionModel';
import { Empty, EventList, Panel, StatusPill } from './DashboardUi';

const suggestedQuestions = ['What needs attention?', 'What are the current readings?', 'Show the 30-second forecast', 'How is the batch growing?'];

function ResearchAssistant({ packet }: { packet: SensorReadingPacket | null }) {
  const { state, activeBatch, activeStageTarget } = useChamber();
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<Array<{ question: string; answer: string; evidence: string }>>([]);
  function ask(value: string) {
    const text = value.trim();
    if (!text) return;
    const result = answerQuestion(text, state, activeBatch, activeStageTarget, packet);
    setMessages((previous) => [{ question: text, ...result }, ...previous].slice(0, 8));
    setQuestion('');
  }
  return (
    <Panel title="Research assistant" subtitle="Read-only answers from the current chamber data" action={<BrainCircuit size={22} className="ops-green-icon" />}>
      <div className="ops-panel-body">
        <div className="ops-chips">{suggestedQuestions.map((text) => <button key={text} className="ops-chip" onClick={() => ask(text)}>{text}</button>)}</div>
        <form className="ops-assistant-form" onSubmit={(event) => { event.preventDefault(); ask(question); }}>
          <label className="ops-visually-hidden" htmlFor="agent-question">Ask about the chamber</label>
          <input id="agent-question" placeholder="Ask about your chamber…" maxLength={200} value={question} onChange={(event) => setQuestion(event.target.value)} />
          <button className="ops-button primary" type="submit" aria-label="Send question" disabled={!question.trim()}><ArrowUp size={18} /></button>
        </form>
        <div className="ops-chat-log" aria-live="polite">
          {messages.map((message, index) => <article className="ops-response" key={messages.length - index}>
            <strong>{message.question}</strong><p>{message.answer}</p><small>{message.evidence}</small>
          </article>)}
          {!messages.length && <p className="ops-note">The local intent classifier answers questions about sensors, alerts, batches, image analysis and forecasts.</p>}
        </div>
      </div>
    </Panel>
  );
}

export function AgentConsole({ packet }: { packet: SensorReadingPacket | null }) {
  const { state, activeStageTarget } = useChamber();
  const simulation = state.operatingMode === 'simulation';
  const anomaly = simulation ? detectAnomaly(state.environment, activeStageTarget) : null;
  const forecast = simulation ? forecastChamber(state, activeStageTarget) : null;
  return (
    <div className="ops-stack">
      <div className="ops-grid-two">
        <Panel title="Anomaly model" subtitle={ANOMALY_MODEL_VERSION} action={anomaly && <StatusPill tone={anomaly.flagged ? 'amber' : 'green'}>{anomaly.flagged ? 'Anomaly flagged' : 'Within baseline'}</StatusPill>}>
          {anomaly ? <div className="ops-panel-body">
            <div className="ops-model-score"><strong>{anomaly.score.toFixed(2)}</strong><span>Deviation score<br />{ANOMALY_CUTOFF.toFixed(2)} alert threshold</span></div>
            <div className="ops-bars">{anomaly.drivers.map((driver) => <div key={driver.name}>
              <span>{driver.name}</span><meter min={0} max={Math.max(5, driver.score)} value={driver.score}>{driver.score.toFixed(2)}</meter><span>{driver.score.toFixed(2)}</span>
            </div>)}</div>
            <p className="ops-note">Fitted on {ANOMALY_TRAINING_COUNT} synthetic readings. Model flags prompt review and have no actuator authority.</p>
          </div> : <Empty>Model scoring is available for the digital twin. Live scoring requires a calibrated device baseline.</Empty>}
        </Panel>
        <Panel title="30-second forecast" subtitle="Physics projection with the current stage and fault conditions">
          {forecast ? <div className="ops-panel-body">
            <div className="ops-readout-grid">
              <div><span>Temperature</span><strong>{forecast.temperature.toFixed(1)} °C</strong></div>
              <div><span>Relative humidity</span><strong>{forecast.humidity.toFixed(1)}%</strong></div>
              <div><span>CO₂</span><strong>{forecast.co2.toLocaleString()} ppm</strong></div>
              <div><span>Chamber pressure</span><strong>{forecast.pressureDiffPa.toFixed(1)} Pa</strong></div>
            </div>
            <p className="ops-note">Recomputed from the latest twin state. The projection holds door, filter and stage constant.</p>
          </div> : <Empty>The REST feed provides sensor readings. Forecasts are available in simulation.</Empty>}
        </Panel>
      </div>
      <div className="ops-grid-two">
        <ResearchAssistant packet={packet} />
        <Panel title="Workflow audit" subtitle="Control changes, scenario starts and alarm transitions">
          <EventList events={state.agent.journal} />
        </Panel>
      </div>
    </div>
  );
}

type Frame = ReturnType<typeof makeTraySample>;

function frameUrl(frame: Frame) {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Image processing is unavailable in this browser.');
  const image = context.createImageData(frame.width, frame.height);
  image.data.set(frame.data);
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

function scoreFrame(frame: Frame, title: string, source: 'Synthetic sample' | 'Local upload') {
  const result = analyzeTray(frame);
  return {
    title, source, coverage: result.coveragePct, unusual: result.unusualPct, original: frameUrl(frame),
    mask: frameUrl({ width: frame.width, height: frame.height, data: result.mask }),
  };
}

export function TrayVision() {
  const { state, activeBatch, logAgentEvent } = useChamber();
  const [result, setResult] = useState<ReturnType<typeof scoreFrame> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [logged, setLogged] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function useSample(sample: TraySample) {
    setError('');
    setLogged(false);
    try {
      setResult(scoreFrame(makeTraySample(sample), TRAY_SAMPLES[sample], 'Synthetic sample'));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Sample analysis failed.');
    }
  }

  async function upload(event: FormEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12_000_000) {
      setError('Choose a JPEG, PNG or WebP image up to 12 MB.');
      return;
    }
    setBusy(true);
    const url = URL.createObjectURL(file);
    try {
      const photo = new Image();
      photo.src = url;
      await photo.decode();
      const scale = Math.min(1, 420 / Math.max(photo.naturalWidth, photo.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image processing is unavailable in this browser.');
      context.drawImage(photo, 0, 0, canvas.width, canvas.height);
      const frame = context.getImageData(0, 0, canvas.width, canvas.height);
      setResult(scoreFrame(frame, file.name, 'Local upload'));
      setLogged(false);
    } catch {
      setError('This image could not be read. Try a different cropped tray photo.');
    } finally {
      URL.revokeObjectURL(url);
      setBusy(false);
    }
  }

  function logReview() {
    if (!result || logged) return;
    const association = state.operatingMode === 'simulation' ? activeBatch.id : 'Unassigned image';
    logAgentEvent({
      kind: 'operator', title: 'Tray image marked for review',
      detail: association + ' · ' + result.source + ' · ' + VISION_MODEL_VERSION + ' · ' +
        result.coverage.toFixed(1) + '% visible coverage · ' + result.unusual.toFixed(1) + '% unusual color',
    });
    setLogged(true);
  }

  return <Panel title="Tray image analysis" subtitle={VISION_MODEL_VERSION + ' · ' + VISION_TRAINING_COUNT + ' synthetic training pixels'} action={<Camera size={22} className="ops-green-icon" />}>
    <div className="ops-panel-body ops-stack">
      <div className="ops-vision-tools">
        <input ref={input} className="ops-visually-hidden" tabIndex={-1} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Tray image file" onChange={upload} />
        <button className="ops-button primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={16} />{busy ? 'Analyzing…' : 'Upload tray photo'}</button>
        {(Object.keys(TRAY_SAMPLES) as TraySample[]).map((sample) => <button key={sample} className="ops-button" disabled={busy} onClick={() => useSample(sample)}>{TRAY_SAMPLES[sample]}</button>)}
      </div>
      {error && <p className="ops-form-error" role="alert">{error}</p>}
      {result ? <>
        <div className="ops-vision-grid">
          <figure><img src={result.original} alt="Tray input used by the coverage model" /><figcaption>{result.source} · {result.title}</figcaption></figure>
          <figure><img src={result.mask} alt="Segmentation mask showing pale growth in mint and unusual color in amber" /><figcaption>Classified pixels · mint coverage · amber unusual color</figcaption></figure>
        </div>
        <div className="ops-vision-results" aria-live="polite">
          <div><span>Visible coverage</span><strong>{result.coverage.toFixed(1)}%</strong></div>
          <div><span>Unusual color</span><strong>{result.unusual.toFixed(1)}%</strong></div>
          <StatusPill tone={result.unusual >= 1 ? 'amber' : 'muted'}>{result.unusual >= 1 ? 'Review suggested' : 'Low unusual color'}</StatusPill>
          <button className="ops-button" disabled={logged} onClick={logReview}>{logged ? 'Review logged' : 'Log for review'}</button>
        </div>
      </> : <div className="ops-vision-empty"><ScanLine size={36} /><h3>Choose a tray image</h3><p>Select a synthetic sample or upload a cropped, evenly lit tray photo.</p></div>}
      <p className="ops-note">The model estimates visible surface coverage from color. Image quality affects the result, and any unusual patch requires human review.</p>
    </div>
  </Panel>;
}
