import { useCallback, useEffect, useRef, useState } from 'react';

/** Loads data for a key. Late responses from older requests are ignored. */
export function useResource<T>(key: string | null, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string }>({ key: null });
  const sequence = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const reload = useCallback(async () => {
    if (key === null) return;
    const mine = ++sequence.current;
    try {
      const data = await loader.current();
      if (mine === sequence.current) setState({ key, data });
    } catch (error) {
      if (mine === sequence.current) {
        setState((old) => ({ key, data: old.key === key ? old.data : undefined, error: (error as Error).message }));
      }
    }
  }, [key]);

  useEffect(() => void reload(), [reload]);
  const current = state.key === key;
  return { data: current ? state.data : undefined, error: current ? state.error : undefined, reload };
}

export type LiveEvent = { type: string; slotId?: string; memberId?: string };

/** WebSocket that reconnects by itself. Every (re)connect emits `resync`. */
export function useLive(onEvent: (event: LiveEvent) => void) {
  const [live, setLive] = useState(false);
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let watchdog: number | undefined;
    let attempt = 0;
    let done = false;

    function drop() {
      if (!socket) return;
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close();
      socket = undefined;
      clearTimeout(watchdog);
      setLive(false);
    }
    function reconnect() {
      drop();
      clearTimeout(retry);
      if (!done) retry = window.setTimeout(connect, Math.min(500 * 2 ** attempt++, 5000));
    }
    // The server pings every 10s, so 25s of silence means the connection is dead.
    function alive() {
      clearTimeout(watchdog);
      watchdog = window.setTimeout(reconnect, 25_000);
    }
    function connect() {
      drop();
      socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      alive();
      socket.onopen = () => {
        attempt = 0;
        setLive(true);
        handler.current({ type: 'resync' });
      };
      socket.onmessage = (message) => {
        alive();
        const event = JSON.parse(message.data) as LiveEvent;
        if (event.type !== 'ping') handler.current(event);
      };
      socket.onclose = reconnect;
    }
    const online = () => {
      attempt = 0;
      clearTimeout(retry);
      connect();
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', reconnect);
    connect();
    return () => {
      done = true;
      clearTimeout(retry);
      drop();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', reconnect);
    };
  }, []);

  return live;
}

/** Re-renders periodically so time-based labels stay right. */
export function useNow(interval = 15_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
