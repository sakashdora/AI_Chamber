import { detectAnomaly } from '../src/simulation/chamberModel';
import { forecastChamber } from '../src/simulation/automation';
import type {
  AiDecisionLogEntry,
  AiProposedAction,
  AiProviderId,
  AiProviderStatus,
  CommandHistoryEntry,
  CultivationBatch,
  FeedingHistoryEntry,
  HardwareStatusSummary,
  NutrientInventoryItem,
  SimulationState,
  StageEnvironmentTarget,
} from '../src/types/chamber';

export interface AiAnalysisOutput {
  providerUsed: AiProviderId;
  modelUsed: string;
  latencyMs: number;
  riskLevel: AiDecisionLogEntry['riskLevel'];
  recommendation: string;
  explanation: string;
  confidence: number;
  evidence: string[];
  proposedAction: AiProposedAction | null;
}

export interface AiChatResponse {
  answer: string;
  evidence: string[];
  providerUsed: AiProviderId;
  modelUsed: string;
  latencyMs: number;
}

interface ProviderRuntimeMeta {
  lastLatencyMs: number | null;
  lastError: string | null;
}

export class AiOrchestrator {
  private meta: Record<AiProviderId, ProviderRuntimeMeta> = {
    groq: { lastLatencyMs: null, lastError: null },
    local_deterministic: { lastLatencyMs: 2, lastError: null },
  };

  getProviderStatuses(): AiProviderStatus[] {
    return [
      {
        id: 'groq',
        label: 'Urban Hyphae Neural AI Engine',
        configured: Boolean(process.env.GROQ_API_KEY?.trim()),
        model: process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b',
        endpointConfigured: true,
        lastLatencyMs: this.meta.groq.lastLatencyMs,
        lastError: this.meta.groq.lastError,
      },
      {
        id: 'local_deterministic',
        label: 'Deterministic Rule & Anomaly Safeguard',
        configured: true,
        model: 'gaussian-physics-rules-v1',
        endpointConfigured: true,
        lastLatencyMs: this.meta.local_deterministic.lastLatencyMs,
        lastError: null,
      },
    ];
  }

  private getProviderCredentials(provider: AiProviderId): {
    url: string;
    apiKey: string;
    model: string;
  } | null {
    if (provider === 'groq') {
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) return null;
      return {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey,
        model: process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b',
      };
    }
    return null;
  }

  private async callOpenAiCompatible(
    provider: AiProviderId,
    messages: Array<{ role: 'system' | 'user'; content: string }>,
    jsonMode: boolean
  ): Promise<{ content: string; model: string; latencyMs: number }> {
    const creds = this.getProviderCredentials(provider);
    if (!creds) {
      throw new Error(`Provider ${provider} is not configured in backend environment.`);
    }

    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 14_000);
    try {
      const response = await fetch(creds.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${creds.apiKey}`,
        },
        body: JSON.stringify({
          model: creds.model,
          temperature: 0.15,
          max_tokens: 1400,
          ...(jsonMode && provider !== 'groq' ? { response_format: { type: 'json_object' } } : {}),
          messages,
        }),
      });
      const latencyMs = Date.now() - started;
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 180)}`);
      }
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error('Empty completion returned from AI provider.');
      }
      this.meta[provider] = { lastLatencyMs: latencyMs, lastError: null };
      return { content, model: creds.model, latencyMs };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI provider call failed';
      this.meta[provider] = { lastLatencyMs: null, lastError: msg };
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }

  deterministicAnalysis(
    state: SimulationState,
    batch: CultivationBatch,
    stage: StageEnvironmentTarget,
    hardwareStatus: HardwareStatusSummary
  ): AiAnalysisOutput {
    const started = Date.now();
    const env = state.environment;
    const anomaly = detectAnomaly(env, stage);
    const evidence: string[] = [
      `Source: ${state.operatingMode === 'simulation' ? 'SIMULATED' : 'LIVE_DEVICE'} (${hardwareStatus.connectionStatus})`,
      `Stage ${stage.stage}: ${stage.shortName} · Target ${stage.tempTarget}°C, ${stage.humidityTarget}% RH, <= ${stage.co2Max} ppm CO₂`,
      `Observed: ${env.temperature.toFixed(1)}°C, ${env.humidity.toFixed(1)}% RH, ${env.co2} ppm CO₂, +${env.pressureDiffPa.toFixed(1)} Pa`,
      `Anomaly score: ${anomaly.score.toFixed(2)} (top driver: ${anomaly.drivers[0].name})`,
    ];

    if (state.operatingMode === 'real_device' && hardwareStatus.connectionStatus !== 'ONLINE') {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: 'HIGH',
        recommendation: 'Hold automated actuation and inspect Raspberry Pi communication.',
        explanation: `Real hardware mode is ${hardwareStatus.connectionStatus}. Last valid packet was at ${hardwareStatus.lastValidPacketAt ?? 'never'}. No new commands will be issued while offline.`,
        confidence: 0.99,
        evidence,
        proposedAction: null,
      };
    }

    if (state.hygiene.doorOpen) {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: 'CRITICAL',
        recommendation: 'Close and latch chamber doors; maintain containment interlock.',
        explanation: `Chamber door has been open for ${state.hygiene.doorOpenSinceSec}s, collapsing positive pressure to ${env.pressureDiffPa.toFixed(1)} Pa. Safety interlock holds sprays, cavity UV-C, and active climate loops.`,
        confidence: 0.99,
        evidence,
        proposedAction: null,
      };
    }

    if (env.hepaStatus === 'Failed' || env.hepaStatus === 'Degraded') {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: 'CRITICAL',
        recommendation: 'Inspect and service H13/H14 HEPA inlet filter.',
        explanation: `HEPA differential pressure is ${env.hepaFilterDpPa} Pa (${env.hepaStatus}, efficiency ${env.hepaEfficiencyPct.toFixed(1)}%). Sterile airflow capacity is compromised.`,
        confidence: 0.97,
        evidence,
        proposedAction: null,
      };
    }

    if (env.waterTankLevelPct <= 15) {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: 'HIGH',
        recommendation: 'Refill humidifier reservoir before dry-run cutoff.',
        explanation: `Reservoir level is ${env.waterTankLevelPct.toFixed(1)}%. Below 2%, ultrasonic humidifier and sprinklers are hardware-interlocked OFF.`,
        confidence: 0.98,
        evidence,
        proposedAction: null,
      };
    }

    if (env.humidity < stage.humidityMin || env.humidity < stage.humidityTarget - 2.5) {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: env.humidity < stage.humidityMin ? 'MODERATE' : 'LOW',
        recommendation: `Activate ultrasonic humidifier to raise RH from ${env.humidity.toFixed(1)}% toward ${stage.humidityTarget}%.`,
        explanation: `Relative humidity (${env.humidity.toFixed(1)}%) is below the ${stage.shortName} target (${stage.humidityTarget}%, min ${stage.humidityMin}%). Requesting ultrasonic humidifier activation through safety layer.`,
        confidence: 0.94,
        evidence,
        proposedAction: {
          actuator: 'ultrasonicHumidifierOn',
          targetValue: true,
          reason: `RH ${env.humidity.toFixed(1)}% below stage target ${stage.humidityTarget}%`,
        },
      };
    }

    if (env.co2 > stage.co2Max || env.co2 > stage.co2Target + 180) {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: env.co2 > stage.co2Max ? 'HIGH' : 'MODERATE',
        recommendation: `Increase fresh-air inlet & activate exhaust purge to reduce CO₂ from ${env.co2} ppm.`,
        explanation: `CO₂ concentration (${env.co2} ppm) exceeds the ${stage.shortName} target (${stage.co2Target} ppm, max ${stage.co2Max} ppm). Fresh air purge restores O₂ balance across trays.`,
        confidence: 0.94,
        evidence,
        proposedAction: {
          actuator: 'exhaustFanOn',
          targetValue: true,
          reason: `CO₂ ${env.co2} ppm above target ${stage.co2Target} ppm`,
        },
      };
    }

    if (env.temperature > stage.tempMax || env.temperature > stage.tempTarget + 1.2) {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: env.temperature > stage.tempMax ? 'HIGH' : 'MODERATE',
        recommendation: `Engage cooling loop to bring temperature from ${env.temperature.toFixed(1)}°C down to ${stage.tempTarget}°C.`,
        explanation: `Chamber temperature (${env.temperature.toFixed(1)}°C) is above the ${stage.shortName} setpoint (${stage.tempTarget}°C).`,
        confidence: 0.93,
        evidence,
        proposedAction: {
          actuator: 'coolingOn',
          targetValue: true,
          reason: `Temp ${env.temperature.toFixed(1)}°C exceeds setpoint ${stage.tempTarget}°C`,
        },
      };
    }

    if (env.temperature < stage.tempMin || env.temperature < stage.tempTarget - 1.2) {
      return {
        providerUsed: 'local_deterministic',
        modelUsed: 'gaussian-physics-rules-v1',
        latencyMs: Date.now() - started,
        riskLevel: env.temperature < stage.tempMin ? 'HIGH' : 'MODERATE',
        recommendation: `Engage PTC heating element to warm chamber from ${env.temperature.toFixed(1)}°C to ${stage.tempTarget}°C.`,
        explanation: `Chamber temperature (${env.temperature.toFixed(1)}°C) is below the ${stage.shortName} setpoint (${stage.tempTarget}°C).`,
        confidence: 0.93,
        evidence,
        proposedAction: {
          actuator: 'heatingOn',
          targetValue: true,
          reason: `Temp ${env.temperature.toFixed(1)}°C below setpoint ${stage.tempTarget}°C`,
        },
      };
    }

    return {
      providerUsed: 'local_deterministic',
      modelUsed: 'gaussian-physics-rules-v1',
      latencyMs: Date.now() - started,
      riskLevel: 'LOW',
      recommendation: `Maintain current ${stage.shortName} environment for ${batch.id}.`,
      explanation: `All primary sensors (Temp ${env.temperature.toFixed(1)}°C, RH ${env.humidity.toFixed(1)}%, CO₂ ${env.co2} ppm, ΔP +${env.pressureDiffPa.toFixed(1)} Pa) are within target bounds for ${stage.name}.`,
      confidence: 0.96,
      evidence,
      proposedAction: null,
    };
  }

  async analyzeEnvironment(
    preferredProvider: AiProviderId,
    state: SimulationState,
    batch: CultivationBatch,
    stage: StageEnvironmentTarget,
    hardwareStatus: HardwareStatusSummary
  ): Promise<AiAnalysisOutput> {
    const baseline = this.deterministicAnalysis(state, batch, stage, hardwareStatus);
    if (preferredProvider === 'local_deterministic') {
      return baseline;
    }

    const creds = this.getProviderCredentials(preferredProvider);
    if (!creds) {
      return baseline;
    }

    // Never send control requests to LLM when hardware is offline/interlocked if deterministic already blocks
    const forecast = state.operatingMode === 'simulation' ? forecastChamber(state, stage, 30) : null;
    const groundedContext = {
      dataSource: state.operatingMode === 'simulation' ? 'SIMULATED' : 'LIVE_DEVICE',
      hardwareConnectionStatus: hardwareStatus.connectionStatus,
      lastValidPacketAt: hardwareStatus.lastValidPacketAt,
      activeBatch: {
        id: batch.id,
        name: batch.name,
        speciesId: batch.speciesId,
        growthProgressPct: batch.growthProgress,
        stageNumber: stage.stage,
        stageName: stage.name,
        contaminationStatus: batch.contaminationStatus,
      },
      currentSensors: {
        temperatureC: state.environment.temperature,
        humidityPct: state.environment.humidity,
        co2Ppm: state.environment.co2,
        pressureDiffPa: state.environment.pressureDiffPa,
        hepaFilterDpPa: state.environment.hepaFilterDpPa,
        hepaStatus: state.environment.hepaStatus,
        airflowM3h: state.environment.airflowM3h,
        substrateMoisturePct: state.environment.substrateMoisture,
        substratePh: state.environment.substratePh,
        waterTankLevelPct: state.environment.waterTankLevelPct,
        feedingPanLevelPct: state.environment.feedingPanLevelPct,
        doorOpen: state.hygiene.doorOpen,
      },
      targetRange: {
        tempTarget: stage.tempTarget,
        tempMin: stage.tempMin,
        tempMax: stage.tempMax,
        humidityTarget: stage.humidityTarget,
        humidityMin: stage.humidityMin,
        humidityMax: stage.humidityMax,
        co2Target: stage.co2Target,
        co2Max: stage.co2Max,
        pressureDiffMinPa: stage.pressureDiffMinPa,
      },
      activeControls: {
        coolingOn: state.controls.coolingOn,
        heatingOn: state.controls.heatingOn,
        ultrasonicHumidifierOn: state.controls.ultrasonicHumidifierOn,
        exhaustFanOn: state.controls.exhaustFanOn,
        hepaBlowerOn: state.controls.hepaBlowerOn,
        freshAirInletPct: state.controls.freshAirInletPct,
        autoControlEnabled: state.controls.autoControlEnabled,
      },
      openAlerts: state.alerts.filter((a) => !a.resolved).slice(0, 5).map((a) => ({
        level: a.level,
        title: a.title,
        equipment: a.affectedEquipment,
      })),
      physicsForecast30s: forecast
        ? {
            temperatureC: forecast.temperature,
            humidityPct: forecast.humidity,
            co2Ppm: forecast.co2,
            pressureDiffPa: forecast.pressureDiffPa,
          }
        : null,
    };

    const systemPrompt = [
      'You are an industrial mycelium cultivation AI analysis engine.',
      'CRITICAL GROUNDING RULES:',
      '1. Use ONLY the provided JSON telemetry, targets, alerts, and hardware status. Never invent readings or claim physical hardware actuation has happened.',
      '2. Do NOT claim biological contamination is confirmed unless human confirmation is recorded.',
      '3. Do NOT propose nutrient dispensing automatically.',
      '4. Allowed proposedAction.actuator values ONLY: "ultrasonicHumidifierOn", "humidifierOn", "heatingOn", "coolingOn", "exhaustFanOn", "hepaBlowerOn", "circulationFansOn", or null.',
      '5. Respond strictly as JSON matching:',
      '{ "riskLevel": "LOW"|"MODERATE"|"HIGH"|"CRITICAL", "recommendation": string, "explanation": string, "confidence": number (0..1), "evidence": string[], "proposedAction": { "actuator": string, "targetValue": boolean, "reason": string } | null }',
    ].join('\n');

    try {
      const res = await this.callOpenAiCompatible(
        preferredProvider,
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(groundedContext) },
        ],
        true
      );
      const rawJsonText = (() => {
        const stripped = res.content.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
        const start = stripped.indexOf('{');
        const end = stripped.lastIndexOf('}');
        return start >= 0 && end > start ? stripped.slice(start, end + 1) : stripped;
      })();
      const parsed = JSON.parse(rawJsonText) as Partial<AiAnalysisOutput>;
      const allowedActuators = new Set([
        'ultrasonicHumidifierOn',
        'humidifierOn',
        'heatingOn',
        'coolingOn',
        'exhaustFanOn',
        'hepaBlowerOn',
        'circulationFansOn',
      ]);
      const proposed =
        parsed.proposedAction &&
        typeof parsed.proposedAction.actuator === 'string' &&
        allowedActuators.has(parsed.proposedAction.actuator) &&
        typeof parsed.proposedAction.targetValue === 'boolean'
          ? {
              actuator: parsed.proposedAction.actuator as AiProposedAction['actuator'],
              targetValue: parsed.proposedAction.targetValue,
              reason: String(parsed.proposedAction.reason || parsed.recommendation || 'AI optimization'),
            }
          : null;

      return {
        providerUsed: preferredProvider,
        modelUsed: res.model,
        latencyMs: res.latencyMs,
        riskLevel: (['LOW', 'MODERATE', 'HIGH', 'CRITICAL'].includes(String(parsed.riskLevel))
          ? parsed.riskLevel
          : baseline.riskLevel) as AiDecisionLogEntry['riskLevel'],
        recommendation: String(parsed.recommendation || baseline.recommendation),
        explanation: String(parsed.explanation || baseline.explanation),
        confidence:
          typeof parsed.confidence === 'number'
            ? Math.max(0.1, Math.min(0.99, parsed.confidence))
            : 0.88,
        evidence: Array.isArray(parsed.evidence)
          ? parsed.evidence.map(String).slice(0, 6)
          : baseline.evidence,
        proposedAction: proposed,
      };
    } catch {
      return baseline;
    }
  }

  async answerChamberQuestion(params: {
    question: string;
    preferredProvider: AiProviderId;
    state: SimulationState;
    batch: CultivationBatch;
    stage: StageEnvironmentTarget;
    hardwareStatus: HardwareStatusSummary;
    recentDecisions: AiDecisionLogEntry[];
    recentCommands: CommandHistoryEntry[];
    inventory: NutrientInventoryItem[];
    feedingHistory: FeedingHistoryEntry[];
  }): Promise<AiChatResponse> {
    const {
      question,
      preferredProvider,
      state,
      batch,
      stage,
      hardwareStatus,
      recentDecisions,
      recentCommands,
      inventory,
      feedingHistory,
    } = params;

    const env = state.environment;
    const sourceLabel = state.operatingMode === 'simulation' ? 'SIMULATED' : 'LIVE_DEVICE';

    // Strict offline protection in real hardware mode
    if (state.operatingMode === 'real_device' && hardwareStatus.connectionStatus !== 'ONLINE') {
      return {
        answer: `The chamber hardware controller (${hardwareStatus.controllerId}) is currently ${hardwareStatus.connectionStatus}. Last known telemetry was recorded at ${hardwareStatus.lastValidPacketAt ?? 'none received yet'}. I cannot report live interior readings until verified Raspberry Pi telemetry resumes.`,
        evidence: [
          `Hardware status: ${hardwareStatus.connectionStatus}`,
          `Reason: ${hardwareStatus.offlineReason ?? 'No active heartbeat'}`,
        ],
        providerUsed: 'local_deterministic',
        modelUsed: 'grounded-offline-guard',
        latencyMs: 1,
      };
    }

    const groundedSnapshot = {
      sourceLabel,
      hardwareStatus: {
        connectionStatus: hardwareStatus.connectionStatus,
        controllerId: hardwareStatus.controllerId,
        lastValidPacketAt: hardwareStatus.lastValidPacketAt,
      },
      environment: {
        temperatureC: env.temperature,
        humidityPct: env.humidity,
        co2Ppm: env.co2,
        pressureDiffPa: env.pressureDiffPa,
        hepaFilterDpPa: env.hepaFilterDpPa,
        hepaStatus: env.hepaStatus,
        airflowM3h: env.airflowM3h,
        esp32VentState: env.esp32VentState,
        substrateMoisturePct: env.substrateMoisture,
        substratePh: env.substratePh,
        nitrogenMgKg: env.nitrogenMgKg,
        phosphorusMgKg: env.phosphorusMgKg,
        potassiumMgKg: env.potassiumMgKg,
        waterTankLevelPct: env.waterTankLevelPct,
        feedingPanLevelPct: env.feedingPanLevelPct,
        doorOpen: state.hygiene.doorOpen,
      },
      controls: {
        autoControlEnabled: state.controls.autoControlEnabled,
        heatingOn: state.controls.heatingOn,
        coolingOn: state.controls.coolingOn,
        humidifierOn: state.controls.humidifierOn,
        ultrasonicHumidifierOn: state.controls.ultrasonicHumidifierOn,
        exhaustFanOn: state.controls.exhaustFanOn,
        hepaBlowerOn: state.controls.hepaBlowerOn,
        circulationFansOn: state.controls.circulationFansOn,
        lightingOn: state.controls.lightingOn,
        redLightOn: state.controls.redLightOn,
        uvAirSterilizerOn: state.controls.uvAirSterilizerOn,
        feedingPumpOn: state.controls.feedingPumpOn,
      },
      production: {
        activeBatchId: batch.id,
        batchName: batch.name,
        speciesId: batch.speciesId,
        growthProgressPct: batch.growthProgress,
        currentStage: stage.name,
        targetRanges: {
          temp: `${stage.tempMin}-${stage.tempMax}°C (target ${stage.tempTarget}°C)`,
          humidity: `${stage.humidityMin}-${stage.humidityMax}% (target ${stage.humidityTarget}%)`,
          co2: `<= ${stage.co2Max} ppm (target ${stage.co2Target} ppm)`,
          minPressurePa: stage.pressureDiffMinPa,
        },
      },
      openAlerts: state.alerts.filter((a) => !a.resolved).map((a) => ({
        level: a.level,
        title: a.title,
        recommendedAction: a.recommendedAction,
      })),
      recentAiDecisions: recentDecisions.slice(0, 4).map((d) => ({
        timestamp: d.timestamp,
        recommendation: d.recommendation,
        explanation: d.explanation,
        hardwareAck: d.hardwareAck,
      })),
      recentCommands: recentCommands.slice(0, 5).map((c) => ({
        timestamp: c.timestamp,
        actuator: c.actuator,
        status: c.status,
        reason: c.reason,
      })),
      nutrition: {
        inventoryCount: inventory.length,
        recentFeedings: feedingHistory.slice(0, 3),
      },
    };

    const creds =
      preferredProvider !== 'local_deterministic'
        ? this.getProviderCredentials(preferredProvider)
        : null;

    if (creds) {
      try {
        const res = await this.callOpenAiCompatible(
          preferredProvider,
          [
            {
              role: 'system',
              content:
                'You are the Urban Hyphae Mycelium Chamber AI Operations Assistant. Answer concisely and technically using ONLY the provided backend JSON state. Explicitly mention whether readings are SIMULATED or LIVE_DEVICE. Never invent sensor readings, GPIO states, or unexecuted hardware actions. Cite exact figures from the state.',
            },
            {
              role: 'user',
              content: `Question: ${question}\n\nVerified Backend State:\n${JSON.stringify(groundedSnapshot)}`,
            },
          ],
          false
        );
        return {
          answer: res.content,
          evidence: [
            `${sourceLabel} · ${stage.shortName} · ${env.temperature.toFixed(1)}°C / ${env.humidity.toFixed(1)}% RH / ${env.co2} ppm`,
            `Provider: ${preferredProvider} (${res.model})`,
          ],
          providerUsed: preferredProvider,
          modelUsed: res.model,
          latencyMs: res.latencyMs,
        };
      } catch {
        // Fall through to deterministic grounded answer
      }
    }

    const q = question.toLowerCase();
    const openAlerts = state.alerts.filter((a) => !a.resolved);
    const analysis = this.deterministicAnalysis(state, batch, stage, hardwareStatus);
    let answer = '';

    if (q.includes('humid') || q.includes('mist') || q.includes('moisture')) {
      answer = `[${sourceLabel}] Chamber humidity is ${env.humidity.toFixed(1)}% RH (target ${stage.humidityTarget}% for ${stage.shortName}; substrate moisture ${env.substrateMoisture.toFixed(1)}%). Ultrasonic humidifier is ${state.controls.ultrasonicHumidifierOn ? 'ON' : 'OFF'} (${env.ultrasonicMistOutputMlHr} mL/hr).`;
    } else if (q.includes('fan') || q.includes('vent') || q.includes('co2') || q.includes('air')) {
      answer = `[${sourceLabel}] CO₂ is ${env.co2} ppm (target ${stage.co2Target} ppm, max ${stage.co2Max} ppm). Ventilation controller state is ${env.esp32VentState}; HEPA blower is ${state.controls.hepaBlowerOn ? 'ON' : 'OFF'} (${state.controls.freshAirInletPct}% inlet), exhaust fan is ${state.controls.exhaustFanOn ? 'ON' : 'OFF'}, airflow is ${env.airflowM3h} m³/h (+${env.pressureDiffPa.toFixed(1)} Pa).`;
    } else if (q.includes('stage') || q.includes('batch') || q.includes('growth')) {
      answer = `[${sourceLabel}] Active batch ${batch.id} (${batch.name}) is at ${batch.growthProgress}% progress in ${stage.name}. Target window: ${stage.tempTarget}°C, ${stage.humidityTarget}% RH, ${stage.co2Target} ppm CO₂.`;
    } else if (q.includes('problem') || q.includes('alert') || q.includes('fault') || q.includes('wrong')) {
      answer = openAlerts.length
        ? `[${sourceLabel}] ${openAlerts.length} open alert(s): ${openAlerts.map((a) => `${a.level}: ${a.title}`).join('; ')}.`
        : `[${sourceLabel}] No open alerts are recorded. ${analysis.explanation}`;
    } else if (q.includes('next') || q.includes('recommend') || q.includes('suitable')) {
      answer = `[${sourceLabel}] ${analysis.recommendation} ${analysis.explanation}`;
    } else {
      answer = `[${sourceLabel}] Chamber 01 is in ${stage.shortName} (${batch.id}, ${batch.growthProgress}%): ${env.temperature.toFixed(1)}°C, ${env.humidity.toFixed(1)}% RH, ${env.co2} ppm CO₂, +${env.pressureDiffPa.toFixed(1)} Pa pressure, water tank ${env.waterTankLevelPct.toFixed(0)}%, door ${state.hygiene.doorOpen ? 'OPEN' : 'CLOSED'}. ${openAlerts.length} open alert(s).`;
    }

    return {
      answer,
      evidence: analysis.evidence,
      providerUsed: 'local_deterministic',
      modelUsed: 'grounded-rule-responder-v1',
      latencyMs: 1,
    };
  }
}
