import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AiDecisionLogEntry,
  AiProviderId,
  AmbientProfileId,
  AuthSession,
  ChamberModelId,
  CultivationBatch,
  EcosystemSnapshot,
  EnvironmentState,
  EquipmentControls,
  GrowthStageId,
  InspectionVerdict,
  NutrientInventoryItem,
  OperatingMode,
  SpeciesId,
  StageEnvironmentTarget,
  ViewportOptions,
  VisualIndicatorType,
} from '../types/chamber';

const AUTH_STORAGE_KEY = 'uh_ecosystem_auth_v1';

export type ExtendedScenarioId =
  | 'nominal'
  | 'door_breach'
  | 'hepa_degraded'
  | 'water_low'
  | 'humidity_low'
  | 'co2_spike'
  | 'temp_high';

function loadStoredAuth(): AuthSession | null {
  try {
    const raw = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed.token || Date.parse(parsed.expiresAt) <= Date.now()) {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function useEcosystemClient() {
  const [snapshot, setSnapshot] = useState<EcosystemSnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [auth, setAuth] = useState<AuthSession | null>(() => loadStoredAuth());
  const authRef = useRef<AuthSession | null>(auth);
  authRef.current = auth;
  const wsConnectedRef = useRef(false);
  wsConnectedRef.current = wsConnected;
  const backendConnected = Boolean(snapshot && !backendError);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/ecosystem/state', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Backend HTTP ${res.status}`);
      const data = (await res.json()) as EcosystemSnapshot;
      setSnapshot(data);
      setBackendError(null);
    } catch (err) {
      setBackendError(
        err instanceof Error ? err.message : 'Unable to reach shared ecosystem backend.'
      );
    }
  }, []);

  useEffect(() => {
    let stopped = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let snapRetryTimer: number | null = null;
    let pollTimer: number | null = null;
    let attempt = 0;
    let hasOpenedWs = false;

    async function loadInitialSnapshot() {
      if (stopped) return;
      try {
        const res = await fetch('/api/ecosystem/state', { cache: 'no-store' });
        if (!res.ok) throw new Error(`Connecting to ecosystem backend (HTTP ${res.status})…`);
        const data = (await res.json()) as EcosystemSnapshot;
        if (!stopped) {
          setSnapshot(data);
          setBackendError(null);
        }
      } catch (err) {
        if (!stopped) {
          setBackendError(
            err instanceof Error ? err.message : 'Unable to reach shared ecosystem backend.'
          );
          snapRetryTimer = window.setTimeout(loadInitialSnapshot, 1200);
        }
      }
    }

    void loadInitialSnapshot();

    function startPollingFallback() {
      if (pollTimer !== null || stopped) return;
      pollTimer = window.setInterval(() => {
        if (!stopped && !wsConnectedRef.current) {
          void fetchSnapshot();
        }
      }, 2500);
    }

    function stopPollingFallback() {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    function connectWs() {
      if (stopped) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (stopped) return;
        hasOpenedWs = true;
        attempt = 0;
        setWsConnected(true);
        setBackendError(null);
        stopPollingFallback();
      };

      ws.onmessage = (event) => {
        if (stopped) return;
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            payload: EcosystemSnapshot;
          };
          if (msg.type === 'snapshot' && msg.payload) {
            setSnapshot(msg.payload);
            setBackendError(null);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (stopped) return;
        setWsConnected(false);
        startPollingFallback();
        if (!hasOpenedWs && attempt >= 2) {
          // Serverless deployments (e.g. Vercel) do not expose /ws; rely on HTTP polling.
          return;
        }
        const delay = Math.min(8000, 1000 * Math.pow(1.5, attempt++));
        retryTimer = window.setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    }

    async function initRealtimeOrPolling() {
      const healthRes = await fetch('/api/health', { cache: 'no-store' }).catch(() => null);
      const healthJson = healthRes?.ok
        ? ((await healthRes.json().catch(() => null)) as { serverless?: boolean } | null)
        : null;
      if (stopped) return;
      if (healthJson?.serverless) {
        startPollingFallback();
        return;
      }
      connectWs();
    }

    void initRealtimeOrPolling();

    return () => {
      stopped = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (snapRetryTimer !== null) window.clearTimeout(snapRetryTimer);
      stopPollingFallback();
      ws?.close();
    };
  }, [fetchSnapshot]);

  const apiCall = useCallback(
    async <T = unknown>(url: string, body?: unknown, method: 'POST' | 'GET' = 'POST'): Promise<T> => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authRef.current?.token) {
        headers.Authorization = `Bearer ${authRef.current.token}`;
      }
      const res = await fetch(url, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string } & T;
      if (!res.ok) {
        throw new Error(json.error || json.message || `Request failed (${res.status})`);
      }
      if (method === 'POST' && !wsConnectedRef.current && url !== '/api/auth/login' && url !== '/api/ai/chat') {
        void fetchSnapshot();
      }
      return json;
    },
    [fetchSnapshot]
  );

  const login = useCallback(async (username: string, password: string): Promise<AuthSession> => {
    const session = await apiCall<AuthSession>('/api/auth/login', { username, password });
    window.sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    setAuth(session);
    return session;
  }, [apiCall]);

  const logout = useCallback(() => {
    window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    setAuth(null);
  }, []);

  const sendControl = useCallback(
    (
      patch: Partial<EquipmentControls> & { sprayOnceMode?: EnvironmentState['sprayAgentMode'] },
      reason: string
    ) => apiCall('/api/controls', { patch, reason }),
    [apiCall]
  );

  const triggerEmergencyStop = useCallback(
    (active: boolean, reason: string) => apiCall('/api/emergency-stop', { active, reason }),
    [apiCall]
  );

  const setOperatingMode = useCallback(
    (mode: OperatingMode) => apiCall('/api/mode', { mode }),
    [apiCall]
  );

  const setChamberModel = useCallback(
    (chamberModel: ChamberModelId) => apiCall('/api/chamber-model', { chamberModel }),
    [apiCall]
  );

  const setAmbientProfile = useCallback(
    (ambientProfile: AmbientProfileId) => apiCall('/api/ambient-profile', { ambientProfile }),
    [apiCall]
  );

  const updateViewport = useCallback(
    (patch: Partial<ViewportOptions>) => apiCall('/api/viewport', { patch }),
    [apiCall]
  );

  const runScenario = useCallback(
    (scenario: ExtendedScenarioId) => apiCall('/api/scenarios', { scenario }),
    [apiCall]
  );

  const toggleDoor = useCallback(() => apiCall('/api/door/toggle', {}), [apiCall]);

  const refillReservoir = useCallback(
    (target: 'water' | 'feeding_pan') => apiCall('/api/reservoir/refill', { target }),
    [apiCall]
  );

  const runAiAnalysis = useCallback(
    (trigger: string, executeIfSafe = true) =>
      apiCall<{ ok: boolean; entry: AiDecisionLogEntry }>('/api/ai/analyze', {
        trigger,
        executeIfSafe,
      }),
    [apiCall]
  );

  const askAiAssistant = useCallback(
    (question: string) =>
      apiCall<{
        answer: string;
        evidence: string[];
        providerUsed: AiProviderId;
        modelUsed: string;
        latencyMs: number;
      }>('/api/ai/chat', { question }),
    [apiCall]
  );

  const setAiConfig = useCallback(
    (config: { provider?: AiProviderId; autoAiOrchestration?: boolean }) =>
      apiCall('/api/ai/config', config),
    [apiCall]
  );

  const setActiveBatch = useCallback(
    (batchId: string) => apiCall('/api/batches/active', { batchId }),
    [apiCall]
  );

  const createBatch = useCallback(
    (params: {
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
    }) => apiCall('/api/batches/create', params),
    [apiCall]
  );

  const setBatchProgress = useCallback(
    (batchId: string, progress: number) => apiCall('/api/batches/progress', { batchId, progress }),
    [apiCall]
  );

  const togglePlayback = useCallback(
    (playing?: boolean, speed?: number) => apiCall('/api/batches/playback', { playing, speed }),
    [apiCall]
  );

  const isolateBatch = useCallback(
    (batchId: string, reason?: string) => apiCall('/api/batches/isolate', { batchId, reason }),
    [apiCall]
  );

  const harvestBatch = useCallback(
    (batchId: string, qualityGrade: 'Grade A' | 'Grade B' | 'Diverted / Inspected' = 'Grade A') =>
      apiCall('/api/batches/harvest', { batchId, qualityGrade }),
    [apiCall]
  );

  const updateStageTarget = useCallback(
    (speciesId: SpeciesId, stageId: GrowthStageId, patch: Partial<StageEnvironmentTarget>) =>
      apiCall('/api/stages/target', { speciesId, stageId, patch }),
    [apiCall]
  );

  const dispenseNutrient = useCallback(
    (params: {
      batchId: string;
      nutrientId: string;
      quantity: number;
      humanApproved: boolean;
      notes: string;
    }) => apiCall<{ ok: boolean; message: string }>('/api/nutrition/dispense', params),
    [apiCall]
  );

  const updateInventoryItem = useCallback(
    (item: NutrientInventoryItem) => apiCall('/api/nutrition/inventory', item),
    [apiCall]
  );

  const recordInspection = useCallback(
    (params: {
      cameraId: string;
      batchId: string;
      rackLabel: string;
      indicator: VisualIndicatorType;
      verdict: InspectionVerdict;
      inspectorName: string;
      notes: string;
      correctiveAction: string;
      confirmedByHuman: boolean;
    }) => apiCall('/api/inspections', params),
    [apiCall]
  );

  const ackAlert = useCallback(
    (alertId: string) => apiCall('/api/alerts/ack', { alertId }),
    [apiCall]
  );

  const resolveAlert = useCallback(
    (alertId: string, note: string) => apiCall('/api/alerts/resolve', { alertId, note }),
    [apiCall]
  );

  return {
    snapshot,
    wsConnected,
    backendConnected,
    backendError,
    auth,
    refresh: fetchSnapshot,
    login,
    logout,
    sendControl,
    triggerEmergencyStop,
    setOperatingMode,
    setChamberModel,
    setAmbientProfile,
    updateViewport,
    runScenario,
    toggleDoor,
    refillReservoir,
    runAiAnalysis,
    askAiAssistant,
    setAiConfig,
    setActiveBatch,
    createBatch,
    setBatchProgress,
    togglePlayback,
    isolateBatch,
    harvestBatch,
    updateStageTarget,
    dispenseNutrient,
    updateInventoryItem,
    recordInspection,
    ackAlert,
    resolveAlert,
  };
}
