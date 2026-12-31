import type { ReactNode } from 'react';
import type { Status } from './api';

const zone = 'Asia/Kolkata';
export const time = (iso: string | number) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const day = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));

export type Toast = { id: number; text: string; bad?: boolean };
export type Notify = (text: string, bad?: boolean) => void;

const STATUS: Record<Status, [string, string]> = {
  CONFIRMED: ['Confirmed', 'bg-cobalt/10 text-cobalt'],
  WAITLISTED: ['Waitlisted', 'bg-wait/10 text-wait'],
  CHECKED_IN: ['Checked in', 'bg-go/10 text-go'],
  NO_SHOW: ['No-show', 'bg-stop/10 text-stop'],
  CANCELLED: ['Cancelled', 'bg-line text-muted'],
};

export function Badge({ status, position }: { status: Status; position?: number | null }) {
  const [label, colour] = STATUS[status];
  return (
    <span className={`inline-block whitespace-nowrap rounded px-2 py-1 text-sm font-semibold ${colour}`}>
      {label}
      {position ? `, number ${position}` : ''}
    </span>
  );
}

/** One segment per seat. */
export function Seats({ taken, capacity }: { taken: number; capacity: number }) {
  return (
    <div aria-hidden className="flex gap-1">
      {Array.from({ length: capacity }, (_, i) => (
        <span key={i} className={`h-2 min-w-0 flex-1 rounded-sm ${i < taken ? 'bg-ink' : 'bg-line'}`} />
      ))}
    </div>
  );
}

export function Select({ label, value, onChange, children }: {
  label: string; value: string; onChange: (value: string) => void; children: ReactNode;
}) {
  return (
    <label className="block min-w-0 flex-1 text-sm font-semibold text-muted">
      {label}
      <select className="field mt-1 text-base text-ink" value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </label>
  );
}

export function Loading() {
  return (
    <div role="status" className="space-y-2">
      <span className="sr-only">Loading</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="panel h-24 animate-pulse motion-reduce:animate-none" />
      ))}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg border border-dashed border-line p-6 text-muted">{children}</p>
);

export function Problem({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="panel mb-3 flex flex-wrap items-center justify-between gap-3 border-stop p-4">
      <p className="text-stop">{message}</p>
      <button className="btn-quiet" onClick={retry}>Try again</button>
    </div>
  );
}
