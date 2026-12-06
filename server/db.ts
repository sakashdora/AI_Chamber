import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AiDecisionLogEntry,
  AuditLogEntry,
  CommandHistoryEntry,
  FeedingHistoryEntry,
  FeedingScheduleItem,
  NutrientInventoryItem,
  SensorDeviceRecord,
} from '../src/types/chamber';

export class EcosystemDatabase {
  private db: DatabaseSync;

  constructor(dbFilePath: string) {
    const dir = path.dirname(dbFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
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
    `);
  }

  getKv<T>(key: string): T | null {
    const row = this.db.prepare('SELECT value_json FROM state_kv WHERE key = ?').get(key) as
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
    this.db
      .prepare(
        `INSERT INTO state_kv (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), now);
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
    this.db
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
        Math.round(sample.co2Ppm),
        sample.pressureDiffPa,
        Math.round(sample.hepaDpPa),
        sample.airflowM3h,
        sample.substrateMoisture,
        sample.substratePh,
        sample.waterLevelPct,
        sample.doorOpen ? 1 : 0
      );

    // Keep rolling window of last 2,500 rows for lightweight demo/edge deployments
    this.db
      .prepare(
        `DELETE FROM telemetry_samples
         WHERE id NOT IN (SELECT id FROM telemetry_samples ORDER BY id DESC LIMIT 2500)`
      )
      .run();
  }

  listTelemetrySamples(limit = 120): Array<{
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
  }> {
    const rows = this.db
      .prepare(
        `SELECT timestamp, source, device_id, temperature_c, humidity_pct, co2_ppm,
                pressure_diff_pa, hepa_dp_pa, airflow_m3h, substrate_moisture,
                substrate_ph, water_level_pct, door_open
         FROM telemetry_samples ORDER BY id DESC LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.reverse().map((r) => ({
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
      doorOpen: Boolean(r.door_open),
    }));
  }

  insertAiDecision(entry: AiDecisionLogEntry): void {
    this.db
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
        JSON.stringify(entry)
      );

    this.db
      .prepare(
        `DELETE FROM ai_decision_logs
         WHERE id NOT IN (SELECT id FROM ai_decision_logs ORDER BY timestamp DESC LIMIT 500)`
      )
      .run();
  }

  listAiDecisions(limit = 80): AiDecisionLogEntry[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM ai_decision_logs ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as AiDecisionLogEntry);
  }

  upsertCommand(entry: CommandHistoryEntry): void {
    this.db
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
        JSON.stringify(entry)
      );

    this.db
      .prepare(
        `DELETE FROM command_history
         WHERE id NOT IN (SELECT id FROM command_history ORDER BY timestamp DESC LIMIT 500)`
      )
      .run();
  }

  listCommands(limit = 100): CommandHistoryEntry[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM command_history ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as CommandHistoryEntry);
  }

  seedInventoryIfEmpty(items: NutrientInventoryItem[]): void {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM nutrient_inventory').get() as {
      cnt: number;
    };
    if (countRow.cnt > 0) return;
    const stmt = this.db.prepare(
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
    const rows = this.db
      .prepare('SELECT * FROM nutrient_inventory ORDER BY name ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      category: r.category as NutrientInventoryItem['category'],
      quantity: Number(r.quantity),
      unit: r.unit as NutrientInventoryItem['unit'],
      minThreshold: Number(r.min_threshold),
      lotNumber: String(r.lot_number),
      lastUpdated: String(r.last_updated),
      notes: String(r.notes),
    }));
  }

  upsertNutrientItem(item: NutrientInventoryItem): void {
    this.db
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
    this.db
      .prepare(
        `INSERT OR REPLACE INTO feeding_history (id, timestamp, batch_id, nutrient_id, payload_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(entry.id, entry.timestamp, entry.batchId, entry.nutrientId, JSON.stringify(entry));
  }

  listFeedingHistory(limit = 60): FeedingHistoryEntry[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM feeding_history ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as FeedingHistoryEntry);
  }

  seedSchedulesIfEmpty(items: FeedingScheduleItem[]): void {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM feeding_schedules').get() as {
      cnt: number;
    };
    if (countRow.cnt > 0) return;
    const stmt = this.db.prepare(
      'INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json) VALUES (?, ?, ?, ?)'
    );
    for (const item of items) {
      stmt.run(item.id, item.batchId, item.stageNumber, JSON.stringify(item));
    }
  }

  listFeedingSchedules(): FeedingScheduleItem[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM feeding_schedules ORDER BY stage_number ASC')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as FeedingScheduleItem);
  }

  upsertFeedingSchedule(item: FeedingScheduleItem): void {
    this.db
      .prepare(
        `INSERT INTO feeding_schedules (id, batch_id, stage_number, payload_json)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET batch_id = excluded.batch_id, stage_number = excluded.stage_number, payload_json = excluded.payload_json`
      )
      .run(item.id, item.batchId, item.stageNumber, JSON.stringify(item));
  }

  insertAuditLog(entry: AuditLogEntry): void {
    this.db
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

    this.db
      .prepare(
        `DELETE FROM audit_logs
         WHERE id NOT IN (SELECT id FROM audit_logs ORDER BY timestamp DESC LIMIT 500)`
      )
      .run();
  }

  listAuditLogs(limit = 120): AuditLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      timestamp: String(r.timestamp),
      actor: String(r.actor),
      role: String(r.role),
      action: String(r.action),
      target: String(r.target),
      detail: String(r.detail),
      outcome: r.outcome as AuditLogEntry['outcome'],
    }));
  }

  upsertSensorRegistry(records: SensorDeviceRecord[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO sensor_registry (id, payload_json) VALUES (?, ?)
       ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json`
    );
    for (const rec of records) {
      stmt.run(rec.id, JSON.stringify(rec));
    }
  }

  listSensorRegistry(): SensorDeviceRecord[] {
    const rows = this.db
      .prepare('SELECT payload_json FROM sensor_registry')
      .all() as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as SensorDeviceRecord);
  }

  close(): void {
    this.db.close();
  }
}
