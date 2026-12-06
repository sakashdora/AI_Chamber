import type { useEcosystemClient } from '../api/ecosystemClient';
import { ChamberViewport3D, type ChamberEquipmentFocus } from '../components/ChamberViewport3D';
import { ChamberClientProvider } from '../context/ChamberContext';

export default function AutomationChamber({ client, equipmentFocus, locateRequest, onTraySelect, liveChangeLabel, presentationPaused }: {
  client: ReturnType<typeof useEcosystemClient>;
  equipmentFocus?: ChamberEquipmentFocus;
  locateRequest: number;
  onTraySelect?: (level: number) => void;
  liveChangeLabel?: string;
  presentationPaused?: boolean;
}) {
  return (
    <ChamberClientProvider client={client} shared>
      <ChamberViewport3D mode="automation" defaultCutaway equipmentFocus={equipmentFocus}
        locateRequest={locateRequest} onTraySelect={onTraySelect} liveChangeLabel={liveChangeLabel} presentationPaused={presentationPaused} />
    </ChamberClientProvider>
  );
}
