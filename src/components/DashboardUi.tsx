import type { ReactNode } from 'react';
import type { AgentEvent, SystemAlert } from '../types/chamber';

export function Panel({ title, subtitle, action, children, className = '' }: {
  title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={'ops-panel ' + className}>
      <div className="ops-panel-heading">
        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function StatusPill({ children, tone = 'green' }: { children: ReactNode; tone?: 'green' | 'amber' | 'red' | 'muted' }) {
  return <span className={'ops-pill ' + tone}><span className="ops-dot" />{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="ops-empty">{children}</p>;
}

export function alertTone(level: SystemAlert['level']) {
  return level === 'CRITICAL' ? 'red' : level === 'WARNING' ? 'amber' : 'muted';
}

export function clockTime(timestamp: string) {
  const date = new Date(timestamp);
  return Number.isFinite(+date) ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : timestamp;
}

export function EventList({ events }: { events: AgentEvent[] }) {
  if (!events.length) return <Empty>Workflow events will appear after the next chamber tick.</Empty>;
  return <ol className="ops-events">
    {events.map((event) => (
      <li key={event.id}>
        <span className={'ops-event-dot ' + event.kind} />
        <div><strong>{event.title}</strong><p>{event.detail}</p></div>
        <time dateTime={event.timestamp}>{clockTime(event.timestamp)}</time>
      </li>
    ))}
  </ol>;
}
