import { createHmac } from 'crypto';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import express from 'express';
import { Pool } from 'pg';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseUrl } from './helpers';

const review = path.join(__dirname, '..', '..', 'review');
const register = createRequire(__filename)(path.join(review, 'payment-webhook-fixed.js'));
const secret = 'test-only-secret';
let pool: Pool;
let app: express.Express;

beforeAll(async () => {
  pool = new Pool({ connectionString: databaseUrl, options: '-c search_path=pay' });
  await pool.query(`DROP SCHEMA IF EXISTS pay CASCADE; CREATE SCHEMA pay;
    CREATE TABLE members (id text PRIMARY KEY, plan_end date, price_per_month numeric);
    CREATE TABLE payments (payment_id text, member_id text, amount bigint);
    INSERT INTO members VALUES ('early', current_date + 20, 1500), ('lapsed', current_date - 40, 1500);
    INSERT INTO payments VALUES ('old', 'early', 1), ('old', 'early', 1);`);
  await pool.query(readFileSync(path.join(review, '001_payments_unique.sql'), 'utf8'));
  app = express();
  register(app, { express, pool, secret });
});
afterAll(() => pool.end());

function send(body: object, signature?: string) {
  const raw = JSON.stringify(body);
  return supertest(app)
    .post('/webhooks/payment')
    .set('Content-Type', 'application/json')
    .set('X-Signature', signature ?? createHmac('sha256', secret).update(raw).digest('hex'))
    .send(raw);
}
const payment = (paymentId: string, memberId: string, amount = 150000) => ({
  event: 'payment.captured', paymentId, memberId, amount, months: 1,
});
const extendedFrom = async (id: string, days: number) =>
  (await pool.query(
    `SELECT plan_end = ((now() AT TIME ZONE 'Asia/Kolkata')::date + $2::int + interval '1 month')::date AS ok
     FROM members WHERE id = $1`, [id, days])).rows[0].ok;

describe('corrected payment webhook', () => {
  it('rejects a bad signature', async () => {
    expect((await send(payment('p0', 'early'), 'ab'.repeat(32))).status).toBe(401);
  });

  it('does not treat 1/100th of the price as payment, and survives injection text', async () => {
    expect((await send(payment("x'; DROP TABLE members; --", 'lapsed', 1500))).status).toBe(200);
    expect((await pool.query("SELECT plan_end < current_date AS still FROM members WHERE id = 'lapsed'")).rows[0].still).toBe(true);
  });

  it('extends once when the same event arrives 10 times at once', async () => {
    // current_date may differ from India's date, so set the expiry in India time.
    await pool.query("UPDATE members SET plan_end = (now() AT TIME ZONE 'Asia/Kolkata')::date + 20 WHERE id = 'early'");
    const responses = await Promise.all(Array.from({ length: 10 }, () => send(payment('p1', 'early'))));
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(await extendedFrom('early', 20)).toBe(true);
  });

  it('extends a lapsed plan from today', async () => {
    expect((await send(payment('p2', 'lapsed'))).status).toBe(200);
    expect(await extendedFrom('lapsed', 0)).toBe(true);
  });
});
