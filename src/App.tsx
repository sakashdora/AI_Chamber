import { ChamberMonitorApp } from './components/ChamberMonitorApp';
import { ChamberProvider } from './context/ChamberContext';

export default function App() {
  return (
    <ChamberProvider>
      <ChamberMonitorApp />
    </ChamberProvider>
  );
}
