import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import supertest from 'supertest';
import { createPool } from '../src/db';
import { migrate } from '../src/migrate';
import { seed, memberId } from '../src/seed';
import { startServer } from '../src/server';

export { memberId };
export const databaseUrl = process.env.TEST_DATABASE_URL ?? 'postgres://wtf:wtf@localhost:5432/wtf_test';

/** Two real API instances with separate pools, sharing only PostgreSQL. */
export async function startStack() {
  const pool = createPool(databaseUrl);
  await migrate(pool);
  const instances = ['api1', 'api2'].map((instance) =>
    startServer({ databaseUrl, port: 0, corsOrigin: '', instance, workerIntervalMs: 1000 }),
  );
  await Promise.all(instances.map((i) => i.ready));
  const urls = instances.map((i) => `http://127.0.0.1:${(i.server.address() as AddressInfo).port}`);
  const api = (n = 0) => supertest(urls[n % 2]);

  return {
    pool,
    instances,
    urls,
    api,
    reset: () => seed(pool, { reset: true }),
    async stop() {
      await Promise.all(instances.map((i) => i.stop()));
      await pool.end();
    },
    book: (member: number, slot: string, key = randomUUID(), instance = member) =>
      api(instance).post(`/api/slots/${slot}/bookings`).set('X-Member-Id', memberId(member)).set('Idempotency-Key', key),
    cancel: (member: number, bookingId: string, instance = member) =>
      api(instance).delete(`/api/bookings/${bookingId}`).set('X-Member-Id', memberId(member)),
    checkIn: (bookingId: string) => api().post(`/api/bookings/${bookingId}/check-in`).set('X-Role', 'staff'),
    roster: async (slot: string) => (await api().get(`/api/slots/${slot}/roster`).set('X-Role', 'staff')).body,
    startsIn: (slot: string, interval: string) =>
      pool.query('UPDATE slots SET starts_at = now() + $2::interval WHERE id = $1', [slot, interval]),
    bookingId: async (member: number, slot: string): Promise<string> =>
      (await pool.query('SELECT id FROM bookings WHERE member_id = $1 AND slot_id = $2', [memberId(member), slot])).rows[0].id,
  };
}
export type Stack = Awaited<ReturnType<typeof startStack>>;
export const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
