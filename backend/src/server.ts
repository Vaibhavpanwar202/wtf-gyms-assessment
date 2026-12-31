import { createServer } from 'http';
import { createApp } from './app';
import { loadConfig } from './config';
import { createPool } from './db';
import { listen } from './events';
import { log } from './log';
import { createRealtime } from './realtime';

export function startServer(config = loadConfig()) {
  const pool = createPool(config.databaseUrl);
  let listenerOk = () => false;
  const app = createApp({ pool, corsOrigin: config.corsOrigin, instance: config.instance, listenerOk: () => listenerOk() });

  let stopping = false;
  const server = createServer((req, res) => {
    // Stop clients reusing a connection to a copy that is shutting down.
    if (stopping) res.setHeader('Connection', 'close');
    app(req, res);
  });
  const realtime = createRealtime(server, config.corsOrigin);
  const listener = listen(config.databaseUrl, (event) => realtime.send(event));
  listenerOk = listener.isConnected;
  server.listen(config.port, () => log('info', 'api listening', { port: config.port, instance: config.instance }));

  /** Stops accepting, lets accepted requests finish, then closes the database. */
  async function stop() {
    if (stopping) return;
    stopping = true;
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    realtime.close();
    server.closeIdleConnections();
    await closed;
    await listener.stop();
    await pool.end();
  }
  return { server, stop, ready: listener.ready };
}

if (require.main === module) {
  const { stop } = startServer();
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      log('info', 'shutting down', { signal });
      setTimeout(() => process.exit(1), 10_000).unref();
      stop().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  }
}
