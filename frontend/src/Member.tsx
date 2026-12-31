import { useEffect, useRef, useState } from 'react';
import { api, bookSlot, forgetKey, Gym, Member as Person, MyBooking, Slot } from './api';
import { useLive, useNow, useResource } from './hooks';
import { Badge, day, Empty, Loading, Notify, Problem, Seats, Select, time } from './ui';

const ACTIVE = ['CONFIRMED', 'WAITLISTED', 'CHECKED_IN'];

export default function Member({ gyms, members, gymId, setGym, notify, onLive }: {
  gyms: Gym[]; members: Person[]; gymId: string; setGym: (id: string) => void;
  notify: Notify; onLive: (live: boolean) => void;
}) {
  const [memberId, setMember] = useState(() => localStorage.getItem('member') ?? 'M001');
  const now = useNow();
  const slots = useResource(gymId, () => api<Slot[]>(`/api/slots?gymId=${gymId}`));
  const mine = useResource(memberId, async () => {
    const list = await api<MyBooking[]>('/api/me/bookings', { headers: { 'X-Member-Id': memberId } });
    // A lost response may have left a key behind for a booking that did succeed.
    list.filter((b) => ACTIVE.includes(b.status)).forEach((b) => forgetKey(memberId, b.slotId));
    return list;
  });
  const refresh = () => Promise.all([slots.reload(), mine.reload()]);
  const live = useLive(() => void refresh());
  useEffect(() => onLive(live), [live, onLive]);

  // The ref blocks a second click immediately; state only drives the label.
  const inFlight = useRef(new Set<string>());
  const [busy, setBusy] = useState<string[]>([]);
  async function run(id: string, action: () => Promise<string>) {
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setBusy([...inFlight.current]);
    try {
      notify(await action());
    } catch (error) {
      notify((error as Error).message, true);
    } finally {
      await refresh();
      inFlight.current.delete(id);
      setBusy([...inFlight.current]);
    }
  }

  const book = (slot: Slot) =>
    run(slot.id, async () => {
      const b = await bookSlot(memberId, slot.id);
      return b.status === 'WAITLISTED'
        ? `${slot.title} is full. You joined the waitlist at number ${b.waitlistPosition}.`
        : `Seat booked for ${slot.title} at ${time(slot.startsAt)}.`;
    });

  const cancel = (b: MyBooking) =>
    run(b.id, async () => {
      await api(`/api/bookings/${b.id}`, { method: 'DELETE', headers: { 'X-Member-Id': memberId } });
      forgetKey(memberId, b.slotId);
      return b.status === 'WAITLISTED' ? `You left the waitlist for ${b.title}.` : `Booking for ${b.title} cancelled.`;
    });

  const visible = mine.data?.filter((b) => b.status !== 'CANCELLED');

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <Select label="Gym" value={gymId} onChange={setGym}>
          {gyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </Select>
        <Select label="Member" value={memberId} onChange={(id) => { localStorage.setItem('member', id); setMember(id); }}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.id} {m.name}</option>)}
        </Select>
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="classes">
          <h2 id="classes" className="mb-3 text-xl font-semibold">Classes</h2>
          {slots.error && <Problem message={slots.error} retry={slots.reload} />}
          {!slots.data && !slots.error && <Loading />}
          {slots.data?.length === 0 && <Empty>No classes coming up at this gym. Try the other gym.</Empty>}
          <ul className="space-y-2">
            {slots.data?.map((slot) => {
              const left = Math.max(slot.capacity - slot.confirmedCount, 0);
              const own = mine.data?.find((b) => b.slotId === slot.id && ACTIVE.includes(b.status));
              const started = new Date(slot.startsAt).getTime() <= now;
              return (
                <li key={slot.id} className="panel grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-3 p-4 sm:grid-cols-[6.5rem_minmax(0,1fr)_9rem] sm:items-center">
                  <div>
                    <p className="font-board text-2xl leading-none">{time(slot.startsAt)}</p>
                    <p className="mt-1 text-sm text-muted">{day(slot.startsAt)}</p>
                  </div>
                  <div>
                    <h3 className="font-semibold">{slot.title}</h3>
                    <p className="mb-2 text-sm text-muted">
                      {left} of {slot.capacity} seats left
                      {slot.waitlistCount > 0 && `, ${slot.waitlistCount} waiting`}
                    </p>
                    <Seats taken={slot.confirmedCount} capacity={slot.capacity} />
                  </div>
                  <div className="col-span-2 sm:col-span-1 sm:text-right">
                    {own ? (
                      <Badge status={own.status} position={own.waitlistPosition} />
                    ) : started ? (
                      <span className="text-sm text-muted">Booking closed</span>
                    ) : (
                      <button className="btn-primary w-full" disabled={!mine.data || busy.includes(slot.id)} onClick={() => book(slot)}>
                        {busy.includes(slot.id) ? 'Booking…' : left ? 'Book seat' : 'Join waitlist'}
                        <span className="sr-only"> for {slot.title} at {time(slot.startsAt)}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="mine">
          <h2 id="mine" className="mb-3 text-xl font-semibold">My bookings</h2>
          {mine.error && <Problem message={mine.error} retry={mine.reload} />}
          {!mine.data && !mine.error && <Loading />}
          {visible?.length === 0 && <Empty>You have no bookings yet. Pick a class and book a seat.</Empty>}
          <ul className="space-y-2">
            {visible?.map((b) => {
              const untilStart = new Date(b.startsAt).getTime() - now;
              const canLeave = b.status === 'WAITLISTED' && untilStart > 0;
              const canCancel = b.status === 'CONFIRMED' && untilStart >= 3_600_000;
              return (
                <li key={b.id} className="panel p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{b.title}</h3>
                      <p className="text-sm text-muted">{day(b.startsAt)}, {time(b.startsAt)} at {b.gymId}</p>
                    </div>
                    <Badge status={b.status} position={b.waitlistPosition} />
                  </div>
                  {(canLeave || canCancel) && (
                    <button className="btn-quiet mt-3" disabled={busy.includes(b.id)} onClick={() => cancel(b)}>
                      {busy.includes(b.id) ? 'Cancelling…' : canLeave ? 'Leave waitlist' : 'Cancel booking'}
                    </button>
                  )}
                  {b.status === 'CONFIRMED' && !canCancel && (
                    <p className="mt-2 text-sm text-muted">Cancellation closed 60 minutes before the start.</p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
