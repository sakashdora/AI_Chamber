"""
Urban Hyphae Raspberry Pi Edge Agent (Template for Physical Commissioning)

IMPORTANT HARDWARE NOTE:
GPIO pin numbers, I2C bus addresses, and relay active-high/low polarities are
intentionally left as explicit configuration placeholders until verified on the
physical chamber wiring harness. Never assume undocumented pin assignments.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, Optional

GATEWAY_URL = os.environ.get("UH_GATEWAY_URL", "http://localhost:4000")
PI_SHARED_SECRET = os.environ.get("PI_SHARED_SECRET", "")
DEVICE_ID = os.environ.get("UH_DEVICE_ID", "raspi-chamber-01")
FIRMWARE_VERSION = "pi-edge-1.0.0"
POLL_INTERVAL_SEC = float(os.environ.get("UH_POLL_SEC", "3.0"))

# Configure verified GPIO / I2C / RS-485 mappings during physical commissioning:
HARDWARE_PIN_MAP = {
    "i2c_bus": None,            # e.g., 1 for /dev/i2c-1 (SHT35/45, SCD41, SDP810)
    "door_reed_gpio": None,     # e.g., BCM pin for magnetic door reed switch
    "relay_humidifier": None,   # e.g., BCM pin for ultrasonic humidifier relay
    "relay_heating": None,      # e.g., BCM pin for PTC heating SSR
    "relay_cooling": None,      # e.g., BCM pin for refrigeration compressor relay
    "relay_exhaust_fan": None,  # e.g., BCM pin for filtered exhaust fan
    "pwm_hepa_inlet": None,     # e.g., PWM channel for HEPA inline blower
    "relay_feeding_valve": None,# e.g., BCM pin for nutrient feeding solenoid
}


class ChamberHardwareDriver:
    """Replace read_sensors() and apply_actuators() with verified bus drivers."""

    def read_sensors(self) -> Dict[str, Any]:
        raise NotImplementedError(
            "Configure verified SHT35/SCD41/SDP810/GPIO drivers in HARDWARE_PIN_MAP before enabling physical hardware mode."
        )

    def apply_actuators(self, command_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
        # Local fail-safe check: enforce door interlock before relay energization
        return {
            "commandId": command_id,
            "deviceId": DEVICE_ID,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "accepted": False,
            "message": "GPIO pin mapping unconfigured; physical relay output refused safely.",
        }


def post_json(path: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"{GATEWAY_URL.rstrip('/')}{path}",
        data=data,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "x-pi-secret": PI_SHARED_SECRET,
        },
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def build_telemetry_packet(readings: Dict[str, Any], quality: str = "ok") -> Dict[str, Any]:
    return {
        "source": "LIVE_DEVICE",
        "quality": quality,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "deviceId": DEVICE_ID,
        "firmwareVersion": FIRMWARE_VERSION,
        "temperatureC": float(readings["temperatureC"]),
        "humidityPct": float(readings["humidityPct"]),
        "co2Ppm": int(readings["co2Ppm"]),
        "pressureDiffPa": float(readings["pressureDiffPa"]),
        "airflowM3h": float(readings["airflowM3h"]),
        "doorClosed": bool(readings["doorClosed"]),
        "waterLevelPct": float(readings["waterLevelPct"]),
        "hepaFilterDpPa": readings.get("hepaFilterDpPa"),
        "substrateMoisture": readings.get("substrateMoisture"),
        "substratePh": readings.get("substratePh"),
        "feedingPanLevelPct": readings.get("feedingPanLevelPct"),
    }


def run_edge_loop(driver: ChamberHardwareDriver) -> None:
    buffered_packet: Optional[Dict[str, Any]] = None
    while True:
        try:
            raw = driver.read_sensors()
            packet = build_telemetry_packet(raw)
            buffered_packet = packet
            post_json("/api/hardware/telemetry", packet)
        except NotImplementedError as exc:
            print(f"[pi-edge] Waiting for hardware commissioning: {exc}")
        except (urllib.error.URLError, TimeoutError) as exc:
            print(f"[pi-edge] Gateway unreachable ({exc}); retaining local fail-safe.")
            _ = buffered_packet
        time.sleep(POLL_INTERVAL_SEC)


if __name__ == "__main__":
    run_edge_loop(ChamberHardwareDriver())
