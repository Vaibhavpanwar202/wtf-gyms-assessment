import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createPool } from '../src/db';
import { markNoShows } from '../src/noshow';
import { seed } from '../src/seed';
import { databaseUrl, range, Stack, startStack } from './helpers';

let s: Stack;
beforeAll(async () => void (s = await startStack()));
beforeEach(async () => void (await s.reset()));
afterAll(() => s.stop());

const code = (r: { status: number; body: any }) => [r.status, r.body.error?.code];

describe('seed data', () => {
  it('creates the gyms, members and six slots once', async () => {
    expect(await seed(s.pool)).toBe(false);
    const { rows } = await s.pool.query(`SELECT
      (SELECT count(*) FROM gyms)::int g, (SELECT count(*) FROM members)::int m,
      (SELECT count(*) FROM slots)::int s, (SELECT count(*) FROM bookings)::int b`);
    expect(rows[0]).toEqual({ g: 2, m: 60, s: 6, b: 6 });
    const slots = (await s.api().get('/api/slots?gymId=G1')).body;
    expect(slots.map((x: any) => x.id)).toEqual(['S5', 'S1', 'S2', 'S3', 'S4']);
    expect(slots[1]).toMatchObject({ capacity: 5, confirmedCount: 2, waitlistCount: 0 });
  });

  it('hides slots that started more than 2 hours ago', async () => {
    await s.startsIn('S5', '-121 minutes');
    expect((await s.api().get('/api/slots?gymId=G1')).body.map((x: any) => x.id)).not.toContain('S5');
  });
});

describe('plan validity and booking close', () => {
  it('rejects an expired plan and accepts the last valid day (India time)', async () => {
    expect(code(await s.book(51, 'S3'))).toEqual([403, 'PLAN_INACTIVE']);
    expect(code(await s.book(56, 'S4'))).toEqual([403, 'PLAN_INACTIVE']);
    // Pin S3 to 00:05 IST on M056's last day, which is still the previous day in UTC.
    await s.pool.query(`UPDATE slots SET starts_at =
      ((SELECT plan_end FROM members WHERE id = 'M056') + time '00:05') AT TIME ZONE 'Asia/Kolkata' WHERE id = 'S3'`);
    expect((await s.book(56, 'S3')).status).toBe(201);
    // And 00:05 IST the next day is too late.
    await s.pool.query("UPDATE slots SET starts_at = starts_at + interval '1 day' WHERE id = 'S3'");
    expect(code(await s.book(57, 'S3'))).toEqual([403, 'PLAN_INACTIVE']);
  });

  it('rejects booking once the class has started', async () => {
    expect(code(await s.book(1, 'S5'))).toEqual([409, 'SLOT_STARTED']);
  });

  it('validates headers and ids', async () => {
    expect(code(await s.api().post('/api/slots/S3/bookings').set('X-Member-Id', 'M001'))).toEqual([400, 'IDEMPOTENCY_KEY_REQUIRED']);
    expect(code(await s.api().post('/api/slots/S3/bookings').set('Idempotency-Key', 'k'))).toEqual([403, 'FORBIDDEN']);
    expect(code(await s.book(999, 'S3'))).toEqual([403, 'FORBIDDEN']);
    expect(code(await s.book(1, 'NOPE'))).toEqual([404, 'NOT_FOUND']);
    expect(code(await s.cancel(1, 'not-a-uuid'))).toEqual([404, 'NOT_FOUND']);
  });
});

describe('cancellation', () => {
  it('closes 60 minutes before the start for confirmed members', async () => {
    const id = await s.bookingId(43, 'S2'); // starts in 45 minutes
    expect(code(await s.cancel(43, id))).toEqual([409, 'CANCEL_WINDOW_CLOSED']);
    await s.startsIn('S2', '61 minutes');
    expect((await s.cancel(43, id)).body.status).toBe('CANCELLED');
  });

  it('lets a waitlisted member leave until the start only', async () => {
    await s.startsIn('S6', '10 minutes');
    for (const n of range(1, 3)) await s.book(n, 'S6');
    const fourth = (await s.book(4, 'S6')).body;
    const fifth = (await s.book(5, 'S6')).body;
    expect((await s.cancel(4, fourth.id)).status).toBe(200);
    await s.startsIn('S6', '-1 minute');
    expect(code(await s.cancel(5, fifth.id))).toEqual([409, 'SLOT_STARTED']);
  });

  it("refuses another member's booking", async () => {
    expect(code(await s.cancel(1, await s.bookingId(41, 'S1')))).toEqual([403, 'FORBIDDEN']);
  });
});

describe('check-in', () => {
  it('is staff only', async () => {
    const id = await s.bookingId(41, 'S1');
    expect(code(await s.api().post(`/api/bookings/${id}/check-in`).set('X-Member-Id', 'M041'))).toEqual([403, 'FORBIDDEN']);
    expect(code(await s.api().get('/api/slots/S1/roster'))).toEqual([403, 'FORBIDDEN']);
  });

  it('opens 15 minutes before and closes 20 minutes after the start', async () => {
    const id = await s.bookingId(41, 'S1');
    await s.startsIn('S1', '16 minutes');
    expect(code(await s.checkIn(id))).toEqual([409, 'CHECKIN_WINDOW_CLOSED']);
    await s.startsIn('S1', '-21 minutes');
    expect(code(await s.checkIn(id))).toEqual([409, 'CHECKIN_WINDOW_CLOSED']);
    await s.startsIn('S1', '-19 minutes');
    expect((await s.checkIn(id)).body.status).toBe('CHECKED_IN');
  });

  it('keeps the first check-in time', async () => {
    const id = await s.bookingId(41, 'S1');
    const [a, b] = await Promise.all([s.checkIn(id), s.checkIn(id)]);
    await s.startsIn('S1', '-1 hour');
    const c = await s.checkIn(id);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(new Set([a, b, c].map((r) => r.body.checkedInAt)).size).toBe(1);
  });

  it('refuses a waitlisted member', async () => {
    for (const n of range(1, 3)) await s.book(n, 'S6');
    const waiting = (await s.book(4, 'S6')).body;
    await s.startsIn('S6', '5 minutes');
    expect(code(await s.checkIn(waiting.id))).toEqual([409, 'NOT_CONFIRMED']);
  });
});

describe('no-show worker', () => {
  it('two workers mark each overdue booking exactly once', async () => {
    await s.checkIn(await s.bookingId(41, 'S1'));
    await s.startsIn('S1', '-30 minutes');
    const second = createPool(databaseUrl);
    const counts = await Promise.all([markNoShows(s.pool), markNoShows(second)]);
    await second.end();
    // M044-M046 on S5 and M042 on S1; the checked-in M041 is untouched.
    expect(counts[0] + counts[1]).toBe(4);
    expect((await s.roster('S5')).counts.noShow).toBe(3);
    expect((await s.roster('S1')).counts).toMatchObject({ checkedIn: 1, noShow: 1 });
  });

  it('leaves a class that started less than 20 minutes ago', async () => {
    await s.startsIn('S5', '-19 minutes');
    expect(await markNoShows(s.pool)).toBe(0);
  });
});

describe('system', () => {
  it('answers health and readiness on both instances', async () => {
    for (const n of [0, 1]) {
      expect((await s.api(n).get('/healthz')).status).toBe(200);
      expect((await s.api(n).get('/readyz')).status).toBe(200);
    }
  });

  it('delivers a change made on one instance to a screen connected to the other within 2s', async () => {
    const socket = new WebSocket(s.urls[1].replace('http', 'ws') + '/ws');
    await new Promise((resolve) => socket.once('open', resolve));
    const received = new Promise<any>((resolve, reject) => {
      setTimeout(() => reject(new Error('no event within 2s')), 2000);
      socket.on('message', (data) => {
        const event = JSON.parse(String(data));
        if (event.type === 'booked') resolve(event);
      });
    });
    await s.book(1, 'S3', randomUUID(), 0);
    expect(await received).toMatchObject({ slotId: 'S3', memberId: 'M001' });
    socket.close();
  });

  // Keep last: it stops an instance.
  it('finishes an accepted request before shutting down', async () => {
    const blocker = await s.pool.connect();
    await blocker.query('BEGIN');
    await blocker.query("SELECT 1 FROM slots WHERE id = 'S3' FOR UPDATE");
    const pending = s.book(1, 'S3', randomUUID(), 0).then((r) => r);
    await new Promise((r) => setTimeout(r, 300));
    const stopped = s.instances[0].stop();
    await blocker.query('COMMIT');
    blocker.release();
    expect((await pending).status).toBe(201);
    await stopped;
    s.instances[0].stop = async () => {};
  });
});
