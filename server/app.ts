import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  AiProviderId,
  AmbientProfileId,
  ChamberModelId,
  GrowthStageId,
  NutrientInventoryItem,
  OperatingMode,
  SpeciesId,
} from '../src/types/chamber';
import { EcosystemDatabase } from './db';
import { EcosystemManager, type ExtendedScenarioId } from './ecosystemManager';
import { ShowcaseService } from './showcase';
import type { HardwareCommandAck } from './hardwareBridge';
import {
  authenticateCredentials,
  createRateLimiter,
  extractAuth,
  issueAuthSession,
  requireRole,
  verifyRaspberryPiSecret,
  type AuthedRequest,
} from './security';

export interface ServerBundle {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  db: EcosystemDatabase;
  manager: EcosystemManager;
  close: () => Promise<void>;
}

export async function createEcosystemServer(options?: {
  dbPath?: string;
  databaseUrl?: string;
  distDir?: string;
  startLoop?: boolean;
  serverless?: boolean;
  showcaseTickDelayMs?: number;
}): Promise<ServerBundle> {
  const isServerless = Boolean(options?.serverless || process.env.VERCEL === '1');
  const configuredDatabaseUrl = options?.databaseUrl?.trim() || process.env.DATABASE_URL?.trim();
  const dbTarget = options?.databaseUrl?.trim()
    ? { databaseUrl: options.databaseUrl.trim() }
    : options?.dbPath
      ? { dbFilePath: options.dbPath }
      : configuredDatabaseUrl
        ? { databaseUrl: configuredDatabaseUrl }
        : isServerless
          ? { dbFilePath: ':memory:' }
          : { dbFilePath: path.resolve(process.cwd(), 'data', 'chamber_ecosystem.db') };
  const distDir = options?.distDir ?? path.resolve(process.cwd(), 'dist');

  const db = new EcosystemDatabase(dbTarget);
  try {
    await db.init();
  } catch (err) {
    await db.close();
    throw err;
  }
  const manager = new EcosystemManager(db, { serverless: isServerless });
  const showcase = new ShowcaseService(
    options?.showcaseTickDelayMs ?? (isServerless ? 0 : undefined)
  );
  if (!isServerless && options?.startLoop !== false) {
    manager.start();
  }

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use('/api', createRateLimiter(300, 60_000));
  app.use('/api', extractAuth);

  let lastServerlessTickMs = Date.now();
  if (isServerless) {
    app.use('/api', async (req, res, next) => {
      if (req.path.startsWith('/auth/')) {
        next();
        return;
      }
      try {
        await db.syncFromRemote();
        manager.reloadFromDb();
        if (req.method === 'GET' && req.path === '/ecosystem/state') {
          const nowMs = Date.now();
          const elapsedTicks = Math.min(3, Math.floor((nowMs - lastServerlessTickMs) / 1000));
          if (elapsedTicks >= 1) {
            lastServerlessTickMs = nowMs;
            for (let i = 0; i < elapsedTicks; i++) {
              manager.stepSimulation();
            }
          }
        }
        const origJson = res.json.bind(res);
        res.json = ((body: unknown) => {
          void db.flush().finally(() => {
            if (!res.headersSent) {
              origJson(body);
            }
          });
          return res;
        }) as typeof res.json;
        next();
      } catch (err) {
        next(err);
      }
    });
  }

  const aiLimiter = createRateLimiter(30, 60_000);

  // Health & Auth
  app.get('/api/health', (_req, res) => {
    const snap = manager.getSnapshot();
    const dbStatus = db.getStatus();
    res.json({
      ok: true,
      serverTimestamp: snap.serverTimestamp,
      operatingMode: snap.simulationState.operatingMode,
      dataSourceTag: snap.dataSourceTag,
      hardwareConnection: snap.hardwareStatus.connectionStatus,
      activeAiProvider: snap.activeAiProvider,
      emergencyStop: snap.emergencyStop,
      databaseBackend: dbStatus.backend,
      databaseConnected: dbStatus.connected,
      serverless: isServerless,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    const user = authenticateCredentials(username, password);
    if (!user) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }
    const session = issueAuthSession(user.username, user.displayName, user.role);
    res.json(session);
  });

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    if (!req.auth) {
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    res.json(req.auth);
  });

  // Shared Snapshot & Telemetry
  app.get('/api/ecosystem/state', (_req, res) => {
    res.json(manager.getSnapshot());
  });

  app.get('/api/telemetry/history', (req, res) => {
    const limit = Math.max(10, Math.min(500, Number(req.query.limit) || 120));
    res.json({ samples: db.listTelemetrySamples(limit) });
  });

  app.post('/api/showcase', createRateLimiter(6, 60_000), async (_req, res) => {
    const run = showcase.start();
    if (!run) {
      res.status(429).json({ error: 'All showcase slots are in use. Try again when a run finishes.' });
      return;
    }
    if (isServerless) {
      const completed = (await showcase.waitFor(run.id)) ?? run;
      db.setKv(`showcase_run:${run.id}`, completed);
      res.status(201).json(completed);
      return;
    }
    res.status(201).json(run);
  });

  app.get('/api/showcase/:id', (req, res) => {
    const cursor = Number(req.query.after ?? 0);
    const run =
      showcase.read(req.params.id, Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0) ??
      (isServerless ? db.getKv<ReturnType<ShowcaseService['read']>>(`showcase_run:${req.params.id}`) ?? undefined : undefined);
    if (!run) {
      res.status(404).json({ error: 'This showcase run has expired. Start a new run to continue.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(run);
  });

  // Controls & Safety
  app.post('/api/controls', requireRole('operator'), async (req: AuthedRequest, res) => {
    const patch = req.body?.patch;
    const reason = String(req.body?.reason ?? 'Operator control command');
    if (!patch || typeof patch !== 'object') {
      res.status(400).json({ error: 'Control patch object is required.' });
      return;
    }
    const result = await manager.applyControlCommand({
      actor: req.auth!.displayName,
      role: req.auth!.role === 'viewer' ? 'operator' : req.auth!.role,
      patch,
      reason,
    });
    res.status(result.ok ? 200 : 409).json(result);
  });

  app.post('/api/emergency-stop', requireRole('operator'), async (req: AuthedRequest, res) => {
    const active = Boolean(req.body?.active);
    const reason = String(req.body?.reason ?? (active ? 'Manual emergency stop triggered' : 'System verified safe'));
    if (!active && req.auth!.role !== 'administrator') {
      res.status(403).json({ error: 'Clearing an active Emergency Stop requires Administrator privileges.' });
      return;
    }
    await manager.triggerEmergencyStop(req.auth!.displayName, req.auth!.role, active, reason);
    res.json({ ok: true, emergencyStop: active });
  });

  // Mode, Model, Scenarios, Door & Reservoirs
  app.post('/api/mode', requireRole('administrator'), (req: AuthedRequest, res) => {
    const mode = req.body?.mode as OperatingMode;
    if (mode !== 'simulation' && mode !== 'real_device') {
      res.status(400).json({ error: 'mode must be simulation or real_device.' });
      return;
    }
    manager.setOperatingMode(mode, req.auth!.displayName, req.auth!.role);
    res.json({ ok: true, mode });
  });

  app.post('/api/chamber-model', requireRole('operator'), (req: AuthedRequest, res) => {
    const model = req.body?.chamberModel as ChamberModelId;
    if (!['industrial_1642l', 'compact_polycarbonate', 'client_4x3_2ft'].includes(model)) {
      res.status(400).json({ error: 'Invalid chamberModel.' });
      return;
    }
    manager.setChamberModel(model, req.auth!.displayName, req.auth!.role);
    res.json({ ok: true });
  });

  app.post('/api/ambient-profile', requireRole('operator'), (req: AuthedRequest, res) => {
    const profile = req.body?.ambientProfile as AmbientProfileId;
    if (profile !== 'cleanroom_ac' && profile !== 'pilot_shed') {
      res.status(400).json({ error: 'Invalid ambientProfile.' });
      return;
    }
    manager.setAmbientProfile(profile, req.auth!.displayName, req.auth!.role);
    res.json({ ok: true });
  });

  app.post('/api/viewport', (req, res) => {
    const patch = req.body?.patch;
    if (!patch || typeof patch !== 'object') {
      res.status(400).json({ error: 'Viewport patch required.' });
      return;
    }
    manager.updateViewport(patch);
    res.json({ ok: true });
  });

  app.post('/api/scenarios', requireRole('operator'), async (req: AuthedRequest, res) => {
    const scenario = req.body?.scenario as ExtendedScenarioId;
    const allowed: ExtendedScenarioId[] = [
      'nominal',
      'door_breach',
      'hepa_degraded',
      'water_low',
      'humidity_low',
      'co2_spike',
      'temp_high',
    ];
    if (!allowed.includes(scenario)) {
      res.status(400).json({ error: 'Invalid demo scenario.' });
      return;
    }
    try {
      await manager.applyScenario(scenario, req.auth!.displayName, req.auth!.role);
      res.json({ ok: true, scenario });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Scenario failed.' });
    }
  });

  app.post('/api/door/toggle', requireRole('operator'), (req: AuthedRequest, res) => {
    manager.toggleDoor(req.auth!.displayName, req.auth!.role);
    res.json({ ok: true });
  });

  app.post('/api/reservoir/refill', requireRole('operator'), (req: AuthedRequest, res) => {
    const target = req.body?.target === 'feeding_pan' ? 'feeding_pan' : 'water';
    manager.refillReservoir(target, req.auth!.displayName, req.auth!.role);
    res.json({ ok: true });
  });

  // AI Orchestration
  app.post('/api/ai/analyze', aiLimiter, requireRole('operator'), async (req, res) => {
    const trigger = String(req.body?.trigger ?? 'Manual operator request');
    const execute = Boolean(req.body?.executeIfSafe ?? true);
    const entry = await manager.runAiDecisionCycle(trigger, execute);
    res.json({ ok: true, entry });
  });

  app.post('/api/ai/chat', aiLimiter, async (req, res) => {
    const question = String(req.body?.question ?? '').trim();
    if (!question || question.length > 500) {
      res.status(400).json({ error: 'Provide a concise question (1-500 chars).' });
      return;
    }
    const answer = await manager.chatWithAi(question);
    res.json(answer);
  });

  app.post('/api/ai/config', requireRole('administrator'), (req: AuthedRequest, res) => {
    const provider = req.body?.provider as AiProviderId | undefined;
    const autoAiOrchestration = req.body?.autoAiOrchestration as boolean | undefined;
    if (
      provider &&
      !['groq', 'local_deterministic'].includes(provider)
    ) {
      res.status(400).json({ error: 'Unsupported AI provider.' });
      return;
    }
    manager.setAiConfig({
      provider,
      autoAiOrchestration,
      actor: req.auth!.displayName,
      role: req.auth!.role,
    });
    res.json({ ok: true });
  });

  // Production Batches & Stages
  app.post('/api/batches/active', requireRole('operator'), (req: AuthedRequest, res) => {
    try {
      manager.setActiveBatch(String(req.body?.batchId ?? ''), req.auth!.displayName, req.auth!.role);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Batch error.' });
    }
  });

  app.post('/api/batches/create', requireRole('operator'), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (!b.name || !b.substrateType) {
      res.status(400).json({ error: 'name and substrateType are required.' });
      return;
    }
    try {
      const created = manager.createBatch(
      {
        name: String(b.name).slice(0, 80),
        speciesId: (b.speciesId as SpeciesId) || 'ganoderma',
        rackIndex: Number(b.rackIndex ?? 0),
        blockCount: Math.max(1, Math.min(200, Number(b.blockCount) || 1)),
        substrateType: String(b.substrateType).slice(0, 80),
        substrateQuantityKg: Math.max(0.1, Number(b.substrateQuantityKg) || 3),
        substrateMoisturePct: Math.max(10, Math.min(95, Number(b.substrateMoisturePct) || 64)),
        supplementType: String(b.supplementType || 'None recorded'),
        supplementQuantityKg: Math.max(0, Number(b.supplementQuantityKg) || 0),
        pasteurizationStatus: b.pasteurizationStatus || 'Sterilized (121°C / 90m)',
      },
      req.auth!.displayName,
      req.auth!.role
    );
      res.status(201).json({ ok: true, batch: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create batch.' });
    }
  });

  app.post('/api/batches/progress', requireRole('operator'), (req: AuthedRequest, res) => {
    manager.setBatchProgress(
      String(req.body?.batchId ?? ''),
      Number(req.body?.progress ?? 0),
      req.auth!.displayName,
      req.auth!.role
    );
    res.json({ ok: true });
  });

  app.post('/api/batches/playback', requireRole('operator'), (req, res) => {
    manager.togglePlayGrowth(
      typeof req.body?.playing === 'boolean' ? req.body.playing : undefined,
      typeof req.body?.speed === 'number' ? req.body.speed : undefined
    );
    res.json({ ok: true });
  });

  app.post('/api/batches/isolate', requireRole('operator'), (req: AuthedRequest, res) => {
    try {
      manager.toggleBatchIsolation(
        String(req.body?.batchId ?? ''),
        req.auth!.displayName,
        req.auth!.role,
        req.body?.reason ? String(req.body.reason) : undefined
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Batch error.' });
    }
  });

  app.post('/api/batches/harvest', requireRole('operator'), (req: AuthedRequest, res) => {
    try {
      manager.harvestBatch(
        String(req.body?.batchId ?? ''),
        req.body?.qualityGrade || 'Grade A',
        req.auth!.displayName,
        req.auth!.role
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Harvest failed.' });
    }
  });

  app.post('/api/stages/target', requireRole('administrator'), (req: AuthedRequest, res) => {
    const { speciesId, stageId, patch } = req.body ?? {};
    if (!speciesId || !stageId || !patch) {
      res.status(400).json({ error: 'speciesId, stageId, and patch are required.' });
      return;
    }
    try {
      manager.updateStageTarget(
        speciesId as SpeciesId,
        Number(stageId) as GrowthStageId,
        patch,
        req.auth!.displayName,
        req.auth!.role
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Stage update failed.' });
    }
  });

  // Nutrition & Feeding
  app.post('/api/nutrition/dispense', requireRole('operator'), async (req: AuthedRequest, res) => {
    const { batchId, nutrientId, quantity, humanApproved, notes } = req.body ?? {};
    const result = await manager.dispenseNutrient({
      batchId: String(batchId ?? ''),
      nutrientId: String(nutrientId ?? ''),
      quantity: Number(quantity),
      humanApproved: Boolean(humanApproved),
      notes: String(notes ?? ''),
      actor: req.auth!.displayName,
      role: req.auth!.role,
    });
    res.status(result.ok ? 200 : 409).json(result);
  });

  app.post('/api/nutrition/inventory', requireRole('operator'), (req: AuthedRequest, res) => {
    const item = req.body as NutrientInventoryItem;
    if (!item?.id || !item?.name || typeof item.quantity !== 'number') {
      res.status(400).json({ error: 'Invalid inventory payload.' });
      return;
    }
    const inventory = manager.saveNutrientItem({
      ...item,
      lastUpdated: new Date().toISOString().slice(0, 10),
    });
    res.json({ ok: true, inventory });
  });

  // Contamination Inspection & Alerts
  app.post('/api/inspections', requireRole('operator'), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    manager.recordInspection(
      {
        cameraId: String(b.cameraId || 'CAM-01'),
        batchId: String(b.batchId || ''),
        rackLabel: String(b.rackLabel || 'SS304 Shelf'),
        indicator: b.indicator || 'None',
        verdict: b.verdict || 'Requires manual inspection',
        inspectorName: String(b.inspectorName || req.auth!.displayName),
        notes: String(b.notes || ''),
        correctiveAction: String(b.correctiveAction || ''),
        confirmedByHuman: Boolean(b.confirmedByHuman),
      },
      req.auth!.displayName,
      req.auth!.role
    );
    res.json({ ok: true });
  });

  app.post('/api/alerts/ack', requireRole('operator'), (req: AuthedRequest, res) => {
    manager.acknowledgeAlert(String(req.body?.alertId ?? ''), req.auth!.displayName, req.auth!.role);
    res.json({ ok: true });
  });

  app.post('/api/alerts/resolve', requireRole('operator'), (req: AuthedRequest, res) => {
    manager.resolveAlert(
      String(req.body?.alertId ?? ''),
      String(req.body?.note ?? ''),
      req.auth!.displayName,
      req.auth!.role
    );
    res.json({ ok: true });
  });

  // Raspberry Pi Edge Hardware Ingestion Endpoints
  app.post('/api/hardware/telemetry', (req, res) => {
    if (!verifyRaspberryPiSecret(req)) {
      res.status(401).json({ error: 'Invalid Raspberry Pi device secret.' });
      return;
    }
    try {
      const packet = manager.piAdapter.ingestTelemetry(req.body);
      manager.applyRealDevicePacket(packet);
      res.json({ ok: true, receivedAt: new Date().toISOString(), deviceId: packet.deviceId });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid telemetry packet.' });
    }
  });

  app.post('/api/hardware/ack', (req, res) => {
    if (!verifyRaspberryPiSecret(req)) {
      res.status(401).json({ error: 'Invalid Raspberry Pi device secret.' });
      return;
    }
    const ack = req.body as HardwareCommandAck;
    if (!ack?.commandId || typeof ack.accepted !== 'boolean') {
      res.status(400).json({ error: 'Invalid hardware ack payload.' });
      return;
    }
    manager.piAdapter.handleAck(ack);
    manager.handleHardwareAck(ack);
    res.json({ ok: true });
  });

  // Production Static Bundle Hosting (Dual Application URLs & Subdomain Support)
  if (!isServerless && fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false }));
    app.get(/^\/(?!api|ws).*/, (req, res) => {
      const host = String(req.headers.host || '').toLowerCase();
      const isDashboard =
        host.startsWith('dashboard.') ||
        req.path === '/dashboard' ||
        req.path.startsWith('/dashboard/');
      const targetHtml = path.join(distDir, isDashboard ? 'dashboard.html' : 'chamber.html');
      const fallbackHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(targetHtml)) {
        res.sendFile(targetHtml);
      } else if (fs.existsSync(fallbackHtml)) {
        res.sendFile(fallbackHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const piWss = new WebSocketServer({ noServer: true });
  let wsHeartbeat: NodeJS.Timeout | null = null;
  let unsubscribe: () => void = () => {};

  if (!isServerless) {
    server.on('upgrade', (request, socket, head) => {
      const pathname = new URL(request.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else if (pathname === '/ws/pi') {
        piWss.handleUpgrade(request, socket, head, (ws) => {
          piWss.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    });

    const aliveClients = new WeakMap<WebSocket, boolean>();
    wss.on('connection', (ws) => {
      aliveClients.set(ws, true);
      ws.on('pong', () => aliveClients.set(ws, true));
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'snapshot', payload: manager.getSnapshot() }));
      }
    });

    wsHeartbeat = setInterval(() => {
      for (const client of wss.clients) {
        if (aliveClients.get(client) === false) {
          client.terminate();
          continue;
        }
        aliveClients.set(client, false);
        if (client.readyState === WebSocket.OPEN) {
          client.ping();
        }
      }
    }, 30_000);

    piWss.on('connection', (ws, req) => {
      const configuredSecret = process.env.PI_SHARED_SECRET?.trim();
      const provided = req.headers['x-pi-secret'];
      if (configuredSecret && provided !== configuredSecret) {
        ws.close(4001, 'Unauthorized Raspberry Pi secret');
        return;
      }
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString('utf8')) as { type: string; payload: unknown };
          if (msg.type === 'telemetry') {
            const packet = manager.piAdapter.ingestTelemetry(msg.payload);
            manager.applyRealDevicePacket(packet);
          } else if (msg.type === 'ack') {
            const ack = msg.payload as HardwareCommandAck;
            manager.piAdapter.handleAck(ack);
            manager.handleHardwareAck(ack);
          }
        } catch (err) {
          manager.piAdapter.markOffline(err instanceof Error ? err.message : 'Invalid Pi WS frame');
        }
      });
    });

    unsubscribe = manager.subscribe((snapshot) => {
      if (wss.clients.size === 0) return;
      const frame = JSON.stringify({ type: 'snapshot', payload: snapshot });
      for (const client of wss.clients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        if (client.bufferedAmount > 1_048_576) {
          client.terminate();
          continue;
        }
        client.send(frame);
      }
    });
  }

  return {
    app,
    server,
    wss,
    db,
    manager,
    close: async () => {
      if (wsHeartbeat) clearInterval(wsHeartbeat);
      unsubscribe();
      manager.stop();
      for (const client of wss.clients) {
        client.terminate();
      }
      for (const client of piWss.clients) {
        client.terminate();
      }
      wss.close();
      piWss.close();
      await showcase.close();
      server.closeAllConnections?.();
      if (server.listening) {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      await db.close();
    },
  };
}
