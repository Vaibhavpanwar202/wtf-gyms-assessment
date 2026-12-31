import { useEffect, useRef, useState } from 'react';
import { api, Gym, Roster, Slot } from './api';
import { useLive, useNow, useResource } from './hooks';
import { Badge, day, Empty, Loading, Notify, Problem, Seats, Select, time } from './ui';

const staff = { 'X-Role': 'staff' };
const EVENT_TEXT: Record<string, string> = {
  booked: 'booked a seat',
  waitlisted: 'joined the waitlist',
  cancelled: 'cancelled',
  promoted: 'moved up from the waitlist',
  checked_in: 'checked in',
  no_show: 'was marked a no-show',
};

export default function Desk({ gyms, gymId, setGym, notify, onLive }: {
  gyms: Gym[]; gymId: string; setGym: (id: string) => void; notify: Notify; onLive: (live: boolean) => void;
}) {
  const now = useNow();
  const [chosen, setSlot] = useState('');
  const slots = useResource(gymId, () => api<Slot[]>(`/api/slots?gymId=${gymId}`));
  // Default to the next class that has not started.
  const slotId = slots.data?.some((s) => s.id === chosen)
    ? chosen
    : (slots.data?.find((s) => new Date(s.startsAt).getTime() > now) ?? slots.data?.[0])?.id ?? '';
  const roster = useResource(slotId || null, () => api<Roster>(`/api/slots/${slotId}/roster`, { headers: staff }));
  const [feed, setFeed] = useState<{ id: number; text: string }[]>([]);
  const counter = useRef(0);

  const live = useLive((event) => {
    if (event.type === 'resync') {
      void slots.reload();
      void roster.reload();
      return;
    }
    void slots.reload();
    if (event.slotId !== slotId) return;
    void roster.reload();
    const text = `${event.memberId} ${EVENT_TEXT[event.type]}`;
    setFeed((old) => [{ id: ++counter.current, text: `${time(Date.now())}: ${text}` }, ...old].slice(0, 5));
    if (event.type === 'promoted') notify(text);
  });
  useEffect(() => onLive(live), [live, onLive]);

  const inFlight = useRef(new Set<string>());
  async function checkIn(id: string, name: string) {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    try {
      await api(`/api/bookings/${id}/check-in`, { method: 'POST', headers: staff });
      notify(`${name} checked in.`);
    } catch (error) {
      notify((error as Error).message, true);
    } finally {
      await roster.reload();
      inFlight.current.delete(id);
    }
  }

  const data = roster.data;
  const startsAt = data ? new Date(data.slot.startsAt).getTime() : 0;
  const windowOpen = now >= startsAt - 15 * 60_000 && now <= startsAt + 20 * 60_000;

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <Select label="Gym" value={gymId} onChange={(id) => { setGym(id); setFeed([]); }}>
          {gyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </Select>
        <Select label="Class" value={slotId} onChange={(id) => { setSlot(id); setFeed([]); }}>
          {slots.data?.map((s) => <option key={s.id} value={s.id}>{time(s.startsAt)} {s.title} ({day(s.startsAt)})</option>)}
        </Select>
      </div>

      {(slots.error || roster.error) && (
        <Problem message={(slots.error ?? roster.error)!} retry={() => { void slots.reload(); void roster.reload(); }} />
      )}
      {slots.data?.length === 0 && <Empty>No classes to show for this gym.</Empty>}
      {!data && !roster.error && slots.data?.length !== 0 && <Loading />}

      {data && (
        <>
          <dl className="panel mb-3 grid grid-cols-2 sm:grid-cols-4">
            {([['Confirmed', data.counts.confirmed], ['Checked in', data.counts.checkedIn],
               ['Waitlisted', data.counts.waitlisted], ['No-show', data.counts.noShow]] as const).map(([label, value]) => (
              <div key={label} className="p-4">
                <dt className="text-sm text-muted">{label}</dt>
                <dd className="font-board text-4xl">{value}</dd>
              </div>
            ))}
          </dl>
          <Seats taken={data.slot.confirmedCount} capacity={data.slot.capacity} />
          <p className="mb-5 mt-2 text-sm text-muted">
            {data.slot.confirmedCount} of {data.slot.capacity} seats taken.{' '}
            {windowOpen ? 'Check-in is open.' : now < startsAt ? `Check-in opens at ${time(startsAt - 15 * 60_000)}.` : 'Check-in has closed.'}
          </p>

          {data.bookings.length === 0 ? (
            <Empty>Nobody has booked this class yet.</Empty>
          ) : (
            <ul className="panel divide-y divide-line">
              {data.bookings.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                  <div className="min-w-0 flex-1 basis-44">
                    <p className="font-semibold">{b.memberName}</p>
                    <p className="text-sm text-muted">{b.memberId}, plan ends {day(b.planEnd)}</p>
                  </div>
                  <Badge status={b.status} position={b.waitlistPosition} />
                  <div className="ml-auto w-32 text-right text-sm text-muted">
                    {b.status === 'CONFIRMED' && (
                      <button className="btn-primary w-full" disabled={!windowOpen} onClick={() => checkIn(b.id, b.memberName)}>
                        Check in<span className="sr-only"> {b.memberName}</span>
                      </button>
                    )}
                    {b.checkedInAt && `at ${time(b.checkedInAt)}`}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h2 className="mb-2 mt-6 font-semibold">Latest changes</h2>
          <ul aria-live="polite" className="text-sm text-muted">
            {feed.length === 0 && <li>Changes to this class appear here as they happen.</li>}
            {feed.map((item) => <li key={item.id}>{item.text}</li>)}
          </ul>
        </>
      )}
    </>
  );
}
