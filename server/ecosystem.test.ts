import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { setTimeout as delay } from 'node:timers/promises';
import { createInitialSimulationState } from '../src/simulation/seedData';
import type { EcosystemSnapshot } from '../src/types/chamber';
import type { ShowcaseFrame, ShowcaseUpdate } from '../src/types/showcase';
import { createEcosystemServer } from './app';
import { EcosystemDatabase, type PgPoolLike } from './db';

function tempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uh-eco-'));
  return path.join(dir, 'test.db');
}

async function startTestServer(legacyTray = false) {
  process.env.DEMO_ADMIN_USER = 'admin';
  process.env.DEMO_ADMIN_PASS = 'admin123';
  process.env.DEMO_OPERATOR_USER = 'operator';
  process.env.DEMO_OPERATOR_PASS = 'operator123';
  process.env.PI_SHARED_SECRET = 'test-pi-secret';
  process.env.AI_DEFAULT_PROVIDER = 'local_deterministic';

  const dbPath = tempDbPath();
  if (legacyTray) {
    const db = new EcosystemDatabase(dbPath);
    const state = createInitialSimulationState();
    const oldTop = state.batches.at(-1)!;
    oldTop.rackIndex = 4;
    state.activeBatchId = oldTop.id;
    db.setKv('simulation_state', state);
    await db.close();
  }
  const bundle = await createEcosystemServer({ dbPath, startLoop: false, showcaseTickDelayMs: 0 });
  await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
  const addr = bundle.server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
  return { bundle, baseUrl, wsUrl };
}

async function login(baseUrl: string, username: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200);
  const json = (await res.json()) as { token: string };
  assert.ok(json.token);
  return json.token;
}

test('four-tray layout retains the removed batch and isolated showcase records decisions, alerts, and comparable scores', async () => {
  const { bundle, baseUrl } = await startTestServer(true);
  try {
    const before = bundle.manager.getSnapshot();
    const historical = before.simulationState.batches.at(-1)!;
    assert.deepEqual(before.shelfReadings.map((reading) => reading.level), [1, 2, 3, 4]);
    assert.equal(historical.rackIndex, -1);
    assert.ok(historical.inspectionHistory.length > 0);
    assert.notEqual(before.simulationState.activeBatchId, historical.id);
    const token = await login(baseUrl, 'operator', 'operator123');
    const rejected = await fetch(`${baseUrl}/api/batches/create`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Invalid fifth tray', rackIndex: 4, substrateType: 'Test' }),
    });
    assert.equal(rejected.status, 400);

    const response = await fetch(`${baseUrl}/api/showcase`, { method: 'POST' });
    assert.equal(response.status, 201);
    let run = await response.json() as ShowcaseUpdate;
    assert.equal(run.initial?.simulationState.operatingMode, 'simulation');
    const frames: ShowcaseFrame[] = [...run.frames];
    for (let attempt = 0; attempt < 200 && run.status === 'running'; attempt++) {
      await delay(10);
      const update = await fetch(`${baseUrl}/api/showcase/${run.id}?after=${run.cursor}`);
      assert.equal(update.status, 200);
      run = await update.json() as ShowcaseUpdate;
      frames.push(...run.frames);
    }
    assert.equal(run.status, 'complete');
    assert.equal(frames.length, run.cursor);
    assert.ok(frames.every((frame) => frame.shelves.length === 4));
    assert.ok(frames.some((frame) => frame.scene === 'humidity' && frame.environment.humidity === 68));
    assert.ok(frames.some((frame) => frame.decision?.hardwareAck === 'PENDING' && frame.command?.status === 'SENT'));
    assert.ok(frames.some((frame) => frame.decision?.hardwareAck === 'SIMULATED_ACK' && frame.controls.ultrasonicHumidifierOn));
    const openDoor = frames.find((frame) => frame.scene === 'door' && frame.doorOpen);
    assert.ok(openDoor);
    assert.ok(openDoor.alerts.some((alert) => alert.level === 'CRITICAL' && !alert.resolved));
    assert.equal(openDoor.controls.ultrasonicHumidifierOn, false);
    assert.ok(frames.some((frame) => frame.scene === 'door' && !frame.doorOpen));
    assert.ok(run.scores?.baseline.recoverySeconds && run.scores.ai.recoverySeconds);
    assert.ok(run.scores.baseline.waterLiters > 0 && run.scores.ai.humidifierSeconds > 0);

    const replay = await (await fetch(`${baseUrl}/api/showcase/${run.id}`)).json() as ShowcaseUpdate;
    assert.deepEqual(replay.frames, frames);
    const after = bundle.manager.getSnapshot();
    assert.deepEqual(after.simulationState, before.simulationState);
    assert.deepEqual(after.commandHistory, before.commandHistory);
  } finally {
    await bundle.close();
  }
});

test('RBAC, E-Stop lockout, operating limits, and WebSocket sync across apps', async () => {
  const { bundle, baseUrl, wsUrl } = await startTestServer();
  try {
    // 1. Connect WebSocket client and verify initial snapshot
    const received: EcosystemSnapshot[] = [];
    const ws = new WebSocket(wsUrl);
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as { type: string; payload: EcosystemSnapshot };
      if (msg.type === 'snapshot') received.push(msg.payload);
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(received.length >= 1, 'WebSocket should push initial snapshot');

    // 2. Unauthenticated control command must return 401
    const unauth = await fetch(`${baseUrl}/api/controls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patch: { heatingOn: true }, reason: 'Test' }),
    });
    assert.equal(unauth.status, 401);

    const opToken = await login(baseUrl, 'operator', 'operator123');
    const adminToken = await login(baseUrl, 'admin', 'admin123');

    // 3. Out-of-bounds setpoint must be rejected by SafetyEngine
    const badBound = await fetch(`${baseUrl}/api/controls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({ patch: { tempSetpoint: 55 }, reason: 'Too hot' }),
    });
    assert.equal(badBound.status, 409);

    // 4. Emergency Stop locks outputs; operator cannot reset, admin can
    const estop = await fetch(`${baseUrl}/api/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({ active: true, reason: 'Safety test' }),
    });
    assert.equal(estop.status, 200);

    const blockedAfterEstop = await fetch(`${baseUrl}/api/controls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ patch: { humidifierOn: true }, reason: 'Should block' }),
    });
    assert.equal(blockedAfterEstop.status, 409);

    const opResetAttempt = await fetch(`${baseUrl}/api/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({ active: false, reason: 'Operator reset attempt' }),
    });
    assert.equal(opResetAttempt.status, 403);

    const adminReset = await fetch(`${baseUrl}/api/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ active: false, reason: 'Verified safe' }),
    });
    assert.equal(adminReset.status, 200);

    await new Promise((r) => setTimeout(r, 80));
    assert.ok(received.length >= 2, 'WebSocket should broadcast state updates');
    ws.close();
  } finally {
    await bundle.close();
  }
});

test('Demo humidity deviation triggers AI analysis, safety validation, hardware ack, and nutrient dosing guard', async () => {
  const { bundle, baseUrl } = await startTestServer();
  const frames: EcosystemSnapshot[] = [];
  const unsubscribe = bundle.manager.subscribe((snapshot) => frames.push(snapshot));
  try {
    const opToken = await login(baseUrl, 'operator', 'operator123');

    // Trigger humidity_low scenario
    const scen = await fetch(`${baseUrl}/api/scenarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({ scenario: 'humidity_low' }),
    });
    assert.equal(scen.status, 200);

    const stateRes = await fetch(`${baseUrl}/api/ecosystem/state`);
    const snap = (await stateRes.json()) as EcosystemSnapshot;
    assert.equal(snap.dataSourceTag, 'SIMULATED');
    assert.ok(snap.aiDecisionLogs.length >= 1, 'Scenario must log AI decision');
    const latestAi = snap.aiDecisionLogs[0];
    assert.equal(latestAi.safetyStatus, 'APPROVED');
    assert.equal(latestAi.hardwareAck, 'SIMULATED_ACK');
    assert.equal(snap.simulationState.controls.ultrasonicHumidifierOn, true);
    assert.equal(latestAi.inputReadings.humidity, 68);
    assert.ok(latestAi.inputTimestamp && latestAi.commandId);
    const command = snap.commandHistory.find((entry) => entry.id === latestAi.commandId);
    assert.equal(command?.status, 'ACKED');
    assert.equal(command?.requestedPatch.ultrasonicHumidifierOn, true);
    const pending = frames.find((frame) => frame.aiDecisionLogs.some((entry) =>
      entry.id === latestAi.id && entry.hardwareAck === 'PENDING'
    ));
    assert.equal(pending?.commandHistory.find((entry) => entry.id === latestAi.commandId)?.status, 'SENT');
    assert.equal(pending?.simulationState.controls.ultrasonicHumidifierOn, false);

    // Unapproved nutrient dispensing must be blocked
    const unapprovedFeed = await fetch(`${baseUrl}/api/nutrition/dispense`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({
        batchId: 'UHB-2026-01',
        nutrientId: 'nut-malt',
        quantity: 0.4,
        humanApproved: false,
        notes: 'Should fail',
      }),
    });
    assert.equal(unapprovedFeed.status, 409);

    // Human-approved calibrated dispensing succeeds and decrements inventory
    const approvedFeed = await fetch(`${baseUrl}/api/nutrition/dispense`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({
        batchId: 'UHB-2026-01',
        nutrientId: 'nut-malt',
        quantity: 0.5,
        humanApproved: true,
        notes: 'Approved test feed',
      }),
    });
    assert.equal(approvedFeed.status, 200);
    const snapAfterFeed = (await (await fetch(`${baseUrl}/api/ecosystem/state`)).json()) as EcosystemSnapshot;
    assert.equal(snapAfterFeed.feedingHistory.length, 1);
    const malt = snapAfterFeed.nutrientInventory.find((n) => n.id === 'nut-malt');
    assert.equal(malt?.quantity, 12.0);

    const stop = await fetch(`${baseUrl}/api/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({ active: true, reason: 'Verify blocked automation trace' }),
    });
    assert.equal(stop.status, 200);
    const blockedScenario = await fetch(`${baseUrl}/api/scenarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opToken}` },
      body: JSON.stringify({ scenario: 'humidity_low' }),
    });
    assert.equal(blockedScenario.status, 200);
    const stopped = bundle.manager.getSnapshot();
    assert.equal(stopped.aiDecisionLogs[0].actionRequested?.actuator, 'ultrasonicHumidifierOn');
    assert.equal(stopped.aiDecisionLogs[0].safetyStatus, 'BLOCKED');
    assert.equal(stopped.aiDecisionLogs[0].commandId, undefined);
    assert.equal(stopped.simulationState.controls.ultrasonicHumidifierOn, false);
  } finally {
    unsubscribe();
    await bundle.close();
  }
});

test('Real Raspberry Pi mode enforces offline guard, secret validation, and live telemetry updates', async () => {
  const { bundle, baseUrl } = await startTestServer();
  try {
    const adminToken = await login(baseUrl, 'admin', 'admin123');

    // Switch to real_device mode
    const modeRes = await fetch(`${baseUrl}/api/mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ mode: 'real_device' }),
    });
    assert.equal(modeRes.status, 200);

    // Before Pi telemetry arrives, status must be OFFLINE and commands blocked
    const offlineSnap = (await (await fetch(`${baseUrl}/api/ecosystem/state`)).json()) as EcosystemSnapshot;
    assert.equal(offlineSnap.hardwareStatus.connectionStatus, 'OFFLINE');
    assert.equal(offlineSnap.dataSourceTag, 'OFFLINE_LAST_KNOWN');

    const cmdWhileOffline = await fetch(`${baseUrl}/api/controls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ patch: { heatingOn: true }, reason: 'Offline test' }),
    });
    assert.equal(cmdWhileOffline.status, 409);

    // AI Assistant refuses to invent live readings while Pi is offline
    const offlineChat = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is happening inside the chamber?' }),
    });
    const offlineChatJson = (await offlineChat.json()) as { answer: string };
    assert.match(offlineChatJson.answer, /OFFLINE/i);

    // Wrong secret rejected
    const badSecret = await fetch(`${baseUrl}/api/hardware/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pi-secret': 'wrong' },
      body: JSON.stringify({}),
    });
    assert.equal(badSecret.status, 401);

    // Valid Pi telemetry updates state to LIVE_DEVICE + ONLINE
    const validPiRes = await fetch(`${baseUrl}/api/hardware/telemetry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pi-secret': 'test-pi-secret' },
      body: JSON.stringify({
        source: 'LIVE_DEVICE',
        quality: 'ok',
        timestamp: new Date().toISOString(),
        deviceId: 'raspi-chamber-01',
        firmwareVersion: 'pi-edge-1.0.0',
        temperatureC: 26.4,
        humidityPct: 88.7,
        co2Ppm: 910,
        pressureDiffPa: 11.8,
        airflowM3h: 152,
        doorClosed: true,
        waterLevelPct: 79,
      }),
    });
    assert.equal(validPiRes.status, 200);

    const liveSnap = (await (await fetch(`${baseUrl}/api/ecosystem/state`)).json()) as EcosystemSnapshot;
    assert.equal(liveSnap.simulationState.telemetryHistory.at(-1)?.humidity, liveSnap.simulationState.environment.humidity);
    assert.equal(liveSnap.hardwareStatus.connectionStatus, 'ONLINE');
    assert.equal(liveSnap.dataSourceTag, 'LIVE_DEVICE');
    assert.equal(liveSnap.simulationState.environment.temperature, 26.4);
    assert.equal(liveSnap.simulationState.environment.humidity, 88.7);
  } finally {
    await bundle.close();
  }
});

test('PostgreSQL/Neon adapter initializes schema, hydrates state, coalesces KV writes, and flushes cleanly', async () => {
  const executedQueries: Array<{ text: string; values?: unknown[] }> = [];
  const kvStore = new Map<string, { value_json: string; updated_at: string }>();
  const telemetryRows: Array<Record<string, unknown>> = [];
  const inventoryRows = new Map<string, Record<string, unknown>>();
  let poolEnded = false;

  const mockPool: PgPoolLike = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: unknown[]) {
      executedQueries.push({ text, values });
      if (text.includes('CREATE TABLE IF NOT EXISTS')) {
        return { rows: [] as T[] };
      }
      if (text.startsWith('SELECT key, value_json FROM state_kv')) {
        const rows = [...kvStore.entries()].map(([key, v]) => ({ key, value_json: v.value_json }));
        return { rows: rows as unknown as T[] };
      }
      if (text.startsWith('INSERT INTO state_kv')) {
        const [key, valueJson, updatedAt] = values as [string, string, string];
        kvStore.set(key, { value_json: valueJson, updated_at: updatedAt });
        return { rows: [] as T[] };
      }
      if (text.includes('FROM telemetry_samples ORDER BY id DESC')) {
        return { rows: [...telemetryRows].reverse() as unknown as T[] };
      }
      if (text.startsWith('INSERT INTO telemetry_samples')) {
        const [
          timestamp,
          source,
          device_id,
          temperature_c,
          humidity_pct,
          co2_ppm,
          pressure_diff_pa,
          hepa_dp_pa,
          airflow_m3h,
          substrate_moisture,
          substrate_ph,
          water_level_pct,
          door_open,
        ] = values as unknown[];
        telemetryRows.push({
          id: telemetryRows.length + 1,
          timestamp,
          source,
          device_id,
          temperature_c,
          humidity_pct,
          co2_ppm,
          pressure_diff_pa,
          hepa_dp_pa,
          airflow_m3h,
          substrate_moisture,
          substrate_ph,
          water_level_pct,
          door_open,
        });
        return { rows: [] as T[] };
      }
      if (text.startsWith('SELECT COUNT(*) AS cnt FROM nutrient_inventory')) {
        return { rows: [{ cnt: inventoryRows.size }] as unknown as T[] };
      }
      if (text.startsWith('SELECT * FROM nutrient_inventory')) {
        return { rows: [...inventoryRows.values()] as unknown as T[] };
      }
      if (text.startsWith('INSERT INTO nutrient_inventory')) {
        const [id, name, category, quantity, unit, min_threshold, lot_number, last_updated, notes] = values as unknown[];
        inventoryRows.set(String(id), {
          id,
          name,
          category,
          quantity,
          unit,
          min_threshold,
          lot_number,
          last_updated,
          notes,
        });
        return { rows: [] as T[] };
      }
      return { rows: [] as T[] };
    },
    async end() {
      poolEnded = true;
    },
  };

  const db1 = new EcosystemDatabase({
    databaseUrl: 'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require',
    pgPool: mockPool,
  });
  assert.equal(db1.backend, 'postgres');
  await db1.init();
  assert.equal(db1.getStatus().connected, true);

  db1.setKv('simulation_state', { step: 1 });
  db1.setKv('simulation_state', { step: 2 });
  db1.insertTelemetrySample({
    timestamp: '2026-12-06T16:00:00.000Z',
    source: 'SIMULATED',
    deviceId: 'SIM-PI-01',
    temperatureC: 24.5,
    humidityPct: 87.2,
    co2Ppm: 810,
    pressureDiffPa: 12.1,
    hepaDpPa: 140,
    airflowM3h: 150,
    substrateMoisture: 65,
    substratePh: 6.1,
    waterLevelPct: 80,
    doorOpen: false,
  });
  db1.seedInventoryIfEmpty([
    {
      id: 'nut-test',
      name: 'Malt Extract',
      category: 'Carbon/Lignin',
      quantity: 10,
      unit: 'kg',
      minThreshold: 2,
      lotNumber: 'LOT-1',
      lastUpdated: '2026-12-06T16:00:00.000Z',
      notes: 'Test nutrient',
    },
  ]);
  await db1.close();
  assert.equal(poolEnded, true);
  assert.equal(kvStore.get('simulation_state')?.value_json, JSON.stringify({ step: 2 }));

  const db2 = new EcosystemDatabase({
    databaseUrl: 'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require',
    pgPool: mockPool,
  });
  await db2.init();
  assert.deepEqual(db2.getKv<{ step: number }>('simulation_state'), { step: 2 });
  assert.equal(db2.listTelemetrySamples(10).length, 1);
  assert.equal(db2.listTelemetrySamples(10)[0].humidityPct, 87.2);
  assert.equal(db2.listNutrientInventory().length, 1);
  assert.equal(db2.listNutrientInventory()[0].name, 'Malt Extract');
  assert.ok(executedQueries.some((q) => q.text.includes('CREATE TABLE IF NOT EXISTS state_kv')));
  await db2.close();
});

test('Serverless mode (Vercel) serves health, state, and immediate showcase completion cleanly', async () => {
  process.env.DEMO_ADMIN_USER = 'admin';
  process.env.DEMO_ADMIN_PASS = 'admin123';
  process.env.DEMO_OPERATOR_USER = 'operator';
  process.env.DEMO_OPERATOR_PASS = 'operator123';
  process.env.AI_DEFAULT_PROVIDER = 'local_deterministic';

  const bundle = await createEcosystemServer({
    dbPath: tempDbPath(),
    startLoop: false,
    serverless: true,
    showcaseTickDelayMs: 0,
  });
  await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
  const addr = bundle.server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const health = (await (await fetch(`${baseUrl}/api/health`)).json()) as {
      ok: boolean;
      serverless: boolean;
      databaseBackend: string;
      databaseConnected: boolean;
    };
    assert.equal(health.ok, true);
    assert.equal(health.serverless, true);
    assert.equal(health.databaseBackend, 'sqlite');
    assert.equal(health.databaseConnected, true);

    const stateRes = await fetch(`${baseUrl}/api/ecosystem/state`);
    assert.equal(stateRes.status, 200);

    const showcaseRes = await fetch(`${baseUrl}/api/showcase`, { method: 'POST' });
    assert.equal(showcaseRes.status, 201);
    const run = (await showcaseRes.json()) as ShowcaseUpdate;
    assert.equal(run.status, 'complete');
    assert.ok(run.frames.length > 0);
    assert.ok(run.scores?.ai.recoverySeconds);

    const replayRes = await fetch(`${baseUrl}/api/showcase/${run.id}`);
    assert.equal(replayRes.status, 200);
    const replay = (await replayRes.json()) as ShowcaseUpdate;
    assert.equal(replay.id, run.id);
    assert.equal(replay.frames.length, run.frames.length);
  } finally {
    await bundle.close();
  }
});
