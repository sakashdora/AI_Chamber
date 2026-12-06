import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  GitBranch,
  RefreshCw,
  ShieldAlert,
  Workflow,
} from 'lucide-react';
import type { EcosystemSnapshot } from '../types/chamber';
import { TECHNICAL_FLOWCHARTS, type FlowchartNodeSpec } from './flowchartsData';

interface FlowchartsPageProps {
  snapshot: EcosystemSnapshot;
}

export function FlowchartsPage({ snapshot }: FlowchartsPageProps) {
  const [activeChartId, setActiveChartId] = useState(TECHNICAL_FLOWCHARTS[0].id);
  const chart =
    TECHNICAL_FLOWCHARTS.find((c) => c.id === activeChartId) ?? TECHNICAL_FLOWCHARTS[0];
  const [selectedNodeId, setSelectedNodeId] = useState<string>(chart.nodes[0].id);

  const selectedNode: FlowchartNodeSpec =
    chart.nodes.find((n) => n.id === selectedNodeId) ?? chart.nodes[0];

  function selectChart(id: string) {
    const next = TECHNICAL_FLOWCHARTS.find((c) => c.id === id) ?? TECHNICAL_FLOWCHARTS[0];
    setActiveChartId(id);
    setSelectedNodeId(next.nodes[0].id);
  }

  function isNodeLiveHighlighted(chartId: string, nodeId: string): boolean {
    if (snapshot.emergencyStop && chartId === 'emergency-shutdown') return true;
    if (
      chartId === 'pi-communication' &&
      nodeId === 'pi-4' &&
      snapshot.hardwareStatus.connectionStatus !== 'ONLINE' &&
      snapshot.simulationState.operatingMode === 'real_device'
    ) {
      return true;
    }
    if (
      chartId === 'environmental-control' &&
      nodeId === 'ec-2' &&
      (snapshot.simulationState.hygiene.doorOpen || snapshot.emergencyStop)
    ) {
      return true;
    }
    if (
      chartId === 'ai-decision' &&
      nodeId === 'ad-2' &&
      snapshot.aiDecisionLogs.length > 0
    ) {
      return true;
    }
    return false;
  }

  return (
    <div className="dash-stack">
      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h2>Interactive Technical Workflow &amp; Architecture Flowcharts</h2>
            <p>
              Select any of the 8 industrial workflows and click a stage node to inspect exact Inputs,
              Processing, Decisions, Outputs, Feedback Loops, and Error Handling.
            </p>
          </div>
          <span className="dash-badge mono">
            <Workflow size={14} /> 8 SYSTEM FLOWS
          </span>
        </div>

        <div className="dash-flow-tabs" role="tablist" aria-label="Technical flowcharts">
          {TECHNICAL_FLOWCHARTS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={chart.id === item.id}
              className={`dash-flow-tab ${chart.id === item.id ? 'is-active' : ''}`}
              onClick={() => selectChart(item.id)}
            >
              <span className="mono">0{item.number}</span>
              <span>{item.title}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h3>
              {chart.number}. {chart.title}
            </h3>
            <p>{chart.subtitle}</p>
          </div>
          <span className="dash-badge muted mono">
            Active Mode: {snapshot.dataSourceTag}
          </span>
        </div>

        {/* Interactive Horizontal Node Pipeline + Feedback/Error Return Arc */}
        <div className="dash-flow-canvas">
          <div className="dash-flow-nodes">
            {chart.nodes.map((node, index) => {
              const isSelected = node.id === selectedNode.id;
              const isLive = isNodeLiveHighlighted(chart.id, node.id);
              return (
                <div key={node.id} className="dash-flow-step-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(node.id)}
                    className={`dash-flow-node kind-${node.kind} ${isSelected ? 'is-selected' : ''} ${isLive ? 'is-live' : ''}`}
                  >
                    <div className="dash-flow-node-top">
                      <span className="mono">STEP {node.step}</span>
                      <span className="dash-flow-kind">{node.kind.toUpperCase()}</span>
                    </div>
                    <strong>{node.title}</strong>
                    <small>{node.subsystem}</small>
                    <div className="dash-flow-mini-io">
                      <span>IN: {node.input.slice(0, 44)}…</span>
                      <span>OUT: {node.output.slice(0, 44)}…</span>
                    </div>
                  </button>
                  {index < chart.nodes.length - 1 && (
                    <div className="dash-flow-connector" aria-hidden="true">
                      <ArrowRight size={18} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="dash-flow-loop-bar">
            <span>
              <RefreshCw size={14} /> Continuous Feedback Loop: {chart.nodes[chart.nodes.length - 1].feedback}
            </span>
            <span>
              <ShieldAlert size={14} /> Global Error Gate: {chart.nodes[chart.nodes.length - 1].errorHandling}
            </span>
          </div>
        </div>
      </section>

      {/* Selected Node Detailed Engineering Spec */}
      <section className="dash-panel">
        <div className="dash-panel-head">
          <div>
            <h3>
              Stage {selectedNode.step} Specification — {selectedNode.title}
            </h3>
            <p>{selectedNode.subsystem}</p>
          </div>
          <span className="dash-badge green mono">{selectedNode.kind.toUpperCase()} NODE</span>
        </div>

        <div className="dash-node-spec-grid">
          <article className="dash-spec-card">
            <h4>
              <GitBranch size={15} /> Input
            </h4>
            <p>{selectedNode.input}</p>
          </article>
          <article className="dash-spec-card">
            <h4>
              <Cpu size={15} /> Processing
            </h4>
            <p>{selectedNode.processing}</p>
          </article>
          <article className="dash-spec-card">
            <h4>
              <CheckCircle2 size={15} /> Decision Logic
            </h4>
            <p>{selectedNode.decision}</p>
          </article>
          <article className="dash-spec-card">
            <h4>
              <ArrowRight size={15} /> Output
            </h4>
            <p>{selectedNode.output}</p>
          </article>
          <article className="dash-spec-card">
            <h4>
              <RefreshCw size={15} /> Feedback Loop
            </h4>
            <p>{selectedNode.feedback}</p>
          </article>
          <article className="dash-spec-card error">
            <h4>
              <AlertTriangle size={15} /> Error Handling &amp; Fail-Safe
            </h4>
            <p>{selectedNode.errorHandling}</p>
          </article>
        </div>
      </section>
    </div>
  );
}
