import { IncomingMessage, Server } from 'http';
import { WebSocket, WebSocketServer } from 'ws';

/**
 * Pushes "something changed" messages to screens. They carry ids only; screens re-read
 * the current state over HTTP, so a lost or repeated message cannot leave them wrong.
 */
export function createRealtime(server: Server, corsOrigin = '') {
  const allowed = ({ origin, req }: { origin: string; req: IncomingMessage }) =>
    !origin || origin === corsOrigin || origin.replace(/^https?:\/\//, '') === req.headers.host;
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024, verifyClient: allowed });
  wss.on('connection', (socket) => socket.on('error', () => socket.terminate()));

  const send = (message: object) => {
    const data = JSON.stringify(message);
    for (const socket of wss.clients) if (socket.readyState === WebSocket.OPEN) socket.send(data);
  };
  // Lets browsers notice a silently dead connection.
  const heartbeat = setInterval(() => send({ type: 'ping' }), 10_000);

  return {
    send,
    close() {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close(1012, 'server restarting');
      setTimeout(() => wss.clients.forEach((s) => s.terminate()), 1000).unref();
      wss.close();
    },
  };
}
