import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { Pool } from 'pg';
import * as booking from './booking';
import { AppError, forbidden, notFound } from './errors';
import { log } from './log';

type Options = {
  pool: Pool;
  corsOrigin?: string;
  instance?: string;
  listenerOk?: () => boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

function param(value: unknown, pattern: RegExp, what: string): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw notFound(what);
  return value;
}

function member(req: Request): string {
  const id = req.header('x-member-id');
  if (!id || !ID.test(id)) throw forbidden('Send a valid X-Member-Id header.');
  return id;
}

function requireStaff(req: Request) {
  if (req.header('x-role') !== 'staff') throw forbidden('Only front-desk staff can do that.');
}

export function createApp({ pool, corsOrigin, instance = 'api', listenerOk = () => true }: Options) {
  const app = express();
  // Express 4 does not catch rejected promises, so forward them to the error handler.
  const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
  app.disable('x-powered-by');
  app.use(helmet());
  if (corsOrigin) app.use(cors({ origin: corsOrigin }));
  app.use((_req, res, next) => {
    res.set('X-Served-By', instance);
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
  app.get('/readyz', handle(async (_req, res) => {
    try {
      await pool.query('SELECT 1 FROM app_meta LIMIT 1');
      if (!listenerOk()) throw new Error('event listener down');
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ error: { code: 'NOT_READY', message: 'The database is not reachable.' } });
    }
  }));

  // Lookups for the dropdowns.
  app.get('/api/gyms', handle(async (_req, res) => {
    res.json((await pool.query('SELECT id, name FROM gyms ORDER BY id')).rows);
  }));
  app.get('/api/members', handle(async (_req, res) => {
    res.json((await pool.query('SELECT id, name FROM members ORDER BY id')).rows);
  }));

  app.get('/api/slots', handle(async (req, res) => {
    const gymId = req.query.gymId ? param(req.query.gymId, ID, 'gym') : undefined;
    res.json(await booking.listSlots(pool, gymId));
  }));

  app.post('/api/slots/:id/bookings', handle(async (req, res) => {
    const memberId = member(req);
    const key = req.header('idempotency-key');
    if (!key || key.length > 200) {
      throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header of up to 200 characters.');
    }
    const result = await booking.bookSlot(pool, memberId, param(req.params.id, ID, 'class'), key);
    res.status(result.status).json(result.body);
  }));

  app.get('/api/me/bookings', handle(async (req, res) => {
    res.json(await booking.myBookings(pool, member(req)));
  }));

  app.delete('/api/bookings/:id', handle(async (req, res) => {
    const memberId = member(req);
    res.json(await booking.cancelBooking(pool, memberId, param(req.params.id, UUID, 'booking')));
  }));

  app.get('/api/slots/:id/roster', handle(async (req, res) => {
    requireStaff(req);
    res.json(await booking.roster(pool, param(req.params.id, ID, 'class')));
  }));

  app.post('/api/bookings/:id/check-in', handle(async (req, res) => {
    requireStaff(req);
    res.json(await booking.checkIn(pool, param(req.params.id, UUID, 'booking')));
  }));

  app.use(() => {
    throw notFound('page');
  });

  app.use((err: Error & { status?: number }, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) return res.status(err.status).json(err.body());
    if (err.status && err.status < 500) {
      return res.status(err.status).json({ error: { code: 'BAD_REQUEST', message: 'The request could not be read.' } });
    }
    log('error', 'request failed', { method: req.method, path: req.path, error: err.message });
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } });
  });
  return app;
}
