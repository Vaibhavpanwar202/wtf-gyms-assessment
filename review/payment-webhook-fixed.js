'use strict';
const crypto = require('crypto');

/*
 * Assumptions (the brief does not say):
 *  - signature = hex HMAC-SHA256 of the raw body, in the X-Signature header
 *  - members.plan_end is a DATE (last valid day, India time)
 *  - payments.amount stores paise, as the old handler did
 * Mount this BEFORE any global express.json(), which would consume the raw body.
 * Usage: registerPaymentWebhook(app, { express, pool, secret: process.env.PAYMENT_WEBHOOK_SECRET })
 */
function validSignature(rawBody, header, secret) {
  if (!Buffer.isBuffer(rawBody) || !/^[0-9a-f]{64}$/i.test(header || '')) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(header, 'hex'));
}

function parseEvent(rawBody) {
  try {
    const body = JSON.parse(rawBody.toString('utf8'));
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 100;

async function applyPayment(pool, { paymentId, memberId, amount, months }) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');

    // Locks the member, so two payments for one member extend one after the other.
    const member = await db.query(
      `SELECT $2::bigint >= round(price_per_month * 100)::bigint * $3::int AS paid_in_full
         FROM members WHERE id = $1 FOR UPDATE`,
      [memberId, amount, months],
    );
    if (member.rowCount === 0) {
      await db.query('ROLLBACK');
      return 'UNKNOWN_MEMBER';
    }
    const status = member.rows[0].paid_in_full ? 'APPLIED' : 'AMOUNT_MISMATCH';

    // The unique constraint decides who processes this payment.
    const claim = await db.query(
      `INSERT INTO payments (payment_id, member_id, amount, status)
       VALUES ($1, $2, $3, $4) ON CONFLICT (payment_id) DO NOTHING`,
      [paymentId, memberId, amount, status],
    );
    if (claim.rowCount === 1 && status === 'APPLIED') {
      // From the later of current expiry and today, so no paid days are lost.
      // PostgreSQL clamps month ends (31 Jan + 1 month = 28/29 Feb).
      await db.query(
        `UPDATE members
            SET plan_end = (GREATEST(plan_end, (now() AT TIME ZONE 'Asia/Kolkata')::date)
                            + make_interval(months => $2))::date
          WHERE id = $1`,
        [memberId, months],
      );
    }
    await db.query('COMMIT');
    return claim.rowCount === 1 ? status : 'DUPLICATE';
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

module.exports = function registerPaymentWebhook(app, { express, pool, secret }) {
  if (!secret) throw new Error('PAYMENT_WEBHOOK_SECRET is required');

  app.post('/webhooks/payment', express.raw({ type: '*/*', limit: '100kb' }), async (req, res) => {
    try {
      if (!validSignature(req.body, req.get('x-signature'), secret)) return res.sendStatus(401);

      const event = parseEvent(req.body);
      if (!event) return res.sendStatus(400);
      if (event.event !== 'payment.captured') return res.sendStatus(200);

      const { paymentId, memberId, amount, months } = event;
      if (
        !isId(paymentId) || !isId(memberId) ||
        !Number.isSafeInteger(amount) || amount <= 0 ||
        !Number.isInteger(months) || months < 1 || months > 24
      ) {
        return res.sendStatus(400);
      }

      const outcome = await applyPayment(pool, { paymentId, memberId, amount, months });
      if (outcome === 'UNKNOWN_MEMBER') {
        console.error('payment for unknown member', { paymentId });
        return res.sendStatus(422); // not 200: money was taken, so keep it visible
      }
      if (outcome === 'AMOUNT_MISMATCH') console.error('payment needs manual review', { paymentId });
      return res.sendStatus(200);
    } catch (error) {
      // Express 4 does not catch async errors. A 500 makes the gateway retry.
      console.error('payment webhook failed', { message: error.message });
      return res.sendStatus(500);
    }
  });
};
