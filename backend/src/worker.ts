import { writeFileSync } from 'fs';
import { loadConfig } from './config';
import { createPool } from './db';
import { log } from './log';
import { markNoShows } from './noshow';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
let timer: NodeJS.Timeout | undefined;
let running: Promise<void> = Promise.resolve();
let stopping = false;

async function tick() {
  try {
    const marked = await markNoShows(pool);
    if (marked) log('info', 'marked no-shows', { count: marked });
    // The container health check reads this file's age.
    writeFileSync('/tmp/worker-heartbeat', String(Date.now()));
  } catch (err) {
    log('error', 'worker run failed', { error: (err as Error).message });
  }
  if (!stopping) timer = setTimeout(() => (running = tick()), config.workerIntervalMs);
}

log('info', 'worker started', { intervalMs: config.workerIntervalMs });
running = tick();

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, async () => {
    stopping = true;
    clearTimeout(timer);
    await running;
    await pool.end();
    process.exit(0);
  });
}
