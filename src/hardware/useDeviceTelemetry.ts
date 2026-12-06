import { useEffect, useState } from 'react';
import { DEVICE_STALE_MS, fetchDeviceReading, type SensorReadingPacket } from './iotAdapter';

interface DeviceTelemetry {
  endpoint: string;
  status: 'connecting' | 'current' | 'stale' | 'offline';
  message: string;
  packet: SensorReadingPacket | null;
  history: SensorReadingPacket[];
}

const pending = (endpoint: string): DeviceTelemetry => ({
  endpoint, status: 'connecting', message: 'Waiting for a validated gateway reading.', packet: null, history: [],
});

export function useDeviceTelemetry(endpoint: string) {
  const [reading, setReading] = useState(() => pending(endpoint));
  useEffect(() => {
    if (!endpoint) return;
    let stopped = false;
    let timer: number;
    let controller: AbortController;

    async function poll() {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 4500);
      try {
        const packet = await fetchDeviceReading(endpoint, controller.signal);
        if (stopped) return;
        setReading((previous) => {
          const history = previous.endpoint === endpoint && previous.packet?.deviceId === packet.deviceId
            ? previous.history : [];
          const latest = history.at(-1);
          if (latest && Date.parse(packet.timestamp) < Date.parse(latest.timestamp)) {
            return { ...previous, status: 'stale', message: 'Gateway timestamps moved backwards.' };
          }
          return {
            endpoint, status: 'current', message: 'Validated REST telemetry received.',
            packet: latest && Date.parse(latest.timestamp) === Date.parse(packet.timestamp) ? latest : packet,
            history: latest && Date.parse(latest.timestamp) === Date.parse(packet.timestamp) ? history : [...history.slice(-23), packet],
          };
        });
      } catch (error) {
        if (stopped) return;
        const message = error instanceof TypeError ? 'Gateway request failed. Check the URL, network and CORS settings.'
          : error instanceof Error && error.name === 'AbortError' ? 'Gateway request timed out.'
            : error instanceof Error ? error.message : 'Gateway request failed.';
        setReading((previous) => {
          const state = previous.endpoint === endpoint ? previous : pending(endpoint);
          return { ...state, message, status: state.packet ? 'stale' : 'offline' };
        });
      } finally {
        window.clearTimeout(timeout);
        if (!stopped) timer = window.setTimeout(poll, 3000);
      }
    }

    void poll();
    return () => {
      stopped = true;
      controller?.abort();
      window.clearTimeout(timer);
      setReading(pending(''));
    };
  }, [endpoint]);

  useEffect(() => {
    if (!endpoint || reading.endpoint !== endpoint || reading.status !== 'current' || !reading.packet) return;
    const packet = reading.packet;
    const remaining = Math.max(0, Date.parse(packet.timestamp) + DEVICE_STALE_MS - Date.now());
    const expiration = window.setTimeout(() => {
      setReading((previous) => previous.endpoint === endpoint && previous.packet === packet && previous.status === 'current'
        ? { ...previous, status: 'stale', message: 'The last validated packet has expired.' }
        : previous);
    }, remaining);
    return () => window.clearTimeout(expiration);
  }, [endpoint, reading.endpoint, reading.packet, reading.status]);

  return reading.endpoint === endpoint ? reading : pending(endpoint);
}
