import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { range, Stack, startStack } from './helpers';

let s: Stack;
beforeAll(async () => void (s = await startStack()));
beforeEach(async () => void (await s.reset()));
afterAll(() => s.stop());

const statusCount = (bookings: any[], status: string) => bookings.filter((b) => b.status === status).length;
const positions = (bookings: any[]) => bookings.filter((b) => b.status === 'WAITLISTED').map((b) => b.waitlistPosition);

describe('simultaneous booking', () => {
  it('50 members, 10 seats: exactly 10 confirmed and 40 waitlisted with positions 1..40', async () => {
    // M001-M050 across both API instances.
    const responses = await Promise.all(range(1, 50).map((n) => s.book(n, 'S3')));
    expect(responses.map((r) => r.status)).toEqual(Array(50).fill(201));
    const bodies = responses.map((r) => r.body);
    expect(statusCount(bodies, 'CONFIRMED')).toBe(10);
    expect(statusCount(bodies, 'WAITLISTED')).toBe(40);
    expect(positions(bodies).sort((a, b) => a - b)).toEqual(range(1, 40));

    const roster = await s.roster('S3');
    expect(roster.counts).toMatchObject({ confirmed: 10, waitlisted: 40 });
    expect(positions(roster.bookings)).toEqual(range(1, 40));
  });

  it('one member cannot hold two active bookings, even with different keys', async () => {
    const responses = await Promise.all(range(0, 10).map((i) => s.book(1, 'S3', randomUUID(), i)));
    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.body.error?.code === 'ALREADY_BOOKED')).toHaveLength(9);
  });
});

describe('simultaneous cancellation', () => {
  it('promotes in queue order, once each, and leaves no seat empty', async () => {
    // S6 has 3 seats. Book in order so the queue order is known.
    const ids: string[] = [];
    for (const n of range(1, 8)) ids.push((await s.book(n, 'S6')).body.id);

    // All three confirmed members cancel at once, with a duplicate of each request.
    const cancels = await Promise.all([1, 2, 3, 1, 2, 3].map((n, i) => s.cancel(n, ids[n - 1], i)));
    expect(cancels.map((r) => r.status)).toEqual(Array(6).fill(200));

    const { bookings, counts } = await s.roster('S6');
    expect(counts).toMatchObject({ confirmed: 3, waitlisted: 2 });
    expect(bookings.filter((b: any) => b.status === 'CONFIRMED').map((b: any) => b.memberId)).toEqual(['M004', 'M005', 'M006']);
    expect(positions(bookings)).toEqual([1, 2]);
  });

  it('stays consistent when seats and queue places are cancelled together', async () => {
    const ids: string[] = [];
    for (const n of range(1, 20)) ids.push((await s.book(n, 'S3')).body.id);
    const leaving = [1, 2, 3, 4, 5, 12, 15, 20];
    await Promise.all(leaving.map((n) => s.cancel(n, ids[n - 1])));
    const { bookings, counts } = await s.roster('S3');
    expect(counts).toMatchObject({ confirmed: 10, waitlisted: 2 });
    expect(positions(bookings)).toEqual([1, 2]);
    expect(new Set(bookings.map((b: any) => b.memberId)).size).toBe(bookings.length);
  });
});

describe('idempotency', () => {
  it('20 simultaneous requests with one key create one booking and return the same result', async () => {
    const key = randomUUID();
    const responses = await Promise.all(range(0, 20).map((i) => s.book(1, 'S3', key, i)));
    expect(responses.map((r) => r.status)).toEqual(Array(20).fill(201));
    expect(new Set(responses.map((r) => r.body.id)).size).toBe(1);
    expect((await s.roster('S3')).bookings).toHaveLength(1);
  });

  it('replays the original result after the booking changed, and rejects the key for another slot', async () => {
    const key = randomUUID();
    const first = await s.book(1, 'S3', key);
    await s.cancel(1, first.body.id);
    const replay = await s.book(1, 'S3', key, 0);
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(first.body);

    const other = await s.book(1, 'S4', key);
    expect(other.status).toBe(422);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('replays a refusal as well', async () => {
    const key = randomUUID();
    const first = await s.book(51, 'S3', key);
    await s.pool.query("UPDATE members SET plan_end = plan_end + 30 WHERE id = 'M051'");
    const replay = await s.book(51, 'S3', key);
    expect([first.status, replay.status]).toEqual([403, 403]);
    expect(replay.body).toEqual(first.body);
  });
});
