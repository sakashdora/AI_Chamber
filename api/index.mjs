// server/vercelHandler.ts
import "dotenv/config";

// server/app.ts
import express from "express";
import fs2 from "node:fs";
import http from "node:http";
import path2 from "node:path";
import { WebSocket, WebSocketServer } from "ws";

// server/db.ts
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { Pool } from "pg";
var SQLITE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS state_kv (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS telemetry_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    source TEXT NOT NULL,
    device_id TEXT NOT NULL,
    temperature_c REAL NOT NULL,
    humidity_pct REAL NOT NULL,
    co2_ppm INTEGER NOT NULL,
    pressure_diff_pa REAL NOT NULL,
    hepa_dp_pa INTEGER NOT NULL,
    airflow_m3h REAL NOT NULL,
    substrate_moisture REAL NOT NULL,
    substrate_ph REAL NOT NULL,
    water_level_pct REAL NOT NULL,
    door_open INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_decision_logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    source TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    stage_number INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS command_history (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    actor TEXT NOT NULL,
    role TEXT NOT NULL,
    source_mode TEXT NOT NULL,
    actuator TEXT NOT NULL,
    status TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS nutrient_inventory (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    quantity REAL NOT NULL,
    unit TEXT NOT NULL,
    min_threshold REAL NOT NULL,
    lot_number TEXT NOT NULL,
    last_updated TEXT NOT NULL,
    notes TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feeding_history (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    nutrient_id TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feeding_schedules (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL,
    stage_number INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    actor TEXT NOT NULL,
    role TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    detail TEXT NOT NULL,
    outcome TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sensor_registry (
    id TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL
  );
`;
var POSTGRES_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS state_kv (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS telemetry_samples (
    id BIGSERIAL PRIMARY KEY,
    timestamp TEXT NOT NULL,
    source TEXT NOT NULL,
    device_id TEXT NOT NULL,
    temperature_c DOUBLE PRECISION NOT NULL,
    humidity_pct DOUBLE PRECISION NOT NULL,
    co2_ppm INTEGER NOT NULL,
    pressure_diff_pa DOUBLE PRECISION NOT NULL,
    hepa_dp_pa INTEGER NOT NULL,
    airflow_m3h DOUBLE PRECISION NOT NULL,
    substrate_moisture DOUBLE PRECISION NOT NULL,
    substrate_ph DOUBLE PRECISION NOT NULL,
    water_level_pct DOUBLE PRECISION NOT NULL,
    door_open INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_decision_logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    source TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    stage_number INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS command_history (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    actor TEXT NOT NULL,
    role TEXT NOT NULL,
    source_mode TEXT NOT NULL,
    actuator TEXT NOT NULL,
    status TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS nutrient_inventory (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    quantity DOUBLE PRECISION NOT NULL,
    unit TEXT NOT NULL,
    min_threshold DOUBLE PRECISION NOT NULL,
    lot_number TEXT NOT NULL,
    last_updated TEXT NOT NULL,
    notes TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feeding_history (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    nutrient_id TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feeding_schedules (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL,
    stage_number INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    actor TEXT NOT NULL,
    role TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    detail TEXT NOT NULL,
    outcome TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sensor_registry (
    id TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL
  );
`;
function isPostgresUrl(value) {
  return /^postgres(?:ql)?:\/\//i.test(value.trim());
}
function normalizePostgresUrl(rawUrl) {
  try {
    const url = new URL(rawUrl.trim());
    if (url.searchParams.get("sslmode") === "require" && !url.searchParams.has("uselibpqcompat")) {
      url.searchParams.set("sslmode", "verify-full");
    }
    return url.toString();
  } catch {
    return rawUrl.trim();
  }
}
function mapTelemetryRow(r) {
  return {
    timestamp: String(r.timestamp),
    source: String(r.source),
    deviceId: String(r.device_id),
    temperatureC: Number(r.temperature_c),
    humidityPct: Number(r.humidity_pct),
    co2Ppm: Number(r.co2_ppm),
    pressureDiffPa: Number(r.pressure_diff_pa),
    hepaDpPa: Number(r.hepa_dp_pa),
    airflowM3h: Number(r.airflow_m3h),
    substrateMoisture: Number(r.substrate_moisture),
    substratePh: Number(r.substrate_ph),
    waterLevelPct: Number(r.water_level_pct),
    doorOpen: Boolean(Number(r.door_open))
  };
}
function mapNutrientRow(r) {
  return {
    id: String(r.id),
    name: String(r.name),
    category: r.category,
    quantity: Number(r.quantity),
    unit: r.unit,
    minThreshold: Number(r.min_threshold),
    lotNumber: String(r.lot_number),
    lastUpdated: String(r.last_updated),
    notes: String(r.notes)
  };
}
function mapAuditRow(r) {
  return {
    id: String(r.id),
    timestamp: String(r.timestamp),
    actor: String(r.actor),
    role: String(r.role),
    action: String(r.action),
    target: String(r.target),
    detail: String(r.detail),
    outcome: r.outcome
  };
}
function createEmptyPgCache() {
  return {
    kv: /* @__PURE__ */ new Map(),
    telemetrySamples: [],
    aiDecisions: [],
    commands: [],
    nutrientInventory: /* @__PURE__ */ new Map(),
    feedingHistory: [],
    feedingSchedules: /* @__PURE__ */ new Map(),
    auditLogs: [],
    sensorRegistry: /* @__PURE__ */ new Map()
  };
}
var EcosystemDatabase = class {
  constructor(target) {
    this.sqlite = null;
    this.pgPool = null;
    this.pgCache = null;
    this.initialized = false;
    this.closed = false;
    this.lastError = null;
    this.writeChain = Promise.resolve();
    this.pendingKv = /* @__PURE__ */ new Map();
    this.kvFlushScheduled = /* @__PURE__ */ new Set();
    this.telemetryWriteCount = 0;
    const opts = typeof target === "string" ? isPostgresUrl(target) ? { databaseUrl: target } : { dbFilePath: target } : target;
    const databaseUrl = opts.databaseUrl?.trim();
    if (opts.pgPool || databaseUrl && isPostgresUrl(databaseUrl)) {
      this.backend = "postgres";
      this.pgCache = createEmptyPgCache();
      this.pgPool = opts.pgPool ?? new Pool({
        connectionString: normalizePostgresUrl(databaseUrl),
        max: 5,
        idleTimeoutMillis: 3e4,
        connectionTimeoutMillis: 1e4
      });
      this.pgPool.on?.("error", (err) => {
        this.lastError = err.message;
        console.error("[db:postgres] pool error:", err.message);
      });
      return;
    }
    const dbFilePath = opts.dbFilePath ?? ":memory:";
    if (dbFilePath === ":memory:") {
      this.backend = "memory";
      this.pgCache = createEmptyPgCache();
      this.initialized = true;
      return;
    }
    this.backend = "sqlite";
    const dir = path.dirname(dbFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const require2 = createRequire(import.meta.url);
    const { DatabaseSync } = require2("node:sqlite");
    this.sqlite = new DatabaseSync(dbFilePath);
    this.sqlite.exec("PRAGMA busy_timeout = 5000;");
    this.sqlite.exec("PRAGMA journal_mode = WAL;");
    this.sqlite.exec("PRAGMA foreign_keys = ON;");
    this.sqlite.exec(SQLITE_SCHEMA_SQL);
    this.initialized = true;
  }
  async init() {
    if (this.initialized) return;
    if (this.backend !== "postgres" || !this.pgPool || !this.pgCache) {
      this.initialized = true;
      return;
    }
    try {
      await this.pgPool.query(POSTGRES_SCHEMA_SQL);
      await this.hydratePgCache();
      this.lastError = null;
      this.initialized = true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      throw new Error(`[db:postgres] Failed to initialize Neon/PostgreSQL database: ${this.lastError}`);
    }
  }
  getStatus() {
    return {
      backend: this.backend,
      connected: this.initialized && !this.closed && this.lastError === null,
      lastError: this.lastError
    };
  }
  async hydratePgCache() {
    if (!this.pgPool || !this.pgCache) return;
    const [kvRes, telRes, aiRes, cmdRes, invRes, feedRes, schedRes, auditRes, sensorRes] = await Promise.all([
      this.pgPool.query("SELECT key, value_json FROM state_kv"),
      this.pgPool.query(
        `SELECT timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
                  pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
                  substrate_ph, water_level_pct, door_open
           FROM telemetry_samples ORDER BY id DESC LIMIT 2500`
      ),
      this.pgPool.query(
        "SELECT payload_json FROM ai_decision_logs ORDER BY timestamp DESC LIMIT 500"
      ),
      this.pgPool.query(
        "SELECT payload_json FROM command_history ORDER BY timestamp DESC LIMIT 500"
      ),
      this.pgPool.query("SELECT * FROM nutrient_inventory ORDER BY name ASC"),
      this.pgPool.query(
        "SELECT payload_json FROM feeding_history ORDER BY timestamp DESC LIMIT 500"
      ),
      this.pgPool.query(
        "SELECT payload_json FROM feeding_schedules ORDER BY stage_number ASC"
      ),
      this.pgPool.query("SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 500"),
      this.pgPool.query("SELECT payload_json FROM sensor_registry")
    ]);
    this.pgCache.kv.clear();
    for (const row of kvRes.rows) {
      this.pgCache.kv.set(String(row.key), String(row.value_json));
    }
    this.pgCache.telemetrySamples = telRes.rows.reverse().map(mapTelemetryRow);
    this.pgCache.aiDecisions = aiRes.rows.map((r) => JSON.parse(String(r.payload_json)));
    this.pgCache.commands = cmdRes.rows.map((r) => JSON.parse(String(r.payload_json)));
    this.pgCache.nutrientInventory.clear();
    for (const row of invRes.rows) {
      const item = mapNutrientRow(row);
      this.pgCache.nutrientInventory.set(item.id, item);
    }
    this.pgCache.feedingHistory = feedRes.rows.map(
      (r) => JSON.parse(String(r.payload_json))
    );
    this.pgCache.feedingSchedules.clear();
    for (const row of schedRes.rows) {
      const item = JSON.parse(String(row.payload_json));
      this.pgCache.feedingSchedules.set(item.id, item);
    }
    this.pgCache.auditLogs = auditRes.rows.map(mapAuditRow);
    this.pgCache.sensorRegistry.clear();
    for (const row of sensorRes.rows) {
      const rec = JSON.parse(String(row.payload_json));
      this.pgCache.sensorRegistry.set(rec.id, rec);
    }
  }
  enqueuePgWrite(task) {
    if (this.closed || !this.pgPool) return;
    const pool = this.pgPool;
    this.writeChain = this.writeChain.then(async () => {
      await task(pool);
      this.lastError = null;
    }).catch((err) => {
      this.lastError = err instanceof Error ? err.message : String(err);
      console.error("[db:postgres] write error:", this.lastError);
    });
  }
  getKv(key) {
    if (this.pgCache) {
      const raw = this.pgCache.kv.get(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }
    const row = this.sqlite.prepare("SELECT value_json FROM state_kv WHERE key = ?").get(key);
    if (!row) return null;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return null;
    }
  }
  setKv(key, value) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const valueJson = JSON.stringify(value);
    if (this.pgCache) {
      this.pgCache.kv.set(key, valueJson);
      this.pendingKv.set(key, { valueJson, updatedAt: now });
      if (!this.kvFlushScheduled.has(key)) {
        this.kvFlushScheduled.add(key);
        this.enqueuePgWrite(async (pool) => {
          this.kvFlushScheduled.delete(key);
          const pending = this.pendingKv.get(key);
          if (!pending) return;
          this.pendingKv.delete(key);
          await pool.query(
            `INSERT INTO state_kv (key, value_json, updated_at)
             VALUES ($1, $2, $3)
             ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = EXCLUDED.updated_at`,
            [key, pending.valueJson, pending.updatedAt]
          );
        });
      }
      return;
    }
    this.sqlite.prepare(
      `INSERT INTO state_kv (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    ).run(key, valueJson, now);
  }
  insertTelemetrySample(sample) {
    const co2Ppm = Math.round(sample.co2Ppm);
    const hepaDpPa = Math.round(sample.hepaDpPa);
    if (this.pgCache) {
      this.pgCache.telemetrySamples.push({
        timestamp: sample.timestamp,
        source: sample.source,
        deviceId: sample.deviceId,
        temperatureC: sample.temperatureC,
        humidityPct: sample.humidityPct,
        co2Ppm,
        pressureDiffPa: sample.pressureDiffPa,
        hepaDpPa,
        airflowM3h: sample.airflowM3h,
        substrateMoisture: sample.substrateMoisture,
        substratePh: sample.substratePh,
        waterLevelPct: sample.waterLevelPct,
        doorOpen: sample.doorOpen
      });
      if (this.pgCache.telemetrySamples.length > 2500) {
        this.pgCache.telemetrySamples = this.pgCache.telemetrySamples.slice(-2500);
      }
      const shouldPrune = ++this.telemetryWriteCount % 50 === 0;
      this.enqueuePgWrite(async (pool) => {
        await pool.query(
          `INSERT INTO telemetry_samples (
            timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
            pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
            substrate_ph, water_level_pct, door_open
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            sample.timestamp,
            sample.source,
            sample.deviceId,
            sample.temperatureC,
            sample.humidityPct,
            co2Ppm,
            sample.pressureDiffPa,
            hepaDpPa,
            sample.airflowM3h,
            sample.substrateMoisture,
            sample.substratePh,
            sample.waterLevelPct,
            sample.doorOpen ? 1 : 0
          ]
        );
        if (shouldPrune) {
          await pool.query(
            `DELETE FROM telemetry_samples
             WHERE id NOT IN (SELECT id FROM telemetry_samples ORDER BY id DESC LIMIT 2500)`
          );
        }
      });
      return;
    }
    this.sqlite.prepare(
      `INSERT INTO telemetry_samples (
          timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
          pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
          substrate_ph, water_level_pct, door_open
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      sample.timestamp,
      sample.source,
      sample.deviceId,
      sample.temperatureC,
      sample.humidityPct,
      co2Ppm,
      sample.pressureDiffPa,
      hepaDpPa,
      sample.airflowM3h,
      sample.substrateMoisture,
      sample.substratePh,
      sample.waterLevelPct,
      sample.doorOpen ? 1 : 0
    );
    this.sqlite.prepare(
      `DELETE FROM telemetry_samples
         WHERE id NOT IN (SELECT id FROM telemetry_samples ORDER BY id DESC LIMIT 2500)`
    ).run();
  }
  listTelemetrySamples(limit = 120) {
    if (this.pgCache) {
      return this.pgCache.telemetrySamples.slice(-limit).map((r) => ({ ...r }));
    }
    const rows = this.sqlite.prepare(
      `SELECT timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
                pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
                substrate_ph, water_level_pct, door_open
         FROM telemetry_samples ORDER BY id DESC LIMIT ?`
    ).all(limit);
    return rows.reverse().map(mapTelemetryRow);
  }
  insertAiDecision(entry) {
    const payloadJson = JSON.stringify(entry);
    if (this.pgCache) {
      this.pgCache.aiDecisions = [
        JSON.parse(payloadJson),
        ...this.pgCache.aiDecisions.filter((d) => d.id !== entry.id)
      ].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 500);
      this.enqueuePgWrite(async (pool) => {
        await pool.query(
          `INSERT INTO ai_decision_logs (
            id, timestamp, source, provider, model, batch_id, stage_number, payload_json
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (id) DO UPDATE SET
            timestamp = EXCLUDED.timestamp,
            source = EXCLUDED.source,
            provider = EXCLUDED.provider,
            model = EXCLUDED.model,
            batch_id = EXCLUDED.batch_id,
            stage_number = EXCLUDED.stage_number,
            payload_json = EXCLUDED.payload_json`,
          [
            entry.id,
            entry.timestamp,
            entry.source,
            entry.provider,
            entry.model,
            entry.batchId,
            entry.stageNumber,
            payloadJson
          ]
        );
        await pool.query(
          `DELETE FROM ai_decision_logs
           WHERE id NOT IN (SELECT id FROM ai_decision_logs ORDER BY timestamp DESC LIMIT 500)`
        );
      });
      return;
    }
    this.sqlite.prepare(
      `INSERT OR REPLACE INTO ai_decision_logs (
          id, timestamp, source, provider, model, batch_id, stage_number, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.id,
      entry.timestamp,
      entry.source,
      entry.provider,
      entry.model,
      entry.batchId,
      entry.stageNumber,
      payloadJson
    );
    this.sqlite.prepare(
      `DELETE FROM ai_decision_logs
         WHERE id NOT IN (SELECT id FROM ai_decision_logs ORDER BY timestamp DESC LIMIT 500)`
    ).run();
  }
  listAiDecisions(limit = 80) {
    if (this.pgCache) {
      return this.pgCache.aiDecisions.slice(0, limit).map((d) => structuredClone(d));
    }
    const rows = this.sqlite.prepare("SELECT payload_json FROM ai_decision_logs ORDER BY timestamp DESC LIMIT ?").all(limit);
    return rows.map((r) => JSON.parse(r.payload_json));
  }
  upsertCommand(entry) {
    const payloadJson = JSON.stringify(entry);
    if (this.pgCache) {
      this.pgCache.commands = [
        JSON.parse(payloadJson),
        ...this.pgCache.commands.filter((c) => c.id !== entry.id)
      ].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 500);
      this.enqueuePgWrite(async (pool) => {
        await pool.query(
          `INSERT INTO command_history (
            id, timestamp, actor, role, source_mode, actuator, status, payload_json
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, payload_json = EXCLUDED.payload_json`,
          [
            entry.id,
            entry.timestamp,
            entry.actor,
            entry.role,
            entry.sourceMode,
            entry.actuator,
            entry.status,
            payloadJson
          ]
        );
        await pool.query(
          `DELETE FROM command_history
           WHERE id NOT IN (SELECT id FROM command_history ORDER BY timestamp DESC LIMIT 500)`
        );
      });
      return;
    }
    this.sqlite.prepare(
      `INSERT INTO command_history (
          id, timestamp, actor, role, source_mode, actuator, status, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status, payload_json = excluded.payload_json`
    ).run(
      entry.id,
      entry.timestamp,
      entry.actor,
      entry.role,
      entry.sourceMode,
      entry.actuator,
      entry.status,
      payloadJson
    );
    this.sqlite.prepare(
      `DELETE FROM command_history
         WHERE id NOT IN (SELECT id FROM command_history ORDER BY timestamp DESC LIMIT 500)`
    ).run();
  }
  listCommands(limit = 100) {
    if (this.pgCache) {
      return this.pgCache.commands.slice(0, limit).map((c) => structuredClone(c));
    }
    const rows = this.sqlite.prepare("SELECT payload_json FROM command_history ORDER BY timestamp DESC LIMIT ?").all(limit);
    return rows.map((r) => JSON.parse(r.payload_json));
  }
  seedInventoryIfEmpty(items) {
    if (this.pgCache) {
      if (this.pgCache.nutrientInventory.size > 0) return;
      const cloned = items.map((item) => ({ ...item }));
      for (const item of cloned) {
        this.pgCache.nutrientInventory.set(item.id, item);
      }
      this.enqueuePgWrite(async (pool) => {
        const countRes = await pool.query(
          "SELECT COUNT(*) AS cnt FROM nutrient_inventory"
        );
        if (Number(countRes.rows[0]?.cnt ?? 0) > 0) return;
        for (const item of cloned) {
          await pool.query(
            `INSERT INTO nutrient_inventory (
              id, name, category, quantity, unit, min_threshold, lot_number, last_updated, notes
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (id) DO NOTHING`,
            [
              item.id,
              item.name,
              item.category,
              item.quantity,
              item.unit,
              item.minThreshold,
              item.lotNumber,
              item.lastUpdated,
              item.notes
            ]
          );
        }
      });
      return;
    }
    const countRow = this.sqlite.prepare("SELECT COUNT(*) AS cnt FROM nutrient_inventory").get();
    if (countRow.cnt > 0) return;
    const stmt = this.sqlite.prepare(
      `INSERT INTO nutrient_inventory (
        id, name, category, quantity, unit, min_threshold, lot_number, last_updated, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const item of items) {
      stmt.run(
        item.id,
        item.name,
        item.category,
        item.quantity,
        item.unit,
        item.minThreshold,
        item.lotNumber,
        item.lastUpdated,
        item.notes
      );
    }
  }
  listNutrientInventory() {
    if (this.pgCache) {
      return [...this.pgCache.nutrientInventory.values()].sort((a, b) => a.name.localeCompare(b.name)).map((item) => ({ ...item }));
    }
    const rows = this.sqlite.prepare("SELECT * FROM nutrient_inventory ORDER BY name ASC").all();
    return rows.map(mapNutrientRow);
  }
  upsertNutrientItem(item) {
    if (this.pgCache) {
      const cloned = { ...item };
      this.pgCache.nutrientInventory.set(cloned.id, cloned);
      this.enqueuePgWrite(async (pool) => {
        await pool.query(
          `INSERT INTO nutrient_inventory (
            id, name, category, quantity, unit, min_threshold, lot_number, last_updated, notes
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            category = EXCLUDED.category,
            quantity = EXCLUDED.quantity,
            unit = EXCLUDED.unit,
            min_threshold = EXCLUDED.min_threshold,
            lot_number = EXCLUDED.lot_number,
            last_updated = EXCLUDED.last_updated,
            notes = EXCLUDED.notes`,
          [
            cloned.id,
            cloned.name,
            cloned.category,
            cloned.quantity,
            cloned.unit,
            cloned.minThreshold,
            cloned.lotNumber,
            cloned.lastUpdated,
            cloned.notes
          ]
        );
      });
      return;
    }
    this.sqlite.prepare(
      `INSERT INTO nutrient_inventory (
          id, name, category, quantity, unit, min_threshold, lot_number, last_updated, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          category = excluded.category,
          quantity = excluded.quantity,
          unit = excluded.unit,
          min_threshold = excluded.min_threshold,
          lot_number = excluded.lot_number,
          last_updated = excluded.last_updated,
          notes = excluded.notes`
    ).run(
      item.id,
      item.name,
      item.category,
      item.quantity,
      item.unit,
      item.minThreshold,
      item.lotNumber,
      item.lastUpdated,
      item.notes
    );
  }
  insertFeedingHistory(entry) {
    const payloadJson = JSON.stringify(entry);
    if (this.pgCache) {
      this.pgCache.feedingHistory = [
        JSON.parse(payloadJson),
        ...this.pgCache.feedingHistory.filter((f) => f.id !== entry.id)
      ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      this.enqueuePgWrite(async (pool) => {
        await pool.query(
          `INSERT INTO feeding_history (id, timestamp, batch_id, nutrient_id, payload_json)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (id) DO UPDATE SET
             timestamp = EXCLUDED.timestamp,
             batch_id = EXCLUDED.batch_id,
             nutrient_id = EXCLUDED.nutrient_id,
             payload_json = EXCLUDED.payload_json`,
          [entry.id, entry.timestamp, entry.batchId, entry.nutrientId, payloadJson]
        );
      });
      return;
    }
    this.sqlite.prepare(
      `INSERT OR REPLACE INTO feeding_history (id, timestamp, batch_id, nutrient_id, payload_json)
         VALUES (?, ?, ?, ?, ?)`
    ).run(entry.id, entry.timestamp, entry.batchId, entry.nutrientId, payloadJson);
  }
  listFeedingHistory(limit = 60) {
    if (this.pgCache) {
      return this.pgCache.feedingHistory.slice(0, limit).map((f) => structuredClone(f));
    }
    const rows = this.sqlite.prepare("SELECT payload_json FROM feeding_history ORDER BY timestamp DESC LIMIT ?").all(limit);
    return rows.map((r) => JSON.parse(r.payload_json));
  }
  seedSchedulesIfEmpty(items) {
    if (this.pgCache) {
      if (this.pgCache.feedingSchedules.size > 0) return;
      const cloned = items.map((item) => structuredClone(item));
      for (const item of cloned) {
        this.pgCache.feedingSchedules.set(item.id, item);
      }
      this.enqueuePgWrite(async (pool) => {
        const countRes = await pool.query(
          "SELECT COUNT(*) AS cnt FROM feeding_schedules"
        );
        if (Number(countRes.rows[0]?.cnt ?? 0) > 0) return;
        for (const item of cloned) {
          await pool.query(
            `INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (id) DO NOTHING`,
            [item.id, item.batchId, item.stageNumber, JSON.stringify(item)]
          );
        }
      });
      return;
    }
    const countRow = this.sqlite.prepare("SELECT COUNT(*) AS cnt FROM feeding_schedules").get();
    if (countRow.cnt > 0) return;
    const stmt = this.sqlite.prepare(
      "INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json) VALUES (?, ?, ?, ?)"
    );
    for (const item of items) {
      stmt.run(item.id, item.batchId, item.stageNumber, JSON.stringify(item));
    }
  }
  listFeedingSchedules() {
    if (this.pgCache) {
      return [...this.pgCache.feedingSchedules.values()].sort((a, b) => a.stageNumber - b.stageNumber).map((s) => structuredClone(s));
    }
    const rows = this.sqlite.prepare("SELECT payload_json FROM feeding_schedules ORDER BY stage_number ASC").all();
    return rows.map((r) => JSON.parse(r.payload_json));
  }
  upsertFeedingSchedule(item) {
    const payloadJson = JSON.stringify(item);
    if (this.pgCache) {
      this.pgCache.feedingSchedules.set(item.id, JSON.parse(payloadJson));
      this.enqueuePgWrite(async (pool) => {
        await pool.query(
          `INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET batch_id = EXCLUDED.batch_id, stage_number = EXCLUDED.stage_number, payload_json = EXCLUDED.payload_json`,
          [item.id, item.batchId, item.stageNumber, payloadJson]
        );
      });
      return;
    }
    this.sqlite.prepare(
      `INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET batch_id = excluded.batch_id, stage_number = excluded.stage_number, payload_json = excluded.payload_json`
    ).run(item.id, item.batchId, item.stageNumber, payloadJson);
  }
  insertAuditLog(entry) {
    if (this.pgCache) {
      const cloned = { ...entry };
      this.pgCache.auditLogs = [cloned, ...this.pgCache.auditLogs.filter((a) => a.id !== entry.id)].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 500);
      this.enqueuePgWrite(async (pool) => {
        await pool.query(
          `INSERT INTO audit_logs (id, timestamp, actor, role, action, target, detail, outcome)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (id) DO NOTHING`,
          [
            cloned.id,
            cloned.timestamp,
            cloned.actor,
            cloned.role,
            cloned.action,
            cloned.target,
            cloned.detail,
            cloned.outcome
          ]
        );
        await pool.query(
          `DELETE FROM audit_logs
           WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY timestamp DESC LIMIT 500)`
        );
      });
      return;
    }
    this.sqlite.prepare(
      `INSERT INTO audit_logs (id, timestamp, actor, role, action, target, detail, outcome)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.id,
      entry.timestamp,
      entry.actor,
      entry.role,
      entry.action,
      entry.target,
      entry.detail,
      entry.outcome
    );
    this.sqlite.prepare(
      `DELETE FROM audit_logs
         WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY timestamp DESC LIMIT 500)`
    ).run();
  }
  listAuditLogs(limit = 120) {
    if (this.pgCache) {
      return this.pgCache.auditLogs.slice(0, limit).map((a) => ({ ...a }));
    }
    const rows = this.sqlite.prepare("SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?").all(limit);
    return rows.map(mapAuditRow);
  }
  upsertSensorRegistry(records) {
    if (this.pgCache) {
      const cloned = records.map((rec) => structuredClone(rec));
      for (const rec of cloned) {
        this.pgCache.sensorRegistry.set(rec.id, rec);
      }
      this.enqueuePgWrite(async (pool) => {
        for (const rec of cloned) {
          await pool.query(
            `INSERT INTO sensor_registry (id, payload_json) VALUES ($1, $2)
             ON CONFLICT (id) DO UPDATE SET payload_json = EXCLUDED.payload_json`,
            [rec.id, JSON.stringify(rec)]
          );
        }
      });
      return;
    }
    const stmt = this.sqlite.prepare(
      `INSERT INTO sensor_registry (id, payload_json) VALUES (?, ?)
       ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json`
    );
    for (const rec of records) {
      stmt.run(rec.id, JSON.stringify(rec));
    }
  }
  listSensorRegistry() {
    if (this.pgCache) {
      return [...this.pgCache.sensorRegistry.values()].map((r) => structuredClone(r));
    }
    const rows = this.sqlite.prepare("SELECT payload_json FROM sensor_registry").all();
    return rows.map((r) => JSON.parse(r.payload_json));
  }
  async syncFromRemote() {
    if (this.backend !== "postgres" || !this.pgPool || !this.pgCache || this.closed) return;
    await this.writeChain;
    await this.hydratePgCache();
    this.lastError = null;
  }
  async flush() {
    await this.writeChain;
  }
  async close() {
    if (this.closed) return;
    if (this.sqlite) {
      this.closed = true;
      this.sqlite.close();
      return;
    }
    await this.writeChain;
    this.closed = true;
    await this.pgPool?.end();
  }
};

// server/ecosystemManager.ts
import crypto from "node:crypto";

// src/simulation/chamberLayout.ts
var TRAY_LEVEL_YS_1642 = [0.36, 0.69, 1.02, 1.35];
function trayCount(model) {
  return model === "industrial_1642l" ? TRAY_LEVEL_YS_1642.length : model === "client_4x3_2ft" ? 3 : 4;
}
function isTrayIndex(index, model) {
  return Number.isInteger(index) && index >= 0 && index < trayCount(model);
}
function isAssigned(batch, model) {
  return isTrayIndex(batch.rackIndex, model);
}
function activeTrayBatch(state) {
  const assigned = state.batches.filter((batch) => isAssigned(batch, state.viewport.chamberModel));
  return assigned.find((batch) => batch.id === state.activeBatchId) ?? assigned[0] ?? state.batches[0];
}
function normalizeTrayAssignments(state) {
  const batches = state.batches.map((batch) => batch.rackIndex >= TRAY_LEVEL_YS_1642.length ? { ...batch, rackIndex: -1 } : batch);
  const active = activeTrayBatch({ ...state, batches });
  if (active?.id === state.activeBatchId) return { ...state, batches };
  return { ...state, batches, activeBatchId: active?.id ?? "", selectedSpeciesId: active?.speciesId ?? state.selectedSpeciesId, isPlayingGrowth: false };
}
function activeTrayBlockCount(state) {
  return state.batches.reduce((sum, batch) => isAssigned(batch, state.viewport.chamberModel) && !batch.harvested && !batch.isolated ? sum + batch.blockCount : sum, 0);
}

// src/simulation/engine.ts
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
function round1(n) {
  return Math.round(n * 10) / 10;
}
function getStageFromProgress(progress, stages) {
  const p = clamp(progress, 0, 100);
  for (let i = stages.length - 1; i >= 0; i--) {
    const st = stages[i];
    if (p >= st.progressRange[0]) {
      return st;
    }
  }
  return stages[0];
}
function computeShelfLevelReadings(env, controls, hygiene, chamberModel = "industrial_1642l") {
  const circDamping = controls.circulationFansOn ? 1 - controls.circulationFanSpeedPct / 100 * 0.45 : 1.25;
  const openJitter = hygiene.doorOpen ? 0.6 : 0;
  const baseOffsets = [
    { level: 1, label: "Level 1 (Bottom Shelf)", dT: -0.4, dRh: 1.3, dCo2: -32, flowBias: 1.07, sensorIds: "SHT35-L1 \xB7 SCD41-L1" },
    { level: 2, label: "Level 2 (Lower-Mid)", dT: -0.2, dRh: 0.6, dCo2: -14, flowBias: 1.03, sensorIds: "SHT35-L2 \xB7 SCD41-L2" },
    { level: 3, label: "Level 3 (Center Shelf)", dT: 0, dRh: 0, dCo2: 8, flowBias: 0.99, sensorIds: "SHT35-L3 \xB7 SCD41-L3" },
    { level: 4, label: "Level 4 (Upper-Mid)", dT: 0.2, dRh: -0.7, dCo2: 28, flowBias: 0.95, sensorIds: "SHT35-L4 \xB7 SCD41-L4" },
    { level: 5, label: "Level 5 (Top Shelf)", dT: 0.5, dRh: -1.4, dCo2: 52, flowBias: 0.91, sensorIds: "SHT35-L5 \xB7 SCD41-L5" }
  ];
  const activeOffsets = chamberModel === "client_4x3_2ft" ? [
    { ...baseOffsets[0], label: "Tier 1 (0.5 ft \xB7 Lower 2 ft Zone)" },
    { ...baseOffsets[2], level: 2, label: "Tier 2 (2.5 ft \xB7 Mid 2 ft Zone)", sensorIds: "SHT35-L2 \xB7 SCD41-L2" },
    { ...baseOffsets[4], level: 3, label: "Tier 3 (4.5 ft \xB7 Upper 2 ft Zone)", sensorIds: "SHT35-L3 \xB7 SCD41-L3" }
  ] : baseOffsets.slice(0, trayCount(chamberModel)).map((offset) => offset.level === 4 ? { ...offset, label: "Level 4 (Top Shelf)" } : offset);
  const baseAirMs = clamp(env.airflowM3h / 260 * 0.22, 0.03, 0.45);
  return activeOffsets.map((o) => ({
    level: o.level,
    label: o.label,
    temperatureC: round1(clamp(env.temperature + o.dT * circDamping + openJitter * 0.3, 8, 38)),
    humidityPct: round1(clamp(env.humidity + o.dRh * circDamping - openJitter * 3, 25, 99)),
    co2Ppm: Math.round(clamp(env.co2 + o.dCo2 * circDamping, 400, 6e3)),
    airflowMs: Number((baseAirMs * o.flowBias).toFixed(2)),
    sensorIds: o.sensorIds
  }));
}
function isWithinLightingSchedule(hour, startHour, endHour) {
  if (startHour === endHour) return true;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  return hour >= startHour || hour < endHour;
}
function stepEnvironment(env, controls, hygiene, stageTarget, dtSec, activeUnits, chamberModel = "industrial_1642l", ambientProfile = "cleanroom_ac", currentHour = (/* @__PURE__ */ new Date()).getHours()) {
  const dt = clamp(dtSec, 0.1, 10);
  const nextControls = { ...controls };
  const isInsulated = chamberModel === "industrial_1642l" || chamberModel === "client_4x3_2ft";
  if (nextControls.lightingScheduleEnabled) {
    nextControls.lightingOn = isWithinLightingSchedule(
      currentHour,
      nextControls.lightingStartHour,
      nextControls.lightingEndHour
    );
  }
  let esp32VentState = "MANUAL";
  if (nextControls.autoControlEnabled) {
    if (env.temperature > nextControls.tempSetpoint + 0.5) {
      nextControls.coolingOn = true;
      nextControls.heatingOn = false;
    } else if (env.temperature < nextControls.tempSetpoint - 0.5) {
      nextControls.heatingOn = true;
      nextControls.coolingOn = false;
    } else if (Math.abs(env.temperature - nextControls.tempSetpoint) < 0.2) {
      nextControls.coolingOn = false;
      nextControls.heatingOn = false;
    }
    if (env.humidity < nextControls.humidityTarget - 2) {
      nextControls.humidifierOn = true;
      nextControls.mistingOn = env.humidity < nextControls.humidityTarget - 5;
    } else if (env.humidity > nextControls.humidityTarget + 1.5) {
      nextControls.humidifierOn = false;
      nextControls.mistingOn = false;
    }
    const co2Limit = Math.min(stageTarget.co2Max, nextControls.co2TargetPpm || stageTarget.co2Target);
    if (env.co2 > co2Limit) {
      esp32VentState = "PURGING_CO2";
      nextControls.hepaBlowerOn = true;
      nextControls.exhaustFanOn = true;
      nextControls.freshAirInletPct = Math.max(nextControls.freshAirInletPct, 84);
    } else {
      esp32VentState = "MAINTAINING";
      if (env.co2 < co2Limit - 50) {
        nextControls.freshAirInletPct = Math.min(nextControls.freshAirInletPct, 54);
      }
    }
  }
  const waterInterlock = env.waterTankLevelPct <= 2;
  if (hygiene.doorOpen || waterInterlock) {
    nextControls.sprinklerOn = false;
    nextControls.mistingOn = false;
  }
  if (hygiene.doorOpen) nextControls.uvCavitySanitizeOn = false;
  if (waterInterlock) {
    nextControls.humidifierOn = false;
    nextControls.ultrasonicHumidifierOn = false;
  }
  if (env.feedingPanLevelPct <= 2) nextControls.feedingPumpOn = false;
  const ambientTemp = ambientProfile === "pilot_shed" ? 32 : 22.5;
  const ambientHumidity = ambientProfile === "pilot_shed" ? 78 : 52;
  const ambientCo2 = 430;
  const shellThermalLeak = isInsulated ? 45e-4 : 0.015;
  let dTemp = (ambientTemp - env.temperature) * shellThermalLeak;
  if (hygiene.doorOpen) {
    dTemp += (ambientTemp - env.temperature) * (isInsulated ? 0.14 : 0.2);
  }
  if (nextControls.coolingOn) dTemp -= isInsulated ? 0.28 : 0.24;
  if (nextControls.heatingOn) dTemp += isInsulated ? 0.26 : 0.22;
  if (nextControls.mistingOn) dTemp -= 0.04;
  if (nextControls.lightingOn) dTemp += 0.01;
  const nextTemp = clamp(env.temperature + dTemp * dt, 8, 36);
  const shellRhLeak = isInsulated ? 5e-3 : 0.014;
  let dRh = (ambientHumidity - env.humidity) * shellRhLeak;
  if (hygiene.doorOpen) {
    dRh += (ambientHumidity - env.humidity) * (isInsulated ? 0.14 : 0.2);
  }
  if (nextControls.exhaustFanOn) {
    dRh -= (env.humidity - ambientHumidity) * 0.012 * (nextControls.freshAirInletPct / 100);
  }
  let waterUsedStep = 0;
  let ultrasonicOutputMlHr = 0;
  if ((nextControls.humidifierOn || nextControls.ultrasonicHumidifierOn) && env.waterTankLevelPct > 1) {
    dRh += nextControls.ultrasonicHumidifierOn ? 0.72 : 0.55;
    waterUsedStep += (nextControls.ultrasonicHumidifierOn ? 0.02 : 0.016) * dt;
    ultrasonicOutputMlHr = nextControls.ultrasonicHumidifierOn ? 360 : 180;
  }
  if (nextControls.mistingOn && env.waterTankLevelPct > 1) {
    dRh += 0.9;
    waterUsedStep += 0.036 * dt;
  }
  let sprinklerFlowLpm = 0;
  if (nextControls.sprinklerOn && env.waterTankLevelPct > 2) {
    dRh += 0.95;
    waterUsedStep += 0.042 * dt;
    sprinklerFlowLpm = chamberModel === "industrial_1642l" ? 2.4 : chamberModel === "client_4x3_2ft" ? 1.8 : 1.4;
  }
  const nextHumidity = clamp(env.humidity + dRh * dt, 25, 99);
  const respirationPpmPerSec = 0.72 + Math.max(1, activeUnits) / 48 * 1.8;
  const dosingBoost = nextControls.co2DosingEnabled && env.co2 < stageTarget.co2Target - 40 ? 2.8 : 0;
  const hepaFactor = env.hepaStatus === "Failed" ? 0.2 : env.hepaStatus === "Degraded" ? 0.65 : nextControls.hepaBlowerOn ? 1 : 0.25;
  const effectiveInlet = nextControls.freshAirInletPct / 100 * hepaFactor;
  const exhaustFactor = nextControls.exhaustFanOn ? 1 : 0.2;
  const airExchangeRate = effectiveInlet * exhaustFactor * 0.034 + (hygiene.doorOpen ? 0.045 : 0);
  const dCo2 = respirationPpmPerSec + dosingBoost - (env.co2 - ambientCo2) * airExchangeRate;
  const nextCo2 = clamp(env.co2 + dCo2 * dt, 400, 6e3);
  const targetAirflow = (nextControls.hepaBlowerOn ? 165 * (0.4 + 0.6 * (nextControls.freshAirInletPct / 100)) : 16) * (env.hepaStatus === "Failed" ? 0.15 : env.hepaStatus === "Degraded" ? 0.65 : 1) + (nextControls.circulationFansOn ? nextControls.circulationFanSpeedPct / 100 * 75 : 0);
  const nextAirflow = env.airflowM3h + (targetAirflow - env.airflowM3h) * clamp(dt * 0.6, 0, 1);
  let targetPressure = 0;
  if (hygiene.doorOpen) {
    targetPressure = 0.4;
  } else if (nextControls.hepaBlowerOn && env.hepaStatus !== "Failed") {
    const supply = (isInsulated ? 16.5 : 13.8) * (0.5 + 0.5 * (nextControls.freshAirInletPct / 100)) * (env.hepaEfficiencyPct / 100);
    const exhaustDraw = nextControls.exhaustFanOn ? 4.2 : 1;
    targetPressure = clamp(supply - exhaustDraw, 2, 22);
  } else {
    targetPressure = 1.2;
  }
  const nextPressure = env.pressureDiffPa + (targetPressure - env.pressureDiffPa) * clamp(dt * 0.7, 0, 1);
  const targetMoisture = clamp(
    58 + (nextHumidity - 75) * 0.28 + (nextControls.feedingPumpOn ? 2.5 : 0) + (nextControls.sprinklerOn || env.sprayOnceActive ? 3.5 : 0),
    50,
    76
  );
  const nextMoisture = env.substrateMoisture + (targetMoisture - env.substrateMoisture) * 0.012 * dt;
  let nextFeedingLevel = env.feedingPanLevelPct;
  if (nextControls.feedingPumpOn && nextFeedingLevel > 2) {
    nextFeedingLevel = clamp(nextFeedingLevel - 0.18 * dt, 0, 100);
  }
  const nextN = clamp(
    env.nitrogenMgKg + (nextControls.feedingPumpOn ? 0.12 * dt : -0.015 * dt),
    80,
    260
  );
  const nextP = clamp(
    env.phosphorusMgKg + (nextControls.feedingPumpOn ? 0.05 * dt : -6e-3 * dt),
    25,
    120
  );
  const nextK = clamp(
    env.potassiumMgKg + (nextControls.feedingPumpOn ? 0.08 * dt : -0.01 * dt),
    60,
    220
  );
  const nextPh = clamp(
    env.substratePh + (nextControls.feedingPumpOn ? (6.2 - env.substratePh) * 0.03 * dt : -1e-3 * dt),
    4.6,
    7.6
  );
  let nextSprayActive = env.sprayOnceActive && !hygiene.doorOpen && !waterInterlock;
  let nextSprayRem = nextSprayActive ? env.sprayOnceRemainingSec : 0;
  let nextSprayCount = env.sprayCyclesCompleted;
  if (nextSprayActive) {
    nextSprayRem = Math.max(0, nextSprayRem - dt);
    if (nextSprayRem <= 0.05) {
      nextSprayActive = false;
      nextSprayRem = 0;
      nextSprayCount += 1;
    }
  }
  const chamberVolM3 = chamberModel === "client_4x3_2ft" ? 2.11 : chamberModel === "compact_polycarbonate" ? 1.09 : 1.642;
  const ach = round1(nextAirflow / chamberVolM3);
  const uniformityPct = round1(
    clamp(
      (nextControls.hepaBlowerOn ? 84 : 52) + (nextControls.circulationFansOn ? nextControls.circulationFanSpeedPct / 100 * 14 : 0) - (hygiene.doorOpen ? 18 : 0),
      40,
      98.8
    )
  );
  const airSterilized = nextControls.uvAirSterilizerOn && nextControls.hepaBlowerOn && env.hepaStatus !== "Failed";
  const nextTank = clamp(env.waterTankLevelPct - waterUsedStep * 0.35, 0, 100);
  const nextHepaHours = env.hepaHoursUsed + (nextControls.hepaBlowerOn ? dt / 3600 : 0);
  const baseHepaDp = env.hepaStatus === "Failed" ? 330 : env.hepaStatus === "Degraded" ? 255 : env.hepaStatus === "Service Due" ? 185 : 36 + env.hepaHoursUsed / Math.max(1, env.hepaMaxHours) * 45;
  const flowScale = nextControls.hepaBlowerOn ? 0.75 + 0.25 * (nextControls.freshAirInletPct / 100) : 0.15;
  const nextHepaDp = Math.round(baseHepaDp * flowScale);
  return {
    environment: {
      ...env,
      temperature: round1(nextTemp),
      humidity: round1(nextHumidity),
      co2: Math.round(nextCo2),
      airflowM3h: Math.round(nextAirflow),
      airChangesPerHour: ach,
      airflowUniformityPct: uniformityPct,
      airSterilized,
      pressureDiffPa: round1(nextPressure),
      hepaFilterDpPa: nextHepaDp,
      esp32VentState,
      substrateMoisture: round1(nextMoisture),
      nitrogenMgKg: round1(nextN),
      phosphorusMgKg: round1(nextP),
      potassiumMgKg: round1(nextK),
      substratePh: Number(nextPh.toFixed(2)),
      waterTankLevelPct: nextTank,
      waterConsumedLiters: env.waterConsumedLiters + waterUsedStep,
      ultrasonicMistOutputMlHr: ultrasonicOutputMlHr,
      feedingPanLevelPct: round1(nextFeedingLevel),
      feedingValveOpen: nextControls.feedingPumpOn,
      sprayOnceActive: nextSprayActive,
      sprayOnceRemainingSec: round1(nextSprayRem),
      sprayCyclesCompleted: nextSprayCount,
      sprinklerFlowLpm,
      lightLux: nextControls.lightingOn ? stageTarget.lightLux : 10,
      hepaHoursUsed: nextHepaHours
    },
    controls: nextControls
  };
}
function evaluateContaminationAndEnvRisk(env, hygiene, batches, stageTarget) {
  const triggeredRules = [];
  const riskFactors = [];
  if (env.hepaStatus === "Failed" || env.hepaEfficiencyPct < 70) {
    riskFactors.push("H13/H14 HEPA filtration compromised");
    triggeredRules.push({
      ruleKey: "hepa-failure",
      level: "CRITICAL",
      category: "Filtration",
      title: "H13/H14 HEPA Filtration Integrity Failure",
      description: `Simulated HEPA efficiency dropped to ${env.hepaEfficiencyPct.toFixed(0)}%. Unfiltered spores may enter the SS304 cultivation enclosure.`,
      affectedEquipment: "H14 Filtered Air Inlet AHU",
      highlightTarget3D: "hepa",
      recommendedAction: "Keep double-gasket doors latched, inspect pre-filter & secondary filter stages, and replace the H13/H14 HEPA module."
    });
  } else if (env.hepaStatus === "Degraded" || env.hepaStatus === "Service Due" || env.hepaFilterDpPa >= 180 || env.hepaHoursUsed > env.hepaMaxHours * 0.85) {
    riskFactors.push(`HEPA filter differential pressure elevated (${env.hepaFilterDpPa} Pa)`);
    triggeredRules.push({
      ruleKey: "hepa-service",
      level: "WARNING",
      category: "Filtration",
      title: "HEPA Differential Pressure Elevated \u2014 Filter Service Due",
      description: `HEPA \u0394P is ${env.hepaFilterDpPa} Pa (efficiency ${env.hepaEfficiencyPct.toFixed(0)}%, ${Math.round(env.hepaHoursUsed)} / ${env.hepaMaxHours} operating hrs).`,
      affectedEquipment: "H13/H14 HEPA Fresh-Air Inlet",
      highlightTarget3D: "hepa",
      recommendedAction: "Inspect 35% pre-filter and 65% secondary filter and verify HEPA \u0394P gauge."
    });
  }
  if (env.waterTankLevelPct < 20) {
    riskFactors.push(`Humidifier water tank low (${env.waterTankLevelPct.toFixed(0)}%)`);
    triggeredRules.push({
      ruleKey: "water-low",
      level: "WARNING",
      category: "Maintenance",
      title: "Humidifier Water-Level Warning",
      description: `Technical bay humidifier reservoir dropped to ${env.waterTankLevelPct.toFixed(1)}% (<20% threshold). Refill required to sustain target RH.`,
      affectedEquipment: "Technical Bay Humidifier Reservoir",
      highlightTarget3D: "humidifier",
      recommendedAction: "Refill treated RO/distilled water tank in technical compartment."
    });
  }
  if (env.substratePh < 5 || env.substratePh > 7.4) {
    riskFactors.push(`Substrate pH outside optimal window (${env.substratePh.toFixed(2)})`);
    triggeredRules.push({
      ruleKey: "ph-drift",
      level: "WARNING",
      category: "Hygiene",
      title: "Substrate Bed pH Outside Optimal Window",
      description: `Substrate pH (${env.substratePh.toFixed(2)}) drifted outside 5.0\u20137.4 optimal range, raising competitor mold susceptibility.`,
      affectedEquipment: "Feeding Pan & Substrate Bed Probe",
      recommendedAction: "Adjust buffered hydration via feeding pan pipework."
    });
  }
  if (hygiene.doorOpen && hygiene.doorOpenSinceSec >= hygiene.doorOpenAlertThresholdSec) {
    riskFactors.push(`Double-gasket chamber doors open for ${Math.round(hygiene.doorOpenSinceSec)}s`);
    triggeredRules.push({
      ruleKey: "door-prolonged",
      level: "CRITICAL",
      category: "Hygiene",
      title: "Prolonged Double-Gasket Door Opening",
      description: `Chamber doors have remained open for ${Math.round(hygiene.doorOpenSinceSec)}s (threshold ${hygiene.doorOpenAlertThresholdSec}s). Positive pressure collapsed to ${env.pressureDiffPa.toFixed(1)} Pa.`,
      affectedEquipment: "Double-Gasket Doors & Compression Latches",
      highlightTarget3D: "door",
      recommendedAction: "Close and engage compression latches on both independently sealed doors immediately."
    });
  } else if (!hygiene.doorOpen && env.pressureDiffPa < stageTarget.pressureDiffMinPa * 0.5) {
    riskFactors.push(`Low positive pressure differential (${env.pressureDiffPa.toFixed(1)} Pa)`);
    triggeredRules.push({
      ruleKey: "pressure-low",
      level: "WARNING",
      category: "Filtration",
      title: "Low Positive Air Pressure Differential",
      description: `Chamber differential pressure is ${env.pressureDiffPa.toFixed(1)} Pa (minimum target ${stageTarget.pressureDiffMinPa} Pa).`,
      affectedEquipment: "Supply Fan & Door Gaskets",
      highlightTarget3D: "hepa",
      recommendedAction: "Verify supply blower, inspect silicone/EPDM door gaskets, and balance exhaust damper."
    });
  }
  if (env.humidity > stageTarget.humidityMax) {
    riskFactors.push(`Elevated humidity (${env.humidity.toFixed(1)}% RH > ${stageTarget.humidityMax}%)`);
    triggeredRules.push({
      ruleKey: "rh-high",
      level: "WARNING",
      category: "Environment",
      title: "High Relative Humidity \u2014 Condensation & Competitor Risk",
      description: `Simulated RH (${env.humidity.toFixed(1)}%) exceeds the ${stageTarget.shortName} upper bound (${stageTarget.humidityMax}%). Standing moisture increases risk of competitor molds (sensors monitor environment only and do not directly identify microorganisms).`,
      affectedEquipment: "Technical Bay Humidification Unit",
      highlightTarget3D: "humidifier",
      recommendedAction: "Engage dehumidification/exhaust cycle and verify condensate drain flow."
    });
  } else if (env.humidity < stageTarget.humidityMin) {
    riskFactors.push(`Low humidity (${env.humidity.toFixed(1)}% RH < ${stageTarget.humidityMin}%)`);
    triggeredRules.push({
      ruleKey: "rh-low",
      level: "WARNING",
      category: "Environment",
      title: "Low Relative Humidity for Sheet Cultivation",
      description: `Simulated RH (${env.humidity.toFixed(1)}%) is below the ${stageTarget.shortName} minimum (${stageTarget.humidityMin}%), risking dry Ganoderma mat crusting.`,
      affectedEquipment: "Technical Bay Humidifier",
      highlightTarget3D: "humidifier",
      recommendedAction: "Enable humidification loop and check humidifier water-level sensor."
    });
  }
  if (env.temperature > stageTarget.tempMax) {
    riskFactors.push(`High chamber temperature (${env.temperature.toFixed(1)}\xB0C > ${stageTarget.tempMax}\xB0C)`);
    triggeredRules.push({
      ruleKey: "temp-high",
      level: "WARNING",
      category: "Environment",
      title: "Temperature Above Safe Operating Range",
      description: `Chamber temperature (${env.temperature.toFixed(1)}\xB0C) exceeds ${stageTarget.shortName} upper bound (${stageTarget.tempMax}\xB0C).`,
      affectedEquipment: "Technical Bay Refrigeration Unit",
      highlightTarget3D: "hvac",
      recommendedAction: "Activate refrigeration cooling loop and inspect 75 mm PUF door seal."
    });
  } else if (env.temperature < stageTarget.tempMin) {
    riskFactors.push(`Low chamber temperature (${env.temperature.toFixed(1)}\xB0C < ${stageTarget.tempMin}\xB0C)`);
    triggeredRules.push({
      ruleKey: "temp-low",
      level: "WARNING",
      category: "Environment",
      title: "Temperature Below Target Range",
      description: `Chamber temperature (${env.temperature.toFixed(1)}\xB0C) is below ${stageTarget.shortName} minimum (${stageTarget.tempMin}\xB0C).`,
      affectedEquipment: "Technical Bay Heating Element",
      highlightTarget3D: "hvac",
      recommendedAction: "Enable heating control in PLC recipe."
    });
  }
  if (env.co2 > stageTarget.co2Max) {
    riskFactors.push(`Elevated CO2 (${env.co2} ppm > ${stageTarget.co2Max} ppm)`);
    triggeredRules.push({
      ruleKey: "co2-high",
      level: "WARNING",
      category: "Environment",
      title: "High CO\u2082 Concentration \u2014 Ventilation Required",
      description: `Simulated NDIR CO\u2082 reached ${env.co2} ppm (limit ${stageTarget.co2Max} ppm).`,
      affectedEquipment: "Filtered Exhaust & Inline Supply Fan",
      highlightTarget3D: "exhaust",
      recommendedAction: "Increase fresh-air exchange percentage and verify filtered exhaust."
    });
  }
  const confirmedBatch = batches.find(
    (b) => b.finalInspectionResult === "Confirmed by human inspection" && !b.isolated
  );
  const isolatedBatches = batches.filter((b) => b.isolated);
  const underInspectionBatches = batches.filter(
    (b) => b.contaminationStatus === "Under Inspection" || b.contaminationStatus === "Warning"
  );
  if (confirmedBatch) {
    riskFactors.push(`Confirmed contamination in ${confirmedBatch.id} (not yet isolated)`);
    triggeredRules.push({
      ruleKey: `batch-confirmed-${confirmedBatch.id}`,
      level: "CRITICAL",
      category: "Visual Inspection",
      title: `Human-Confirmed Contamination in ${confirmedBatch.id}`,
      description: `Operator confirmed visual contamination indicators on ${confirmedBatch.name} (Level ${confirmedBatch.rackIndex + 1}).`,
      affectedEquipment: `SS304 Shelf Level ${confirmedBatch.rackIndex + 1}`,
      affectedBatchId: confirmedBatch.id,
      highlightTarget3D: `rack-${confirmedBatch.rackIndex}`,
      recommendedAction: "Remove SS304 shelf tray, isolate batch from tracking, and sanitise rounded SS304 interior."
    });
  }
  let overallHygieneStatus = "Normal";
  if (triggeredRules.some((r) => r.level === "CRITICAL") || batches.some((b) => b.contaminationStatus === "Critical")) {
    overallHygieneStatus = "Critical";
  } else if (isolatedBatches.length > 0) {
    overallHygieneStatus = "Isolated";
  } else if (underInspectionBatches.length > 0) {
    overallHygieneStatus = "Under Inspection";
  } else if (triggeredRules.some((r) => r.level === "WARNING")) {
    overallHygieneStatus = "Warning";
  }
  return { overallHygieneStatus, riskFactors, triggeredRules };
}
function applyInspectionToBatch(batch, params) {
  const safeVerdict = params.verdict === "Confirmed by human inspection" && !params.isHumanConfirmed ? "Requires manual inspection" : params.verdict;
  let nextStatus = batch.isolated ? "Isolated" : "Normal";
  if (!batch.isolated) {
    if (safeVerdict === "Confirmed by human inspection") {
      nextStatus = "Critical";
    } else if (safeVerdict === "Potential contamination" || safeVerdict === "Requires manual inspection") {
      nextStatus = "Under Inspection";
    } else {
      nextStatus = "Normal";
    }
  }
  const abnormalities = params.abnormality !== "None" && !batch.detectedAbnormalities.includes(params.abnormality) ? [...batch.detectedAbnormalities, params.abnormality] : params.abnormality === "None" && safeVerdict === "Normal appearance" ? [] : batch.detectedAbnormalities;
  return {
    ...batch,
    contaminationStatus: nextStatus,
    detectedAbnormalities: abnormalities,
    finalInspectionResult: safeVerdict,
    inspectionNotes: params.notes || batch.inspectionNotes,
    correctiveActions: params.correctiveAction || batch.correctiveActions,
    inspectionHistory: [
      {
        id: `insp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: params.timestamp,
        inspector: params.inspector,
        abnormality: params.abnormality,
        verdict: safeVerdict,
        notes: params.notes,
        correctiveAction: params.correctiveAction
      },
      ...batch.inspectionHistory
    ]
  };
}
function calculateBiologicalEfficiency(harvestKg, drySubstrateKg) {
  if (drySubstrateKg <= 0) return 0;
  return round1(harvestKg / drySubstrateKg * 100);
}
function computeDeterministicHarvestWeight(batch) {
  const progressFactor = clamp(batch.growthProgress / 92, 0.72, 1.06);
  const moisturePenalty = Math.abs(batch.substrateMoisturePct - 65) * 8e-3;
  const hygieneFactor = batch.contaminationStatus === "Normal" ? 1 : 0.88;
  return round1(Math.max(0.5, batch.estimatedYieldKg * progressFactor * (1 - moisturePenalty) * hygieneFactor));
}

// src/simulation/automation.ts
function automationDecision(state, stage) {
  if (!state.agent.enabled || !state.controls.autoControlEnabled) {
    return { key: "manual", title: "Manual control", detail: "The twin is using operator-selected controls." };
  }
  if (state.hygiene.doorOpen) {
    return { key: "door", title: "Door interlock engaged", detail: "Climate outputs and growth playback are on hold until the door closes." };
  }
  if (state.environment.hepaStatus === "Failed" || state.environment.hepaStatus === "Degraded") {
    return { key: "filter", title: "Filtration hold engaged", detail: "Climate outputs and growth playback are on hold. Inspect the filter before resuming." };
  }
  if (state.environment.waterTankLevelPct <= 2) {
    return { key: "water", title: "Dry-run protection engaged", detail: "Humidification and spray are off until the reservoir is refilled." };
  }
  return {
    key: ["recipe", state.activeBatchId, stage.stage, stage.tempTarget, stage.humidityTarget, stage.co2Target].join(":"),
    title: "Stage recipe active",
    detail: [stage.shortName, stage.tempTarget + " \xB0C", stage.humidityTarget + "% RH", stage.co2Target + " ppm CO\u2082 threshold"].join(" \xB7 ")
  };
}
function withAgentEvents(state, events, timestamp) {
  if (!events.length) return state.agent;
  return {
    ...state.agent,
    journal: [
      ...events.map((event, index) => ({ ...event, timestamp, id: event.kind + "-" + timestamp + "-" + index })),
      ...state.agent.journal
    ].slice(0, 100)
  };
}
function stepManagedChamber(state, stage, hygiene, activeBlocks, currentHour) {
  const decision = automationDecision({ ...state, hygiene }, stage);
  const hold = decision.key === "door" || decision.key === "filter";
  const managed = decision.key !== "manual";
  let controls = state.controls;
  let environment = state.environment;
  if (managed) {
    controls = {
      ...controls,
      tempSetpoint: stage.tempTarget,
      humidityTarget: stage.humidityTarget,
      co2TargetPpm: stage.co2Target,
      ultrasonicHumidifierOn: environment.humidity < stage.humidityTarget - 2,
      uvCavitySanitizeOn: false,
      co2DosingEnabled: false
    };
  }
  if (hold) {
    controls = {
      ...controls,
      autoControlEnabled: false,
      coolingOn: false,
      heatingOn: false,
      humidifierOn: false,
      ultrasonicHumidifierOn: false,
      mistingOn: false,
      sprinklerOn: false,
      feedingPumpOn: false,
      uvCavitySanitizeOn: false,
      freshAirInletPct: 54
    };
    environment = { ...environment, sprayOnceActive: false, sprayOnceRemainingSec: 0 };
  }
  const next = stepEnvironment(environment, controls, hygiene, stage, 1, activeBlocks, state.viewport.chamberModel, state.ambientProfile, currentHour);
  next.controls.autoControlEnabled = state.controls.autoControlEnabled;
  return { ...next, decision, hold };
}
function forecastChamber(state, stage, seconds = 30) {
  let { environment, controls } = state;
  const blocks = activeTrayBlockCount(state);
  for (let i = 0; i < seconds; i++) {
    ({ environment, controls } = stepManagedChamber({ ...state, environment, controls }, stage, state.hygiene, blocks));
  }
  return environment;
}

// src/simulation/chamberModel.ts
function seededRandom(seed) {
  return () => {
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
    return seed / 4294967296;
  };
}
function fitGaussian(rows) {
  const means = rows[0].map((_, column) => rows.reduce((sum, row) => sum + row[column], 0) / rows.length);
  const variances = means.map(
    (mean, column) => Math.max(1e-4, rows.reduce((sum, row) => sum + (row[column] - mean) ** 2, 0) / rows.length)
  );
  return { means, variances };
}
var sensorNames = ["Temperature", "Relative humidity", "CO\u2082 excess", "Pressure drop", "HEPA differential"];
var nominalSpreads = [0.9, 2.9, 145, 2.2, 23];
var random = seededRandom(1226);
var ANOMALY_TRAINING_COUNT = 192;
var ANOMALY_MODEL_VERSION = "Environmental baseline v1";
var fixture = () => nominalSpreads.map((spread) => spread * (random() + random() + random() + random() - 2));
var baseline = fitGaussian(Array.from({ length: ANOMALY_TRAINING_COUNT }, fixture));
var deviations = (row) => row.map((value, index) => {
  const standardized = (value - baseline.means[index]) / Math.sqrt(baseline.variances[index]);
  return index < 2 ? Math.abs(standardized) : Math.max(0, standardized);
});
var distance = (scores) => Math.sqrt(scores.reduce((sum, value) => sum + value ** 2, 0));
var calibration = Array.from({ length: 96 }, () => distance(deviations(fixture()))).sort((a, b) => a - b);
var ANOMALY_CUTOFF = calibration[Math.floor(calibration.length * 0.98)];
function detectAnomaly(environment, recipe) {
  const residuals = [
    environment.temperature - recipe.tempTarget,
    environment.humidity - recipe.humidityTarget,
    environment.co2 - recipe.co2Target,
    recipe.pressureDiffMinPa - 2.5 - environment.pressureDiffPa,
    environment.hepaFilterDpPa - 58
  ];
  const scores = deviations(residuals);
  const score2 = distance(scores);
  const drivers = scores.map((value, index) => ({ name: sensorNames[index], score: value })).sort((a, b) => b.score - a.score);
  return { score: score2, flagged: score2 > ANOMALY_CUTOFF, drivers };
}

// src/simulation/species.ts
function buildSheetStages(params) {
  return [
    {
      stage: 1,
      name: "Stage 1: Substrate Preparation & Autoclave Sterilisation",
      shortName: "Sterilisation",
      zone: "Zone A",
      description: "Zone A: Lignocellulosic substrate (rice straw / hardwood sawdust blend) is cleaned, hydrated to target moisture, and autoclaved (121\xB0C / 90m) in the vertical steriliser.",
      progressRange: [0, 14],
      tempTarget: params.prepTemp,
      tempMin: 18,
      tempMax: 26,
      humidityTarget: 72,
      humidityMin: 60,
      humidityMax: 84,
      co2Target: 500,
      co2Max: 1200,
      airflowM3h: 95,
      pressureDiffMinPa: 8,
      lightLux: 40
    },
    {
      stage: 2,
      name: "Stage 2: Laminar Flow Clean Inoculation",
      shortName: "Inoculation",
      zone: "Zone B",
      description: "Zone B: Cooled substrate is transferred under the Laminar Airflow Hood and inoculated evenly with verified Ganoderma / fungal spawn.",
      progressRange: [14, 28],
      tempTarget: params.coloniseTemp,
      tempMin: 21,
      tempMax: 28,
      humidityTarget: 82,
      humidityMin: 74,
      humidityMax: 90,
      co2Target: 950,
      co2Max: 1800,
      airflowM3h: 115,
      pressureDiffMinPa: 10,
      lightLux: 40
    },
    {
      stage: 3,
      name: "Stage 3: Initial Bag Colonisation",
      shortName: "Colonisation",
      zone: "Zone B",
      description: "Zone B: Inoculated substrate incubates in breathable filter-patch bags until dense vegetative hyphae bind loose lignocellulosic fibres.",
      progressRange: [28, 45],
      tempTarget: params.coloniseTemp,
      tempMin: 22,
      tempMax: 29,
      humidityTarget: 86,
      humidityMin: 78,
      humidityMax: 94,
      co2Target: 1150,
      co2Max: 2200,
      airflowM3h: 125,
      pressureDiffMinPa: 10,
      lightLux: 30
    },
    {
      stage: 4,
      name: "Stage 4: SS304 Shelf Loading & Hyphal Bridging",
      shortName: "Shelf Loading",
      zone: "Zone C",
      description: "Zone C (1,642 L Chamber): Colonised substrate is spread onto removable SS304 shelves/trays with release liners inside the H14 HEPA-filtered enclosure.",
      progressRange: [45, 64],
      tempTarget: params.sheetTemp,
      tempMin: 23,
      tempMax: 29.5,
      humidityTarget: params.sheetRh,
      humidityMin: 84,
      humidityMax: 95,
      co2Target: params.sheetCo2Target,
      co2Max: params.sheetCo2Max,
      airflowM3h: 155,
      pressureDiffMinPa: 12,
      lightLux: 55
    },
    {
      stage: 5,
      name: "Stage 5: Cohesive Mycelium Leather Mat Growth",
      shortName: "Mat Growth",
      zone: "Zone C",
      description: "Zone C: Dense aerial hyphae interweave into a tough, leathery mycelial mat under PLC-regulated temperature, RH, and CO\u2082 ventilation.",
      progressRange: [64, 84],
      tempTarget: params.sheetTemp,
      tempMin: 23,
      tempMax: 29.5,
      humidityTarget: params.sheetRh,
      humidityMin: 84,
      humidityMax: 95,
      co2Target: params.sheetCo2Target,
      co2Max: params.sheetCo2Max,
      airflowM3h: 170,
      pressureDiffMinPa: 12,
      lightLux: 60
    },
    {
      stage: 6,
      name: "Stage 6: Sheet Maturation & Harvest Readiness",
      shortName: "Wet Harvest",
      zone: "Zone C",
      description: "Zone C: Mat reaches target tensile thickness without fruiting-body formation. Harvested intact from SS304 trays with mass and quality logged.",
      progressRange: [84, 94],
      tempTarget: params.sheetTemp - 0.5,
      tempMin: 22,
      tempMax: 28.5,
      humidityTarget: params.sheetRh - 3,
      humidityMin: 80,
      humidityMax: 94,
      co2Target: params.sheetCo2Target - 100,
      co2Max: params.sheetCo2Max,
      airflowM3h: 180,
      pressureDiffMinPa: 12,
      lightLux: 80
    },
    {
      stage: 7,
      name: "Stage 7: Drying Oven, Pressing & Biomaterial QC",
      shortName: "Press & QC",
      zone: "Zone D",
      description: "Zone D: Harvested sheet is deactivated, dried in the Material Drying Machine, plasticised, flat-pressed on the Hydraulic Finishing Machine, and tested.",
      progressRange: [94, 100],
      tempTarget: 22,
      tempMin: 18,
      tempMax: 26,
      humidityTarget: 62,
      humidityMin: 48,
      humidityMax: 74,
      co2Target: 450,
      co2Max: 1e3,
      airflowM3h: 140,
      pressureDiffMinPa: 10,
      lightLux: 220
    }
  ];
}
var DEFAULT_SPECIES_PROFILES = {
  ganoderma: {
    id: "ganoderma",
    commonName: "Ganoderma (Reishi)",
    scientificName: "Ganoderma lucidum",
    roleLabel: "Primary Proposal Species",
    trialRationale: "Selected in the Technical Design & IoT Proposal for dense, cohesive, leathery mycelial mats suited to mycelium leather and biomaterial production.",
    trialCaution: "Requires tight contamination control (H13/H14 HEPA, SS304 hygienic surfaces, 75 mm PUF thermal stability) and controlled CO\u2082/RH regulation.",
    cycleDays: 30,
    typicalYieldPerBlockKg: 2.8,
    recommendedSubstrates: [
      "Autoclaved Hardwood Sawdust + Rice Straw Blend",
      "Sterilised Lignocellulosic Agricultural Fibre"
    ],
    stages: buildSheetStages({
      prepTemp: 24,
      coloniseTemp: 27,
      sheetTemp: 27.5,
      sheetRh: 90,
      sheetCo2Target: 1150,
      sheetCo2Max: 1450
    })
  },
  oyster: {
    id: "oyster",
    commonName: "Oyster Mushroom",
    scientificName: "Pleurotus ostreatus",
    roleLabel: "Fast-Colonising Recipe",
    trialRationale: "Rapidly colonises cleaned rice straw; practical comparison candidate for fast-turnaround sheet formation trials.",
    trialCaution: "Must be steered away from fruiting-body pinning toward uniform vegetative mat density.",
    cycleDays: 21,
    typicalYieldPerBlockKg: 2.4,
    recommendedSubstrates: [
      "Cleaned & Chopped Rice Straw",
      "Pasteurised Rice Straw (Moisture Controlled)"
    ],
    stages: buildSheetStages({
      prepTemp: 23,
      coloniseTemp: 25.5,
      sheetTemp: 26.5,
      sheetRh: 91,
      sheetCo2Target: 1100,
      sheetCo2Max: 1350
    })
  },
  trametes: {
    id: "trametes",
    commonName: "Turkey Tail",
    scientificName: "Trametes versicolor",
    roleLabel: "Comparison Recipe",
    trialRationale: "Wood-decaying basidiomycete with tough, fibrous hyphal networks suited to tensile and tear benchmarking.",
    trialCaution: "Evaluate sheet flexibility and finishing formulation compatibility across pilot batches.",
    cycleDays: 25,
    typicalYieldPerBlockKg: 2.2,
    recommendedSubstrates: [
      "Sterilised Rice Straw + Woody Fibre",
      "Lignocellulosic Trial Blend"
    ],
    stages: buildSheetStages({
      prepTemp: 22.5,
      coloniseTemp: 25.5,
      sheetTemp: 26.5,
      sheetRh: 89,
      sheetCo2Target: 1100,
      sheetCo2Max: 1400
    })
  }
};
function getStageTarget(profile, stageId) {
  return profile.stages.find((s) => s.stage === stageId) ?? profile.stages[0];
}

// src/simulation/seedData.ts
function buildInitialTelemetry() {
  const points = [];
  const now = /* @__PURE__ */ new Date();
  for (let i = 15; i >= 0; i--) {
    const t = new Date(now.getTime() - i * 15 * 6e4);
    const label = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    const wave = Math.sin(i * 0.45);
    points.push({
      time: label,
      temperature: Number((27.4 + wave * 0.3).toFixed(1)),
      humidity: Number((90.2 - wave * 0.9).toFixed(1)),
      co2: Math.round(1150 + Math.cos(i * 0.5) * 42),
      pressureDiffPa: Number((12.4 + wave * 0.3).toFixed(1)),
      waterLiters: Number((18.2 + (15 - i) * 0.15).toFixed(1))
    });
  }
  return points;
}
function createInitialSimulationState() {
  const profiles = DEFAULT_SPECIES_PROFILES;
  return {
    activeNav: "home",
    userRole: "administrator",
    operatingMode: "simulation",
    ambientProfile: "cleanroom_ac",
    selectedSpeciesId: "ganoderma",
    speciesProfiles: profiles,
    activeBatchId: "UHB-2026-01",
    isPlayingGrowth: false,
    growthSpeed: 1,
    simTimeSec: 0,
    environment: {
      temperature: 27.5,
      humidity: 90.2,
      co2: 1145,
      airflowM3h: 165,
      airChangesPerHour: 78.2,
      airflowUniformityPct: 95.4,
      airSterilized: true,
      pressureDiffPa: 12.4,
      hepaFilterDpPa: 46,
      esp32VentState: "MAINTAINING",
      substrateMoisture: 64.5,
      nitrogenMgKg: 185,
      phosphorusMgKg: 64,
      potassiumMgKg: 142,
      substratePh: 6.1,
      waterTankLevelPct: 84,
      waterConsumedLiters: 20.4,
      ultrasonicMistOutputMlHr: 320,
      feedingPanLevelPct: 78,
      feedingValveOpen: false,
      sprayOnceActive: false,
      sprayOnceRemainingSec: 0,
      sprayCyclesCompleted: 1,
      sprayAgentMode: "spirit_ipa",
      sprinklerFlowLpm: 0,
      lightLux: 60,
      hepaEfficiencyPct: 99.1,
      hepaHoursUsed: 418,
      hepaMaxHours: 2500,
      hepaStatus: "Nominal",
      inletCondition: "Clean",
      exhaustCondition: "Clear"
    },
    controls: {
      coolingOn: false,
      heatingOn: true,
      tempSetpoint: 27.5,
      humidifierOn: true,
      ultrasonicHumidifierOn: true,
      sprinklerOn: false,
      mistingOn: false,
      humidityTarget: 90,
      co2TargetPpm: 1150,
      freshAirInletPct: 64,
      exhaustFanOn: true,
      circulationFansOn: true,
      circulationFanSpeedPct: 40,
      lightingOn: true,
      redLightOn: true,
      uvAirSterilizerOn: true,
      uvCavitySanitizeOn: false,
      lightingScheduleEnabled: true,
      lightingStartHour: 6,
      lightingEndHour: 18,
      hepaBlowerOn: true,
      feedingPumpOn: false,
      co2DosingEnabled: false,
      autoControlEnabled: true,
      audibleAlarmEnabled: true,
      alarmMuted: false
    },
    hygiene: {
      doorOpen: false,
      doorOpenSinceSec: 0,
      doorOpenAlertThresholdSec: 30,
      lastDoorEventAt: "2026-11-19 07:12",
      unauthorizedAccessCount: 0,
      doorEvents: [
        {
          id: "door-1",
          timestamp: "2026-11-19 07:12",
          action: "Closed",
          operator: "A. Patel (Biomaterials Tech)",
          durationSec: 12,
          authorized: true,
          note: "Double-gasket doors latched with compression locks; positive +12.4 Pa restored."
        },
        {
          id: "door-2",
          timestamp: "2026-11-19 07:11",
          action: "Opened",
          operator: "A. Patel (Biomaterials Tech)",
          authorized: true,
          note: "Authorized access after Laminar Flow transfer inspection."
        }
      ],
      lastSurfaceSanitization: "2026-11-19 06:45",
      lastEquipmentSanitization: "2026-11-18 18:30",
      lastFilterInspection: "2026-11-15 09:00",
      nextFilterInspectionDue: "2026-11-29",
      cleaningChecklist: [
        {
          id: "chk-1",
          frequency: "Daily",
          title: "Wipe double-gasket door seals, compression latches & double-glazed windows",
          area: "Double Doors & Gaskets",
          completed: true,
          completedBy: "A. Patel",
          completedAt: "2026-11-19 06:45"
        },
        {
          id: "chk-2",
          frequency: "Daily",
          title: "Flush condensate drain line and inspect SS304 rounded interior corners",
          area: "SS304 Interior & Drain",
          completed: true,
          completedBy: "A. Patel",
          completedAt: "2026-11-19 06:52"
        },
        {
          id: "chk-3",
          frequency: "Daily",
          title: "Verify technical compartment humidifier tank level & refrigeration drain pan",
          area: "Technical Bay",
          completed: false
        },
        {
          id: "chk-4",
          frequency: "Daily",
          title: "Check SS304 Shelves 1\u20135 for condensation pooling or dead-air pockets",
          area: "Shelves 1\u20135",
          completed: false
        },
        {
          id: "chk-5",
          frequency: "Weekly",
          title: "Sanitise removable SS304 shelves and perforated backwall with 70% IPA",
          area: "SS304 Shelves",
          completed: true,
          completedBy: "M. Lindqvist",
          completedAt: "2026-11-17 16:15"
        },
        {
          id: "chk-6",
          frequency: "Weekly",
          title: "Inspect sealed electrical cable glands, PLC HMI enclosure & RCD protection",
          area: "Electrical Bay",
          completed: false
        },
        {
          id: "chk-7",
          frequency: "Filter Schedule",
          title: "Check 35% Pre-Filter, 65% Secondary Filter & H13/H14 HEPA differential pressure",
          area: "H14 Supply AHU",
          completed: true,
          completedBy: "R. Chen",
          completedAt: "2026-11-15 09:00"
        },
        {
          id: "chk-8",
          frequency: "Filter Schedule",
          title: "Verify filtered exhaust damper & insect/dust screen cleanliness",
          area: "Filtered Exhaust",
          completed: false
        }
      ],
      sanitizationLogs: [
        {
          id: "san-1",
          timestamp: "2026-11-19 06:45",
          target: "Double-Gasket Door Seals, Compression Latches & SS304 Interior",
          agent: "70% Isopropyl Alcohol",
          operator: "A. Patel",
          category: "Door & Airlock",
          verified: true
        },
        {
          id: "san-2",
          timestamp: "2026-11-18 18:30",
          target: "Technical Bay Humidification Reservoir & Condensate Drain",
          agent: "Food-Grade Hydrogen Peroxide (3%)",
          operator: "M. Lindqvist",
          category: "Equipment",
          verified: true
        },
        {
          id: "san-3",
          timestamp: "2026-11-17 16:15",
          target: "5 Adjustable SS304 Shelves & Rounded Interior Corners",
          agent: "70% Isopropyl Alcohol + Liner Swap",
          operator: "M. Lindqvist",
          category: "Surface",
          verified: true
        },
        {
          id: "san-4",
          timestamp: "2026-11-15 09:00",
          target: "H13/H14 Supply HEPA Cassette & Exhaust Pre-filter",
          agent: "HEPA Vacuum + Differential Pressure Calibration",
          operator: "R. Chen",
          category: "Filter",
          verified: true
        }
      ]
    },
    cameras: [
      {
        id: "CAM-01",
        name: "IP Cam 01 \u2014 Upper SS304 Shelves (Levels 3\u20134)",
        location: "Interior Upper Right Corner",
        targetRacks: "Shelf Levels 3, 4 & 5",
        linkedBatchId: "UHB-2026-03",
        status: "Simulated Feed Active",
        detectedVisualCue: "Green mold-like patches",
        verdict: "Requires manual inspection",
        lastReviewedAt: "2026-11-19 07:20"
      },
      {
        id: "CAM-02",
        name: "IP Cam 02 \u2014 Lower SS304 Shelves (Levels 1\u20132)",
        location: "Interior Mid-Left Frame",
        targetRacks: "Shelf Levels 1 & 2",
        linkedBatchId: "UHB-2026-01",
        status: "Simulated Feed Active",
        detectedVisualCue: "None",
        verdict: "Normal appearance",
        lastReviewedAt: "2026-11-19 07:15"
      }
    ],
    visualInspections: [
      {
        id: "vi-1",
        timestamp: "2026-11-19 07:20",
        cameraId: "CAM-01",
        batchId: "UHB-2026-03",
        rackLabel: "SS304 Shelf Level 3 \u2014 Front-Right Corner",
        indicator: "Green mold-like patches",
        verdict: "Requires manual inspection",
        source: "Simulated IP Camera Feed (Manual Review)",
        inspectorName: "A. Patel",
        notes: "IP camera flagged a localized greenish discoloration near Shelf 3 corner. Visual cue only \u2014 human physical check required.",
        confirmedByHuman: false
      },
      {
        id: "vi-2",
        timestamp: "2026-11-19 07:15",
        cameraId: "CAM-02",
        batchId: "UHB-2026-01",
        rackLabel: "SS304 Shelf Level 1 \u2014 Full Ganoderma Mat",
        indicator: "None",
        verdict: "Normal appearance",
        source: "Simulated IP Camera Feed (Manual Review)",
        inspectorName: "A. Patel",
        notes: "Dense, cohesive Ganoderma lucidum mycelial mat forming evenly on autoclaved lignocellulosic bed.",
        confirmedByHuman: true
      }
    ],
    batches: [
      {
        id: "UHB-2026-01",
        name: "Ganoderma Leather Mat A \u2014 Shelf 1",
        speciesId: "ganoderma",
        rackIndex: 0,
        blockCount: 1,
        cultivationDate: "2026-11-04",
        substrateType: "Autoclaved Rice Straw + Hardwood Sawdust",
        substrateQuantityKg: 4.2,
        substrateMoisturePct: 65,
        supplementType: "Unsupplemented Control",
        supplementQuantityKg: 0,
        pasteurizationStatus: "Sterilized (121\xB0C / 90m)",
        growthProgress: 78,
        stage: 5,
        estimatedYieldKg: 2.85,
        harvestedYieldKg: 0,
        harvested: false,
        contaminationStatus: "Normal",
        isolated: false,
        detectedAbnormalities: [],
        inspectionNotes: "Cohesive leathery Ganoderma mat ~5 mm thick across SS304 tray liner.",
        correctiveActions: "Maintain 27.5\xB0C, 90% RH and positive +12 Pa.",
        finalInspectionResult: "Normal appearance",
        inspectionHistory: [
          {
            id: "bi-1",
            timestamp: "2026-11-19 07:15",
            inspector: "A. Patel",
            abnormality: "None",
            verdict: "Normal appearance",
            notes: "Uniform hyphal density across SS304 Shelf 1.",
            correctiveAction: "Continue Stage 5 mat thickening."
          }
        ],
        waterUsedLiters: 6.4
      },
      {
        id: "UHB-2026-02",
        name: "Ganoderma Press Sheet B \u2014 Shelf 2",
        speciesId: "ganoderma",
        rackIndex: 1,
        blockCount: 1,
        cultivationDate: "2026-10-30",
        substrateType: "Autoclaved Sawdust + Rice Straw Blend",
        substrateQuantityKg: 4.5,
        substrateMoisturePct: 64,
        supplementType: "Unsupplemented Control",
        supplementQuantityKg: 0,
        pasteurizationStatus: "Sterilized (121\xB0C / 90m)",
        growthProgress: 91,
        stage: 6,
        estimatedYieldKg: 3.1,
        harvestedYieldKg: 0,
        harvested: false,
        contaminationStatus: "Normal",
        isolated: false,
        detectedAbnormalities: [],
        inspectionNotes: "Mat ready for harvest, Hot-Air Drying Machine & Hydraulic Pressing Machine.",
        correctiveActions: "Harvest intact wet mat and log thickness before drying.",
        finalInspectionResult: "Normal appearance",
        inspectionHistory: [
          {
            id: "bi-2",
            timestamp: "2026-11-18 17:40",
            inspector: "A. Patel",
            abnormality: "None",
            verdict: "Normal appearance",
            notes: "Dense cohesive mat ready for Zone D drying & pressing.",
            correctiveAction: "Transfer to Drying Oven."
          }
        ],
        waterUsedLiters: 7.8
      },
      {
        id: "UHB-2026-03",
        name: "Ganoderma Bridging Trial C \u2014 Shelf 3",
        speciesId: "ganoderma",
        rackIndex: 2,
        blockCount: 1,
        cultivationDate: "2026-11-10",
        substrateType: "Sterilised Rice Straw Fibre",
        substrateQuantityKg: 4,
        substrateMoisturePct: 66,
        supplementType: "Unsupplemented Control",
        supplementQuantityKg: 0,
        pasteurizationStatus: "Sterilized (121\xB0C / 90m)",
        growthProgress: 54,
        stage: 4,
        estimatedYieldKg: 2.6,
        harvestedYieldKg: 0,
        harvested: false,
        contaminationStatus: "Under Inspection",
        isolated: false,
        detectedAbnormalities: ["Green mold-like patches"],
        inspectionNotes: "CAM-01 flagged localized green discoloration on Shelf 3 corner. Manual verification pending.",
        correctiveActions: "Inspect visually through double-glazed door before opening.",
        finalInspectionResult: "Requires manual inspection",
        inspectionHistory: [
          {
            id: "bi-3",
            timestamp: "2026-11-19 07:20",
            inspector: "A. Patel",
            abnormality: "Green mold-like patches",
            verdict: "Requires manual inspection",
            notes: "Simulated IP camera cue only; color alone cannot confirm Trichoderma.",
            correctiveAction: "Inspect Shelf 3 in person; isolate if confirmed."
          }
        ],
        waterUsedLiters: 4.2
      },
      {
        id: "UHB-2026-04",
        name: "Pleurotus Comparison Sheet D \u2014 Shelf 4",
        speciesId: "oyster",
        rackIndex: 3,
        blockCount: 1,
        cultivationDate: "2026-11-13",
        substrateType: "Pasteurised Chopped Rice Straw",
        substrateQuantityKg: 3.6,
        substrateMoisturePct: 65,
        supplementType: "Unsupplemented Control",
        supplementQuantityKg: 0,
        pasteurizationStatus: "Pasteurized (72\xB0C / 2h)",
        growthProgress: 34,
        stage: 3,
        estimatedYieldKg: 2.3,
        harvestedYieldKg: 0,
        harvested: false,
        contaminationStatus: "Normal",
        isolated: false,
        detectedAbnormalities: [],
        inspectionNotes: "Fast-colonising Pleurotus ostreatus benchmark batch in Laminar Hood bags.",
        correctiveActions: "Prepare SS304 Shelf 4 liner for transfer.",
        finalInspectionResult: "Normal appearance",
        inspectionHistory: [
          {
            id: "bi-4",
            timestamp: "2026-11-18 11:00",
            inspector: "R. Chen",
            abnormality: "None",
            verdict: "Normal appearance",
            notes: "Clean white hyphal colonization.",
            correctiveAction: "Continue colonization."
          }
        ],
        waterUsedLiters: 2.8
      },
      {
        id: "UHB-2026-05",
        name: "Ganoderma Upper Shelf Trial E \u2014 Shelf 5",
        speciesId: "ganoderma",
        rackIndex: -1,
        blockCount: 1,
        cultivationDate: "2026-11-15",
        substrateType: "Autoclaved Hardwood + Rice Straw",
        substrateQuantityKg: 4.1,
        substrateMoisturePct: 64,
        supplementType: "Unsupplemented Benchmark",
        supplementQuantityKg: 0,
        pasteurizationStatus: "Sterilized (121\xB0C / 90m)",
        growthProgress: 22,
        stage: 2,
        estimatedYieldKg: 2.7,
        harvestedYieldKg: 0,
        harvested: false,
        contaminationStatus: "Normal",
        isolated: false,
        detectedAbnormalities: [],
        inspectionNotes: "Inoculated in Laminar Airflow Hood; incubating on top SS304 Shelf 5.",
        correctiveActions: "Monitor top-shelf CO\u2082 and airflow uniformity.",
        finalInspectionResult: "Normal appearance",
        inspectionHistory: [
          {
            id: "bi-5",
            timestamp: "2026-11-18 15:20",
            inspector: "A. Patel",
            abnormality: "None",
            verdict: "Normal appearance",
            notes: "Clean sterile inoculation transfer logged.",
            correctiveAction: "None required."
          }
        ],
        waterUsedLiters: 1.9
      }
    ],
    supplementLogs: [
      {
        id: "sup-1",
        date: "2026-11-15",
        batchId: "UHB-2026-05",
        substrateType: "Autoclaved Hardwood + Rice Straw",
        substrateKg: 4.1,
        supplementType: "None (Sterilised Cleanroom Control)",
        supplementKg: 0,
        moistureTargetPct: 64,
        protocolNote: "Sterilised in Vertical Autoclave (121\xB0C / 90 min) prior to Laminar Hood inoculation."
      },
      {
        id: "sup-2",
        date: "2026-11-04",
        batchId: "UHB-2026-01",
        substrateType: "Autoclaved Rice Straw + Hardwood Sawdust",
        substrateKg: 4.2,
        supplementType: "None (Pure Lignocellulosic Mat)",
        supplementKg: 0,
        moistureTargetPct: 65,
        protocolNote: "Balanced moisture target for uniform Ganoderma sheet binding."
      }
    ],
    harvestRecords: [
      {
        id: "harv-1",
        date: "2026-10-26",
        batchId: "UHB-2026-00",
        speciesName: "Ganoderma (Reishi) (Ganoderma lucidum)",
        flushNumber: 1,
        weightKg: 2.95,
        biologicalEfficiencyPct: 70.2,
        qualityGrade: "Grade A",
        finishingTreatment: "Hot-Air Drying Oven (60\xB0C) + Glycerol conditioning + Hydraulic Heated Press",
        thicknessMm: 1.5,
        notes: "Dense Ganoderma mycelium leather sheet sample evaluated for wallet & bag panels."
      },
      {
        id: "harv-2",
        date: "2026-11-08",
        batchId: "UHB-2026-00B",
        speciesName: "Oyster Mushroom (Pleurotus ostreatus)",
        flushNumber: 1,
        weightKg: 2.18,
        biologicalEfficiencyPct: 64.1,
        qualityGrade: "Grade B",
        finishingTreatment: "Drying Oven + Sorbitol trial + Heated Flat Press",
        thicknessMm: 1.2,
        notes: "Comparative Pleurotus sheet; evaluated tear & flex behaviour."
      }
    ],
    alerts: [
      {
        id: "alt-1",
        level: "WARNING",
        category: "Visual Inspection",
        timestamp: "2026-11-19 07:20",
        title: "Visual Cue Flagged on SS304 Shelf 3 (UHB-2026-03)",
        description: "Simulated IP Camera CAM-01 flagged a localized green mold-like patch near Shelf 3 corner. Direct human verification is required.",
        affectedEquipment: "IP Camera CAM-01 / SS304 Shelf Level 3",
        affectedBatchId: "UHB-2026-03",
        highlightTarget3D: "rack-2",
        recommendedAction: "Inspect Shelf 3 through double-glazed inspection window; isolate batch if confirmed.",
        acknowledged: false,
        resolved: false,
        ruleKey: "initial-cam-01"
      },
      {
        id: "alt-2",
        level: "INFO",
        category: "Maintenance",
        timestamp: "2026-11-19 06:30",
        title: "Technical Compartment Reservoir Check Pending",
        description: "Routine daily inspection of the separate technical bay humidifier tank and refrigeration drain pan has not been signed off.",
        affectedEquipment: "Technical Bay Humidifier & Drain",
        highlightTarget3D: "humidifier",
        recommendedAction: "Inspect technical compartment and mark daily hygiene checklist complete.",
        acknowledged: false,
        resolved: false,
        ruleKey: "daily-nozzle-check"
      }
    ],
    telemetryHistory: buildInitialTelemetry(),
    agent: { enabled: true, decisionKey: "", anomalyRun: 0, journal: [] },
    dataLogger: [
      {
        id: "log-init-1",
        timestamp: (/* @__PURE__ */ new Date()).toISOString().replace("T", " ").slice(0, 19),
        tempC: 27.5,
        rhPct: 90.2,
        co2Ppm: 1145,
        chamberDpPa: 12.4,
        hepaDpPa: 46,
        airflowM3h: 165,
        doorOpen: false,
        waterPct: 84,
        lightingOn: true,
        esp32State: "MAINTAINING"
      }
    ],
    viewport: {
      chamberModel: "industrial_1642l",
      cameraPreset: "isometric",
      cutawayMode: false,
      explodedMode: false,
      showAirflow: true,
      showSensors: true,
      showCameras: true,
      showCallouts: true,
      showContaminationOverlay: true,
      selectedObject3D: null
    },
    deviceConfig: {
      protocol: "MQTT",
      endpointUrl: "wss://plc-gateway.lab.lan:8883/chamber-1642l",
      controllerType: "Siemens S7-1200 PLC",
      connected: false,
      lastHeartbeat: null
    }
  };
}

// server/aiOrchestrator.ts
var AiOrchestrator = class {
  constructor() {
    this.meta = {
      groq: { lastLatencyMs: null, lastError: null },
      local_deterministic: { lastLatencyMs: 2, lastError: null }
    };
  }
  getProviderStatuses() {
    return [
      {
        id: "groq",
        label: "Urban Hyphae Neural AI Engine",
        configured: Boolean(process.env.GROQ_API_KEY?.trim()),
        model: process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b",
        endpointConfigured: true,
        lastLatencyMs: this.meta.groq.lastLatencyMs,
        lastError: this.meta.groq.lastError
      },
      {
        id: "local_deterministic",
        label: "Deterministic Rule & Anomaly Safeguard",
        configured: true,
        model: "gaussian-physics-rules-v1",
        endpointConfigured: true,
        lastLatencyMs: this.meta.local_deterministic.lastLatencyMs,
        lastError: null
      }
    ];
  }
  getProviderCredentials(provider) {
    if (provider === "groq") {
      const apiKey = process.env.GROQ_API_KEY?.trim();
      if (!apiKey) return null;
      return {
        url: "https://api.groq.com/openai/v1/chat/completions",
        apiKey,
        model: process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b"
      };
    }
    return null;
  }
  async callOpenAiCompatible(provider, messages, jsonMode) {
    const creds = this.getProviderCredentials(provider);
    if (!creds) {
      throw new Error(`Provider ${provider} is not configured in backend environment.`);
    }
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 14e3);
    try {
      const response = await fetch(creds.url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${creds.apiKey}`
        },
        body: JSON.stringify({
          model: creds.model,
          temperature: 0.15,
          max_tokens: 1400,
          ...jsonMode && provider !== "groq" ? { response_format: { type: "json_object" } } : {},
          messages
        })
      });
      const latencyMs = Date.now() - started;
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 180)}`);
      }
      const data = await response.json();
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error("Empty completion returned from AI provider.");
      }
      this.meta[provider] = { lastLatencyMs: latencyMs, lastError: null };
      return { content, model: creds.model, latencyMs };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI provider call failed";
      this.meta[provider] = { lastLatencyMs: null, lastError: msg };
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }
  deterministicAnalysis(state, batch, stage, hardwareStatus) {
    const started = Date.now();
    const env = state.environment;
    const anomaly = detectAnomaly(env, stage);
    const evidence = [
      `Source: ${state.operatingMode === "simulation" ? "SIMULATED" : "LIVE_DEVICE"} (${hardwareStatus.connectionStatus})`,
      `Stage ${stage.stage}: ${stage.shortName} \xB7 Target ${stage.tempTarget}\xB0C, ${stage.humidityTarget}% RH, <= ${stage.co2Max} ppm CO\u2082`,
      `Observed: ${env.temperature.toFixed(1)}\xB0C, ${env.humidity.toFixed(1)}% RH, ${env.co2} ppm CO\u2082, +${env.pressureDiffPa.toFixed(1)} Pa`,
      `Anomaly score: ${anomaly.score.toFixed(2)} (top driver: ${anomaly.drivers[0].name})`
    ];
    if (state.operatingMode === "real_device" && hardwareStatus.connectionStatus !== "ONLINE") {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: "HIGH",
        recommendation: "Hold automated actuation and inspect Raspberry Pi communication.",
        explanation: `Real hardware mode is ${hardwareStatus.connectionStatus}. Last valid packet was at ${hardwareStatus.lastValidPacketAt ?? "never"}. No new commands will be issued while offline.`,
        confidence: 0.99,
        evidence,
        proposedAction: null
      };
    }
    if (state.hygiene.doorOpen) {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: "CRITICAL",
        recommendation: "Close and latch chamber doors; maintain containment interlock.",
        explanation: `Chamber door has been open for ${state.hygiene.doorOpenSinceSec}s, collapsing positive pressure to ${env.pressureDiffPa.toFixed(1)} Pa. Safety interlock holds sprays, cavity UV-C, and active climate loops.`,
        confidence: 0.99,
        evidence,
        proposedAction: null
      };
    }
    if (env.hepaStatus === "Failed" || env.hepaStatus === "Degraded") {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: "CRITICAL",
        recommendation: "Inspect and service H13/H14 HEPA inlet filter.",
        explanation: `HEPA differential pressure is ${env.hepaFilterDpPa} Pa (${env.hepaStatus}, efficiency ${env.hepaEfficiencyPct.toFixed(1)}%). Sterile airflow capacity is compromised.`,
        confidence: 0.97,
        evidence,
        proposedAction: null
      };
    }
    if (env.waterTankLevelPct <= 15) {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: "HIGH",
        recommendation: "Refill humidifier reservoir before dry-run cutoff.",
        explanation: `Reservoir level is ${env.waterTankLevelPct.toFixed(1)}%. Below 2%, ultrasonic humidifier and sprinklers are hardware-interlocked OFF.`,
        confidence: 0.98,
        evidence,
        proposedAction: null
      };
    }
    if (env.humidity < stage.humidityMin || env.humidity < stage.humidityTarget - 2.5) {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: env.humidity < stage.humidityMin ? "MODERATE" : "LOW",
        recommendation: `Activate ultrasonic humidifier to raise RH from ${env.humidity.toFixed(1)}% toward ${stage.humidityTarget}%.`,
        explanation: `Relative humidity (${env.humidity.toFixed(1)}%) is below the ${stage.shortName} target (${stage.humidityTarget}%, min ${stage.humidityMin}%). Requesting ultrasonic humidifier activation through safety layer.`,
        confidence: 0.94,
        evidence,
        proposedAction: {
          actuator: "ultrasonicHumidifierOn",
          targetValue: true,
          reason: `RH ${env.humidity.toFixed(1)}% below stage target ${stage.humidityTarget}%`
        }
      };
    }
    if (env.co2 > stage.co2Max || env.co2 > stage.co2Target + 180) {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: env.co2 > stage.co2Max ? "HIGH" : "MODERATE",
        recommendation: `Increase fresh-air inlet & activate exhaust purge to reduce CO\u2082 from ${env.co2} ppm.`,
        explanation: `CO\u2082 concentration (${env.co2} ppm) exceeds the ${stage.shortName} target (${stage.co2Target} ppm, max ${stage.co2Max} ppm). Fresh air purge restores O\u2082 balance across trays.`,
        confidence: 0.94,
        evidence,
        proposedAction: {
          actuator: "exhaustFanOn",
          targetValue: true,
          reason: `CO\u2082 ${env.co2} ppm above target ${stage.co2Target} ppm`
        }
      };
    }
    if (env.temperature > stage.tempMax || env.temperature > stage.tempTarget + 1.2) {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: env.temperature > stage.tempMax ? "HIGH" : "MODERATE",
        recommendation: `Engage cooling loop to bring temperature from ${env.temperature.toFixed(1)}\xB0C down to ${stage.tempTarget}\xB0C.`,
        explanation: `Chamber temperature (${env.temperature.toFixed(1)}\xB0C) is above the ${stage.shortName} setpoint (${stage.tempTarget}\xB0C).`,
        confidence: 0.93,
        evidence,
        proposedAction: {
          actuator: "coolingOn",
          targetValue: true,
          reason: `Temp ${env.temperature.toFixed(1)}\xB0C exceeds setpoint ${stage.tempTarget}\xB0C`
        }
      };
    }
    if (env.temperature < stage.tempMin || env.temperature < stage.tempTarget - 1.2) {
      return {
        providerUsed: "local_deterministic",
        modelUsed: "gaussian-physics-rules-v1",
        latencyMs: Date.now() - started,
        riskLevel: env.temperature < stage.tempMin ? "HIGH" : "MODERATE",
        recommendation: `Engage PTC heating element to warm chamber from ${env.temperature.toFixed(1)}\xB0C to ${stage.tempTarget}\xB0C.`,
        explanation: `Chamber temperature (${env.temperature.toFixed(1)}\xB0C) is below the ${stage.shortName} setpoint (${stage.tempTarget}\xB0C).`,
        confidence: 0.93,
        evidence,
        proposedAction: {
          actuator: "heatingOn",
          targetValue: true,
          reason: `Temp ${env.temperature.toFixed(1)}\xB0C below setpoint ${stage.tempTarget}\xB0C`
        }
      };
    }
    return {
      providerUsed: "local_deterministic",
      modelUsed: "gaussian-physics-rules-v1",
      latencyMs: Date.now() - started,
      riskLevel: "LOW",
      recommendation: `Maintain current ${stage.shortName} environment for ${batch.id}.`,
      explanation: `All primary sensors (Temp ${env.temperature.toFixed(1)}\xB0C, RH ${env.humidity.toFixed(1)}%, CO\u2082 ${env.co2} ppm, \u0394P +${env.pressureDiffPa.toFixed(1)} Pa) are within target bounds for ${stage.name}.`,
      confidence: 0.96,
      evidence,
      proposedAction: null
    };
  }
  async analyzeEnvironment(preferredProvider, state, batch, stage, hardwareStatus) {
    const baseline2 = this.deterministicAnalysis(state, batch, stage, hardwareStatus);
    if (preferredProvider === "local_deterministic") {
      return baseline2;
    }
    const creds = this.getProviderCredentials(preferredProvider);
    if (!creds) {
      return baseline2;
    }
    const forecast = state.operatingMode === "simulation" ? forecastChamber(state, stage, 30) : null;
    const groundedContext = {
      dataSource: state.operatingMode === "simulation" ? "SIMULATED" : "LIVE_DEVICE",
      hardwareConnectionStatus: hardwareStatus.connectionStatus,
      lastValidPacketAt: hardwareStatus.lastValidPacketAt,
      activeBatch: {
        id: batch.id,
        name: batch.name,
        speciesId: batch.speciesId,
        growthProgressPct: batch.growthProgress,
        stageNumber: stage.stage,
        stageName: stage.name,
        contaminationStatus: batch.contaminationStatus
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
        doorOpen: state.hygiene.doorOpen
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
        pressureDiffMinPa: stage.pressureDiffMinPa
      },
      activeControls: {
        coolingOn: state.controls.coolingOn,
        heatingOn: state.controls.heatingOn,
        ultrasonicHumidifierOn: state.controls.ultrasonicHumidifierOn,
        exhaustFanOn: state.controls.exhaustFanOn,
        hepaBlowerOn: state.controls.hepaBlowerOn,
        freshAirInletPct: state.controls.freshAirInletPct,
        autoControlEnabled: state.controls.autoControlEnabled
      },
      openAlerts: state.alerts.filter((a) => !a.resolved).slice(0, 5).map((a) => ({
        level: a.level,
        title: a.title,
        equipment: a.affectedEquipment
      })),
      physicsForecast30s: forecast ? {
        temperatureC: forecast.temperature,
        humidityPct: forecast.humidity,
        co2Ppm: forecast.co2,
        pressureDiffPa: forecast.pressureDiffPa
      } : null
    };
    const systemPrompt = [
      "You are an industrial mycelium cultivation AI analysis engine.",
      "CRITICAL GROUNDING RULES:",
      "1. Use ONLY the provided JSON telemetry, targets, alerts, and hardware status. Never invent readings or claim physical hardware actuation has happened.",
      "2. Do NOT claim biological contamination is confirmed unless human confirmation is recorded.",
      "3. Do NOT propose nutrient dispensing automatically.",
      '4. Allowed proposedAction.actuator values ONLY: "ultrasonicHumidifierOn", "humidifierOn", "heatingOn", "coolingOn", "exhaustFanOn", "hepaBlowerOn", "circulationFansOn", or null.',
      "5. Respond strictly as JSON matching:",
      '{ "riskLevel": "LOW"|"MODERATE"|"HIGH"|"CRITICAL", "recommendation": string, "explanation": string, "confidence": number (0..1), "evidence": string[], "proposedAction": { "actuator": string, "targetValue": boolean, "reason": string } | null }'
    ].join("\n");
    try {
      const res = await this.callOpenAiCompatible(
        preferredProvider,
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify(groundedContext) }
        ],
        true
      );
      const rawJsonText = (() => {
        const stripped = res.content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
        const start = stripped.indexOf("{");
        const end = stripped.lastIndexOf("}");
        return start >= 0 && end > start ? stripped.slice(start, end + 1) : stripped;
      })();
      const parsed = JSON.parse(rawJsonText);
      const allowedActuators = /* @__PURE__ */ new Set([
        "ultrasonicHumidifierOn",
        "humidifierOn",
        "heatingOn",
        "coolingOn",
        "exhaustFanOn",
        "hepaBlowerOn",
        "circulationFansOn"
      ]);
      const proposed = parsed.proposedAction && typeof parsed.proposedAction.actuator === "string" && allowedActuators.has(parsed.proposedAction.actuator) && typeof parsed.proposedAction.targetValue === "boolean" ? {
        actuator: parsed.proposedAction.actuator,
        targetValue: parsed.proposedAction.targetValue,
        reason: String(parsed.proposedAction.reason || parsed.recommendation || "AI optimization")
      } : null;
      return {
        providerUsed: preferredProvider,
        modelUsed: res.model,
        latencyMs: res.latencyMs,
        riskLevel: ["LOW", "MODERATE", "HIGH", "CRITICAL"].includes(String(parsed.riskLevel)) ? parsed.riskLevel : baseline2.riskLevel,
        recommendation: String(parsed.recommendation || baseline2.recommendation),
        explanation: String(parsed.explanation || baseline2.explanation),
        confidence: typeof parsed.confidence === "number" ? Math.max(0.1, Math.min(0.99, parsed.confidence)) : 0.88,
        evidence: Array.isArray(parsed.evidence) ? parsed.evidence.map(String).slice(0, 6) : baseline2.evidence,
        proposedAction: proposed
      };
    } catch {
      return baseline2;
    }
  }
  async answerChamberQuestion(params) {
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
      feedingHistory
    } = params;
    const env = state.environment;
    const sourceLabel = state.operatingMode === "simulation" ? "SIMULATED" : "LIVE_DEVICE";
    if (state.operatingMode === "real_device" && hardwareStatus.connectionStatus !== "ONLINE") {
      return {
        answer: `The chamber hardware controller (${hardwareStatus.controllerId}) is currently ${hardwareStatus.connectionStatus}. Last known telemetry was recorded at ${hardwareStatus.lastValidPacketAt ?? "none received yet"}. I cannot report live interior readings until verified Raspberry Pi telemetry resumes.`,
        evidence: [
          `Hardware status: ${hardwareStatus.connectionStatus}`,
          `Reason: ${hardwareStatus.offlineReason ?? "No active heartbeat"}`
        ],
        providerUsed: "local_deterministic",
        modelUsed: "grounded-offline-guard",
        latencyMs: 1
      };
    }
    const groundedSnapshot = {
      sourceLabel,
      hardwareStatus: {
        connectionStatus: hardwareStatus.connectionStatus,
        controllerId: hardwareStatus.controllerId,
        lastValidPacketAt: hardwareStatus.lastValidPacketAt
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
        doorOpen: state.hygiene.doorOpen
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
        feedingPumpOn: state.controls.feedingPumpOn
      },
      production: {
        activeBatchId: batch.id,
        batchName: batch.name,
        speciesId: batch.speciesId,
        growthProgressPct: batch.growthProgress,
        currentStage: stage.name,
        targetRanges: {
          temp: `${stage.tempMin}-${stage.tempMax}\xB0C (target ${stage.tempTarget}\xB0C)`,
          humidity: `${stage.humidityMin}-${stage.humidityMax}% (target ${stage.humidityTarget}%)`,
          co2: `<= ${stage.co2Max} ppm (target ${stage.co2Target} ppm)`,
          minPressurePa: stage.pressureDiffMinPa
        }
      },
      openAlerts: state.alerts.filter((a) => !a.resolved).map((a) => ({
        level: a.level,
        title: a.title,
        recommendedAction: a.recommendedAction
      })),
      recentAiDecisions: recentDecisions.slice(0, 4).map((d) => ({
        timestamp: d.timestamp,
        recommendation: d.recommendation,
        explanation: d.explanation,
        hardwareAck: d.hardwareAck
      })),
      recentCommands: recentCommands.slice(0, 5).map((c) => ({
        timestamp: c.timestamp,
        actuator: c.actuator,
        status: c.status,
        reason: c.reason
      })),
      nutrition: {
        inventoryCount: inventory.length,
        recentFeedings: feedingHistory.slice(0, 3)
      }
    };
    const creds = preferredProvider !== "local_deterministic" ? this.getProviderCredentials(preferredProvider) : null;
    if (creds) {
      try {
        const res = await this.callOpenAiCompatible(
          preferredProvider,
          [
            {
              role: "system",
              content: "You are the Urban Hyphae Mycelium Chamber AI Operations Assistant. Answer concisely and technically using ONLY the provided backend JSON state. Explicitly mention whether readings are SIMULATED or LIVE_DEVICE. Never invent sensor readings, GPIO states, or unexecuted hardware actions. Cite exact figures from the state."
            },
            {
              role: "user",
              content: `Question: ${question}

Verified Backend State:
${JSON.stringify(groundedSnapshot)}`
            }
          ],
          false
        );
        return {
          answer: res.content,
          evidence: [
            `${sourceLabel} \xB7 ${stage.shortName} \xB7 ${env.temperature.toFixed(1)}\xB0C / ${env.humidity.toFixed(1)}% RH / ${env.co2} ppm`,
            `Provider: ${preferredProvider} (${res.model})`
          ],
          providerUsed: preferredProvider,
          modelUsed: res.model,
          latencyMs: res.latencyMs
        };
      } catch {
      }
    }
    const q = question.toLowerCase();
    const openAlerts = state.alerts.filter((a) => !a.resolved);
    const analysis = this.deterministicAnalysis(state, batch, stage, hardwareStatus);
    let answer = "";
    if (q.includes("humid") || q.includes("mist") || q.includes("moisture")) {
      answer = `[${sourceLabel}] Chamber humidity is ${env.humidity.toFixed(1)}% RH (target ${stage.humidityTarget}% for ${stage.shortName}; substrate moisture ${env.substrateMoisture.toFixed(1)}%). Ultrasonic humidifier is ${state.controls.ultrasonicHumidifierOn ? "ON" : "OFF"} (${env.ultrasonicMistOutputMlHr} mL/hr).`;
    } else if (q.includes("fan") || q.includes("vent") || q.includes("co2") || q.includes("air")) {
      answer = `[${sourceLabel}] CO\u2082 is ${env.co2} ppm (target ${stage.co2Target} ppm, max ${stage.co2Max} ppm). Ventilation controller state is ${env.esp32VentState}; HEPA blower is ${state.controls.hepaBlowerOn ? "ON" : "OFF"} (${state.controls.freshAirInletPct}% inlet), exhaust fan is ${state.controls.exhaustFanOn ? "ON" : "OFF"}, airflow is ${env.airflowM3h} m\xB3/h (+${env.pressureDiffPa.toFixed(1)} Pa).`;
    } else if (q.includes("stage") || q.includes("batch") || q.includes("growth")) {
      answer = `[${sourceLabel}] Active batch ${batch.id} (${batch.name}) is at ${batch.growthProgress}% progress in ${stage.name}. Target window: ${stage.tempTarget}\xB0C, ${stage.humidityTarget}% RH, ${stage.co2Target} ppm CO\u2082.`;
    } else if (q.includes("problem") || q.includes("alert") || q.includes("fault") || q.includes("wrong")) {
      answer = openAlerts.length ? `[${sourceLabel}] ${openAlerts.length} open alert(s): ${openAlerts.map((a) => `${a.level}: ${a.title}`).join("; ")}.` : `[${sourceLabel}] No open alerts are recorded. ${analysis.explanation}`;
    } else if (q.includes("next") || q.includes("recommend") || q.includes("suitable")) {
      answer = `[${sourceLabel}] ${analysis.recommendation} ${analysis.explanation}`;
    } else {
      answer = `[${sourceLabel}] Chamber 01 is in ${stage.shortName} (${batch.id}, ${batch.growthProgress}%): ${env.temperature.toFixed(1)}\xB0C, ${env.humidity.toFixed(1)}% RH, ${env.co2} ppm CO\u2082, +${env.pressureDiffPa.toFixed(1)} Pa pressure, water tank ${env.waterTankLevelPct.toFixed(0)}%, door ${state.hygiene.doorOpen ? "OPEN" : "CLOSED"}. ${openAlerts.length} open alert(s).`;
    }
    return {
      answer,
      evidence: analysis.evidence,
      providerUsed: "local_deterministic",
      modelUsed: "grounded-rule-responder-v1",
      latencyMs: 1
    };
  }
};

// server/hardwareBridge.ts
import mqtt from "mqtt";
var HARDWARE_TIMEOUT_MS = 12e3;
function buildDefaultSensors(mode, lastReadingAt) {
  const health = mode === "simulation" ? "SIMULATED" : lastReadingAt ? "ONLINE" : "OFFLINE";
  const busNote = mode === "simulation" ? "Simulated Physics Bus" : "Raspberry Pi Edge Bus (Unmapped)";
  return [
    {
      id: "sens-temp-rh",
      name: "Chamber Temp / RH Array",
      model: "SHT35 / SHT45 (Project Spec)",
      interfaceBus: `${busNote} \xB7 I2C`,
      metrics: ["Temperature (\xB0C)", "Relative Humidity (%)"],
      calibrationOffset: "\xB10.1 \xB0C / \xB11.5 % RH (Ref)",
      lastCalibrated: "2026-11-15",
      health,
      lastReadingAt,
      errorMessage: null
    },
    {
      id: "sens-co2",
      name: "NDIR CO\u2082 Sensor",
      model: "Sensirion SCD30 / SCD41",
      interfaceBus: `${busNote} \xB7 I2C`,
      metrics: ["CO\u2082 (ppm)"],
      calibrationOffset: "ASC Enabled (400 ppm baseline)",
      lastCalibrated: "2026-11-15",
      health,
      lastReadingAt,
      errorMessage: null
    },
    {
      id: "sens-dp",
      name: "Chamber & HEPA Differential Pressure",
      model: "Sensirion SDP810 / Magnehelic",
      interfaceBus: `${busNote} \xB7 I2C / Analog`,
      metrics: ["Chamber \u0394P (Pa)", "HEPA \u0394P (Pa)"],
      calibrationOffset: "0.0 Pa zero-trimmed",
      lastCalibrated: "2026-11-15",
      health,
      lastReadingAt,
      errorMessage: null
    },
    {
      id: "sens-door",
      name: "Airlock Door Magnetic Reed Switch",
      model: "Digital Reed Interlock",
      interfaceBus: `${busNote} \xB7 GPIO`,
      metrics: ["Door Open/Closed"],
      calibrationOffset: "N/A (Binary Contact)",
      lastCalibrated: "2026-11-15",
      health,
      lastReadingAt,
      errorMessage: null
    },
    {
      id: "sens-tank",
      name: "Humidifier Reservoir Level Sensor",
      model: "Ultrasonic / Float Tank Sensor",
      interfaceBus: `${busNote} \xB7 Analog/UART`,
      metrics: ["Water Level (%)"],
      calibrationOffset: "0\u2013100% calibrated span",
      lastCalibrated: "2026-11-15",
      health,
      lastReadingAt,
      errorMessage: null
    },
    {
      id: "sens-substrate",
      name: "Substrate Moisture, NPK & pH Probe",
      model: "Soil/Substrate NPK + pH Probe",
      interfaceBus: `${busNote} \xB7 RS-485/Modbus`,
      metrics: ["Moisture (%)", "N-P-K (mg/kg)", "pH"],
      calibrationOffset: "pH 4.01 / 7.00 2-point buffer",
      lastCalibrated: "2026-11-14",
      health,
      lastReadingAt,
      errorMessage: null
    }
  ];
}
function buildActuatorRecords(mode, controls, env, hygiene, emergencyStop, online, lastCmdAt, lastAckAt) {
  const baseHealth = emergencyStop ? "INTERLOCKED" : mode === "simulation" ? "SIMULATED" : online ? "ONLINE" : "OFFLINE";
  const chPrefix = mode === "simulation" ? "Simulated Relay" : "Pi Relay (Configure Pin)";
  return [
    {
      id: "act-humidifier",
      name: "Ultrasonic Piezo Humidifier (1.7 MHz)",
      controlKey: "ultrasonicHumidifierOn",
      interfaceChannel: `${chPrefix} \xB7 CH-01`,
      interlocks: ["Water Tank > 2%", "E-Stop Clear"],
      currentState: controls.ultrasonicHumidifierOn ? `ON (${env.ultrasonicMistOutputMlHr} mL/hr)` : "OFF",
      health: env.waterTankLevelPct <= 2 ? "INTERLOCKED" : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-heating",
      name: "Finned PTC Heating Element",
      controlKey: "heatingOn",
      interfaceChannel: `${chPrefix} \xB7 CH-02`,
      interlocks: ["Cooling Mutual Exclusion", "Temp <= 35\xB0C", "Door Closed (Auto)"],
      currentState: controls.heatingOn ? `ON (SP ${controls.tempSetpoint.toFixed(1)}\xB0C)` : "OFF",
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-cooling",
      name: "Refrigeration Cooling Loop",
      controlKey: "coolingOn",
      interfaceChannel: `${chPrefix} \xB7 CH-03`,
      interlocks: ["Heating Mutual Exclusion", "Temp >= 10\xB0C", "Door Closed (Auto)"],
      currentState: controls.coolingOn ? `ON (SP ${controls.tempSetpoint.toFixed(1)}\xB0C)` : "OFF",
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-exhaust",
      name: "Upper Filtered Exhaust Fan",
      controlKey: "exhaustFanOn",
      interfaceChannel: `${chPrefix} \xB7 CH-04`,
      interlocks: ["E-Stop Clear"],
      currentState: controls.exhaustFanOn ? `ON (${env.esp32VentState})` : "OFF",
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-hepa-blower",
      name: "H13/H14 HEPA Supply Fan & Damper",
      controlKey: "hepaBlowerOn",
      interfaceChannel: `${chPrefix} \xB7 PWM-01`,
      interlocks: ["HEPA \u0394P Monitor", "E-Stop Clear"],
      currentState: controls.hepaBlowerOn ? `ON (${controls.freshAirInletPct}% inlet)` : "OFF",
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-circ",
      name: "Plenum Circulation Fans",
      controlKey: "circulationFansOn",
      interfaceChannel: `${chPrefix} \xB7 PWM-02`,
      interlocks: ["E-Stop Clear"],
      currentState: controls.circulationFansOn ? `ON (${controls.circulationFanSpeedPct}%)` : "OFF",
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-sprinkler",
      name: "Overhead Brass Micro-Sprinklers",
      controlKey: "sprinklerOn",
      interfaceChannel: `${chPrefix} \xB7 CH-05`,
      interlocks: ["Door Closed", "Water Tank > 2%", "E-Stop Clear"],
      currentState: controls.sprinklerOn ? `ON (${env.sprinklerFlowLpm.toFixed(1)} L/m)` : "OFF",
      health: hygiene.doorOpen || env.waterTankLevelPct <= 2 ? "INTERLOCKED" : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-feeding",
      name: "Nutrient Feeding Pan Solenoid / Pump",
      controlKey: "feedingPumpOn",
      interfaceChannel: `${chPrefix} \xB7 CH-06`,
      interlocks: ["Human Approval Required", "Feeding Pan > 2%", "Door Closed"],
      currentState: controls.feedingPumpOn ? `DISPENSING (${env.feedingPanLevelPct.toFixed(0)}%)` : `IDLE (${env.feedingPanLevelPct.toFixed(0)}%)`,
      health: hygiene.doorOpen || env.feedingPanLevelPct <= 2 ? "INTERLOCKED" : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-uv-air",
      name: "Shielded 254 nm UV-C Inlet Sterilizer",
      controlKey: "uvAirSterilizerOn",
      interfaceChannel: `${chPrefix} \xB7 CH-07`,
      interlocks: ["E-Stop Clear"],
      currentState: controls.uvAirSterilizerOn ? "ON (STERILIZING)" : "OFF",
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    },
    {
      id: "act-uv-cavity",
      name: "Cavity UV-C Sanitization Lamp (254 nm)",
      controlKey: "uvCavitySanitizeOn",
      interfaceChannel: `${chPrefix} \xB7 CH-08`,
      interlocks: ["Door Closed Mandatory", "Human Between-Batch Only"],
      currentState: controls.uvCavitySanitizeOn ? "ON (SANITIZING)" : "OFF",
      health: hygiene.doorOpen ? "INTERLOCKED" : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt
    }
  ];
}
var SimulatedHardwareAdapter = class {
  constructor() {
    this.mode = "simulation";
    this.name = "Digital Twin Edge Controller (Simulated Physics)";
    this.lastCmdAt = null;
    this.lastAckAt = null;
  }
  async sendCommand(commandId, patch) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.lastCmdAt = now;
    this.lastAckAt = now;
    const keys = Object.keys(patch).join(", ") || "noop";
    return {
      status: "ACKED",
      detail: `Twin controller acknowledged command ${commandId} (${keys}).`,
      ackTimestamp: now
    };
  }
  getStatusSummary(env, controls, hygiene, emergencyStop) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    return {
      mode: "simulation",
      adapterName: this.name,
      controllerId: "SIM-PI-CHAMBER-01",
      controllerType: "Raspberry Pi 4/5",
      protocol: "Simulated Internal Bus",
      connectionStatus: "SIMULATED",
      lastHeartbeatAt: now,
      lastValidPacketAt: now,
      offlineReason: null,
      reconnectAttempts: 0,
      piFirmwareVersion: "digital-twin-sim-1.0.0",
      sensors: buildDefaultSensors("simulation", now),
      actuators: buildActuatorRecords(
        "simulation",
        controls,
        env,
        hygiene,
        emergencyStop,
        true,
        this.lastCmdAt,
        this.lastAckAt
      )
    };
  }
};
function validateLiveTelemetryPacket(payload, nowMs = Date.now()) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Telemetry payload must be a JSON object.");
  }
  const p = payload;
  if (p.source !== "LIVE_DEVICE") {
    throw new Error('Live device packet must specify source="LIVE_DEVICE".');
  }
  if (p.quality !== "ok" && p.quality !== "degraded") {
    throw new Error('Live device packet must specify quality="ok" or "degraded".');
  }
  if (typeof p.deviceId !== "string" || !p.deviceId.trim()) {
    throw new Error("Live device packet missing valid deviceId.");
  }
  const ts = typeof p.timestamp === "string" ? Date.parse(p.timestamp) : NaN;
  if (!Number.isFinite(ts)) {
    throw new Error("Live device packet missing valid ISO-8601 timestamp.");
  }
  if (nowMs - ts > HARDWARE_TIMEOUT_MS || ts - nowMs > 5e3) {
    throw new Error("Live device packet timestamp is stale or clock-skewed.");
  }
  const numericLimits = [
    ["temperatureC", -40, 100],
    ["humidityPct", 0, 100],
    ["co2Ppm", 0, 1e5],
    ["pressureDiffPa", -2500, 2500],
    ["airflowM3h", 0, 1e5],
    ["waterLevelPct", 0, 100]
  ];
  for (const [field, min, max] of numericLimits) {
    const val = p[field];
    if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
      throw new Error(`Invalid live reading for ${field}.`);
    }
  }
  if (typeof p.doorClosed !== "boolean") {
    throw new Error("Live device packet missing boolean doorClosed.");
  }
  return payload;
}
var RaspberryPiHardwareAdapter = class {
  constructor() {
    this.mode = "real_device";
    this.name = "Raspberry Pi Edge Bridge (MQTT / WebSocket / REST)";
    this.controllerId = "raspi-chamber-01";
    this.firmwareVersion = null;
    this.lastHeartbeatAt = null;
    this.lastValidPacketAt = null;
    this.lastPacketMs = 0;
    this.lastPacket = null;
    this.offlineReason = "Awaiting verified Raspberry Pi telemetry heartbeat (configure MQTT_BROKER_URL or POST /api/hardware/telemetry).";
    this.reconnectAttempts = 0;
    this.lastCmdAt = null;
    this.lastAckAt = null;
    this.mqttClient = null;
    this.pendingAcks = /* @__PURE__ */ new Map();
  }
  configureCallbacks(onTelemetry, onAck) {
    this.onTelemetryCallback = onTelemetry;
    this.onAckCallback = onAck;
  }
  startMqttIfConfigured() {
    const brokerUrl = process.env.MQTT_BROKER_URL?.trim();
    if (!brokerUrl || this.mqttClient) return;
    const prefix = process.env.MQTT_TOPIC_PREFIX?.trim() || "urban-hyphae/chamber-01";
    this.mqttClient = mqtt.connect(brokerUrl, {
      username: process.env.MQTT_USERNAME || void 0,
      password: process.env.MQTT_PASSWORD || void 0,
      reconnectPeriod: 5e3
    });
    this.mqttClient.on("connect", () => {
      this.offlineReason = null;
      this.mqttClient?.subscribe([`${prefix}/telemetry`, `${prefix}/ack`]);
    });
    this.mqttClient.on("reconnect", () => {
      this.reconnectAttempts += 1;
    });
    this.mqttClient.on("error", (err) => {
      this.offlineReason = `MQTT connection error: ${err.message}`;
    });
    this.mqttClient.on("message", (topic, message) => {
      try {
        const parsed = JSON.parse(message.toString("utf8"));
        if (topic.endsWith("/telemetry")) {
          const valid = this.ingestTelemetry(parsed);
          this.onTelemetryCallback?.(valid);
        } else if (topic.endsWith("/ack")) {
          const ack = parsed;
          this.handleAck(ack);
          this.onAckCallback?.(ack);
        }
      } catch (err) {
        this.offlineReason = err instanceof Error ? err.message : "Invalid MQTT payload";
      }
    });
  }
  stop() {
    if (this.mqttClient) {
      this.mqttClient.end(true);
      this.mqttClient = null;
    }
    for (const pending of this.pendingAcks.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingAcks.clear();
  }
  ingestTelemetry(payload) {
    const packet = validateLiveTelemetryPacket(payload);
    if (this.lastPacket && Date.parse(packet.timestamp) < Date.parse(this.lastPacket.timestamp)) {
      throw new Error("Rejected out-of-order Raspberry Pi telemetry timestamp.");
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    this.controllerId = packet.deviceId;
    this.firmwareVersion = packet.firmwareVersion ?? this.firmwareVersion;
    this.lastHeartbeatAt = nowIso;
    this.lastValidPacketAt = packet.timestamp;
    this.lastPacketMs = Date.now();
    this.lastPacket = packet;
    this.offlineReason = null;
    return packet;
  }
  handleAck(ack) {
    this.lastAckAt = ack.timestamp || (/* @__PURE__ */ new Date()).toISOString();
    const pending = this.pendingAcks.get(ack.commandId);
    if (pending) {
      clearTimeout(pending.timer);
      this.pendingAcks.delete(ack.commandId);
      pending.resolve(ack);
    }
  }
  isOnline(nowMs = Date.now()) {
    return this.lastPacketMs > 0 && nowMs - this.lastPacketMs <= HARDWARE_TIMEOUT_MS;
  }
  getLastPacket() {
    return this.lastPacket;
  }
  markOffline(reason) {
    this.offlineReason = reason;
  }
  async sendCommand(commandId, patch) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.lastCmdAt = now;
    if (!this.isOnline()) {
      return {
        status: "REJECTED",
        detail: this.offlineReason ?? "Raspberry Pi controller is offline.",
        ackTimestamp: null
      };
    }
    const prefix = process.env.MQTT_TOPIC_PREFIX?.trim() || "urban-hyphae/chamber-01";
    if (this.mqttClient?.connected) {
      const ackPromise = new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.pendingAcks.delete(commandId);
          resolve(null);
        }, 4e3);
        this.pendingAcks.set(commandId, { resolve, timer });
      });
      this.mqttClient.publish(
        `${prefix}/commands`,
        JSON.stringify({ commandId, timestamp: now, patch })
      );
      const ack = await ackPromise;
      if (!ack) {
        return {
          status: "TIMEOUT",
          detail: `Command ${commandId} sent over MQTT, awaiting Raspberry Pi execution ack (timed out after 4s).`,
          ackTimestamp: null
        };
      }
      return {
        status: ack.accepted ? "ACKED" : "REJECTED",
        detail: ack.message,
        ackTimestamp: ack.timestamp
      };
    }
    return {
      status: "SENT",
      detail: `Command ${commandId} queued on gateway for Raspberry Pi agent acknowledgement.`,
      ackTimestamp: null
    };
  }
  getStatusSummary(env, controls, hygiene, emergencyStop) {
    const nowMs = Date.now();
    const online = this.isOnline(nowMs);
    const hasEverConnected = this.lastPacketMs > 0;
    const connectionStatus = online ? "ONLINE" : hasEverConnected ? "STALE" : "OFFLINE";
    const offlineReason = online ? null : hasEverConnected ? `No Raspberry Pi telemetry received for > ${HARDWARE_TIMEOUT_MS / 1e3}s (last sample: ${this.lastValidPacketAt}).` : this.offlineReason;
    return {
      mode: "real_device",
      adapterName: this.name,
      controllerId: this.controllerId,
      controllerType: "Raspberry Pi 4/5",
      protocol: process.env.MQTT_BROKER_URL ? "MQTT + Gateway API" : "Gateway REST / WebSocket",
      connectionStatus,
      lastHeartbeatAt: this.lastHeartbeatAt,
      lastValidPacketAt: this.lastValidPacketAt,
      offlineReason,
      reconnectAttempts: this.reconnectAttempts,
      piFirmwareVersion: this.firmwareVersion,
      sensors: buildDefaultSensors("real_device", this.lastValidPacketAt).map((s) => ({
        ...s,
        health: online ? "ONLINE" : "OFFLINE",
        errorMessage: offlineReason
      })),
      actuators: buildActuatorRecords(
        "real_device",
        controls,
        env,
        hygiene,
        emergencyStop,
        online,
        this.lastCmdAt,
        this.lastAckAt
      )
    };
  }
};

// server/safetyEngine.ts
var OPERATING_LIMITS = {
  tempSetpoint: { min: 10, max: 35, unit: "\xB0C" },
  humidityTarget: { min: 40, max: 98, unit: "%" },
  co2TargetPpm: { min: 400, max: 5e3, unit: "ppm" },
  freshAirInletPct: { min: 0, max: 100, unit: "%" },
  circulationFanSpeedPct: { min: 0, max: 100, unit: "%" },
  maxNutrientSingleDose: { kg: 2, L: 2, g: 500, mL: 1e3 }
};
function validateControlPatch(rawPatch, ctx) {
  const interlocks = [];
  if (ctx.emergencyStop) {
    return {
      approved: false,
      sanitizedPatch: {},
      reason: "Blocked: Emergency Stop is active. Administrator reset required before actuator commands.",
      interlocksTriggered: ["EMERGENCY_STOP"]
    };
  }
  if (ctx.operatingMode === "real_device" && ctx.hardwareStatus.connectionStatus !== "ONLINE") {
    return {
      approved: false,
      sanitizedPatch: {},
      reason: `Blocked: Real hardware controller is ${ctx.hardwareStatus.connectionStatus}. Commands cannot execute while offline or stale.`,
      interlocksTriggered: ["HARDWARE_OFFLINE"]
    };
  }
  const sanitized = {};
  const allowedBooleans = [
    "coolingOn",
    "heatingOn",
    "humidifierOn",
    "ultrasonicHumidifierOn",
    "sprinklerOn",
    "mistingOn",
    "exhaustFanOn",
    "circulationFansOn",
    "lightingOn",
    "redLightOn",
    "uvAirSterilizerOn",
    "uvCavitySanitizeOn",
    "lightingScheduleEnabled",
    "hepaBlowerOn",
    "feedingPumpOn",
    "co2DosingEnabled",
    "autoControlEnabled",
    "audibleAlarmEnabled",
    "alarmMuted"
  ];
  for (const key of allowedBooleans) {
    if (key in rawPatch && typeof rawPatch[key] === "boolean") {
      sanitized[key] = rawPatch[key];
    }
  }
  if (sanitized.coolingOn === true) sanitized.heatingOn = false;
  if (sanitized.heatingOn === true) sanitized.coolingOn = false;
  const numericBounds = [
    ["tempSetpoint", OPERATING_LIMITS.tempSetpoint.min, OPERATING_LIMITS.tempSetpoint.max],
    ["humidityTarget", OPERATING_LIMITS.humidityTarget.min, OPERATING_LIMITS.humidityTarget.max],
    ["co2TargetPpm", OPERATING_LIMITS.co2TargetPpm.min, OPERATING_LIMITS.co2TargetPpm.max],
    ["freshAirInletPct", OPERATING_LIMITS.freshAirInletPct.min, OPERATING_LIMITS.freshAirInletPct.max],
    ["circulationFanSpeedPct", OPERATING_LIMITS.circulationFanSpeedPct.min, OPERATING_LIMITS.circulationFanSpeedPct.max],
    ["lightingStartHour", 0, 23],
    ["lightingEndHour", 0, 23]
  ];
  for (const [key, min, max] of numericBounds) {
    if (key in rawPatch) {
      const val = rawPatch[key];
      if (typeof val !== "number" || !Number.isFinite(val)) {
        return {
          approved: false,
          sanitizedPatch: {},
          reason: `Rejected invalid numeric value for ${String(key)}.`,
          interlocksTriggered: ["INVALID_INPUT"]
        };
      }
      if (val < min || val > max) {
        return {
          approved: false,
          sanitizedPatch: {},
          reason: `Rejected ${String(key)}=${val}; safe operating limits are ${min} to ${max}.`,
          interlocksTriggered: ["OPERATING_LIMIT_EXCEEDED"]
        };
      }
      sanitized[key] = val;
    }
  }
  if (ctx.hygiene.doorOpen) {
    if (sanitized.uvCavitySanitizeOn) {
      sanitized.uvCavitySanitizeOn = false;
      interlocks.push("DOOR_INTERLOCK_UV_CAVITY");
    }
    if (sanitized.sprinklerOn) {
      sanitized.sprinklerOn = false;
      interlocks.push("DOOR_INTERLOCK_SPRINKLER");
    }
    if (sanitized.mistingOn) {
      sanitized.mistingOn = false;
      interlocks.push("DOOR_INTERLOCK_MISTING");
    }
    if (rawPatch.sprayOnceMode) {
      interlocks.push("DOOR_INTERLOCK_SPRAY_ONCE");
    }
  }
  if (ctx.environment.waterTankLevelPct <= 2) {
    if (sanitized.humidifierOn || sanitized.ultrasonicHumidifierOn || sanitized.mistingOn || sanitized.sprinklerOn || rawPatch.sprayOnceMode) {
      sanitized.humidifierOn = false;
      sanitized.ultrasonicHumidifierOn = false;
      sanitized.mistingOn = false;
      sanitized.sprinklerOn = false;
      interlocks.push("DRY_RUN_WATER_TANK");
    }
  }
  if (ctx.environment.feedingPanLevelPct <= 2 && sanitized.feedingPumpOn) {
    sanitized.feedingPumpOn = false;
    interlocks.push("DRY_RUN_FEEDING_PAN");
  }
  if (ctx.environment.hepaStatus === "Failed" && sanitized.autoControlEnabled === true) {
    interlocks.push("HEPA_FAILURE_HOLD");
  }
  const triggerSprayOnce = rawPatch.sprayOnceMode && !ctx.hygiene.doorOpen && ctx.environment.waterTankLevelPct > 2 ? rawPatch.sprayOnceMode : void 0;
  const nothingLeft = Object.keys(sanitized).length === 0 && !triggerSprayOnce;
  if (nothingLeft && interlocks.length > 0) {
    return {
      approved: false,
      sanitizedPatch: {},
      reason: `Blocked by safety interlock(s): ${interlocks.join(", ")}.`,
      interlocksTriggered: interlocks
    };
  }
  return {
    approved: true,
    sanitizedPatch: sanitized,
    triggerSprayOnce,
    reason: interlocks.length > 0 ? `Approved with safety interlock clamp(s): ${interlocks.join(", ")}.` : "All deterministic safety checks and operating limits passed.",
    interlocksTriggered: interlocks
  };
}
function validateNutrientDispense(params) {
  if (params.actorRole === "ai_engine" || !params.humanApproved) {
    return {
      approved: false,
      reason: "Blocked: Automated nutrient dispensing cannot execute from an AI response alone. Requires explicit human operator approval, verified recipe quantity, and safety interlock clearance."
    };
  }
  if (params.ctx.emergencyStop) {
    return { approved: false, reason: "Blocked: Emergency Stop is active." };
  }
  if (params.ctx.hygiene.doorOpen) {
    return {
      approved: false,
      reason: "Blocked: Chamber door is open. Close door latch before dispensing."
    };
  }
  if (params.ctx.environment.feedingPanLevelPct <= 2) {
    return {
      approved: false,
      reason: "Blocked: Feeding pan level is critically low (<= 2%). Refill reservoir first."
    };
  }
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    return { approved: false, reason: "Blocked: Calibrated quantity must be greater than zero." };
  }
  const maxAllowed = OPERATING_LIMITS.maxNutrientSingleDose[params.unit];
  if (params.quantity > maxAllowed) {
    return {
      approved: false,
      reason: `Blocked: Requested quantity (${params.quantity} ${params.unit}) exceeds single-dose safety limit (${maxAllowed} ${params.unit}).`
    };
  }
  if (params.quantity > params.availableStock) {
    return {
      approved: false,
      reason: `Blocked: Insufficient nutrient inventory (${params.availableStock} ${params.unit} available).`
    };
  }
  return {
    approved: true,
    reason: "Calibrated quantity, inventory stock, door seal, and reservoir interlocks verified."
  };
}

// server/ecosystemManager.ts
function formatTs() {
  const d = /* @__PURE__ */ new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function formatClock() {
  const d = /* @__PURE__ */ new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}
function defaultInventory() {
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  return [
    {
      id: "nut-malt",
      name: "Sterile Malt Extract Broth (MEB 2%)",
      category: "Carbon/Lignin",
      quantity: 12.5,
      unit: "L",
      minThreshold: 3,
      lotNumber: "MEB-2026-11A",
      lastUpdated: today,
      notes: "Prepared for Stage 4\u20135 feeding pan hydration & carbon supplementation."
    },
    {
      id: "nut-peptone",
      name: "Soy Peptone Nitrogen Supplement",
      category: "Nitrogen Supplement",
      quantity: 3.8,
      unit: "kg",
      minThreshold: 1,
      lotNumber: "SOY-2026-09B",
      lastUpdated: today,
      notes: "Controlled low-C:N ratio supplement for Ganoderma hyphal density."
    },
    {
      id: "nut-gypsum",
      name: "Calcium Sulfate (Gypsum Buffer)",
      category: "Mineral Buffer",
      quantity: 4.5,
      unit: "kg",
      minThreshold: 1,
      lotNumber: "GYP-2026-08C",
      lastUpdated: today,
      notes: "pH stabilization (5.8\u20136.4) & granular moisture retention."
    },
    {
      id: "nut-ro-water",
      name: "UV-Sterilized RO Process Water",
      category: "Hydration/Sanitizer",
      quantity: 85,
      unit: "L",
      minThreshold: 20,
      lotNumber: "ROW-2026-12D",
      lastUpdated: today,
      notes: "Primary feed for 1.7 MHz ultrasonic humidifier & sprinkler manifold."
    },
    {
      id: "nut-ipa",
      name: "70% Isopropyl Alcohol (Surface/Spray)",
      category: "Hydration/Sanitizer",
      quantity: 6,
      unit: "L",
      minThreshold: 2,
      lotNumber: "IPA-2026-10E",
      lastUpdated: today,
      notes: "For sanitized airlock wipe-down & empty-tray 1-shot spray."
    }
  ];
}
function defaultSchedules() {
  return [
    {
      id: "sched-1",
      batchId: "UHB-2026-01",
      stageNumber: 5,
      nutrientName: "Sterile Malt Extract Broth (MEB 2%)",
      recommendedQty: 0.45,
      unit: "L",
      intervalHours: 24,
      status: "Due",
      rationale: "Stage 5 cohesive leather mat thickening benefits from buffered sterile moisture & low-concentration carbon feed."
    },
    {
      id: "sched-2",
      batchId: "UHB-2026-02",
      stageNumber: 6,
      nutrientName: "UV-Sterilized RO Process Water",
      recommendedQty: 0.3,
      unit: "L",
      intervalHours: 12,
      status: "Scheduled",
      rationale: "Pre-harvest surface turgor maintenance without excess standing water."
    },
    {
      id: "sched-3",
      batchId: "UHB-2026-03",
      stageNumber: 4,
      nutrientName: "Calcium Sulfate (Gypsum Buffer)",
      recommendedQty: 50,
      unit: "g",
      intervalHours: 48,
      status: "On Hold",
      rationale: "On hold pending manual inspection of CAM-01 Shelf 3 visual cue."
    }
  ];
}
var EcosystemManager = class {
  constructor(db, options = {}) {
    this.db = db;
    this.options = options;
    this.emergencyStop = false;
    this.emergencyStopReason = null;
    this.emergencyStopAt = null;
    this.autoAiOrchestration = true;
    this.lastAiCycleMs = 0;
    this.aiRunning = false;
    this.tickTimer = null;
    this.listeners = /* @__PURE__ */ new Set();
    this.cachedAiDecisions = [];
    this.pendingAiDecisions = /* @__PURE__ */ new Map();
    this.cachedCommands = [];
    this.cachedInventory = [];
    this.cachedFeedingHistory = [];
    this.cachedSchedules = [];
    this.cachedAuditLogs = [];
    this.simAdapter = new SimulatedHardwareAdapter();
    this.piAdapter = new RaspberryPiHardwareAdapter();
    this.ai = new AiOrchestrator();
    this.hydrateFromDb();
    this.piAdapter.configureCallbacks(
      (packet) => this.applyRealDevicePacket(packet),
      (ack) => this.handleHardwareAck(ack)
    );
    if (!options.isolatedSimulation && !options.serverless) this.piAdapter.startMqttIfConfigured();
  }
  reloadFromDb() {
    this.hydrateFromDb();
  }
  hydrateFromDb() {
    const persisted = this.db.getKv("simulation_state");
    const initial = createInitialSimulationState();
    if (persisted) {
      this.state = {
        ...initial,
        ...persisted,
        environment: { ...initial.environment, ...persisted.environment },
        controls: { ...initial.controls, ...persisted.controls },
        hygiene: { ...initial.hygiene, ...persisted.hygiene },
        viewport: { ...initial.viewport, ...persisted.viewport, selectedObject3D: null },
        deviceConfig: { ...initial.deviceConfig, ...persisted.deviceConfig }
      };
    } else {
      this.state = initial;
    }
    this.state = normalizeTrayAssignments(this.state);
    const flags = this.db.getKv("ecosystem_flags");
    const envDefault = process.env.AI_DEFAULT_PROVIDER || "groq";
    this.activeAiProvider = flags?.activeAiProvider ?? envDefault;
    this.emergencyStop = flags?.emergencyStop ?? false;
    this.emergencyStopReason = flags?.emergencyStopReason ?? null;
    this.emergencyStopAt = flags?.emergencyStopAt ?? null;
    this.autoAiOrchestration = flags?.autoAiOrchestration ?? true;
    this.db.seedInventoryIfEmpty(defaultInventory());
    this.db.seedSchedulesIfEmpty(defaultSchedules());
    this.refreshCaches();
  }
  start() {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => {
      this.stepSimulation();
    }, 1e3);
    if (this.autoAiOrchestration && this.cachedAiDecisions.length === 0) {
      setTimeout(() => {
        if (this.tickTimer && !this.aiRunning && this.cachedAiDecisions.length === 0) {
          void this.runAiDecisionCycle("System Startup Environmental Verification", true);
        }
      }, 1500);
    }
  }
  stop() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.piAdapter.stop();
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  saveCommand(entry) {
    this.db.upsertCommand(entry);
    this.cachedCommands = [entry, ...this.cachedCommands.filter((c) => c.id !== entry.id)].slice(0, 80);
  }
  saveAiDecision(entry) {
    this.db.insertAiDecision(entry);
    this.cachedAiDecisions = [entry, ...this.cachedAiDecisions.filter((d) => d.id !== entry.id)].slice(0, 60);
  }
  saveFeedingHistory(entry) {
    this.db.insertFeedingHistory(entry);
    this.cachedFeedingHistory = [entry, ...this.cachedFeedingHistory].slice(0, 50);
  }
  saveNutrientItem(item) {
    this.db.upsertNutrientItem(item);
    this.cachedInventory = this.db.listNutrientInventory();
    this.broadcast();
    return this.cachedInventory;
  }
  refreshCaches() {
    this.cachedAiDecisions = this.db.listAiDecisions(60);
    this.cachedCommands = this.db.listCommands(80);
    this.cachedInventory = this.db.listNutrientInventory();
    this.cachedFeedingHistory = this.db.listFeedingHistory(50);
    this.cachedSchedules = this.db.listFeedingSchedules();
    this.cachedAuditLogs = this.db.listAuditLogs(80);
  }
  broadcast() {
    if (this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
      }
    }
  }
  persist() {
    this.db.setKv("simulation_state", this.state);
    this.db.setKv("ecosystem_flags", {
      emergencyStop: this.emergencyStop,
      emergencyStopReason: this.emergencyStopReason,
      emergencyStopAt: this.emergencyStopAt,
      autoAiOrchestration: this.autoAiOrchestration,
      activeAiProvider: this.activeAiProvider
    });
  }
  activeAdapter() {
    return this.state.operatingMode === "real_device" ? this.piAdapter : this.simAdapter;
  }
  getActiveContext() {
    const activeBatch = activeTrayBatch(this.state);
    const profile = this.state.speciesProfiles[activeBatch.speciesId];
    const stageTarget = getStageTarget(profile, activeBatch.stage);
    return { activeBatch, profile, stageTarget };
  }
  getSafetyContext() {
    const { stageTarget } = this.getActiveContext();
    const hardwareStatus = this.activeAdapter().getStatusSummary(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.emergencyStop
    );
    return {
      operatingMode: this.state.operatingMode,
      emergencyStop: this.emergencyStop,
      environment: this.state.environment,
      controls: this.state.controls,
      hygiene: this.state.hygiene,
      stageTarget,
      hardwareStatus
    };
  }
  getSnapshot() {
    const { stageTarget } = this.getActiveContext();
    const shelfReadings = computeShelfLevelReadings(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.state.viewport.chamberModel
    );
    const riskEval = evaluateContaminationAndEnvRisk(
      this.state.environment,
      this.state.hygiene,
      this.state.batches.filter((batch) => isAssigned(batch, this.state.viewport.chamberModel)),
      stageTarget
    );
    const anomaly = detectAnomaly(this.state.environment, stageTarget);
    const hardwareStatus = this.activeAdapter().getStatusSummary(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.emergencyStop
    );
    const dataSourceTag = this.state.operatingMode === "simulation" ? "SIMULATED" : hardwareStatus.connectionStatus === "ONLINE" ? "LIVE_DEVICE" : "OFFLINE_LAST_KNOWN";
    return {
      serverTimestamp: (/* @__PURE__ */ new Date()).toISOString(),
      dataSourceTag,
      emergencyStop: this.emergencyStop,
      emergencyStopReason: this.emergencyStopReason,
      emergencyStopAt: this.emergencyStopAt,
      autoAiOrchestration: this.autoAiOrchestration,
      activeAiProvider: this.activeAiProvider,
      aiProviders: this.ai.getProviderStatuses(),
      simulationState: this.state,
      shelfReadings,
      overallHygieneStatus: riskEval.overallHygieneStatus,
      riskFactors: riskEval.riskFactors,
      anomalyScore: anomaly.score,
      anomalyCutoff: ANOMALY_CUTOFF,
      anomalyFlagged: anomaly.flagged,
      anomalyDrivers: anomaly.drivers,
      hardwareStatus,
      aiDecisionLogs: [...this.pendingAiDecisions.values()].reverse().concat(this.cachedAiDecisions).slice(0, 60),
      commandHistory: this.cachedCommands,
      nutrientInventory: this.cachedInventory,
      feedingHistory: this.cachedFeedingHistory,
      feedingSchedules: this.cachedSchedules,
      auditLogs: this.cachedAuditLogs
    };
  }
  recordAudit(actor, role, action, target, detail, outcome = "SUCCESS") {
    const entry = {
      id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      actor,
      role,
      action,
      target,
      detail,
      outcome
    };
    this.db.insertAuditLog(entry);
    this.cachedAuditLogs = [entry, ...this.cachedAuditLogs].slice(0, 80);
  }
  stepSimulation() {
    if (this.state.operatingMode === "real_device") {
      this.broadcast();
      return;
    }
    const { activeBatch, stageTarget } = this.getActiveContext();
    const totalActiveBlocks = activeTrayBlockCount(this.state);
    const nextDoorOpenSec = this.state.hygiene.doorOpen ? this.state.hygiene.doorOpenSinceSec + 1 : 0;
    const nextHygiene = { ...this.state.hygiene, doorOpenSinceSec: nextDoorOpenSec };
    const effectiveControls = this.emergencyStop ? {
      ...this.state.controls,
      autoControlEnabled: false,
      coolingOn: false,
      heatingOn: false,
      humidifierOn: false,
      ultrasonicHumidifierOn: false,
      mistingOn: false,
      sprinklerOn: false,
      feedingPumpOn: false,
      exhaustFanOn: false,
      hepaBlowerOn: false,
      circulationFansOn: false,
      uvAirSterilizerOn: false,
      uvCavitySanitizeOn: false
    } : this.state.controls;
    const stepped = stepManagedChamber(
      { ...this.state, controls: effectiveControls },
      stageTarget,
      nextHygiene,
      totalActiveBlocks,
      this.options.isolatedSimulation ? 12 : void 0
    );
    let nextBatches = this.state.batches;
    let nextPlaying = this.state.isPlayingGrowth;
    let stageTransition = null;
    if (this.state.isPlayingGrowth && !stepped.hold && !this.emergencyStop) {
      nextBatches = this.state.batches.map((b) => {
        if (b.id !== activeBatch.id || b.harvested || b.isolated || !isAssigned(b, this.state.viewport.chamberModel)) return b;
        const nextProg = Math.min(100, round1(b.growthProgress + 1.15 * this.state.growthSpeed));
        const nextStageObj = getStageFromProgress(
          nextProg,
          this.state.speciesProfiles[b.speciesId].stages
        );
        if (nextStageObj.stage !== b.stage) {
          stageTransition = {
            shortName: nextStageObj.shortName,
            tempTarget: nextStageObj.tempTarget,
            humidityTarget: nextStageObj.humidityTarget,
            co2Target: nextStageObj.co2Target
          };
        }
        if (nextProg >= 100) nextPlaying = false;
        return { ...b, growthProgress: nextProg, stage: nextStageObj.stage };
      });
    }
    const riskEval = evaluateContaminationAndEnvRisk(
      stepped.environment,
      nextHygiene,
      nextBatches.filter((batch) => isAssigned(batch, this.state.viewport.chamberModel)),
      stageTarget
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const ts = formatTs();
    const model = detectAnomaly(stepped.environment, stageTarget);
    const anomalyRun = model.flagged ? Math.min(3, Math.max(0, this.state.agent.anomalyRun) + 1) : Math.max(-3, Math.min(0, this.state.agent.anomalyRun) - 1);
    const modelAlarmOpen = this.state.alerts.some(
      (a) => a.ruleKey === "model-deviation" && !a.resolved
    );
    const triggeredRules = riskEval.triggeredRules;
    if (anomalyRun >= 3 || modelAlarmOpen && anomalyRun > -3) {
      triggeredRules.push({
        ruleKey: "model-deviation",
        level: "WARNING",
        category: "Environment",
        title: "Persistent environmental model deviation",
        description: `${ANOMALY_MODEL_VERSION} scored ${model.score.toFixed(2)} against ${ANOMALY_CUTOFF.toFixed(2)} threshold. Leading signal: ${model.drivers[0].name}.`,
        affectedEquipment: "Environmental model",
        recommendedAction: "Compare the sensor trend, current stage and any active equipment alarms."
      });
    }
    const workflowEvents = [];
    if (stepped.decision.key !== this.state.agent.decisionKey) {
      workflowEvents.push({
        kind: "control",
        title: stepped.decision.title,
        detail: stepped.decision.detail
      });
    }
    const activeRules = new Set(triggeredRules.map((r) => r.ruleKey));
    let nextAlerts = this.state.alerts.map((alert) => {
      if (alert.resolved || !alert.id.startsWith("rule-") || !alert.ruleKey || activeRules.has(alert.ruleKey)) {
        return alert;
      }
      workflowEvents.push({
        kind: "alert",
        title: "Condition cleared",
        detail: alert.title
      });
      return {
        ...alert,
        resolved: true,
        resolvedAt: ts,
        resolutionNote: "Condition cleared in the digital twin."
      };
    });
    for (const rule of triggeredRules) {
      const alreadyActive = nextAlerts.some((a) => a.ruleKey === rule.ruleKey && !a.resolved);
      if (!alreadyActive) {
        const created = {
          id: `rule-${rule.ruleKey}-${now}`,
          level: rule.level,
          category: rule.category,
          timestamp: ts,
          title: rule.title,
          description: rule.description,
          affectedEquipment: rule.affectedEquipment,
          affectedBatchId: rule.affectedBatchId,
          highlightTarget3D: rule.highlightTarget3D,
          recommendedAction: rule.recommendedAction,
          acknowledged: false,
          resolved: false,
          ruleKey: rule.ruleKey
        };
        nextAlerts = [created, ...nextAlerts].slice(0, 60);
        workflowEvents.push({
          kind: "alert",
          title: rule.title,
          detail: rule.recommendedAction
        });
      }
    }
    let nextHistory = this.state.telemetryHistory;
    let nextLogger = this.state.dataLogger;
    if ((this.state.simTimeSec + 1) % 3 === 0) {
      const clk = formatClock();
      const fullTs = `${ts} ${clk.slice(6, 8)}s`;
      nextHistory = [
        ...this.state.telemetryHistory.slice(-47),
        {
          time: clk,
          timestamp: now,
          temperature: stepped.environment.temperature,
          humidity: stepped.environment.humidity,
          co2: stepped.environment.co2,
          pressureDiffPa: stepped.environment.pressureDiffPa,
          waterLiters: stepped.environment.waterConsumedLiters
        }
      ];
      nextLogger = [
        {
          id: `log-${Date.now()}`,
          timestamp: fullTs,
          tempC: stepped.environment.temperature,
          rhPct: stepped.environment.humidity,
          co2Ppm: stepped.environment.co2,
          chamberDpPa: stepped.environment.pressureDiffPa,
          hepaDpPa: stepped.environment.hepaFilterDpPa,
          airflowM3h: stepped.environment.airflowM3h,
          doorOpen: nextHygiene.doorOpen,
          waterPct: stepped.environment.waterTankLevelPct,
          lightingOn: stepped.controls.lightingOn,
          esp32State: stepped.environment.esp32VentState
        },
        ...this.state.dataLogger
      ].slice(0, 180);
      this.db.insertTelemetrySample({
        timestamp: now,
        source: "SIMULATED",
        deviceId: "SIM-PI-CHAMBER-01",
        temperatureC: stepped.environment.temperature,
        humidityPct: stepped.environment.humidity,
        co2Ppm: stepped.environment.co2,
        pressureDiffPa: stepped.environment.pressureDiffPa,
        hepaDpPa: stepped.environment.hepaFilterDpPa,
        airflowM3h: stepped.environment.airflowM3h,
        substrateMoisture: stepped.environment.substrateMoisture,
        substratePh: stepped.environment.substratePh,
        waterLevelPct: stepped.environment.waterTankLevelPct,
        doorOpen: nextHygiene.doorOpen
      });
    }
    if ((this.state.simTimeSec + 1) % 60 === 0 && nextLogger.length > 0) {
      const samples = nextLogger.slice(0, 20);
      const mean = (k) => samples.reduce((s, r) => s + r[k], 0) / samples.length;
      workflowEvents.push({
        kind: "report",
        title: "Minute summary recorded",
        detail: `${samples.length} readings \xB7 ${mean("tempC").toFixed(1)} \xB0C avg \xB7 ${mean("rhPct").toFixed(1)}% RH avg \xB7 ${mean("co2Ppm").toFixed(0)} ppm CO\u2082 avg`
      });
    }
    const transitionInfo = stageTransition;
    if (transitionInfo) {
      workflowEvents.push({
        kind: "control",
        title: `AI Stage Transition -> ${transitionInfo.shortName}`,
        detail: `Setpoints updated to ${transitionInfo.tempTarget}\xB0C \xB7 ${transitionInfo.humidityTarget}% RH \xB7 ${transitionInfo.co2Target} ppm CO\u2082`
      });
    }
    const updatedControls = this.emergencyStop ? effectiveControls : transitionInfo ? {
      ...stepped.controls,
      tempSetpoint: transitionInfo.tempTarget,
      humidityTarget: transitionInfo.humidityTarget,
      co2TargetPpm: transitionInfo.co2Target
    } : stepped.controls;
    this.state = {
      ...this.state,
      agent: {
        ...withAgentEvents(this.state, workflowEvents, now),
        decisionKey: stepped.decision.key,
        anomalyRun
      },
      simTimeSec: this.state.simTimeSec + 1,
      isPlayingGrowth: nextPlaying,
      environment: stepped.environment,
      controls: updatedControls,
      hygiene: nextHygiene,
      batches: nextBatches,
      alerts: nextAlerts,
      telemetryHistory: nextHistory,
      dataLogger: nextLogger
    };
    if ((this.state.simTimeSec + 1) % 5 === 0) {
      this.persist();
    }
    if (transitionInfo && this.autoAiOrchestration && !this.aiRunning) {
      void this.runAiDecisionCycle(`Stage Transition -> ${transitionInfo.shortName}`, true);
    } else if (this.autoAiOrchestration && !this.aiRunning && Date.now() - this.lastAiCycleMs >= 6e4 && (model.flagged || nextAlerts.some((a) => !a.resolved && a.level !== "INFO"))) {
      void this.runAiDecisionCycle("periodic_monitor", false);
    }
    this.broadcast();
  }
  async applyControlCommand(params) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const cmdId = params.commandId ?? `cmd-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
    const ctx = this.getSafetyContext();
    const validation = validateControlPatch(params.patch, ctx);
    if (!validation.approved) {
      const rejected = {
        id: cmdId,
        timestamp: now,
        actor: params.actor,
        role: params.role,
        sourceMode: this.state.operatingMode,
        actuator: Object.keys(params.patch).join(", ") || "none",
        requestedPatch: params.patch,
        reason: params.reason,
        safetyApproved: false,
        safetyNote: validation.reason,
        status: "REJECTED",
        ackTimestamp: now,
        ackDetail: validation.reason
      };
      this.saveCommand(rejected);
      this.recordAudit(params.actor, params.role, "CONTROL_COMMAND", rejected.actuator, validation.reason, "BLOCKED");
      this.broadcast();
      return { ok: false, command: rejected };
    }
    const pending = {
      id: cmdId,
      timestamp: now,
      actor: params.actor,
      role: params.role,
      sourceMode: this.state.operatingMode,
      actuator: Object.keys(params.patch).join(", "),
      requestedPatch: {
        ...validation.sanitizedPatch,
        ...validation.triggerSprayOnce ? { sprayOnceMode: validation.triggerSprayOnce } : {}
      },
      reason: params.reason,
      safetyApproved: true,
      safetyNote: validation.reason,
      status: "SENT",
      ackTimestamp: null,
      ackDetail: "Dispatched to hardware adapter..."
    };
    this.saveCommand(pending);
    if (params.commandId) this.broadcast();
    const adapterRes = await this.activeAdapter().sendCommand(cmdId, {
      ...validation.sanitizedPatch,
      ...validation.triggerSprayOnce ? { sprayOnceMode: validation.triggerSprayOnce } : {}
    });
    const completed = {
      ...pending,
      status: adapterRes.status,
      ackTimestamp: adapterRes.ackTimestamp,
      ackDetail: adapterRes.detail
    };
    this.saveCommand(completed);
    if (adapterRes.status === "ACKED" || this.state.operatingMode === "simulation" && adapterRes.status === "SENT") {
      const nextControls = { ...this.state.controls, ...validation.sanitizedPatch };
      let nextEnv = this.state.environment;
      if (validation.triggerSprayOnce) {
        nextEnv = {
          ...nextEnv,
          sprayOnceActive: true,
          sprayOnceRemainingSec: 4,
          sprayAgentMode: validation.triggerSprayOnce
        };
      }
      const nextAgent = validation.sanitizedPatch.autoControlEnabled === void 0 ? this.state.agent : { ...this.state.agent, enabled: validation.sanitizedPatch.autoControlEnabled };
      this.state = {
        ...this.state,
        controls: nextControls,
        environment: nextEnv,
        agent: withAgentEvents(
          { ...this.state, agent: nextAgent },
          [
            {
              kind: "control",
              title: `Command ACK: ${completed.actuator}`,
              detail: `${params.actor} \xB7 ${params.reason}`
            }
          ],
          now
        )
      };
      this.persist();
    }
    this.recordAudit(
      params.actor,
      params.role,
      "CONTROL_COMMAND",
      completed.actuator,
      `${params.reason} \u2192 ${completed.status}`,
      adapterRes.status === "REJECTED" || adapterRes.status === "TIMEOUT" ? "ERROR" : "SUCCESS"
    );
    this.broadcast();
    return { ok: completed.status === "ACKED" || completed.status === "SENT", command: completed };
  }
  async triggerEmergencyStop(actor, role, active, reason) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.emergencyStop = active;
    this.emergencyStopReason = active ? reason : null;
    this.emergencyStopAt = active ? now : null;
    if (active) {
      const safeShutdownControls = {
        ...this.state.controls,
        autoControlEnabled: false,
        coolingOn: false,
        heatingOn: false,
        humidifierOn: false,
        ultrasonicHumidifierOn: false,
        mistingOn: false,
        sprinklerOn: false,
        feedingPumpOn: false,
        exhaustFanOn: false,
        hepaBlowerOn: false,
        circulationFansOn: false,
        uvAirSterilizerOn: false,
        uvCavitySanitizeOn: false
      };
      const cmdId = `estop-${Date.now()}`;
      const hwRes = await this.activeAdapter().sendCommand(cmdId, safeShutdownControls);
      this.saveCommand({
        id: cmdId,
        timestamp: now,
        actor,
        role: "safety_engine",
        sourceMode: this.state.operatingMode,
        actuator: "EMERGENCY_STOP_ALL_OUTPUTS",
        requestedPatch: { ...safeShutdownControls },
        reason,
        safetyApproved: true,
        safetyNote: "Immediate deterministic emergency shutdown executed.",
        status: hwRes.status,
        ackTimestamp: hwRes.ackTimestamp,
        ackDetail: hwRes.detail
      });
      this.state = {
        ...this.state,
        controls: safeShutdownControls,
        environment: { ...this.state.environment, sprayOnceActive: false, sprayOnceRemainingSec: 0 },
        alerts: [
          {
            id: `alt-estop-${Date.now()}`,
            level: "CRITICAL",
            category: "Maintenance",
            timestamp: formatTs(),
            title: "Emergency Stop Engaged",
            description: `All chamber actuators de-energized by ${actor}. Reason: ${reason}`,
            affectedEquipment: "Master Safety Relay / E-Stop Loop",
            recommendedAction: "Inspect chamber hardware and clear E-Stop as Administrator.",
            acknowledged: false,
            resolved: false
          },
          ...this.state.alerts
        ],
        agent: withAgentEvents(
          this.state,
          [{ kind: "alert", title: "EMERGENCY STOP ENGAGED", detail: reason }],
          now
        )
      };
    } else {
      this.state = {
        ...this.state,
        agent: withAgentEvents(
          this.state,
          [{ kind: "operator", title: "Emergency Stop Cleared", detail: `Cleared by ${actor}: ${reason}` }],
          now
        )
      };
    }
    this.recordAudit(actor, role, active ? "EMERGENCY_STOP" : "EMERGENCY_RESET", "chamber-01", reason, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  async runAiDecisionCycle(triggerReason, executeIfSafe = true) {
    this.aiRunning = true;
    this.lastAiCycleMs = Date.now();
    const inputState = this.state;
    const inputTimestamp = (/* @__PURE__ */ new Date()).toISOString();
    const id = `ai-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
    try {
      const { activeBatch, stageTarget } = this.getActiveContext();
      const hardwareStatus = this.activeAdapter().getStatusSummary(
        inputState.environment,
        inputState.controls,
        inputState.hygiene,
        this.emergencyStop
      );
      const analysis = await this.ai.analyzeEnvironment(
        this.activeAiProvider,
        inputState,
        activeBatch,
        stageTarget,
        hardwareStatus
      );
      const { environment: input } = inputState;
      const logEntry = {
        id,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        inputTimestamp,
        source: inputState.operatingMode === "simulation" ? "SIMULATED" : "LIVE_DEVICE",
        provider: analysis.providerUsed,
        model: analysis.modelUsed,
        batchId: activeBatch.id,
        stageNumber: stageTarget.stage,
        stageName: stageTarget.name,
        inputReadings: {
          temperature: input.temperature,
          humidity: input.humidity,
          co2: input.co2,
          pressureDiffPa: input.pressureDiffPa,
          hepaFilterDpPa: input.hepaFilterDpPa,
          substrateMoisture: input.substrateMoisture,
          substratePh: input.substratePh,
          waterTankLevelPct: input.waterTankLevelPct,
          feedingPanLevelPct: input.feedingPanLevelPct,
          doorOpen: inputState.hygiene.doorOpen
        },
        targetRanges: {
          tempTarget: stageTarget.tempTarget,
          tempMin: stageTarget.tempMin,
          tempMax: stageTarget.tempMax,
          humidityTarget: stageTarget.humidityTarget,
          humidityMin: stageTarget.humidityMin,
          humidityMax: stageTarget.humidityMax,
          co2Target: stageTarget.co2Target,
          co2Max: stageTarget.co2Max,
          pressureDiffMinPa: stageTarget.pressureDiffMinPa
        },
        riskLevel: analysis.riskLevel,
        recommendation: analysis.recommendation,
        explanation: `${analysis.explanation} (Trigger: ${triggerReason})`,
        confidence: analysis.confidence,
        evidence: analysis.evidence,
        actionRequested: analysis.proposedAction,
        safetyStatus: "ADVISORY_ONLY",
        safetyReason: analysis.proposedAction ? "This analysis did not authorize dispatch." : "Monitoring continues.",
        hardwareAck: "NOT_APPLICABLE",
        hardwareAckMessage: "Advisory analysis only.",
        observedResult: `Readings at ${input.temperature.toFixed(1)}\xB0C, ${input.humidity.toFixed(1)}% RH, ${input.co2} ppm CO\u2082.`
      };
      if (analysis.proposedAction && inputState.operatingMode !== this.state.operatingMode) {
        logEntry.safetyReason = "The chamber source changed during analysis. Run a new analysis to dispatch a command.";
      } else if (analysis.proposedAction && executeIfSafe && this.emergencyStop) {
        logEntry.safetyStatus = "BLOCKED";
        logEntry.safetyReason = "Emergency stop is active.";
        logEntry.hardwareAckMessage = "Dispatch blocked by emergency stop.";
      } else if (analysis.proposedAction && !this.state.controls.autoControlEnabled) {
        logEntry.safetyReason = "Manual mode. The recommendation is available for operator review.";
      } else if (analysis.proposedAction && executeIfSafe) {
        logEntry.commandId = `cmd-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
        this.pendingAiDecisions.set(id, {
          ...logEntry,
          safetyStatus: "PENDING",
          safetyReason: "Validating the requested action.",
          hardwareAck: "PENDING",
          hardwareAckMessage: "Waiting for acknowledgement."
        });
        const { command } = await this.applyControlCommand({
          commandId: logEntry.commandId,
          actor: `AI (${analysis.providerUsed})`,
          role: "ai_engine",
          patch: { [analysis.proposedAction.actuator]: analysis.proposedAction.targetValue },
          reason: analysis.proposedAction.reason
        });
        logEntry.safetyStatus = command.safetyApproved ? "APPROVED" : "BLOCKED";
        logEntry.safetyReason = command.safetyNote;
        logEntry.hardwareAckMessage = command.ackDetail;
        if (command.status === "ACKED") {
          logEntry.hardwareAck = command.sourceMode === "simulation" ? "SIMULATED_ACK" : "HARDWARE_ACKED";
          logEntry.observedResult = `Command acknowledged. Reviewing chamber feedback.`;
        } else {
          logEntry.hardwareAck = command.status === "TIMEOUT" || command.status === "REJECTED" ? command.status : "PENDING";
          logEntry.observedResult = command.ackDetail;
        }
      }
      this.saveAiDecision(logEntry);
      return logEntry;
    } finally {
      this.pendingAiDecisions.delete(id);
      this.aiRunning = false;
      this.broadcast();
    }
  }
  async chatWithAi(question) {
    const { activeBatch, stageTarget } = this.getActiveContext();
    const hardwareStatus = this.activeAdapter().getStatusSummary(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.emergencyStop
    );
    return this.ai.answerChamberQuestion({
      question,
      preferredProvider: this.activeAiProvider,
      state: this.state,
      batch: activeBatch,
      stage: stageTarget,
      hardwareStatus,
      recentDecisions: this.cachedAiDecisions.slice(0, 10),
      recentCommands: this.cachedCommands.slice(0, 10),
      inventory: this.cachedInventory,
      feedingHistory: this.cachedFeedingHistory.slice(0, 10)
    });
  }
  setOperatingMode(mode, actor, role) {
    this.state = {
      ...this.state,
      operatingMode: mode,
      telemetryHistory: mode === this.state.operatingMode ? this.state.telemetryHistory : [],
      agent: withAgentEvents(
        this.state,
        [
          {
            kind: "operator",
            title: `Mode switched to ${mode === "simulation" ? "DIGITAL TWIN STREAM" : "REAL HARDWARE"}`,
            detail: `Changed by ${actor}`
          }
        ],
        (/* @__PURE__ */ new Date()).toISOString()
      )
    };
    this.recordAudit(actor, role, "SET_MODE", "operatingMode", mode, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  setChamberModel(model, actor, role) {
    this.state = normalizeTrayAssignments({
      ...this.state,
      viewport: { ...this.state.viewport, chamberModel: model, selectedObject3D: null }
    });
    this.recordAudit(actor, role, "SET_CHAMBER_MODEL", "viewport", model, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  setAmbientProfile(profile, actor, role) {
    this.state = { ...this.state, ambientProfile: profile };
    this.recordAudit(actor, role, "SET_AMBIENT_PROFILE", "ambientProfile", profile, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  setAiConfig(params) {
    if (params.provider) this.activeAiProvider = params.provider;
    if (typeof params.autoAiOrchestration === "boolean") {
      this.autoAiOrchestration = params.autoAiOrchestration;
    }
    this.recordAudit(
      params.actor,
      params.role,
      "AI_CONFIG_UPDATE",
      "ai_orchestrator",
      `provider=${this.activeAiProvider}, auto=${this.autoAiOrchestration}`,
      "SUCCESS"
    );
    this.persist();
    this.broadcast();
  }
  async applyScenario(scenario, actor, role) {
    if (this.state.operatingMode !== "simulation") {
      throw new Error("Condition profiles can only be applied while Digital Twin mode is active.");
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const ts = formatTs();
    const titles = {
      nominal: "Restore nominal AI targets",
      door_breach: "Door Access Alert (Pressure Loss)",
      hepa_degraded: "HEPA \u0394P Load Warning",
      water_low: "Low Reservoir Level Alert",
      humidity_low: "Condition Profile: Low Humidity Recovery (68% RH)",
      co2_spike: "Condition Profile: Elevated CO\u2082 Recovery (1,950 ppm)",
      temp_high: "Condition Profile: Thermal Spike Recovery (31.8 \xB0C)"
    };
    const nextAgent = withAgentEvents(
      this.state,
      [{ kind: "scenario", title: titles[scenario], detail: `Triggered by ${actor}` }],
      now
    );
    if (scenario === "nominal") {
      const fresh = createInitialSimulationState();
      this.emergencyStop = false;
      this.emergencyStopReason = null;
      this.emergencyStopAt = null;
      this.state = {
        ...this.state,
        agent: nextAgent,
        ambientProfile: "cleanroom_ac",
        environment: fresh.environment,
        controls: { ...fresh.controls, autoControlEnabled: true },
        hygiene: { ...this.state.hygiene, doorOpen: false, doorOpenSinceSec: 0 },
        viewport: { ...this.state.viewport, cutawayMode: false, explodedMode: false, showAirflow: true }
      };
    } else if (scenario === "humidity_low") {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: {
          ...this.state.environment,
          humidity: 68,
          waterTankLevelPct: Math.max(this.state.environment.waterTankLevelPct, 65)
        },
        controls: { ...this.state.controls, ultrasonicHumidifierOn: false, humidifierOn: false, mistingOn: false }
      };
    } else if (scenario === "co2_spike") {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: { ...this.state.environment, co2: 1950 },
        controls: { ...this.state.controls, exhaustFanOn: false, freshAirInletPct: 22 }
      };
    } else if (scenario === "temp_high") {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: { ...this.state.environment, temperature: 31.8 },
        controls: { ...this.state.controls, coolingOn: false, heatingOn: false }
      };
    } else if (scenario === "door_breach") {
      const doorEvent = {
        id: `door-event-${Date.now()}`,
        timestamp: ts,
        action: "Unauthorized Access",
        operator: "Chamber Access Sensor (Door Reed)",
        authorized: false,
        note: "Double-gasket door opened without airlock badge; positive pressure collapsed."
      };
      this.state = {
        ...this.state,
        agent: nextAgent,
        hygiene: {
          ...this.state.hygiene,
          doorOpen: true,
          doorOpenSinceSec: 34,
          lastDoorEventAt: ts,
          unauthorizedAccessCount: this.state.hygiene.unauthorizedAccessCount + 1,
          doorEvents: [doorEvent, ...this.state.hygiene.doorEvents].slice(0, 30)
        },
        environment: { ...this.state.environment, pressureDiffPa: 0.6 },
        viewport: { ...this.state.viewport, cameraPreset: "door_airlock", showContaminationOverlay: true }
      };
    } else if (scenario === "water_low") {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: { ...this.state.environment, waterTankLevelPct: 1 }
      };
    } else if (scenario === "hepa_degraded") {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: {
          ...this.state.environment,
          hepaStatus: "Degraded",
          hepaEfficiencyPct: 79,
          hepaFilterDpPa: 230,
          inletCondition: "Dust Buildup",
          hepaHoursUsed: 2460,
          pressureDiffPa: 4.8
        },
        viewport: { ...this.state.viewport, cameraPreset: "hepa_unit", showContaminationOverlay: true }
      };
    }
    this.recordAudit(actor, role, "RUN_SCENARIO", scenario, titles[scenario], "SUCCESS");
    this.persist();
    this.broadcast();
    if (scenario !== "nominal" && this.autoAiOrchestration) {
      await this.runAiDecisionCycle(`Scenario: ${titles[scenario]}`, true);
    }
  }
  toggleDoor(actor, role) {
    const opening = !this.state.hygiene.doorOpen;
    const ts = formatTs();
    const newEvent = {
      id: `door-${Date.now()}`,
      timestamp: ts,
      action: opening ? "Opened" : "Closed",
      operator: actor,
      durationSec: opening ? void 0 : Math.max(1, this.state.hygiene.doorOpenSinceSec),
      authorized: true,
      note: opening ? "Authorized chamber entry via airlock access pad." : `Door sealed after ${Math.max(1, this.state.hygiene.doorOpenSinceSec)}s.`
    };
    this.state = {
      ...this.state,
      hygiene: {
        ...this.state.hygiene,
        doorOpen: opening,
        doorOpenSinceSec: opening ? 1 : 0,
        lastDoorEventAt: ts,
        doorEvents: [newEvent, ...this.state.hygiene.doorEvents].slice(0, 30)
      }
    };
    this.recordAudit(actor, role, opening ? "DOOR_OPEN" : "DOOR_CLOSE", "airlock-door", newEvent.note, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  refillReservoir(target, actor, role) {
    if (target === "water") {
      this.state = {
        ...this.state,
        environment: { ...this.state.environment, waterTankLevelPct: 100 }
      };
    } else {
      this.state = {
        ...this.state,
        environment: { ...this.state.environment, feedingPanLevelPct: 100 }
      };
    }
    this.recordAudit(actor, role, "REFILL_RESERVOIR", target, "Refilled to 100%", "SUCCESS");
    this.persist();
    this.broadcast();
  }
  // Production & batch operations
  setActiveBatch(batchId, actor, role) {
    const found = this.state.batches.find((b) => b.id === batchId);
    if (!found) throw new Error(`Batch ${batchId} not found.`);
    if (!isAssigned(found, this.state.viewport.chamberModel)) throw new Error("This batch has no tray in the current chamber.");
    const target = getStageTarget(this.state.speciesProfiles[found.speciesId], found.stage);
    this.state = {
      ...this.state,
      activeBatchId: batchId,
      selectedSpeciesId: found.speciesId,
      controls: {
        ...this.state.controls,
        tempSetpoint: target.tempTarget,
        humidityTarget: target.humidityTarget,
        co2TargetPpm: target.co2Target
      }
    };
    this.recordAudit(actor, role, "SELECT_BATCH", batchId, found.name, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  setBatchProgress(batchId, progress, actor, role) {
    const clamped = Math.max(0, Math.min(100, Math.round(progress)));
    const prevBatch = this.state.batches.find((b) => b.id === batchId);
    let stageObjChanged = null;
    const nextBatches = this.state.batches.map((b) => {
      if (b.id !== batchId) return b;
      const stageObj = getStageFromProgress(clamped, this.state.speciesProfiles[b.speciesId].stages);
      if (b.id === this.state.activeBatchId && prevBatch && stageObj.stage !== prevBatch.stage) {
        stageObjChanged = stageObj;
      }
      return {
        ...b,
        growthProgress: clamped,
        stage: stageObj.stage,
        harvested: clamped >= 98 ? b.harvested : false
      };
    });
    const nextControls = stageObjChanged && !this.emergencyStop ? {
      ...this.state.controls,
      tempSetpoint: stageObjChanged.tempTarget,
      humidityTarget: stageObjChanged.humidityTarget,
      co2TargetPpm: stageObjChanged.co2Target
    } : this.state.controls;
    this.state = { ...this.state, batches: nextBatches, controls: nextControls };
    this.recordAudit(actor, role, "SET_BATCH_PROGRESS", batchId, `Progress=${clamped}%`, "SUCCESS");
    this.persist();
    this.broadcast();
    if (stageObjChanged && this.autoAiOrchestration && !this.aiRunning) {
      const targetStage = stageObjChanged;
      void this.runAiDecisionCycle(`Production Stage -> ${targetStage.shortName}`, true);
    }
  }
  togglePlayGrowth(playing, speed) {
    this.state = {
      ...this.state,
      isPlayingGrowth: typeof playing === "boolean" ? playing : !this.state.isPlayingGrowth,
      growthSpeed: typeof speed === "number" ? speed : this.state.growthSpeed
    };
    this.persist();
    this.broadcast();
  }
  createBatch(params, actor, role) {
    if (!isTrayIndex(params.rackIndex, this.state.viewport.chamberModel)) throw new Error("Select a tray in the current chamber.");
    const id = `UHB-2026-${String(this.state.batches.length + 1).padStart(2, "0")}`;
    const profile = this.state.speciesProfiles[params.speciesId];
    const newBatch = {
      id,
      name: params.name,
      speciesId: params.speciesId,
      rackIndex: params.rackIndex,
      blockCount: params.blockCount,
      cultivationDate: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
      substrateType: params.substrateType,
      substrateQuantityKg: params.substrateQuantityKg,
      substrateMoisturePct: params.substrateMoisturePct,
      supplementType: params.supplementType,
      supplementQuantityKg: params.supplementQuantityKg,
      pasteurizationStatus: params.pasteurizationStatus,
      growthProgress: 5,
      stage: 1,
      estimatedYieldKg: round1(params.blockCount * profile.typicalYieldPerBlockKg),
      harvestedYieldKg: 0,
      harvested: false,
      contaminationStatus: "Normal",
      isolated: false,
      detectedAbnormalities: [],
      inspectionNotes: "Batch logged into shared ecosystem register.",
      correctiveActions: "Monitor stage targets and HEPA pressure.",
      finalInspectionResult: "Normal appearance",
      inspectionHistory: [
        {
          id: `bi-init-${Date.now()}`,
          timestamp: formatTs(),
          inspector: actor,
          abnormality: "None",
          verdict: "Normal appearance",
          notes: `Prepared with ${params.substrateType}.`,
          correctiveAction: "Begin stage 1 monitoring."
        }
      ],
      waterUsedLiters: round1(params.substrateQuantityKg * 0.45)
    };
    this.state = {
      ...this.state,
      activeBatchId: id,
      selectedSpeciesId: params.speciesId,
      batches: [newBatch, ...this.state.batches]
    };
    this.recordAudit(actor, role, "CREATE_BATCH", id, params.name, "SUCCESS");
    this.persist();
    this.broadcast();
    return newBatch;
  }
  toggleBatchIsolation(batchId, actor, role, reason) {
    const target = this.state.batches.find((b) => b.id === batchId);
    if (!target) throw new Error("Batch not found.");
    const isolating = !target.isolated;
    const ts = formatTs();
    const nextBatches = this.state.batches.map(
      (b) => b.id === batchId ? {
        ...b,
        isolated: isolating,
        contaminationStatus: isolating ? "Isolated" : "Normal",
        correctiveActions: isolating ? reason || "Isolated from normal production tracking." : "Returned to production tracking."
      } : b
    );
    this.state = {
      ...this.state,
      batches: nextBatches,
      alerts: [
        {
          id: `alt-iso-${Date.now()}`,
          level: isolating ? "WARNING" : "INFO",
          category: "Hygiene",
          timestamp: ts,
          title: isolating ? `Batch ${batchId} Isolated` : `Batch ${batchId} Released`,
          description: isolating ? `${target.name} isolated for biosecurity review.` : `${target.name} returned to standard tracking.`,
          affectedEquipment: `Shelf Level ${target.rackIndex + 1}`,
          affectedBatchId: batchId,
          highlightTarget3D: `rack-${target.rackIndex}`,
          recommendedAction: isolating ? "Keep tray sealed during removal." : "Resume standard checks.",
          acknowledged: false,
          resolved: !isolating
        },
        ...this.state.alerts
      ]
    };
    this.recordAudit(actor, role, isolating ? "ISOLATE_BATCH" : "RELEASE_BATCH", batchId, reason ?? "", "SUCCESS");
    this.persist();
    this.broadcast();
  }
  harvestBatch(batchId, qualityGrade, actor, role) {
    const batch = this.state.batches.find((b) => b.id === batchId);
    if (!batch || batch.isolated || batch.harvested) {
      throw new Error("Batch cannot be harvested in its current state.");
    }
    const profile = this.state.speciesProfiles[batch.speciesId];
    const actualYield = computeDeterministicHarvestWeight(batch);
    const drySub = Math.max(1, batch.substrateQuantityKg * (1 - batch.substrateMoisturePct / 100));
    const bioEff = calculateBiologicalEfficiency(actualYield, drySub);
    const record = {
      id: `harv-${Date.now()}`,
      date: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
      batchId,
      speciesName: profile.commonName,
      flushNumber: this.state.harvestRecords.filter((h) => h.batchId === batchId).length + 1,
      weightKg: actualYield,
      biologicalEfficiencyPct: bioEff,
      qualityGrade,
      notes: `Harvested at ${batch.growthProgress}% by ${actor}.`
    };
    this.state = {
      ...this.state,
      batches: this.state.batches.map(
        (b) => b.id === batchId ? { ...b, growthProgress: 100, stage: 7, harvested: true, harvestedYieldKg: actualYield } : b
      ),
      harvestRecords: [record, ...this.state.harvestRecords]
    };
    this.recordAudit(actor, role, "HARVEST_BATCH", batchId, `${actualYield} kg (${qualityGrade})`, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  updateStageTarget(speciesId, stageId, patch, actor, role) {
    const profile = this.state.speciesProfiles[speciesId];
    if (!profile) throw new Error("Species not found.");
    const nextStages = profile.stages.map((s) => s.stage === stageId ? { ...s, ...patch } : s);
    this.state = {
      ...this.state,
      speciesProfiles: {
        ...this.state.speciesProfiles,
        [speciesId]: { ...profile, stages: nextStages }
      }
    };
    this.recordAudit(actor, role, "UPDATE_STAGE_TARGET", `${speciesId}:stage-${stageId}`, JSON.stringify(patch), "SUCCESS");
    this.persist();
    this.broadcast();
  }
  // Nutrition & calibrated feeding (human-approved only)
  async dispenseNutrient(params) {
    const batch = this.state.batches.find((entry) => entry.id === params.batchId);
    if (!batch || !isAssigned(batch, this.state.viewport.chamberModel)) {
      return { ok: false, message: "Select a batch assigned to a tray in the current chamber." };
    }
    const items = this.cachedInventory;
    const item = items.find((i) => i.id === params.nutrientId);
    if (!item) {
      return { ok: false, message: "Selected nutrient inventory item does not exist." };
    }
    const ctx = this.getSafetyContext();
    const check = validateNutrientDispense({
      humanApproved: params.humanApproved,
      actorRole: params.role,
      quantity: params.quantity,
      unit: item.unit,
      availableStock: item.quantity,
      ctx
    });
    if (!check.approved) {
      this.recordAudit(params.actor, params.role, "NUTRIENT_DISPENSE", item.name, check.reason, "BLOCKED");
      return { ok: false, message: check.reason };
    }
    const cmdId = `feed-${Date.now()}`;
    const hwRes = await this.activeAdapter().sendCommand(cmdId, { feedingPumpOn: true });
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.saveCommand({
      id: cmdId,
      timestamp: now,
      actor: params.actor,
      role: params.role,
      sourceMode: this.state.operatingMode,
      actuator: "feedingPumpOn (Human-Approved Nutrient Dose)",
      requestedPatch: { nutrientId: item.id, quantity: params.quantity, unit: item.unit },
      reason: params.notes || `Approved dose of ${params.quantity} ${item.unit} ${item.name}`,
      safetyApproved: true,
      safetyNote: check.reason,
      status: hwRes.status,
      ackTimestamp: hwRes.ackTimestamp,
      ackDetail: hwRes.detail
    });
    if (hwRes.status !== "ACKED" && hwRes.status !== "SENT") {
      return { ok: false, message: hwRes.detail };
    }
    const updatedItem = {
      ...item,
      quantity: round1(Math.max(0, item.quantity - params.quantity)),
      lastUpdated: now.slice(0, 10)
    };
    this.saveNutrientItem(updatedItem);
    const historyEntry = {
      id: `fh-${Date.now()}`,
      timestamp: now,
      batchId: params.batchId,
      nutrientId: item.id,
      nutrientName: item.name,
      quantity: params.quantity,
      unit: item.unit,
      mode: this.state.operatingMode === "simulation" ? "SIMULATED_DISPENSE" : "HUMAN_APPROVED_COMMAND",
      approvedBy: params.actor,
      safetyInterlockChecked: true,
      hardwareAck: hwRes.detail,
      substratePhBefore: this.state.environment.substratePh,
      substrateMoistureBefore: this.state.environment.substrateMoisture,
      notes: params.notes
    };
    this.saveFeedingHistory(historyEntry);
    this.state = {
      ...this.state,
      controls: { ...this.state.controls, feedingPumpOn: true },
      environment: {
        ...this.state.environment,
        feedingValveOpen: true,
        nitrogenMgKg: round1(Math.min(260, this.state.environment.nitrogenMgKg + 6)),
        phosphorusMgKg: round1(Math.min(120, this.state.environment.phosphorusMgKg + 3)),
        potassiumMgKg: round1(Math.min(220, this.state.environment.potassiumMgKg + 4))
      },
      agent: withAgentEvents(
        this.state,
        [
          {
            kind: "operator",
            title: `Human-Approved Nutrient Dose (${params.quantity} ${item.unit})`,
            detail: `${item.name} \u2192 ${params.batchId} \xB7 ${hwRes.detail}`
          }
        ],
        now
      )
    };
    this.recordAudit(
      params.actor,
      params.role,
      "NUTRIENT_DISPENSE",
      `${params.batchId}:${item.name}`,
      `${params.quantity} ${item.unit} (${historyEntry.mode})`,
      "SUCCESS"
    );
    this.persist();
    this.broadcast();
    return { ok: true, message: hwRes.detail, entry: historyEntry };
  }
  recordInspection(params, actor, role) {
    const ts = formatTs();
    const safeVerdict = params.verdict === "Confirmed by human inspection" && !params.confirmedByHuman ? "Requires manual inspection" : params.verdict;
    const nextBatches = this.state.batches.map(
      (b) => b.id === params.batchId ? applyInspectionToBatch(b, {
        inspector: params.inspectorName,
        abnormality: params.indicator,
        verdict: safeVerdict,
        notes: params.notes,
        correctiveAction: params.correctiveAction,
        isHumanConfirmed: params.confirmedByHuman,
        timestamp: ts
      }) : b
    );
    const newRecord = {
      id: `vi-${Date.now()}`,
      timestamp: ts,
      cameraId: params.cameraId,
      batchId: params.batchId,
      rackLabel: params.rackLabel,
      indicator: params.indicator,
      verdict: safeVerdict,
      source: params.confirmedByHuman ? "Operator Direct Inspection" : "Simulated IP Camera Feed (Manual Review)",
      inspectorName: params.inspectorName,
      notes: params.notes,
      confirmedByHuman: params.confirmedByHuman
    };
    this.state = {
      ...this.state,
      batches: nextBatches,
      visualInspections: [newRecord, ...this.state.visualInspections]
    };
    this.recordAudit(actor, role, "VISUAL_INSPECTION", params.batchId, `${safeVerdict} (${params.indicator})`, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  acknowledgeAlert(alertId, actor, role) {
    const ts = formatTs();
    this.state = {
      ...this.state,
      alerts: this.state.alerts.map(
        (a) => a.id === alertId ? { ...a, acknowledged: true, acknowledgedAt: ts } : a
      )
    };
    this.recordAudit(actor, role, "ACK_ALERT", alertId, "Alert acknowledged", "SUCCESS");
    this.persist();
    this.broadcast();
  }
  resolveAlert(alertId, note, actor, role) {
    const ts = formatTs();
    this.state = {
      ...this.state,
      alerts: this.state.alerts.map(
        (a) => a.id === alertId && !a.id.startsWith("rule-") ? {
          ...a,
          acknowledged: true,
          acknowledgedAt: a.acknowledgedAt ?? ts,
          resolved: true,
          resolvedAt: ts,
          resolutionNote: note || "Resolved by operator."
        } : a
      )
    };
    this.recordAudit(actor, role, "RESOLVE_ALERT", alertId, note, "SUCCESS");
    this.persist();
    this.broadcast();
  }
  updateViewport(patch) {
    this.state = {
      ...this.state,
      viewport: { ...this.state.viewport, ...patch }
    };
    this.persist();
    this.broadcast();
  }
  applyRealDevicePacket(packet) {
    this.state = {
      ...this.state,
      telemetryHistory: this.state.operatingMode === "real_device" ? [
        ...this.state.telemetryHistory.slice(-47),
        {
          time: new Date(packet.timestamp).toLocaleTimeString(),
          timestamp: packet.timestamp,
          temperature: packet.temperatureC,
          humidity: packet.humidityPct,
          co2: packet.co2Ppm,
          pressureDiffPa: packet.pressureDiffPa,
          waterLiters: this.state.environment.waterConsumedLiters
        }
      ] : this.state.telemetryHistory,
      environment: {
        ...this.state.environment,
        temperature: round1(packet.temperatureC),
        humidity: round1(packet.humidityPct),
        co2: Math.round(packet.co2Ppm),
        pressureDiffPa: round1(packet.pressureDiffPa),
        airflowM3h: Math.round(packet.airflowM3h),
        waterTankLevelPct: round1(packet.waterLevelPct),
        hepaFilterDpPa: packet.hepaFilterDpPa ?? this.state.environment.hepaFilterDpPa,
        substrateMoisture: packet.substrateMoisture ?? this.state.environment.substrateMoisture,
        substratePh: packet.substratePh ?? this.state.environment.substratePh,
        feedingPanLevelPct: packet.feedingPanLevelPct ?? this.state.environment.feedingPanLevelPct
      },
      controls: packet.actuatorStates ? { ...this.state.controls, ...packet.actuatorStates } : this.state.controls,
      hygiene: {
        ...this.state.hygiene,
        doorOpen: !packet.doorClosed
      },
      deviceConfig: {
        ...this.state.deviceConfig,
        connected: true,
        lastHeartbeat: packet.timestamp
      }
    };
    this.db.insertTelemetrySample({
      timestamp: packet.timestamp,
      source: "LIVE_DEVICE",
      deviceId: packet.deviceId,
      temperatureC: packet.temperatureC,
      humidityPct: packet.humidityPct,
      co2Ppm: packet.co2Ppm,
      pressureDiffPa: packet.pressureDiffPa,
      hepaDpPa: packet.hepaFilterDpPa ?? this.state.environment.hepaFilterDpPa,
      airflowM3h: packet.airflowM3h,
      substrateMoisture: packet.substrateMoisture ?? this.state.environment.substrateMoisture,
      substratePh: packet.substratePh ?? this.state.environment.substratePh,
      waterLevelPct: packet.waterLevelPct,
      doorOpen: !packet.doorClosed
    });
    this.persist();
    this.broadcast();
  }
  handleHardwareAck(ack) {
    const existing = this.cachedCommands.find((c) => c.id === ack.commandId) ?? this.db.listCommands(100).find((c) => c.id === ack.commandId);
    if (existing) {
      this.saveCommand({
        ...existing,
        status: ack.accepted ? "ACKED" : "REJECTED",
        ackTimestamp: ack.timestamp,
        ackDetail: ack.message
      });
    }
    this.broadcast();
  }
};

// server/showcase.ts
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
var WINDOW_SECONDS = 45;
var STEADY_SECONDS = 5;
var DOOR_SECONDS = 18;
var RUN_LIMIT = 8;
var RUN_TTL = 15 * 6e4;
var ACTOR = "Showcase simulator";
function createSimulator() {
  const db = new EcosystemDatabase(":memory:");
  const initial = createInitialSimulationState();
  db.setKv("simulation_state", {
    ...initial,
    simTimeSec: 0,
    isPlayingGrowth: false,
    alerts: [],
    visualInspections: [],
    telemetryHistory: [],
    dataLogger: [],
    batches: initial.batches.map((batch) => ({ ...batch, contaminationStatus: "Normal", detectedAbnormalities: [] }))
  });
  db.setKv("ecosystem_flags", { activeAiProvider: "local_deterministic", autoAiOrchestration: false });
  const manager = new EcosystemManager(db, { isolatedSimulation: true });
  return { manager, close() {
    manager.stop();
    db.close();
  } };
}
function score(samples, waterBefore, recipe) {
  let inRange = 0;
  let streak = 0;
  let recoverySeconds = null;
  let humidifierSeconds = 0;
  let heatingSeconds = 0;
  let coolingSeconds = 0;
  let exhaustSeconds = 0;
  for (const [index, sample] of samples.entries()) {
    const { environment, controls } = sample.simulationState;
    const within = environment.humidity >= recipe.humidityMin && environment.humidity <= recipe.humidityMax;
    if (within) inRange++;
    streak = within ? streak + 1 : 0;
    if (streak >= recipe.steadySeconds && recoverySeconds === null) recoverySeconds = index + 1;
    if (controls.ultrasonicHumidifierOn || controls.humidifierOn || controls.mistingOn) humidifierSeconds++;
    if (controls.heatingOn) heatingSeconds++;
    if (controls.coolingOn) coolingSeconds++;
    if (controls.exhaustFanOn) exhaustSeconds++;
  }
  const last = samples.at(-1)?.simulationState.environment.waterConsumedLiters ?? waterBefore;
  return {
    recoverySeconds,
    inRangePercent: 100 * inRange / samples.length,
    waterLiters: Math.max(0, last - waterBefore),
    humidifierSeconds,
    heatingSeconds,
    coolingSeconds,
    exhaustSeconds
  };
}
var ShowcaseService = class {
  constructor(tickDelayMs = 420) {
    this.tickDelayMs = tickDelayMs;
    this.sessions = /* @__PURE__ */ new Map();
    this.stopSignal = new AbortController();
  }
  start() {
    const now = Date.now();
    for (const session2 of this.sessions.values()) {
      if (session2.status !== "running" && now - session2.touched > RUN_TTL) this.sessions.delete(session2.id);
    }
    if (this.sessions.size >= RUN_LIMIT) {
      const finished = [...this.sessions.values()].filter((entry) => entry.status !== "running").sort((a, b) => a.touched - b.touched);
      if (!finished.length) return null;
      this.sessions.delete(finished[0].id);
    }
    const ai = createSimulator();
    const initial = ai.manager.getSnapshot();
    const batch = activeTrayBatch(initial.simulationState);
    const target = getStageTarget(initial.simulationState.speciesProfiles[batch.speciesId], batch.stage);
    const session = {
      id: randomUUID(),
      status: "running",
      initial,
      frames: [],
      touched: now,
      recipe: {
        name: target.shortName,
        humidityMin: target.humidityMin,
        humidityMax: target.humidityMax,
        steadySeconds: STEADY_SECONDS,
        windowSeconds: WINDOW_SECONDS
      }
    };
    this.sessions.set(session.id, session);
    session.work = this.run(session, ai).catch(() => {
      session.status = "failed";
      session.error = "The simulator could not finish this run.";
    }).finally(() => {
      session.touched = Date.now();
    });
    return this.update(session, 0, true);
  }
  read(id, after) {
    const session = this.sessions.get(id);
    return session && this.update(session, after, false);
  }
  async waitFor(id) {
    const session = this.sessions.get(id);
    if (!session) return void 0;
    await session.work;
    return this.update(session, 0, true);
  }
  async close() {
    this.stopSignal.abort();
    await Promise.all([...this.sessions.values()].map((session) => session.work));
    this.sessions.clear();
  }
  update(session, after, includeInitial) {
    session.touched = Date.now();
    return {
      id: session.id,
      status: session.status,
      cursor: session.frames.length,
      frames: session.frames.slice(after),
      initial: includeInitial ? session.initial : void 0,
      recipe: session.recipe,
      scores: session.scores,
      error: session.error
    };
  }
  async run(session, ai) {
    let baseline2;
    let door;
    const tick = () => delay(this.tickDelayMs, void 0, { signal: this.stopSignal.signal });
    const record = (scene, snapshot, event) => {
      const { simulationState: state, aiDecisionLogs, commandHistory } = snapshot;
      const decision = aiDecisionLogs[0];
      session.frames.push({
        scene,
        elapsed: state.simTimeSec,
        timestamp: snapshot.serverTimestamp,
        environment: state.environment,
        controls: state.controls,
        doorOpen: state.hygiene.doorOpen,
        doorOpenSinceSec: state.hygiene.doorOpenSinceSec,
        shelves: snapshot.shelfReadings,
        alerts: state.alerts.slice(0, 12),
        decision,
        command: decision?.commandId ? commandHistory.find((entry) => entry.id === decision.commandId) : void 0,
        event
      });
    };
    try {
      baseline2 = createSimulator();
      record("humidity", session.initial, "Nominal four-tray chamber");
      await tick();
      await Promise.all([
        baseline2.manager.applyScenario("humidity_low", ACTOR, "operator"),
        ai.manager.applyScenario("humidity_low", ACTOR, "operator")
      ]);
      const aiStart = ai.manager.getSnapshot();
      const baselineStart = baseline2.manager.getSnapshot();
      record("humidity", aiStart, "Humidity drops to 68% RH");
      await tick();
      const stopRecording = ai.manager.subscribe((snapshot) => record("humidity", snapshot));
      try {
        await Promise.all([
          baseline2.manager.runAiDecisionCycle("Showcase humidity drop", false),
          ai.manager.runAiDecisionCycle("Showcase humidity drop", true)
        ]);
      } finally {
        stopRecording();
      }
      const samples = { baseline: [], ai: [] };
      for (let sec = 1; sec <= WINDOW_SECONDS; sec++) {
        await tick();
        baseline2.manager.stepSimulation();
        ai.manager.stepSimulation();
        samples.baseline.push(baseline2.manager.getSnapshot());
        const snapshot = ai.manager.getSnapshot();
        samples.ai.push(snapshot);
        record("humidity", snapshot);
      }
      session.scores = {
        baseline: score(samples.baseline, baselineStart.simulationState.environment.waterConsumedLiters, session.recipe),
        ai: score(samples.ai, aiStart.simulationState.environment.waterConsumedLiters, session.recipe)
      };
      door = createSimulator();
      await door.manager.applyScenario("door_breach", ACTOR, "operator");
      door.manager.stepSimulation();
      await door.manager.runAiDecisionCycle("Showcase door breach", true);
      record("door", door.manager.getSnapshot(), "Door open \xB7 climate outputs held");
      for (let sec = 2; sec <= DOOR_SECONDS; sec++) {
        await tick();
        if (sec === 9) door.manager.toggleDoor("Simulated operator", "operator");
        door.manager.stepSimulation();
        record("door", door.manager.getSnapshot(), sec === 9 ? "Simulated operator closes the door" : void 0);
      }
      session.status = "complete";
    } finally {
      door?.close();
      baseline2?.close();
      ai.close();
    }
  }
};

// server/security.ts
import crypto2 from "node:crypto";
var ROLE_RANK = {
  viewer: 1,
  operator: 2,
  administrator: 3
};
var cachedSecret = null;
function getSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!cachedSecret) {
    if (process.env.VERCEL === "1" || process.env.DATABASE_URL) {
      const seed = process.env.DATABASE_URL || process.env.VERCEL_URL || "uh-vercel-showcase-session";
      cachedSecret = crypto2.createHash("sha256").update(`uh-session:${seed}`).digest("hex");
    } else {
      cachedSecret = crypto2.randomBytes(32).toString("hex");
    }
  }
  return cachedSecret;
}
function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function base64UrlDecode(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  return Buffer.from(padded, "base64").toString("utf8");
}
function issueAuthSession(username, displayName, role, ttlHours = 12) {
  const expiresAt = new Date(Date.now() + ttlHours * 36e5).toISOString();
  const payload = base64UrlEncode(
    JSON.stringify({ username, displayName, role, expiresAt, nonce: crypto2.randomUUID() })
  );
  const sig = base64UrlEncode(
    crypto2.createHmac("sha256", getSessionSecret()).update(payload).digest()
  );
  return {
    token: `${payload}.${sig}`,
    username,
    displayName,
    role,
    expiresAt
  };
}
function verifySessionToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".", 2);
  const expectedSig = base64UrlEncode(
    crypto2.createHmac("sha256", getSessionSecret()).update(payload).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto2.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(payload));
    if (!parsed.username || !parsed.role || !parsed.expiresAt) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}
function authenticateCredentials(username, password) {
  const adminUser = process.env.DEMO_ADMIN_USER || "admin";
  const adminPass = process.env.DEMO_ADMIN_PASS || "admin123";
  const opUser = process.env.DEMO_OPERATOR_USER || "operator";
  const opPass = process.env.DEMO_OPERATOR_PASS || "operator123";
  if (username === adminUser && password === adminPass) {
    return {
      username: adminUser,
      displayName: "Lead Automation Engineer",
      role: "administrator",
      expiresAt: ""
    };
  }
  if (username === opUser && password === opPass) {
    return {
      username: opUser,
      displayName: "Cultivation Operator",
      role: "operator",
      expiresAt: ""
    };
  }
  if (username === "viewer" && password === "viewer123") {
    return {
      username: "viewer",
      displayName: "Read-Only Observer",
      role: "viewer",
      expiresAt: ""
    };
  }
  return null;
}
function extractAuth(req, _res, next) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : void 0;
  const session = verifySessionToken(token);
  if (session) {
    req.auth = session;
  }
  next();
}
function requireRole(minRole) {
  return (req, res, next) => {
    if (!req.auth) {
      res.status(401).json({
        error: "Authentication required. Sign in as Operator or Administrator."
      });
      return;
    }
    if (ROLE_RANK[req.auth.role] < ROLE_RANK[minRole]) {
      res.status(403).json({
        error: `Insufficient role permissions (${req.auth.role}). Requires ${minRole} or higher.`
      });
      return;
    }
    next();
  };
}
function verifyRaspberryPiSecret(req) {
  const configured = process.env.PI_SHARED_SECRET?.trim();
  if (!configured) return true;
  const provided = req.headers["x-pi-secret"];
  if (typeof provided !== "string") return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(configured);
  return a.length === b.length && crypto2.timingSafeEqual(a, b);
}
function createRateLimiter(maxRequests, windowMs) {
  const hits = /* @__PURE__ */ new Map();
  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || "local";
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: "Rate limit exceeded. Please wait briefly before retrying."
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

// server/app.ts
async function createEcosystemServer(options) {
  const isServerless = Boolean(options?.serverless || process.env.VERCEL === "1");
  const configuredDatabaseUrl = options?.databaseUrl?.trim() || process.env.DATABASE_URL?.trim();
  const dbTarget = options?.databaseUrl?.trim() ? { databaseUrl: options.databaseUrl.trim() } : options?.dbPath ? { dbFilePath: options.dbPath } : configuredDatabaseUrl ? { databaseUrl: configuredDatabaseUrl } : isServerless ? { dbFilePath: ":memory:" } : { dbFilePath: path2.resolve(process.cwd(), "data", "chamber_ecosystem.db") };
  const distDir = options?.distDir ?? path2.resolve(process.cwd(), "dist");
  const db = new EcosystemDatabase(dbTarget);
  try {
    await db.init();
  } catch (err) {
    await db.close();
    throw err;
  }
  const manager = new EcosystemManager(db, { serverless: isServerless });
  const showcase = new ShowcaseService(
    options?.showcaseTickDelayMs ?? (isServerless ? 0 : void 0)
  );
  if (!isServerless && options?.startLoop !== false) {
    manager.start();
  }
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    next();
  });
  app.use("/api", createRateLimiter(300, 6e4));
  app.use("/api", extractAuth);
  let lastServerlessTickMs = Date.now();
  if (isServerless) {
    app.use("/api", async (req, res, next) => {
      if (req.path.startsWith("/auth/")) {
        next();
        return;
      }
      try {
        await db.syncFromRemote();
        manager.reloadFromDb();
        if (req.method === "GET" && req.path === "/ecosystem/state") {
          const nowMs = Date.now();
          const elapsedTicks = Math.min(3, Math.floor((nowMs - lastServerlessTickMs) / 1e3));
          if (elapsedTicks >= 1) {
            lastServerlessTickMs = nowMs;
            for (let i = 0; i < elapsedTicks; i++) {
              manager.stepSimulation();
            }
          }
        }
        const origJson = res.json.bind(res);
        res.json = ((body) => {
          void db.flush().finally(() => {
            if (!res.headersSent) {
              origJson(body);
            }
          });
          return res;
        });
        next();
      } catch (err) {
        next(err);
      }
    });
  }
  const aiLimiter = createRateLimiter(30, 6e4);
  app.get("/api/health", (_req, res) => {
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
      serverless: isServerless
    });
  });
  app.post("/api/auth/login", (req, res) => {
    const username = String(req.body?.username ?? "").trim();
    const password = String(req.body?.password ?? "");
    const user = authenticateCredentials(username, password);
    if (!user) {
      res.status(401).json({ error: "Invalid username or password." });
      return;
    }
    const session = issueAuthSession(user.username, user.displayName, user.role);
    res.json(session);
  });
  app.get("/api/auth/me", (req, res) => {
    if (!req.auth) {
      res.status(401).json({ error: "Not signed in." });
      return;
    }
    res.json(req.auth);
  });
  app.get("/api/ecosystem/state", (_req, res) => {
    res.json(manager.getSnapshot());
  });
  app.get("/api/telemetry/history", (req, res) => {
    const limit = Math.max(10, Math.min(500, Number(req.query.limit) || 120));
    res.json({ samples: db.listTelemetrySamples(limit) });
  });
  app.post("/api/showcase", createRateLimiter(6, 6e4), async (_req, res) => {
    const run = showcase.start();
    if (!run) {
      res.status(429).json({ error: "All showcase slots are in use. Try again when a run finishes." });
      return;
    }
    if (isServerless) {
      const completed = await showcase.waitFor(run.id) ?? run;
      db.setKv(`showcase_run:${run.id}`, completed);
      res.status(201).json(completed);
      return;
    }
    res.status(201).json(run);
  });
  app.get("/api/showcase/:id", (req, res) => {
    const cursor = Number(req.query.after ?? 0);
    const run = showcase.read(req.params.id, Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0) ?? (isServerless ? db.getKv(`showcase_run:${req.params.id}`) ?? void 0 : void 0);
    if (!run) {
      res.status(404).json({ error: "This showcase run has expired. Start a new run to continue." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json(run);
  });
  app.post("/api/controls", requireRole("operator"), async (req, res) => {
    const patch = req.body?.patch;
    const reason = String(req.body?.reason ?? "Operator control command");
    if (!patch || typeof patch !== "object") {
      res.status(400).json({ error: "Control patch object is required." });
      return;
    }
    const result = await manager.applyControlCommand({
      actor: req.auth.displayName,
      role: req.auth.role === "viewer" ? "operator" : req.auth.role,
      patch,
      reason
    });
    res.status(result.ok ? 200 : 409).json(result);
  });
  app.post("/api/emergency-stop", requireRole("operator"), async (req, res) => {
    const active = Boolean(req.body?.active);
    const reason = String(req.body?.reason ?? (active ? "Manual emergency stop triggered" : "System verified safe"));
    if (!active && req.auth.role !== "administrator") {
      res.status(403).json({ error: "Clearing an active Emergency Stop requires Administrator privileges." });
      return;
    }
    await manager.triggerEmergencyStop(req.auth.displayName, req.auth.role, active, reason);
    res.json({ ok: true, emergencyStop: active });
  });
  app.post("/api/mode", requireRole("administrator"), (req, res) => {
    const mode = req.body?.mode;
    if (mode !== "simulation" && mode !== "real_device") {
      res.status(400).json({ error: "mode must be simulation or real_device." });
      return;
    }
    manager.setOperatingMode(mode, req.auth.displayName, req.auth.role);
    res.json({ ok: true, mode });
  });
  app.post("/api/chamber-model", requireRole("operator"), (req, res) => {
    const model = req.body?.chamberModel;
    if (!["industrial_1642l", "compact_polycarbonate", "client_4x3_2ft"].includes(model)) {
      res.status(400).json({ error: "Invalid chamberModel." });
      return;
    }
    manager.setChamberModel(model, req.auth.displayName, req.auth.role);
    res.json({ ok: true });
  });
  app.post("/api/ambient-profile", requireRole("operator"), (req, res) => {
    const profile = req.body?.ambientProfile;
    if (profile !== "cleanroom_ac" && profile !== "pilot_shed") {
      res.status(400).json({ error: "Invalid ambientProfile." });
      return;
    }
    manager.setAmbientProfile(profile, req.auth.displayName, req.auth.role);
    res.json({ ok: true });
  });
  app.post("/api/viewport", (req, res) => {
    const patch = req.body?.patch;
    if (!patch || typeof patch !== "object") {
      res.status(400).json({ error: "Viewport patch required." });
      return;
    }
    manager.updateViewport(patch);
    res.json({ ok: true });
  });
  app.post("/api/scenarios", requireRole("operator"), async (req, res) => {
    const scenario = req.body?.scenario;
    const allowed = [
      "nominal",
      "door_breach",
      "hepa_degraded",
      "water_low",
      "humidity_low",
      "co2_spike",
      "temp_high"
    ];
    if (!allowed.includes(scenario)) {
      res.status(400).json({ error: "Invalid demo scenario." });
      return;
    }
    try {
      await manager.applyScenario(scenario, req.auth.displayName, req.auth.role);
      res.json({ ok: true, scenario });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : "Scenario failed." });
    }
  });
  app.post("/api/door/toggle", requireRole("operator"), (req, res) => {
    manager.toggleDoor(req.auth.displayName, req.auth.role);
    res.json({ ok: true });
  });
  app.post("/api/reservoir/refill", requireRole("operator"), (req, res) => {
    const target = req.body?.target === "feeding_pan" ? "feeding_pan" : "water";
    manager.refillReservoir(target, req.auth.displayName, req.auth.role);
    res.json({ ok: true });
  });
  app.post("/api/ai/analyze", aiLimiter, requireRole("operator"), async (req, res) => {
    const trigger = String(req.body?.trigger ?? "Manual operator request");
    const execute = Boolean(req.body?.executeIfSafe ?? true);
    const entry = await manager.runAiDecisionCycle(trigger, execute);
    res.json({ ok: true, entry });
  });
  app.post("/api/ai/chat", aiLimiter, async (req, res) => {
    const question = String(req.body?.question ?? "").trim();
    if (!question || question.length > 500) {
      res.status(400).json({ error: "Provide a concise question (1-500 chars)." });
      return;
    }
    const answer = await manager.chatWithAi(question);
    res.json(answer);
  });
  app.post("/api/ai/config", requireRole("administrator"), (req, res) => {
    const provider = req.body?.provider;
    const autoAiOrchestration = req.body?.autoAiOrchestration;
    if (provider && !["groq", "local_deterministic"].includes(provider)) {
      res.status(400).json({ error: "Unsupported AI provider." });
      return;
    }
    manager.setAiConfig({
      provider,
      autoAiOrchestration,
      actor: req.auth.displayName,
      role: req.auth.role
    });
    res.json({ ok: true });
  });
  app.post("/api/batches/active", requireRole("operator"), (req, res) => {
    try {
      manager.setActiveBatch(String(req.body?.batchId ?? ""), req.auth.displayName, req.auth.role);
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "Batch error." });
    }
  });
  app.post("/api/batches/create", requireRole("operator"), (req, res) => {
    const b = req.body ?? {};
    if (!b.name || !b.substrateType) {
      res.status(400).json({ error: "name and substrateType are required." });
      return;
    }
    try {
      const created = manager.createBatch(
        {
          name: String(b.name).slice(0, 80),
          speciesId: b.speciesId || "ganoderma",
          rackIndex: Number(b.rackIndex ?? 0),
          blockCount: Math.max(1, Math.min(200, Number(b.blockCount) || 1)),
          substrateType: String(b.substrateType).slice(0, 80),
          substrateQuantityKg: Math.max(0.1, Number(b.substrateQuantityKg) || 3),
          substrateMoisturePct: Math.max(10, Math.min(95, Number(b.substrateMoisturePct) || 64)),
          supplementType: String(b.supplementType || "None recorded"),
          supplementQuantityKg: Math.max(0, Number(b.supplementQuantityKg) || 0),
          pasteurizationStatus: b.pasteurizationStatus || "Sterilized (121\xB0C / 90m)"
        },
        req.auth.displayName,
        req.auth.role
      );
      res.status(201).json({ ok: true, batch: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Could not create batch." });
    }
  });
  app.post("/api/batches/progress", requireRole("operator"), (req, res) => {
    manager.setBatchProgress(
      String(req.body?.batchId ?? ""),
      Number(req.body?.progress ?? 0),
      req.auth.displayName,
      req.auth.role
    );
    res.json({ ok: true });
  });
  app.post("/api/batches/playback", requireRole("operator"), (req, res) => {
    manager.togglePlayGrowth(
      typeof req.body?.playing === "boolean" ? req.body.playing : void 0,
      typeof req.body?.speed === "number" ? req.body.speed : void 0
    );
    res.json({ ok: true });
  });
  app.post("/api/batches/isolate", requireRole("operator"), (req, res) => {
    try {
      manager.toggleBatchIsolation(
        String(req.body?.batchId ?? ""),
        req.auth.displayName,
        req.auth.role,
        req.body?.reason ? String(req.body.reason) : void 0
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "Batch error." });
    }
  });
  app.post("/api/batches/harvest", requireRole("operator"), (req, res) => {
    try {
      manager.harvestBatch(
        String(req.body?.batchId ?? ""),
        req.body?.qualityGrade || "Grade A",
        req.auth.displayName,
        req.auth.role
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : "Harvest failed." });
    }
  });
  app.post("/api/stages/target", requireRole("administrator"), (req, res) => {
    const { speciesId, stageId, patch } = req.body ?? {};
    if (!speciesId || !stageId || !patch) {
      res.status(400).json({ error: "speciesId, stageId, and patch are required." });
      return;
    }
    try {
      manager.updateStageTarget(
        speciesId,
        Number(stageId),
        patch,
        req.auth.displayName,
        req.auth.role
      );
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Stage update failed." });
    }
  });
  app.post("/api/nutrition/dispense", requireRole("operator"), async (req, res) => {
    const { batchId, nutrientId, quantity, humanApproved, notes } = req.body ?? {};
    const result = await manager.dispenseNutrient({
      batchId: String(batchId ?? ""),
      nutrientId: String(nutrientId ?? ""),
      quantity: Number(quantity),
      humanApproved: Boolean(humanApproved),
      notes: String(notes ?? ""),
      actor: req.auth.displayName,
      role: req.auth.role
    });
    res.status(result.ok ? 200 : 409).json(result);
  });
  app.post("/api/nutrition/inventory", requireRole("operator"), (req, res) => {
    const item = req.body;
    if (!item?.id || !item?.name || typeof item.quantity !== "number") {
      res.status(400).json({ error: "Invalid inventory payload." });
      return;
    }
    const inventory = manager.saveNutrientItem({
      ...item,
      lastUpdated: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)
    });
    res.json({ ok: true, inventory });
  });
  app.post("/api/inspections", requireRole("operator"), (req, res) => {
    const b = req.body ?? {};
    manager.recordInspection(
      {
        cameraId: String(b.cameraId || "CAM-01"),
        batchId: String(b.batchId || ""),
        rackLabel: String(b.rackLabel || "SS304 Shelf"),
        indicator: b.indicator || "None",
        verdict: b.verdict || "Requires manual inspection",
        inspectorName: String(b.inspectorName || req.auth.displayName),
        notes: String(b.notes || ""),
        correctiveAction: String(b.correctiveAction || ""),
        confirmedByHuman: Boolean(b.confirmedByHuman)
      },
      req.auth.displayName,
      req.auth.role
    );
    res.json({ ok: true });
  });
  app.post("/api/alerts/ack", requireRole("operator"), (req, res) => {
    manager.acknowledgeAlert(String(req.body?.alertId ?? ""), req.auth.displayName, req.auth.role);
    res.json({ ok: true });
  });
  app.post("/api/alerts/resolve", requireRole("operator"), (req, res) => {
    manager.resolveAlert(
      String(req.body?.alertId ?? ""),
      String(req.body?.note ?? ""),
      req.auth.displayName,
      req.auth.role
    );
    res.json({ ok: true });
  });
  app.post("/api/hardware/telemetry", (req, res) => {
    if (!verifyRaspberryPiSecret(req)) {
      res.status(401).json({ error: "Invalid Raspberry Pi device secret." });
      return;
    }
    try {
      const packet = manager.piAdapter.ingestTelemetry(req.body);
      manager.applyRealDevicePacket(packet);
      res.json({ ok: true, receivedAt: (/* @__PURE__ */ new Date()).toISOString(), deviceId: packet.deviceId });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid telemetry packet." });
    }
  });
  app.post("/api/hardware/ack", (req, res) => {
    if (!verifyRaspberryPiSecret(req)) {
      res.status(401).json({ error: "Invalid Raspberry Pi device secret." });
      return;
    }
    const ack = req.body;
    if (!ack?.commandId || typeof ack.accepted !== "boolean") {
      res.status(400).json({ error: "Invalid hardware ack payload." });
      return;
    }
    manager.piAdapter.handleAck(ack);
    manager.handleHardwareAck(ack);
    res.json({ ok: true });
  });
  if (!isServerless && fs2.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false }));
    app.get(/^\/(?!api|ws).*/, (req, res) => {
      const host = String(req.headers.host || "").toLowerCase();
      const isDashboard = host.startsWith("dashboard.") || req.path === "/dashboard" || req.path.startsWith("/dashboard/");
      const targetHtml = path2.join(distDir, isDashboard ? "dashboard.html" : "chamber.html");
      const fallbackHtml = path2.join(distDir, "index.html");
      if (fs2.existsSync(targetHtml)) {
        res.sendFile(targetHtml);
      } else if (fs2.existsSync(fallbackHtml)) {
        res.sendFile(fallbackHtml);
      } else {
        res.status(404).send("Build output not found. Run npm run build.");
      }
    });
  }
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const piWss = new WebSocketServer({ noServer: true });
  let wsHeartbeat = null;
  let unsubscribe = () => {
  };
  if (!isServerless) {
    server.on("upgrade", (request, socket, head) => {
      const pathname = new URL(request.url || "/", "http://localhost").pathname;
      if (pathname === "/ws") {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      } else if (pathname === "/ws/pi") {
        piWss.handleUpgrade(request, socket, head, (ws) => {
          piWss.emit("connection", ws, request);
        });
      } else {
        socket.destroy();
      }
    });
    const aliveClients = /* @__PURE__ */ new WeakMap();
    wss.on("connection", (ws) => {
      aliveClients.set(ws, true);
      ws.on("pong", () => aliveClients.set(ws, true));
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "snapshot", payload: manager.getSnapshot() }));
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
    }, 3e4);
    piWss.on("connection", (ws, req) => {
      const configuredSecret = process.env.PI_SHARED_SECRET?.trim();
      const provided = req.headers["x-pi-secret"];
      if (configuredSecret && provided !== configuredSecret) {
        ws.close(4001, "Unauthorized Raspberry Pi secret");
        return;
      }
      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString("utf8"));
          if (msg.type === "telemetry") {
            const packet = manager.piAdapter.ingestTelemetry(msg.payload);
            manager.applyRealDevicePacket(packet);
          } else if (msg.type === "ack") {
            const ack = msg.payload;
            manager.piAdapter.handleAck(ack);
            manager.handleHardwareAck(ack);
          }
        } catch (err) {
          manager.piAdapter.markOffline(err instanceof Error ? err.message : "Invalid Pi WS frame");
        }
      });
    });
    unsubscribe = manager.subscribe((snapshot) => {
      if (wss.clients.size === 0) return;
      const frame = JSON.stringify({ type: "snapshot", payload: snapshot });
      for (const client of wss.clients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        if (client.bufferedAmount > 1048576) {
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
        await new Promise((resolve) => server.close(() => resolve()));
      }
      await db.close();
    }
  };
}

// server/vercelHandler.ts
var bundlePromise = null;
function getBundle() {
  if (!bundlePromise) {
    bundlePromise = createEcosystemServer({
      startLoop: false,
      serverless: true,
      showcaseTickDelayMs: 0
    }).catch((err) => {
      bundlePromise = null;
      throw err;
    });
  }
  return bundlePromise;
}
function normalizeVercelApiUrl(rawUrl) {
  const parsed = new URL(rawUrl || "/api", "http://localhost");
  const rewrittenPath = parsed.searchParams.get("__vercel_path");
  if (rewrittenPath !== null) {
    parsed.searchParams.delete("__vercel_path");
    const cleanPath = rewrittenPath.replace(/^\/+/, "");
    const qs = parsed.searchParams.toString();
    return `/api/${cleanPath}${qs ? `?${qs}` : ""}`;
  }
  if (!parsed.pathname.startsWith("/api")) {
    const cleanPath = parsed.pathname.replace(/^\/+/, "");
    const qs = parsed.searchParams.toString();
    return `/api/${cleanPath}${qs ? `?${qs}` : ""}`;
  }
  return `${parsed.pathname}${parsed.search}`;
}
async function handler(req, res) {
  req.url = normalizeVercelApiUrl(req.url);
  if ("body" in req && req.body !== void 0 && req.readableEnded) {
    req._body = true;
  }
  const bundle = await getBundle();
  bundle.app(req, res);
}
export {
  handler as default
};
