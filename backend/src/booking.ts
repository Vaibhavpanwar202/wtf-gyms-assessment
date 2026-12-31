/*
 * Booking rules. Concurrency model: every change to a slot's bookings first takes
 * `SELECT ... FOR UPDATE` on the slot row. Changes to one slot are therefore serialised
 * across all API copies and the worker, while different slots run in parallel.
 * Under READ COMMITTED, statements run after the lock see the previous holder's commit.
 * Time comes from the database clock so every copy agrees.
 */
import { Pool, PoolClient } from 'pg';
import { Db, withTransaction } from './db';
import { AppError, alreadyBooked, cancelClosed, checkInClosed, forbidden, notFound, slotStarted } from './errors';
import { publish } from './events';

const BOOKING_COLUMNS = `id, slot_id AS "slotId", member_id AS "memberId", status,
  waitlist_position AS "waitlistPosition", checked_in_at AS "checkedInAt"`;
// Statuses that occupy a seat.
const SEATED = `('CONFIRMED','CHECKED_IN','NO_SHOW')`;

export type Booking = {
  id: string;
  slotId: string;
  memberId: string;
  status: 'CONFIRMED' | 'WAITLISTED' | 'CANCELLED' | 'CHECKED_IN' | 'NO_SHOW';
  waitlistPosition: number | null;
  checkedInAt: Date | null;
};

async function lockSlot(db: PoolClient, slotId: string) {
  const { rows } = await db.query('SELECT id, starts_at, capacity FROM slots WHERE id = $1 FOR UPDATE', [slotId]);
  if (!rows[0]) throw notFound('class');
  // Read the clock only after the lock is held.
  const clock = await db.query('SELECT clock_timestamp() AS now');
  const msToStart: number = rows[0].starts_at.getTime() - clock.rows[0].now.getTime();
  return { capacity: rows[0].capacity as number, msToStart };
}

async function getBooking(db: Db, id: string): Promise<Booking> {
  const { rows } = await db.query(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = $1`, [id]);
  if (!rows[0]) throw notFound('booking');
  return rows[0];
}

/** Locks the slot that owns a booking, then re-reads the booking under that lock. */
async function lockBooking(db: PoolClient, id: string) {
  const { slotId } = await getBooking(db, id);
  const slot = await lockSlot(db, slotId);
  return { slot, booking: await getBooking(db, id) };
}

export async function requireMember(db: Db, id: string) {
  const { rowCount } = await db.query('SELECT 1 FROM members WHERE id = $1', [id]);
  if (!rowCount) throw forbidden('Unknown member.');
}

export type BookResult = { status: number; body: unknown };

export async function bookSlot(pool: Pool, memberId: string, slotId: string, key: string): Promise<BookResult> {
  return withTransaction(pool, async (db) => {
    await requireMember(db, memberId);

    // Claim the key. A concurrent request with the same key blocks here until this one
    // commits or rolls back, so only one of them ever does the booking.
    const claim = await db.query(
      `INSERT INTO idempotency_keys (member_id, key, slot_id) VALUES ($1, $2, $3)
       ON CONFLICT (member_id, key) DO NOTHING`,
      [memberId, key, slotId],
    );
    if (!claim.rowCount) {
      const { rows } = await db.query(
        'SELECT slot_id, response_status, response_body FROM idempotency_keys WHERE member_id = $1 AND key = $2',
        [memberId, key],
      );
      if (rows[0].slot_id !== slotId) {
        throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This request key was already used for a different class.');
      }
      return { status: rows[0].response_status, body: rows[0].response_body };
    }

    // An unknown slot throws and rolls back, which releases the key.
    let result: BookResult;
    try {
      result = { status: 201, body: await createBooking(db, memberId, slotId) };
    } catch (err) {
      // Business refusals are thrown before any write, so they can be saved and replayed.
      if (!(err instanceof AppError) || err.status === 404) throw err;
      result = { status: err.status, body: err.body() };
    }
    await db.query(
      'UPDATE idempotency_keys SET response_status = $3, response_body = $4 WHERE member_id = $1 AND key = $2',
      [memberId, key, result.status, JSON.stringify(result.body)],
    );
    return result;
  });
}

async function createBooking(db: PoolClient, memberId: string, slotId: string) {
  const slot = await lockSlot(db, slotId);
  if (slot.msToStart <= 0) throw slotStarted();

  const plan = await db.query(
    `SELECT m.plan_end >= (s.starts_at AT TIME ZONE 'Asia/Kolkata')::date AS valid
     FROM members m, slots s WHERE m.id = $1 AND s.id = $2`,
    [memberId, slotId],
  );
  if (!plan.rows[0].valid) {
    throw new AppError(403, 'PLAN_INACTIVE', 'Your membership plan is not valid on the date of this class.');
  }

  const { rows } = await db.query(
    `SELECT count(*) FILTER (WHERE status IN ${SEATED})::int AS seated,
            count(*) FILTER (WHERE status = 'WAITLISTED')::int AS waiting,
            bool_or(member_id = $2 AND status IN ('CONFIRMED','WAITLISTED','CHECKED_IN')) AS mine
     FROM bookings WHERE slot_id = $1`,
    [slotId, memberId],
  );
  const { seated, waiting, mine } = rows[0];
  if (mine) throw alreadyBooked();

  const hasSeat = seated < slot.capacity && waiting === 0;
  const inserted = await db.query(
    `INSERT INTO bookings (slot_id, member_id, status, waitlist_position)
     VALUES ($1, $2, $3, $4) RETURNING ${BOOKING_COLUMNS}`,
    [slotId, memberId, hasSeat ? 'CONFIRMED' : 'WAITLISTED', hasSeat ? null : waiting + 1],
  );
  await publish(db, { type: hasSeat ? 'booked' : 'waitlisted', slotId, memberId });
  return inserted.rows[0] as Booking;
}

async function setCancelled(db: PoolClient, id: string): Promise<Booking> {
  const { rows } = await db.query(
    `UPDATE bookings SET status = 'CANCELLED', waitlist_position = NULL, updated_at = clock_timestamp()
     WHERE id = $1 RETURNING ${BOOKING_COLUMNS}`,
    [id],
  );
  return rows[0];
}

/** Closes the gap left in the queue. The exclusion constraint is checked at commit. */
async function shiftWaitlist(db: PoolClient, slotId: string, after: number) {
  await db.query(
    `UPDATE bookings SET waitlist_position = waitlist_position - 1
     WHERE slot_id = $1 AND status = 'WAITLISTED' AND waitlist_position > $2`,
    [slotId, after],
  );
}

/** Fills every free seat from the front of the queue. */
async function promote(db: PoolClient, slotId: string, capacity: number) {
  for (;;) {
    const { rows } = await db.query(
      `UPDATE bookings SET status = 'CONFIRMED', waitlist_position = NULL, updated_at = clock_timestamp()
       WHERE id = (SELECT id FROM bookings WHERE slot_id = $1 AND status = 'WAITLISTED'
                   ORDER BY waitlist_position LIMIT 1)
         AND (SELECT count(*) FROM bookings WHERE slot_id = $1 AND status IN ${SEATED}) < $2
       RETURNING member_id`,
      [slotId, capacity],
    );
    if (!rows[0]) return;
    // The promoted person held position 1.
    await shiftWaitlist(db, slotId, 1);
    await publish(db, { type: 'promoted', slotId, memberId: rows[0].member_id });
  }
}

/** Cancelling an already cancelled booking returns it unchanged, so retries are safe. */
export async function cancelBooking(pool: Pool, memberId: string, bookingId: string): Promise<Booking> {
  return withTransaction(pool, async (db) => {
    const { slot, booking } = await lockBooking(db, bookingId);
    if (booking.memberId !== memberId) throw forbidden('You can only cancel your own booking.');
    if (booking.status === 'CANCELLED') return booking;

    if (booking.status === 'WAITLISTED') {
      if (slot.msToStart <= 0) throw slotStarted();
    } else if (booking.status !== 'CONFIRMED' || slot.msToStart < 60 * 60_000) {
      throw cancelClosed();
    }

    const cancelled = await setCancelled(db, bookingId);
    await publish(db, { type: 'cancelled', slotId: booking.slotId, memberId });
    if (booking.status === 'WAITLISTED') await shiftWaitlist(db, booking.slotId, booking.waitlistPosition!);
    else await promote(db, booking.slotId, slot.capacity);
    return cancelled;
  });
}

export async function checkIn(pool: Pool, bookingId: string): Promise<Booking> {
  return withTransaction(pool, async (db) => {
    const { slot, booking } = await lockBooking(db, bookingId);
    // A repeat keeps the first time, even if the window has since closed.
    if (booking.status === 'CHECKED_IN') return booking;
    if (booking.status === 'NO_SHOW') throw checkInClosed();
    if (booking.status !== 'CONFIRMED') {
      throw new AppError(409, 'NOT_CONFIRMED', 'Only a confirmed booking can be checked in.');
    }
    if (slot.msToStart > 15 * 60_000 || slot.msToStart < -20 * 60_000) throw checkInClosed();

    const { rows } = await db.query(
      `UPDATE bookings SET status = 'CHECKED_IN', checked_in_at = clock_timestamp(), updated_at = clock_timestamp()
       WHERE id = $1 RETURNING ${BOOKING_COLUMNS}`,
      [bookingId],
    );
    await publish(db, { type: 'checked_in', slotId: booking.slotId, memberId: booking.memberId });
    return rows[0];
  });
}

const SLOT_SELECT = `
  SELECT s.id, s.gym_id AS "gymId", s.title, s.starts_at AS "startsAt", s.capacity,
    count(b.id) FILTER (WHERE b.status IN ${SEATED})::int AS "confirmedCount",
    count(b.id) FILTER (WHERE b.status = 'WAITLISTED')::int AS "waitlistCount"
  FROM slots s LEFT JOIN bookings b ON b.slot_id = s.id`;

export async function listSlots(db: Db, gymId?: string) {
  const { rows } = await db.query(
    `${SLOT_SELECT}
     WHERE s.starts_at > now() - interval '2 hours' AND ($1::text IS NULL OR s.gym_id = $1)
     GROUP BY s.id ORDER BY s.starts_at`,
    [gymId ?? null],
  );
  return rows;
}

export async function myBookings(db: Db, memberId: string) {
  await requireMember(db, memberId);
  const { rows } = await db.query(
    `SELECT b.id, b.slot_id AS "slotId", b.member_id AS "memberId", b.status,
       b.waitlist_position AS "waitlistPosition", b.checked_in_at AS "checkedInAt",
       s.title, s.gym_id AS "gymId", s.starts_at AS "startsAt"
     FROM bookings b JOIN slots s ON s.id = b.slot_id
     WHERE b.member_id = $1 ORDER BY s.starts_at, b.created_at`,
    [memberId],
  );
  return rows;
}

export async function roster(db: Db, slotId: string) {
  const slot = await db.query(`${SLOT_SELECT} WHERE s.id = $1 GROUP BY s.id`, [slotId]);
  if (!slot.rows[0]) throw notFound('class');
  const { rows } = await db.query(
    `SELECT b.id, b.slot_id AS "slotId", b.member_id AS "memberId", m.name AS "memberName",
       to_char(m.plan_end, 'YYYY-MM-DD') AS "planEnd", b.status,
       b.waitlist_position AS "waitlistPosition", b.checked_in_at AS "checkedInAt"
     FROM bookings b JOIN members m ON m.id = b.member_id
     WHERE b.slot_id = $1 AND b.status <> 'CANCELLED'
     ORDER BY b.waitlist_position NULLS FIRST, b.member_id`,
    [slotId],
  );
  const counts = { confirmed: 0, checkedIn: 0, waitlisted: 0, noShow: 0 };
  const keys = { CONFIRMED: 'confirmed', CHECKED_IN: 'checkedIn', WAITLISTED: 'waitlisted', NO_SHOW: 'noShow' } as const;
  for (const row of rows) counts[keys[row.status as keyof typeof keys]]++;
  return { slot: slot.rows[0], counts, bookings: rows };
}
