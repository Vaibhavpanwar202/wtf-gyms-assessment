import { Pool } from 'pg';
import { loadConfig } from './config';
import { createPool, withTransaction } from './db';
import { publish } from './events';
import { log } from './log';

const FIRST_NAMES = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Isha', 'Vikram', 'Anaya', 'Arjun', 'Sara', 'Dev', 'Nisha'];
const LAST_NAMES = ['Sharma', 'Iyer', 'Khan', 'Das', 'Mehta'];

export const memberId = (n: number) => `M${String(n).padStart(3, '0')}`;

/**
 * Seeds once. A later run does nothing unless reset is true, so restarts never
 * duplicate data or move slot times. Returns true if data was written.
 */
export async function seed(pool: Pool, { reset = false } = {}): Promise<boolean> {
  return withTransaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(727002)');
    const done = await db.query("SELECT 1 FROM app_meta WHERE key = 'seeded'");
    if (done.rowCount && !reset) return false;

    await db.query('TRUNCATE idempotency_keys, bookings, slots, members, gyms, app_meta');
    await db.query("INSERT INTO gyms (id, name) VALUES ('G1', 'WTF Gyms Indiranagar'), ('G2', 'WTF Gyms Koramangala')");

    for (let n = 1; n <= 60; n++) {
      const days = n <= 50 ? 90 : n <= 55 ? -1 : 1;
      const name = `${FIRST_NAMES[(n - 1) % FIRST_NAMES.length]} ${LAST_NAMES[(n - 1) % LAST_NAMES.length]}`;
      await db.query(
        "INSERT INTO members (id, name, plan_end) VALUES ($1, $2, (now() AT TIME ZONE 'Asia/Kolkata')::date + $3::int)",
        [memberId(n), name, days],
      );
    }

    const slots: [string, string, string, string, number, number[]][] = [
      ['S1', 'G1', 'Strength circuit', '10 minutes', 5, [41, 42]],
      ['S2', 'G1', 'HIIT', '45 minutes', 10, [43]],
      ['S3', 'G1', 'Mobility', '24 hours', 10, []],
      ['S4', 'G1', 'Boxing', '72 hours', 10, []],
      ['S5', 'G1', 'Spin', '-25 minutes', 10, [44, 45, 46]],
      ['S6', 'G2', 'Powerlifting', '24 hours', 3, []],
    ];
    for (const [id, gym, title, offset, capacity, confirmed] of slots) {
      await db.query(
        'INSERT INTO slots (id, gym_id, title, starts_at, capacity) VALUES ($1, $2, $3, now() + $4::interval, $5)',
        [id, gym, title, offset, capacity],
      );
      for (const n of confirmed) {
        await db.query("INSERT INTO bookings (slot_id, member_id, status) VALUES ($1, $2, 'CONFIRMED')", [id, memberId(n)]);
      }
    }
    await db.query("INSERT INTO app_meta (key) VALUES ('seeded')");
    await publish(db, { type: 'resync' });
    return true;
  });
}

if (require.main === module) {
  const pool = createPool(loadConfig().databaseUrl);
  const reset = process.argv.includes('--reset');
  seed(pool, { reset })
    .then((wrote) => log('info', wrote ? 'seed data written' : 'already seeded, nothing changed'))
    .then(() => pool.end())
    .catch((err) => {
      log('error', 'seed failed', { error: err.message });
      process.exit(1);
    });
}
