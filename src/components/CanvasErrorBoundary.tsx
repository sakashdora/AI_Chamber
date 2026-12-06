import React from 'react';

interface Props {
  fallbackTitle?: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

export class CanvasErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full min-h-[240px] items-center justify-center border border-[#262f38] bg-[#0e1318] p-6 text-center text-xs text-[#9aa8b6]">
          <div>
            <p className="font-semibold text-[#eef2f5]">
              {this.props.fallbackTitle ?? '3D Viewport Unavailable'}
            </p>
            <p className="mt-1">
              WebGL rendering encountered an error on this device. Telemetry and controls remain active.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
