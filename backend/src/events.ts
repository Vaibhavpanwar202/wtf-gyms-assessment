import { Client } from 'pg';
import { Db } from './db';
import { log } from './log';

const CHANNEL = 'slot_events';

export type SlotEvent = {
  type: 'booked' | 'waitlisted' | 'cancelled' | 'promoted' | 'checked_in' | 'no_show' | 'resync';
  slotId?: string;
  memberId?: string;
};

/** Call inside a transaction: PostgreSQL delivers the notification only if it commits. */
export async function publish(db: Db, event: SlotEvent) {
  await db.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify(event)]);
}

/** A dedicated LISTEN connection that reconnects by itself. */
export function listen(connectionString: string, onEvent: (event: SlotEvent) => void) {
  let client: Client | null = null;
  let stopped = false;
  let connected = false;
  let timer: NodeJS.Timeout | undefined;
  let ready!: () => void;
  const firstConnection = new Promise<void>((resolve) => (ready = resolve));

  async function connect() {
    const next = new Client({ connectionString });
    let failed = false;
    const retry = () => {
      if (failed || stopped) return;
      failed = true;
      connected = false;
      next.end().catch(() => {});
      timer = setTimeout(connect, 1000);
    };
    next.on('error', retry);
    next.on('end', retry);
    next.on('notification', (msg) => {
      if (msg.payload) onEvent(JSON.parse(msg.payload) as SlotEvent);
    });
    try {
      await next.connect();
      await next.query(`LISTEN ${CHANNEL}`);
      client = next;
      connected = true;
      ready();
      // Events may have been missed while disconnected, so tell screens to reload.
      onEvent({ type: 'resync' });
    } catch (err) {
      log('error', 'event listener could not connect', { error: (err as Error).message });
      retry();
    }
  }
  void connect();

  return {
    ready: firstConnection,
    isConnected: () => connected,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await client?.end().catch(() => {});
    },
  };
}
