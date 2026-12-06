import mqtt from 'mqtt';
import type {
  ActuatorDeviceRecord,
  EnvironmentState,
  EquipmentControls,
  HardwareStatusSummary,
  HygieneState,
  OperatingMode,
  SensorDeviceRecord,
} from '../src/types/chamber';

export const HARDWARE_TIMEOUT_MS = 12_000;

export interface HardwareTelemetryInput {
  source: 'LIVE_DEVICE';
  quality: 'ok' | 'degraded';
  timestamp: string;
  deviceId: string;
  firmwareVersion?: string;
  temperatureC: number;
  humidityPct: number;
  co2Ppm: number;
  pressureDiffPa: number;
  airflowM3h: number;
  doorClosed: boolean;
  waterLevelPct: number;
  hepaFilterDpPa?: number;
  substrateMoisture?: number;
  substratePh?: number;
  feedingPanLevelPct?: number;
  actuatorStates?: Partial<EquipmentControls>;
  sensorErrors?: string[];
}

export interface HardwareCommandAck {
  commandId: string;
  deviceId: string;
  timestamp: string;
  accepted: boolean;
  message: string;
  appliedControls?: Partial<EquipmentControls>;
}

export interface HardwareAdapter {
  readonly mode: OperatingMode;
  readonly name: string;
  sendCommand(
    commandId: string,
    patch: Partial<EquipmentControls> & { sprayOnceMode?: EnvironmentState['sprayAgentMode'] }
  ): Promise<{
    status: 'ACKED' | 'SENT' | 'REJECTED' | 'TIMEOUT';
    detail: string;
    ackTimestamp: string | null;
  }>;
  getStatusSummary(
    env: EnvironmentState,
    controls: EquipmentControls,
    hygiene: HygieneState,
    emergencyStop: boolean
  ): HardwareStatusSummary;
}

export function buildDefaultSensors(mode: OperatingMode, lastReadingAt: string | null): SensorDeviceRecord[] {
  const health = mode === 'simulation' ? 'SIMULATED' : lastReadingAt ? 'ONLINE' : 'OFFLINE';
  const busNote = mode === 'simulation' ? 'Simulated Physics Bus' : 'Raspberry Pi Edge Bus (Unmapped)';
  return [
    {
      id: 'sens-temp-rh',
      name: 'Chamber Temp / RH Array',
      model: 'SHT35 / SHT45 (Project Spec)',
      interfaceBus: `${busNote} · I2C`,
      metrics: ['Temperature (°C)', 'Relative Humidity (%)'],
      calibrationOffset: '±0.1 °C / ±1.5 % RH (Ref)',
      lastCalibrated: '2026-11-15',
      health,
      lastReadingAt,
      errorMessage: null,
    },
    {
      id: 'sens-co2',
      name: 'NDIR CO₂ Sensor',
      model: 'Sensirion SCD30 / SCD41',
      interfaceBus: `${busNote} · I2C`,
      metrics: ['CO₂ (ppm)'],
      calibrationOffset: 'ASC Enabled (400 ppm baseline)',
      lastCalibrated: '2026-11-15',
      health,
      lastReadingAt,
      errorMessage: null,
    },
    {
      id: 'sens-dp',
      name: 'Chamber & HEPA Differential Pressure',
      model: 'Sensirion SDP810 / Magnehelic',
      interfaceBus: `${busNote} · I2C / Analog`,
      metrics: ['Chamber ΔP (Pa)', 'HEPA ΔP (Pa)'],
      calibrationOffset: '0.0 Pa zero-trimmed',
      lastCalibrated: '2026-11-15',
      health,
      lastReadingAt,
      errorMessage: null,
    },
    {
      id: 'sens-door',
      name: 'Airlock Door Magnetic Reed Switch',
      model: 'Digital Reed Interlock',
      interfaceBus: `${busNote} · GPIO`,
      metrics: ['Door Open/Closed'],
      calibrationOffset: 'N/A (Binary Contact)',
      lastCalibrated: '2026-11-15',
      health,
      lastReadingAt,
      errorMessage: null,
    },
    {
      id: 'sens-tank',
      name: 'Humidifier Reservoir Level Sensor',
      model: 'Ultrasonic / Float Tank Sensor',
      interfaceBus: `${busNote} · Analog/UART`,
      metrics: ['Water Level (%)'],
      calibrationOffset: '0–100% calibrated span',
      lastCalibrated: '2026-11-15',
      health,
      lastReadingAt,
      errorMessage: null,
    },
    {
      id: 'sens-substrate',
      name: 'Substrate Moisture, NPK & pH Probe',
      model: 'Soil/Substrate NPK + pH Probe',
      interfaceBus: `${busNote} · RS-485/Modbus`,
      metrics: ['Moisture (%)', 'N-P-K (mg/kg)', 'pH'],
      calibrationOffset: 'pH 4.01 / 7.00 2-point buffer',
      lastCalibrated: '2026-11-14',
      health,
      lastReadingAt,
      errorMessage: null,
    },
  ];
}

export function buildActuatorRecords(
  mode: OperatingMode,
  controls: EquipmentControls,
  env: EnvironmentState,
  hygiene: HygieneState,
  emergencyStop: boolean,
  online: boolean,
  lastCmdAt: string | null,
  lastAckAt: string | null
): ActuatorDeviceRecord[] {
  const baseHealth: ActuatorDeviceRecord['health'] = emergencyStop
    ? 'INTERLOCKED'
    : mode === 'simulation'
      ? 'SIMULATED'
      : online
        ? 'ONLINE'
        : 'OFFLINE';
  const chPrefix = mode === 'simulation' ? 'Simulated Relay' : 'Pi Relay (Configure Pin)';

  return [
    {
      id: 'act-humidifier',
      name: 'Ultrasonic Piezo Humidifier (1.7 MHz)',
      controlKey: 'ultrasonicHumidifierOn',
      interfaceChannel: `${chPrefix} · CH-01`,
      interlocks: ['Water Tank > 2%', 'E-Stop Clear'],
      currentState: controls.ultrasonicHumidifierOn ? `ON (${env.ultrasonicMistOutputMlHr} mL/hr)` : 'OFF',
      health: env.waterTankLevelPct <= 2 ? 'INTERLOCKED' : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-heating',
      name: 'Finned PTC Heating Element',
      controlKey: 'heatingOn',
      interfaceChannel: `${chPrefix} · CH-02`,
      interlocks: ['Cooling Mutual Exclusion', 'Temp <= 35°C', 'Door Closed (Auto)'],
      currentState: controls.heatingOn ? `ON (SP ${controls.tempSetpoint.toFixed(1)}°C)` : 'OFF',
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-cooling',
      name: 'Refrigeration Cooling Loop',
      controlKey: 'coolingOn',
      interfaceChannel: `${chPrefix} · CH-03`,
      interlocks: ['Heating Mutual Exclusion', 'Temp >= 10°C', 'Door Closed (Auto)'],
      currentState: controls.coolingOn ? `ON (SP ${controls.tempSetpoint.toFixed(1)}°C)` : 'OFF',
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-exhaust',
      name: 'Upper Filtered Exhaust Fan',
      controlKey: 'exhaustFanOn',
      interfaceChannel: `${chPrefix} · CH-04`,
      interlocks: ['E-Stop Clear'],
      currentState: controls.exhaustFanOn ? `ON (${env.esp32VentState})` : 'OFF',
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-hepa-blower',
      name: 'H13/H14 HEPA Supply Fan & Damper',
      controlKey: 'hepaBlowerOn',
      interfaceChannel: `${chPrefix} · PWM-01`,
      interlocks: ['HEPA ΔP Monitor', 'E-Stop Clear'],
      currentState: controls.hepaBlowerOn ? `ON (${controls.freshAirInletPct}% inlet)` : 'OFF',
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-circ',
      name: 'Plenum Circulation Fans',
      controlKey: 'circulationFansOn',
      interfaceChannel: `${chPrefix} · PWM-02`,
      interlocks: ['E-Stop Clear'],
      currentState: controls.circulationFansOn ? `ON (${controls.circulationFanSpeedPct}%)` : 'OFF',
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-sprinkler',
      name: 'Overhead Brass Micro-Sprinklers',
      controlKey: 'sprinklerOn',
      interfaceChannel: `${chPrefix} · CH-05`,
      interlocks: ['Door Closed', 'Water Tank > 2%', 'E-Stop Clear'],
      currentState: controls.sprinklerOn ? `ON (${env.sprinklerFlowLpm.toFixed(1)} L/m)` : 'OFF',
      health: hygiene.doorOpen || env.waterTankLevelPct <= 2 ? 'INTERLOCKED' : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-feeding',
      name: 'Nutrient Feeding Pan Solenoid / Pump',
      controlKey: 'feedingPumpOn',
      interfaceChannel: `${chPrefix} · CH-06`,
      interlocks: ['Human Approval Required', 'Feeding Pan > 2%', 'Door Closed'],
      currentState: controls.feedingPumpOn ? `DISPENSING (${env.feedingPanLevelPct.toFixed(0)}%)` : `IDLE (${env.feedingPanLevelPct.toFixed(0)}%)`,
      health: hygiene.doorOpen || env.feedingPanLevelPct <= 2 ? 'INTERLOCKED' : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-uv-air',
      name: 'Shielded 254 nm UV-C Inlet Sterilizer',
      controlKey: 'uvAirSterilizerOn',
      interfaceChannel: `${chPrefix} · CH-07`,
      interlocks: ['E-Stop Clear'],
      currentState: controls.uvAirSterilizerOn ? 'ON (STERILIZING)' : 'OFF',
      health: baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
    {
      id: 'act-uv-cavity',
      name: 'Cavity UV-C Sanitization Lamp (254 nm)',
      controlKey: 'uvCavitySanitizeOn',
      interfaceChannel: `${chPrefix} · CH-08`,
      interlocks: ['Door Closed Mandatory', 'Human Between-Batch Only'],
      currentState: controls.uvCavitySanitizeOn ? 'ON (SANITIZING)' : 'OFF',
      health: hygiene.doorOpen ? 'INTERLOCKED' : baseHealth,
      lastCommandAt: lastCmdAt,
      lastAckAt,
    },
  ];
}

export class SimulatedHardwareAdapter implements HardwareAdapter {
  readonly mode: OperatingMode = 'simulation';
  readonly name = 'Digital Twin Edge Controller (Simulated Physics)';
  private lastCmdAt: string | null = null;
  private lastAckAt: string | null = null;

  async sendCommand(
    commandId: string,
    patch: Partial<EquipmentControls> & { sprayOnceMode?: EnvironmentState['sprayAgentMode'] }
  ) {
    const now = new Date().toISOString();
    this.lastCmdAt = now;
    this.lastAckAt = now;
    const keys = Object.keys(patch).join(', ') || 'noop';
    return {
      status: 'ACKED' as const,
      detail: `Twin controller acknowledged command ${commandId} (${keys}).`,
      ackTimestamp: now,
    };
  }

  getStatusSummary(
    env: EnvironmentState,
    controls: EquipmentControls,
    hygiene: HygieneState,
    emergencyStop: boolean
  ): HardwareStatusSummary {
    const now = new Date().toISOString();
    return {
      mode: 'simulation',
      adapterName: this.name,
      controllerId: 'SIM-PI-CHAMBER-01',
      controllerType: 'Raspberry Pi 4/5',
      protocol: 'Simulated Internal Bus',
      connectionStatus: 'SIMULATED',
      lastHeartbeatAt: now,
      lastValidPacketAt: now,
      offlineReason: null,
      reconnectAttempts: 0,
      piFirmwareVersion: 'digital-twin-sim-1.0.0',
      sensors: buildDefaultSensors('simulation', now),
      actuators: buildActuatorRecords(
        'simulation',
        controls,
        env,
        hygiene,
        emergencyStop,
        true,
        this.lastCmdAt,
        this.lastAckAt
      ),
    };
  }
}

export function validateLiveTelemetryPacket(payload: unknown, nowMs = Date.now()): HardwareTelemetryInput {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Telemetry payload must be a JSON object.');
  }
  const p = payload as Record<string, unknown>;
  if (p.source !== 'LIVE_DEVICE') {
    throw new Error('Live device packet must specify source="LIVE_DEVICE".');
  }
  if (p.quality !== 'ok' && p.quality !== 'degraded') {
    throw new Error('Live device packet must specify quality="ok" or "degraded".');
  }
  if (typeof p.deviceId !== 'string' || !p.deviceId.trim()) {
    throw new Error('Live device packet missing valid deviceId.');
  }
  const ts = typeof p.timestamp === 'string' ? Date.parse(p.timestamp) : NaN;
  if (!Number.isFinite(ts)) {
    throw new Error('Live device packet missing valid ISO-8601 timestamp.');
  }
  if (nowMs - ts > HARDWARE_TIMEOUT_MS || ts - nowMs > 5_000) {
    throw new Error('Live device packet timestamp is stale or clock-skewed.');
  }

  const numericLimits: Array<[string, number, number]> = [
    ['temperatureC', -40, 100],
    ['humidityPct', 0, 100],
    ['co2Ppm', 0, 100_000],
    ['pressureDiffPa', -2500, 2500],
    ['airflowM3h', 0, 100_000],
    ['waterLevelPct', 0, 100],
  ];
  for (const [field, min, max] of numericLimits) {
    const val = p[field];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
      throw new Error(`Invalid live reading for ${field}.`);
    }
  }
  if (typeof p.doorClosed !== 'boolean') {
    throw new Error('Live device packet missing boolean doorClosed.');
  }

  return payload as HardwareTelemetryInput;
}

export class RaspberryPiHardwareAdapter implements HardwareAdapter {
  readonly mode: OperatingMode = 'real_device';
  readonly name = 'Raspberry Pi Edge Bridge (MQTT / WebSocket / REST)';

  private controllerId = 'raspi-chamber-01';
  private firmwareVersion: string | null = null;
  private lastHeartbeatAt: string | null = null;
  private lastValidPacketAt: string | null = null;
  private lastPacketMs = 0;
  private lastPacket: HardwareTelemetryInput | null = null;
  private offlineReason: string | null =
    'Awaiting verified Raspberry Pi telemetry heartbeat (configure MQTT_BROKER_URL or POST /api/hardware/telemetry).';
  private reconnectAttempts = 0;
  private lastCmdAt: string | null = null;
  private lastAckAt: string | null = null;
  private mqttClient: mqtt.MqttClient | null = null;
  private pendingAcks = new Map<
    string,
    { resolve: (ack: HardwareCommandAck) => void; timer: NodeJS.Timeout }
  >();
  private onTelemetryCallback?: (packet: HardwareTelemetryInput) => void;
  private onAckCallback?: (ack: HardwareCommandAck) => void;

  configureCallbacks(
    onTelemetry: (packet: HardwareTelemetryInput) => void,
    onAck: (ack: HardwareCommandAck) => void
  ): void {
    this.onTelemetryCallback = onTelemetry;
    this.onAckCallback = onAck;
  }

  startMqttIfConfigured(): void {
    const brokerUrl = process.env.MQTT_BROKER_URL?.trim();
    if (!brokerUrl || this.mqttClient) return;

    const prefix = process.env.MQTT_TOPIC_PREFIX?.trim() || 'urban-hyphae/chamber-01';
    this.mqttClient = mqtt.connect(brokerUrl, {
      username: process.env.MQTT_USERNAME || undefined,
      password: process.env.MQTT_PASSWORD || undefined,
      reconnectPeriod: 5000,
    });

    this.mqttClient.on('connect', () => {
      this.offlineReason = null;
      this.mqttClient?.subscribe([`${prefix}/telemetry`, `${prefix}/ack`]);
    });

    this.mqttClient.on('reconnect', () => {
      this.reconnectAttempts += 1;
    });

    this.mqttClient.on('error', (err) => {
      this.offlineReason = `MQTT connection error: ${err.message}`;
    });

    this.mqttClient.on('message', (topic, message) => {
      try {
        const parsed = JSON.parse(message.toString('utf8'));
        if (topic.endsWith('/telemetry')) {
          const valid = this.ingestTelemetry(parsed);
          this.onTelemetryCallback?.(valid);
        } else if (topic.endsWith('/ack')) {
          const ack = parsed as HardwareCommandAck;
          this.handleAck(ack);
          this.onAckCallback?.(ack);
        }
      } catch (err) {
        this.offlineReason = err instanceof Error ? err.message : 'Invalid MQTT payload';
      }
    });
  }

  stop(): void {
    if (this.mqttClient) {
      this.mqttClient.end(true);
      this.mqttClient = null;
    }
    for (const pending of this.pendingAcks.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingAcks.clear();
  }

  ingestTelemetry(payload: unknown): HardwareTelemetryInput {
    const packet = validateLiveTelemetryPacket(payload);
    if (this.lastPacket && Date.parse(packet.timestamp) < Date.parse(this.lastPacket.timestamp)) {
      throw new Error('Rejected out-of-order Raspberry Pi telemetry timestamp.');
    }
    const nowIso = new Date().toISOString();
    this.controllerId = packet.deviceId;
    this.firmwareVersion = packet.firmwareVersion ?? this.firmwareVersion;
    this.lastHeartbeatAt = nowIso;
    this.lastValidPacketAt = packet.timestamp;
    this.lastPacketMs = Date.now();
    this.lastPacket = packet;
    this.offlineReason = null;
    return packet;
  }

  handleAck(ack: HardwareCommandAck): void {
    this.lastAckAt = ack.timestamp || new Date().toISOString();
    const pending = this.pendingAcks.get(ack.commandId);
    if (pending) {
      clearTimeout(pending.timer);
      this.pendingAcks.delete(ack.commandId);
      pending.resolve(ack);
    }
  }

  isOnline(nowMs = Date.now()): boolean {
    return this.lastPacketMs > 0 && nowMs - this.lastPacketMs <= HARDWARE_TIMEOUT_MS;
  }

  getLastPacket(): HardwareTelemetryInput | null {
    return this.lastPacket;
  }

  markOffline(reason: string): void {
    this.offlineReason = reason;
  }

  async sendCommand(
    commandId: string,
    patch: Partial<EquipmentControls> & { sprayOnceMode?: EnvironmentState['sprayAgentMode'] }
  ) {
    const now = new Date().toISOString();
    this.lastCmdAt = now;

    if (!this.isOnline()) {
      return {
        status: 'REJECTED' as const,
        detail: this.offlineReason ?? 'Raspberry Pi controller is offline.',
        ackTimestamp: null,
      };
    }

    const prefix = process.env.MQTT_TOPIC_PREFIX?.trim() || 'urban-hyphae/chamber-01';
    if (this.mqttClient?.connected) {
      const ackPromise = new Promise<HardwareCommandAck | null>((resolve) => {
        const timer = setTimeout(() => {
          this.pendingAcks.delete(commandId);
          resolve(null);
        }, 4000);
        this.pendingAcks.set(commandId, { resolve, timer });
      });

      this.mqttClient.publish(
        `${prefix}/commands`,
        JSON.stringify({ commandId, timestamp: now, patch })
      );

      const ack = await ackPromise;
      if (!ack) {
        return {
          status: 'TIMEOUT' as const,
          detail: `Command ${commandId} sent over MQTT, awaiting Raspberry Pi execution ack (timed out after 4s).`,
          ackTimestamp: null,
        };
      }
      return {
        status: ack.accepted ? ('ACKED' as const) : ('REJECTED' as const),
        detail: ack.message,
        ackTimestamp: ack.timestamp,
      };
    }

    // Without MQTT broker, commands queue for HTTP/WS Pi agent pull & ack
    return {
      status: 'SENT' as const,
      detail: `Command ${commandId} queued on gateway for Raspberry Pi agent acknowledgement.`,
      ackTimestamp: null,
    };
  }

  getStatusSummary(
    env: EnvironmentState,
    controls: EquipmentControls,
    hygiene: HygieneState,
    emergencyStop: boolean
  ): HardwareStatusSummary {
    const nowMs = Date.now();
    const online = this.isOnline(nowMs);
    const hasEverConnected = this.lastPacketMs > 0;
    const connectionStatus: HardwareStatusSummary['connectionStatus'] = online
      ? 'ONLINE'
      : hasEverConnected
        ? 'STALE'
        : 'OFFLINE';

    const offlineReason = online
      ? null
      : hasEverConnected
        ? `No Raspberry Pi telemetry received for > ${HARDWARE_TIMEOUT_MS / 1000}s (last sample: ${this.lastValidPacketAt}).`
        : this.offlineReason;

    return {
      mode: 'real_device',
      adapterName: this.name,
      controllerId: this.controllerId,
      controllerType: 'Raspberry Pi 4/5',
      protocol: process.env.MQTT_BROKER_URL ? 'MQTT + Gateway API' : 'Gateway REST / WebSocket',
      connectionStatus,
      lastHeartbeatAt: this.lastHeartbeatAt,
      lastValidPacketAt: this.lastValidPacketAt,
      offlineReason,
      reconnectAttempts: this.reconnectAttempts,
      piFirmwareVersion: this.firmwareVersion,
      sensors: buildDefaultSensors('real_device', this.lastValidPacketAt).map((s) => ({
        ...s,
        health: online ? 'ONLINE' : 'OFFLINE',
        errorMessage: offlineReason,
      })),
      actuators: buildActuatorRecords(
        'real_device',
        controls,
        env,
        hygiene,
        emergencyStop,
        online,
        this.lastCmdAt,
        this.lastAckAt
      ),
    };
  }
}
