import React from 'react';
import type { AlertLevel, ContaminationStatus } from '../types/chamber';

export function ContaminationStatusLabel({ status }: { status: ContaminationStatus }) {
  const styles: Record<ContaminationStatus, { color: string; glyph: string }> = {
    Normal: { color: 'text-[#38b77c]', glyph: '●' },
    Warning: { color: 'text-[#d99226]', glyph: '▲' },
    Critical: { color: 'text-[#e05252]', glyph: '✖' },
    'Under Inspection': { color: 'text-[#e0a63a]', glyph: '◆' },
    Isolated: { color: 'text-[#d96b6b]', glyph: '■' },
  };
  const cfg = styles[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.color}`}>
      <span aria-hidden="true" className="text-[10px]">
        {cfg.glyph}
      </span>
      <span>{status}</span>
    </span>
  );
}

export function AlertLevelLabel({ level }: { level: AlertLevel }) {
  const styles: Record<AlertLevel, { color: string; glyph: string }> = {
    INFO: { color: 'text-[#60a5fa]', glyph: '●' },
    WARNING: { color: 'text-[#d99226]', glyph: '▲' },
    CRITICAL: { color: 'text-[#e05252]', glyph: '✖' },
  };
  const cfg = styles[level];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-mono-tabular font-semibold whitespace-nowrap ${cfg.color}`}>
      <span aria-hidden="true" className="text-[10px]">
        {cfg.glyph}
      </span>
      <span>{level}</span>
    </span>
  );
}
