import type {
  EnvironmentState,
  EquipmentControls,
  HardwareStatusSummary,
  HygieneState,
  OperatingMode,
  StageEnvironmentTarget,
} from '../src/types/chamber';

export interface SafetyValidationContext {
  operatingMode: OperatingMode;
  emergencyStop: boolean;
  environment: EnvironmentState;
  controls: EquipmentControls;
  hygiene: HygieneState;
  stageTarget: StageEnvironmentTarget;
  hardwareStatus: HardwareStatusSummary;
}

export interface SafetyControlResult {
  approved: boolean;
  sanitizedPatch: Partial<EquipmentControls>;
  triggerSprayOnce?: EnvironmentState['sprayAgentMode'];
  reason: string;
  interlocksTriggered: string[];
}

export const OPERATING_LIMITS = {
  tempSetpoint: { min: 10, max: 35, unit: '°C' },
  humidityTarget: { min: 40, max: 98, unit: '%' },
  co2TargetPpm: { min: 400, max: 5000, unit: 'ppm' },
  freshAirInletPct: { min: 0, max: 100, unit: '%' },
  circulationFanSpeedPct: { min: 0, max: 100, unit: '%' },
  maxNutrientSingleDose: { kg: 2.0, L: 2.0, g: 500, mL: 1000 },
} as const;

export function validateControlPatch(
  rawPatch: Partial<EquipmentControls> & { sprayOnceMode?: EnvironmentState['sprayAgentMode'] },
  ctx: SafetyValidationContext
): SafetyControlResult {
  const interlocks: string[] = [];

  if (ctx.emergencyStop) {
    return {
      approved: false,
      sanitizedPatch: {},
      reason: 'Blocked: Emergency Stop is active. Administrator reset required before actuator commands.',
      interlocksTriggered: ['EMERGENCY_STOP'],
    };
  }

  if (
    ctx.operatingMode === 'real_device' &&
    ctx.hardwareStatus.connectionStatus !== 'ONLINE'
  ) {
    return {
      approved: false,
      sanitizedPatch: {},
      reason: `Blocked: Real hardware controller is ${ctx.hardwareStatus.connectionStatus}. Commands cannot execute while offline or stale.`,
      interlocksTriggered: ['HARDWARE_OFFLINE'],
    };
  }

  const sanitized: Partial<EquipmentControls> = {};
  const allowedBooleans: Array<keyof EquipmentControls> = [
    'coolingOn',
    'heatingOn',
    'humidifierOn',
    'ultrasonicHumidifierOn',
    'sprinklerOn',
    'mistingOn',
    'exhaustFanOn',
    'circulationFansOn',
    'lightingOn',
    'redLightOn',
    'uvAirSterilizerOn',
    'uvCavitySanitizeOn',
    'lightingScheduleEnabled',
    'hepaBlowerOn',
    'feedingPumpOn',
    'co2DosingEnabled',
    'autoControlEnabled',
    'audibleAlarmEnabled',
    'alarmMuted',
  ];

  for (const key of allowedBooleans) {
    if (key in rawPatch && typeof rawPatch[key] === 'boolean') {
      (sanitized as Record<string, unknown>)[key] = rawPatch[key];
    }
  }

  // Mutual exclusion heating vs cooling
  if (sanitized.coolingOn === true) sanitized.heatingOn = false;
  if (sanitized.heatingOn === true) sanitized.coolingOn = false;

  // Numeric operating bounds checks
  const numericBounds: Array<[keyof EquipmentControls, number, number]> = [
    ['tempSetpoint', OPERATING_LIMITS.tempSetpoint.min, OPERATING_LIMITS.tempSetpoint.max],
    ['humidityTarget', OPERATING_LIMITS.humidityTarget.min, OPERATING_LIMITS.humidityTarget.max],
    ['co2TargetPpm', OPERATING_LIMITS.co2TargetPpm.min, OPERATING_LIMITS.co2TargetPpm.max],
    ['freshAirInletPct', OPERATING_LIMITS.freshAirInletPct.min, OPERATING_LIMITS.freshAirInletPct.max],
    ['circulationFanSpeedPct', OPERATING_LIMITS.circulationFanSpeedPct.min, OPERATING_LIMITS.circulationFanSpeedPct.max],
    ['lightingStartHour', 0, 23],
    ['lightingEndHour', 0, 23],
  ];

  for (const [key, min, max] of numericBounds) {
    if (key in rawPatch) {
      const val = rawPatch[key];
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return {
          approved: false,
          sanitizedPatch: {},
          reason: `Rejected invalid numeric value for ${String(key)}.`,
          interlocksTriggered: ['INVALID_INPUT'],
        };
      }
      if (val < min || val > max) {
        return {
          approved: false,
          sanitizedPatch: {},
          reason: `Rejected ${String(key)}=${val}; safe operating limits are ${min} to ${max}.`,
          interlocksTriggered: ['OPERATING_LIMIT_EXCEEDED'],
        };
      }
      (sanitized as Record<string, unknown>)[key] = val;
    }
  }

  // Door open safety interlocks
  if (ctx.hygiene.doorOpen) {
    if (sanitized.uvCavitySanitizeOn) {
      sanitized.uvCavitySanitizeOn = false;
      interlocks.push('DOOR_INTERLOCK_UV_CAVITY');
    }
    if (sanitized.sprinklerOn) {
      sanitized.sprinklerOn = false;
      interlocks.push('DOOR_INTERLOCK_SPRINKLER');
    }
    if (sanitized.mistingOn) {
      sanitized.mistingOn = false;
      interlocks.push('DOOR_INTERLOCK_MISTING');
    }
    if (rawPatch.sprayOnceMode) {
      interlocks.push('DOOR_INTERLOCK_SPRAY_ONCE');
    }
  }

  // Water dry-run interlock
  if (ctx.environment.waterTankLevelPct <= 2) {
    if (
      sanitized.humidifierOn ||
      sanitized.ultrasonicHumidifierOn ||
      sanitized.mistingOn ||
      sanitized.sprinklerOn ||
      rawPatch.sprayOnceMode
    ) {
      sanitized.humidifierOn = false;
      sanitized.ultrasonicHumidifierOn = false;
      sanitized.mistingOn = false;
      sanitized.sprinklerOn = false;
      interlocks.push('DRY_RUN_WATER_TANK');
    }
  }

  // Feeding pan empty interlock
  if (ctx.environment.feedingPanLevelPct <= 2 && sanitized.feedingPumpOn) {
    sanitized.feedingPumpOn = false;
    interlocks.push('DRY_RUN_FEEDING_PAN');
  }

  // HEPA failure hold for active climate actuation
  if (ctx.environment.hepaStatus === 'Failed' && sanitized.autoControlEnabled === true) {
    interlocks.push('HEPA_FAILURE_HOLD');
  }

  const triggerSprayOnce =
    rawPatch.sprayOnceMode &&
    !ctx.hygiene.doorOpen &&
    ctx.environment.waterTankLevelPct > 2
      ? rawPatch.sprayOnceMode
      : undefined;

  const nothingLeft = Object.keys(sanitized).length === 0 && !triggerSprayOnce;
  if (nothingLeft && interlocks.length > 0) {
    return {
      approved: false,
      sanitizedPatch: {},
      reason: `Blocked by safety interlock(s): ${interlocks.join(', ')}.`,
      interlocksTriggered: interlocks,
    };
  }

  return {
    approved: true,
    sanitizedPatch: sanitized,
    triggerSprayOnce,
    reason:
      interlocks.length > 0
        ? `Approved with safety interlock clamp(s): ${interlocks.join(', ')}.`
        : 'All deterministic safety checks and operating limits passed.',
    interlocksTriggered: interlocks,
  };
}

export function validateNutrientDispense(params: {
  humanApproved: boolean;
  actorRole: string;
  quantity: number;
  unit: 'kg' | 'L' | 'g' | 'mL';
  availableStock: number;
  ctx: SafetyValidationContext;
}): { approved: boolean; reason: string } {
  if (params.actorRole === 'ai_engine' || !params.humanApproved) {
    return {
      approved: false,
      reason:
        'Blocked: Automated nutrient dispensing cannot execute from an AI response alone. Requires explicit human operator approval, verified recipe quantity, and safety interlock clearance.',
    };
  }
  if (params.ctx.emergencyStop) {
    return { approved: false, reason: 'Blocked: Emergency Stop is active.' };
  }
  if (params.ctx.hygiene.doorOpen) {
    return {
      approved: false,
      reason: 'Blocked: Chamber door is open. Close door latch before dispensing.',
    };
  }
  if (params.ctx.environment.feedingPanLevelPct <= 2) {
    return {
      approved: false,
      reason: 'Blocked: Feeding pan level is critically low (<= 2%). Refill reservoir first.',
    };
  }
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    return { approved: false, reason: 'Blocked: Calibrated quantity must be greater than zero.' };
  }
  const maxAllowed = OPERATING_LIMITS.maxNutrientSingleDose[params.unit];
  if (params.quantity > maxAllowed) {
    return {
      approved: false,
      reason: `Blocked: Requested quantity (${params.quantity} ${params.unit}) exceeds single-dose safety limit (${maxAllowed} ${params.unit}).`,
    };
  }
  if (params.quantity > params.availableStock) {
    return {
      approved: false,
      reason: `Blocked: Insufficient nutrient inventory (${params.availableStock} ${params.unit} available).`,
    };
  }
  return {
    approved: true,
    reason: 'Calibrated quantity, inventory stock, door seal, and reservoir interlocks verified.',
  };
}
