import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { Pool } from 'pg';
import type {
  AiDecisionLogEntry,
  AuditLogEntry,
  CommandHistoryEntry,
  FeedingHistoryEntry,
  FeedingScheduleItem,
  NutrientInventoryItem,
  SensorDeviceRecord,
} from '../src/types/chamber';

export interface TelemetrySampleRecord {
  timestamp: string;
  source: string;
  deviceId: string;
  temperatureC: number;
  humidityPct: number;
  co2Ppm: number;
  pressureDiffPa: number;
  hepaDpPa: number;
  airflowM3h: number;
  substrateMoisture: number;
  substratePh: number;
  waterLevelPct: number;
  doorOpen: boolean;
}

export interface PgPoolLike {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: T[] }>;
  end(): Promise<void>;
  on?(event: 'error', listener: (err: Error) => void): unknown;
}

export interface EcosystemDatabaseOptions {
  dbFilePath?: string;
  databaseUrl?: string;
  pgPool?: PgPoolLike;
}

interface PgMemoryCache {
  kv: Map<string, string>;
  telemetrySamples: TelemetrySampleRecord[];
  aiDecisions: AiDecisionLogEntry[];
  commands: CommandHistoryEntry[];
  nutrientInventory: Map<string, NutrientInventoryItem>;
  feedingHistory: FeedingHistoryEntry[];
  feedingSchedules: Map<string, FeedingScheduleItem>;
  auditLogs: AuditLogEntry[];
  sensorRegistry: Map<string, SensorDeviceRecord>;
}

const SQLITE_SCHEMA_SQL = `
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

const POSTGRES_SCHEMA_SQL = `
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

function isPostgresUrl(value: string): boolean {
  return /^postgres(?:ql)?:\/\//i.test(value.trim());
}

function normalizePostgresUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl.trim());
    if (url.searchParams.get('sslmode') === 'require' && !url.searchParams.has('uselibpqcompat')) {
      url.searchParams.set('sslmode', 'verify-full');
    }
    return url.toString();
  } catch {
    return rawUrl.trim();
  }
}

function mapTelemetryRow(r: Record<string, unknown>): TelemetrySampleRecord {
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
    doorOpen: Boolean(Number(r.door_open)),
  };
}

function mapNutrientRow(r: Record<string, unknown>): NutrientInventoryItem {
  return {
    id: String(r.id),
    name: String(r.name),
    category: r.category as NutrientInventoryItem['category'],
    quantity: Number(r.quantity),
    unit: r.unit as NutrientInventoryItem['unit'],
    minThreshold: Number(r.min_threshold),
    lotNumber: String(r.lot_number),
    lastUpdated: String(r.last_updated),
    notes: String(r.notes),
  };
}

function mapAuditRow(r: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(r.id),
    timestamp: String(r.timestamp),
    actor: String(r.actor),
    role: String(r.role),
    action: String(r.action),
    target: String(r.target),
    detail: String(r.detail),
    outcome: r.outcome as AuditLogEntry['outcome'],
  };
}

function createEmptyPgCache(): PgMemoryCache {
  return {
    kv: new Map(),
    telemetrySamples: [],
    aiDecisions: [],
    commands: [],
    nutrientInventory: new Map(),
    feedingHistory: [],
    feedingSchedules: new Map(),
    auditLogs: [],
    sensorRegistry: new Map(),
  };
}

export class EcosystemDatabase {
  readonly backend: 'sqlite' | 'postgres' | 'memory';
  private sqlite: DatabaseSyncType | null = null;
  private pgPool: PgPoolLike | null = null;
  private pgCache: PgMemoryCache | null = null;
  private initialized = false;
  private closed = false;
  private lastError: string | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private pendingKv = new Map<string, { valueJson: string; updatedAt: string }>();
  private kvFlushScheduled = new Set<string>();
  private telemetryWriteCount = 0;

  constructor(target: string | EcosystemDatabaseOptions) {
    const opts: EcosystemDatabaseOptions =
      typeof target === 'string'
        ? isPostgresUrl(target)
          ? { databaseUrl: target }
          : { dbFilePath: target }
        : target;

    const databaseUrl = opts.databaseUrl?.trim();
    if (opts.pgPool || (databaseUrl && isPostgresUrl(databaseUrl))) {
      this.backend = 'postgres';
      this.pgCache = createEmptyPgCache();
      this.pgPool =
        opts.pgPool ??
        new Pool({
          connectionString: normalizePostgresUrl(databaseUrl!),
          max: 5,
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 10_000,
        });
      this.pgPool.on?.('error', (err) => {
        this.lastError = err.message;
        console.error('[db:postgres] pool error:', err.message);
      });
      return;
    }

    const dbFilePath = opts.dbFilePath ?? ':memory:';
    if (dbFilePath === ':memory:') {
      this.backend = 'memory';
      this.pgCache = createEmptyPgCache();
      this.initialized = true;
      return;
    }

    this.backend = 'sqlite';
    const dir = path.dirname(dbFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const require = createRequire(import.meta.url);
    const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
    this.sqlite = new DatabaseSync(dbFilePath);
    this.sqlite.exec('PRAGMA busy_timeout = 5000;');
    this.sqlite.exec('PRAGMA journal_mode = WAL;');
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
    this.sqlite.exec(SQLITE_SCHEMA_SQL);
    this.initialized = true;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.backend !== 'postgres' || !this.pgPool || !this.pgCache) {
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

  getStatus(): { backend: 'sqlite' | 'postgres' | 'memory'; connected: boolean; lastError: string | null } {
    return {
      backend: this.backend,
      connected: this.initialized && !this.closed && this.lastError === null,
      lastError: this.lastError,
    };
  }

  private async hydratePgCache(): Promise<void> {
    if (!this.pgPool || !this.pgCache) return;

    const [kvRes, telRes, aiRes, cmdRes, invRes, feedRes, schedRes, auditRes, sensorRes] =
      await Promise.all([
        this.pgPool.query<{ key: string; value_json: string }>('SELECT key, value_json FROM state_kv'),
        this.pgPool.query(
          `SELECT timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
                  pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
                  substrate_ph, water_level_pct, door_open
           FROM telemetry_samples ORDER BY id DESC LIMIT 2500`
        ),
        this.pgPool.query<{ payload_json: string }>(
          'SELECT payload_json FROM ai_decision_logs ORDER BY timestamp DESC LIMIT 500'
        ),
        this.pgPool.query<{ payload_json: string }>(
          'SELECT payload_json FROM command_history ORDER BY timestamp DESC LIMIT 500'
        ),
        this.pgPool.query('SELECT * FROM nutrient_inventory ORDER BY name ASC'),
        this.pgPool.query<{ payload_json: string }>(
          'SELECT payload_json FROM feeding_history ORDER BY timestamp DESC LIMIT 500'
        ),
        this.pgPool.query<{ payload_json: string }>(
          'SELECT payload_json FROM feeding_schedules ORDER BY stage_number ASC'
        ),
        this.pgPool.query('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 500'),
        this.pgPool.query<{ payload_json: string }>('SELECT payload_json FROM sensor_registry'),
      ]);

    this.pgCache.kv.clear();
    for (const row of kvRes.rows) {
      this.pgCache.kv.set(String(row.key), String(row.value_json));
    }

    this.pgCache.telemetrySamples = telRes.rows.reverse().map(mapTelemetryRow);
    this.pgCache.aiDecisions = aiRes.rows.map((r) => JSON.parse(String(r.payload_json)) as AiDecisionLogEntry);
    this.pgCache.commands = cmdRes.rows.map((r) => JSON.parse(String(r.payload_json)) as CommandHistoryEntry);

    this.pgCache.nutrientInventory.clear();
    for (const row of invRes.rows) {
      const item = mapNutrientRow(row);
      this.pgCache.nutrientInventory.set(item.id, item);
    }

    this.pgCache.feedingHistory = feedRes.rows.map(
      (r) => JSON.parse(String(r.payload_json)) as FeedingHistoryEntry
    );

    this.pgCache.feedingSchedules.clear();
    for (const row of schedRes.rows) {
      const item = JSON.parse(String(row.payload_json)) as FeedingScheduleItem;
      this.pgCache.feedingSchedules.set(item.id, item);
    }

    this.pgCache.auditLogs = auditRes.rows.map(mapAuditRow);

    this.pgCache.sensorRegistry.clear();
    for (const row of sensorRes.rows) {
      const rec = JSON.parse(String(row.payload_json)) as SensorDeviceRecord;
      this.pgCache.sensorRegistry.set(rec.id, rec);
    }
  }

  private enqueuePgWrite(task: (pool: PgPoolLike) => Promise<void>): void {
    if (this.closed || !this.pgPool) return;
    const pool = this.pgPool;
    this.writeChain = this.writeChain
      .then(async () => {
        await task(pool);
        this.lastError = null;
      })
      .catch((err) => {
        this.lastError = err instanceof Error ? err.message : String(err);
        console.error('[db:postgres] write error:', this.lastError);
      });
  }

  getKv<T>(key: string): T | null {
    if (this.pgCache) {
      const raw = this.pgCache.kv.get(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    }
    const row = this.sqlite!.prepare('SELECT value_json FROM state_kv WHERE key = ?').get(key) as
      | { value_json: string }
      | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return null;
    }
  }

  setKv(key: string, value: unknown): void {
    const now = new Date().toISOString();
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

    this.sqlite!
      .prepare(
        `INSERT INTO state_kv (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(key, valueJson, now);
  }

  insertTelemetrySample(sample: {
    timestamp: string;
    source: 'SIMULATED' | 'LIVE_DEVICE';
    deviceId: string;
    temperatureC: number;
    humidityPct: number;
    co2Ppm: number;
    pressureDiffPa: number;
    hepaDpPa: number;
    airflowM3h: number;
    substrateMoisture: number;
    substratePh: number;
    waterLevelPct: number;
    doorOpen: boolean;
  }): void {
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
        doorOpen: sample.doorOpen,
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
            sample.doorOpen ? 1 : 0,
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

    this.sqlite!
      .prepare(
        `INSERT INTO telemetry_samples (
          timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
          pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
          substrate_ph, water_level_pct, door_open
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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

    // Keep rolling window of last 2,500 rows for lightweight demo/edge deployments
    this.sqlite!
      .prepare(
        `DELETE FROM telemetry_samples
         WHERE id NOT IN (SELECT id FROM telemetry_samples ORDER BY id DESC LIMIT 2500)`
      )
      .run();
  }

  listTelemetrySamples(limit = 120): TelemetrySampleRecord[] {
    if (this.pgCache) {
      return this.pgCache.telemetrySamples.slice(-limit).map((r) => ({ ...r }));
    }

    const rows = this.sqlite!
      .prepare(
        `SELECT timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
                pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
                substrate_ph, water_level_pct, door_open
         FROM telemetry_samples ORDER BY id DESC LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.reverse().map(mapTelemetryRow);
  }

  insertAiDecision(entry: AiDecisionLogEntry): void {
    const payloadJson = JSON.stringify(entry);

    if (this.pgCache) {
      this.pgCache.aiDecisions = [
        JSON.parse(payloadJson) as AiDecisionLogEntry,
        ...this.pgCache.aiDecisions.filter((d) => d.id !== entry.id),
      ]
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, 500);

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
            payloadJson,
          ]
        );
        await pool.query(
          `DELETE FROM ai_decision_logs
           WHERE id NOT IN (SELECT id FROM ai_decision_logs ORDER BY timestamp DESC LIMIT 500)`
        );
      });
      return;
    }

    this.sqlite!
      .prepare(
        `INSERT OR REPLACE INTO ai_decision_logs (
          id, timestamp, source, provider, model, batch_id, stage_number, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.timestamp,
        entry.source,
        entry.provider,
        entry.model,
        entry.batchId,
        entry.stageNumber,
        payloadJson
      );

    this.sqlite!
      .prepare(
        `DELETE FROM ai_decision_logs
         WHERE id NOT IN (SELECT id FROM ai_decision_logs ORDER BY timestamp DESC LIMIT 500)`
      )
      .run();
  }

  listAiDecisions(limit = 80): AiDecisionLogEntry[] {
    if (this.pgCache) {
      return this.pgCache.aiDecisions.slice(0, limit).map((d) => structuredClone(d));
    }
    const rows = this.sqlite!
      .prepare('SELECT payload_json FROM ai_decision_logs ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as AiDecisionLogEntry);
  }

  upsertCommand(entry: CommandHistoryEntry): void {
    const payloadJson = JSON.stringify(entry);

    if (this.pgCache) {
      this.pgCache.commands = [
        JSON.parse(payloadJson) as CommandHistoryEntry,
        ...this.pgCache.commands.filter((c) => c.id !== entry.id),
      ]
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, 500);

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
            payloadJson,
          ]
        );
        await pool.query(
          `DELETE FROM command_history
           WHERE id NOT IN (SELECT id FROM command_history ORDER BY timestamp DESC LIMIT 500)`
        );
      });
      return;
    }

    this.sqlite!
      .prepare(
        `INSERT INTO command_history (
          id, timestamp, actor, role, source_mode, actuator, status, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status, payload_json = excluded.payload_json`
      )
      .run(
        entry.id,
        entry.timestamp,
        entry.actor,
        entry.role,
        entry.sourceMode,
        entry.actuator,
        entry.status,
        payloadJson
      );

    this.sqlite!
      .prepare(
        `DELETE FROM command_history
         WHERE id NOT IN (SELECT id FROM command_history ORDER BY timestamp DESC LIMIT 500)`
      )
      .run();
  }

  listCommands(limit = 100): CommandHistoryEntry[] {
    if (this.pgCache) {
      return this.pgCache.commands.slice(0, limit).map((c) => structuredClone(c));
    }
    const rows = this.sqlite!
      .prepare('SELECT payload_json FROM command_history ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as CommandHistoryEntry);
  }

  seedInventoryIfEmpty(items: NutrientInventoryItem[]): void {
    if (this.pgCache) {
      if (this.pgCache.nutrientInventory.size > 0) return;
      const cloned = items.map((item) => ({ ...item }));
      for (const item of cloned) {
        this.pgCache.nutrientInventory.set(item.id, item);
      }
      this.enqueuePgWrite(async (pool) => {
        const countRes = await pool.query<{ cnt: string | number }>(
          'SELECT COUNT(*) AS cnt FROM nutrient_inventory'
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
              item.notes,
            ]
          );
        }
      });
      return;
    }

    const countRow = this.sqlite!.prepare('SELECT COUNT(*) AS cnt FROM nutrient_inventory').get() as {
      cnt: number;
    };
    if (countRow.cnt > 0) return;
    const stmt = this.sqlite!.prepare(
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

  listNutrientInventory(): NutrientInventoryItem[] {
    if (this.pgCache) {
      return [...this.pgCache.nutrientInventory.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((item) => ({ ...item }));
    }

    const rows = this.sqlite!
      .prepare('SELECT * FROM nutrient_inventory ORDER BY name ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(mapNutrientRow);
  }

  upsertNutrientItem(item: NutrientInventoryItem): void {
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
            cloned.notes,
          ]
        );
      });
      return;
    }

    this.sqlite!
      .prepare(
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
      )
      .run(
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

  insertFeedingHistory(entry: FeedingHistoryEntry): void {
    const payloadJson = JSON.stringify(entry);

    if (this.pgCache) {
      this.pgCache.feedingHistory = [
        JSON.parse(payloadJson) as FeedingHistoryEntry,
        ...this.pgCache.feedingHistory.filter((f) => f.id !== entry.id),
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

    this.sqlite!
      .prepare(
        `INSERT OR REPLACE INTO feeding_history (id, timestamp, batch_id, nutrient_id, payload_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(entry.id, entry.timestamp, entry.batchId, entry.nutrientId, payloadJson);
  }

  listFeedingHistory(limit = 60): FeedingHistoryEntry[] {
    if (this.pgCache) {
      return this.pgCache.feedingHistory.slice(0, limit).map((f) => structuredClone(f));
    }
    const rows = this.sqlite!
      .prepare('SELECT payload_json FROM feeding_history ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as FeedingHistoryEntry);
  }

  seedSchedulesIfEmpty(items: FeedingScheduleItem[]): void {
    if (this.pgCache) {
      if (this.pgCache.feedingSchedules.size > 0) return;
      const cloned = items.map((item) => structuredClone(item));
      for (const item of cloned) {
        this.pgCache.feedingSchedules.set(item.id, item);
      }
      this.enqueuePgWrite(async (pool) => {
        const countRes = await pool.query<{ cnt: string | number }>(
          'SELECT COUNT(*) AS cnt FROM feeding_schedules'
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

    const countRow = this.sqlite!.prepare('SELECT COUNT(*) AS cnt FROM feeding_schedules').get() as {
      cnt: number;
    };
    if (countRow.cnt > 0) return;
    const stmt = this.sqlite!.prepare(
      'INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json) VALUES (?, ?, ?, ?)'
    );
    for (const item of items) {
      stmt.run(item.id, item.batchId, item.stageNumber, JSON.stringify(item));
    }
  }

  listFeedingSchedules(): FeedingScheduleItem[] {
    if (this.pgCache) {
      return [...this.pgCache.feedingSchedules.values()]
        .sort((a, b) => a.stageNumber - b.stageNumber)
        .map((s) => structuredClone(s));
    }
    const rows = this.sqlite!
      .prepare('SELECT payload_json FROM feeding_schedules ORDER BY stage_number ASC')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as FeedingScheduleItem);
  }

  upsertFeedingSchedule(item: FeedingScheduleItem): void {
    const payloadJson = JSON.stringify(item);

    if (this.pgCache) {
      this.pgCache.feedingSchedules.set(item.id, JSON.parse(payloadJson) as FeedingScheduleItem);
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

    this.sqlite!
      .prepare(
        `INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET batch_id = excluded.batch_id, stage_number = excluded.stage_number, payload_json = excluded.payload_json`
      )
      .run(item.id, item.batchId, item.stageNumber, payloadJson);
  }

  insertAuditLog(entry: AuditLogEntry): void {
    if (this.pgCache) {
      const cloned = { ...entry };
      this.pgCache.auditLogs = [cloned, ...this.pgCache.auditLogs.filter((a) => a.id !== entry.id)]
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, 500);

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
            cloned.outcome,
          ]
        );
        await pool.query(
          `DELETE FROM audit_logs
           WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY timestamp DESC LIMIT 500)`
        );
      });
      return;
    }

    this.sqlite!
      .prepare(
        `INSERT INTO audit_logs (id, timestamp, actor, role, action, target, detail, outcome)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.timestamp,
        entry.actor,
        entry.role,
        entry.action,
        entry.target,
        entry.detail,
        entry.outcome
      );

    this.sqlite!
      .prepare(
        `DELETE FROM audit_logs
         WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY timestamp DESC LIMIT 500)`
      )
      .run();
  }

  listAuditLogs(limit = 120): AuditLogEntry[] {
    if (this.pgCache) {
      return this.pgCache.auditLogs.slice(0, limit).map((a) => ({ ...a }));
    }
    const rows = this.sqlite!
      .prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map(mapAuditRow);
  }

  upsertSensorRegistry(records: SensorDeviceRecord[]): void {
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

    const stmt = this.sqlite!.prepare(
      `INSERT INTO sensor_registry (id, payload_json) VALUES (?, ?)
       ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json`
    );
    for (const rec of records) {
      stmt.run(rec.id, JSON.stringify(rec));
    }
  }

  listSensorRegistry(): SensorDeviceRecord[] {
    if (this.pgCache) {
      return [...this.pgCache.sensorRegistry.values()].map((r) => structuredClone(r));
    }
    const rows = this.sqlite!
      .prepare('SELECT payload_json FROM sensor_registry')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as SensorDeviceRecord);
  }

  async syncFromRemote(): Promise<void> {
    if (this.backend !== 'postgres' || !this.pgPool || !this.pgCache || this.closed) return;
    await this.writeChain;
    await this.hydratePgCache();
    this.lastError = null;
  }

  async flush(): Promise<void> {
    await this.writeChain;
  }

  async close(): Promise<void> {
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
}
