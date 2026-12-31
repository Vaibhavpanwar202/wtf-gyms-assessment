import { Pool } from 'pg';
import { withTransaction } from './db';
import { publish } from './events';

const OVERDUE = `s.starts_at < clock_timestamp() - interval '20 minutes'
  AND EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status = 'CONFIRMED')`;

/**
 * Marks overdue bookings, one slot per transaction. SKIP LOCKED makes a second worker
 * move on to another slot; the status filter means a booking is changed at most once.
 * Returns how many bookings this call changed.
 */
export async function markNoShows(pool: Pool): Promise<number> {
  let total = 0;
  for (;;) {
    const changed = await withTransaction(pool, async (db) => {
      const slot = await db.query(`SELECT s.id FROM slots s WHERE ${OVERDUE} LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!slot.rows[0]) return 0;
      const { rows } = await db.query(
        `UPDATE bookings SET status = 'NO_SHOW', updated_at = clock_timestamp()
         WHERE slot_id = $1 AND status = 'CONFIRMED' RETURNING member_id`,
        [slot.rows[0].id],
      );
      for (const row of rows) {
        await publish(db, { type: 'no_show', slotId: slot.rows[0].id, memberId: row.member_id });
      }
      return rows.length;
    });
    if (!changed) return total;
    total += changed;
  }
}
