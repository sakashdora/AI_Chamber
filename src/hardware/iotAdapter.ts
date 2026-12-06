import type { EnvironmentState, EquipmentControls, OperatingMode } from '../types/chamber';

/**
 * Clean hardware integration boundary for ESP32-S3, Arduino, or Raspberry Pi controllers.
 * Keeps simulated sensor generation completely separate from future physical device protocols.
 */
export interface SensorReadingPacket {
  source: 'SIMULATED' | 'LIVE_DEVICE';
  timestamp: string;
  deviceId: string;
  temperatureC: number;
  humidityPct: number;
  co2Ppm: number;
  pressureDiffPa: number;
  airflowM3h: number;
  doorClosed: boolean;
  waterLevelPct: number;
}

export const DEVICE_STALE_MS = 12_000;

export function parseDeviceReading(payload: unknown, now = Date.now()): SensorReadingPacket {
  if (!payload || typeof payload !== 'object') throw new Error('Gateway returned an invalid sensor packet.');
  const packet = payload as Record<string, unknown>;
  const limits = {
    temperatureC: [-40, 100],
    humidityPct: [0, 100],
    co2Ppm: [0, 100_000],
    pressureDiffPa: [-2500, 2500],
    airflowM3h: [0, 100_000],
    waterLevelPct: [0, 100],
  };
  for (const [key, [min, max]] of Object.entries(limits)) {
    const value = packet[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error('Gateway sent an invalid ' + key + ' reading.');
    }
  }
  const timestamp = typeof packet.timestamp === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(packet.timestamp)
    ? Date.parse(packet.timestamp) : NaN;
  if (packet.source !== 'LIVE_DEVICE' || packet.quality !== 'ok' || typeof packet.doorClosed !== 'boolean' ||
      typeof packet.deviceId !== 'string' || !packet.deviceId.trim() || !Number.isFinite(timestamp)) {
    throw new Error('Gateway packet must include valid source, quality, timestamp, ID and door state.');
  }
  if (now - timestamp > DEVICE_STALE_MS || timestamp - now > 5_000) {
    throw new Error('Gateway timestamp is stale or the device clock is out of sync.');
  }
  return payload as SensorReadingPacket;
}

export function parseDeviceEndpoint(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter the full URL of a telemetry endpoint.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use an HTTP or HTTPS endpoint URL without embedded credentials.');
  }
  return url.href;
}

export async function fetchDeviceReading(endpoint: string, signal: AbortSignal): Promise<SensorReadingPacket> {
  const response = await fetch(parseDeviceEndpoint(endpoint), {
    signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
  });
  if (!response.ok) throw new Error('Gateway returned HTTP ' + response.status + '.');
  return parseDeviceReading(await response.json());
}

export interface HardwareAdapterConfig {
  protocol: 'MQTT' | 'WebSocket' | 'REST Polling';
  endpointUrl: string;
  controllerType: 'Siemens S7-1200 PLC' | 'Schneider Modicon PLC' | 'ESP32-S3' | 'Raspberry Pi 4/5';
}

export interface ChamberHardwareAdapter {
  readonly mode: OperatingMode;
  connect(config: HardwareAdapterConfig): Promise<{ connected: boolean; message: string }>;
  disconnect(): void;
  sendActuatorCommand(controls: Partial<EquipmentControls>): Promise<boolean>;
  buildPacketFromState(env: EnvironmentState, doorOpen: boolean): SensorReadingPacket;
}

export class SimulatedHardwareAdapter implements ChamberHardwareAdapter {
  readonly mode: OperatingMode = 'simulation';

  async connect(): Promise<{ connected: boolean; message: string }> {
    return {
      connected: true,
      message: 'Local physics simulation engine active (SIMULATED DATA).',
    };
  }

  disconnect(): void {
    // No external socket to tear down
  }

  async sendActuatorCommand(): Promise<boolean> {
    return true;
  }

  buildPacketFromState(env: EnvironmentState, doorOpen: boolean): SensorReadingPacket {
    return {
      source: 'SIMULATED',
      timestamp: new Date().toISOString(),
      deviceId: 'SIM-CHAMBER-01',
      temperatureC: env.temperature,
      humidityPct: env.humidity,
      co2Ppm: env.co2,
      pressureDiffPa: env.pressureDiffPa,
      airflowM3h: env.airflowM3h,
      doorClosed: !doorOpen,
      waterLevelPct: env.waterTankLevelPct,
    };
  }
}

export class RealDeviceBridgeAdapter implements ChamberHardwareAdapter {
  readonly mode: OperatingMode = 'real_device';

  async connect(config: HardwareAdapterConfig): Promise<{ connected: boolean; message: string }> {
    if (config.protocol !== 'REST Polling') {
      return {
        connected: false,
        message: 'Configure a read-only REST gateway for the device.',
      };
    }
    try {
      const packet = await fetchDeviceReading(config.endpointUrl, AbortSignal.timeout(4500));
      return { connected: true, message: 'Valid telemetry received from ' + packet.deviceId + '.' };
    } catch (error) {
      return { connected: false, message: error instanceof Error ? error.message : 'Gateway is unavailable.' };
    }
  }

  disconnect(): void {
    // Close WebSocket / MQTT transport when connected
  }

  async sendActuatorCommand(): Promise<boolean> {
    return false;
  }

  buildPacketFromState(): SensorReadingPacket {
    throw new Error('Live telemetry requires a validated device packet.');
  }
}

export const ESP32_PAYLOAD_SCHEMA_EXAMPLE = `{
  "device_id": "esp32-chamber-01",
  "firmware": "chamber-iot-edge-1.2.0",
  "sensors": {
    "sht45_temp_c": 18.6,
    "sht45_rh_pct": 87.4,
    "scd41_co2_ppm": 620,
    "sdp810_diff_pressure_pa": 13.5,
    "reed_door_closed": true,
    "ultrasonic_tank_pct": 82.0
  },
  "actuators": {
    "relay_cooling": true,
    "relay_heating": false,
    "relay_humidifier": true,
    "relay_misting": false,
    "pwm_intake_pct": 68,
    "pwm_circ_fans_pct": 65
  }
}`;
