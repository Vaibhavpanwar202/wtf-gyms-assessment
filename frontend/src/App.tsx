import { useCallback, useEffect, useRef, useState } from 'react';
import { api, Gym, Member as Person } from './api';
import Desk from './Desk';
import { useResource } from './hooks';
import Member from './Member';
import { Loading, Problem, Toast } from './ui';

const currentView = () => (location.hash === '#desk' ? 'desk' : 'member');

export default function App() {
  const [view, setView] = useState(currentView);
  const [gymId, setGym] = useState('G1');
  const [live, setLive] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const lookups = useResource('lookups', () => Promise.all([api<Gym[]>('/api/gyms'), api<Person[]>('/api/members')]));

  useEffect(() => {
    const changed = () => setView(currentView());
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  const notify = useCallback((text: string, bad?: boolean) => {
    const id = ++nextId.current;
    setToasts((old) => [...old.slice(-2), { id, text, bad }]);
    setTimeout(() => setToasts((old) => old.filter((t) => t.id !== id)), 6000);
  }, []);

  const link = (name: string, label: string) => (
    <a href={`#${name}`} aria-current={view === name ? 'page' : undefined}
      className={`flex min-h-11 items-center border-b-4 px-1 font-semibold ${view === name ? 'border-cobalt' : 'border-transparent text-muted'}`}>
      {label}
    </a>
  );

  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 px-4 pt-3">
          <h1 className="font-board text-2xl">WTF Gyms</h1>
          <p role="status" className={`ml-auto text-sm font-semibold sm:order-last ${live ? 'text-go' : 'text-wait'}`}>
            <span aria-hidden className={`mr-2 inline-block size-2 rounded-full ${live ? 'bg-go' : 'bg-wait'}`} />
            {live ? 'Live' : 'Reconnecting…'}
          </p>
          <nav className="flex w-full gap-5 sm:w-auto">
            {link('member', 'Book a class')}
            {link('desk', 'Front desk')}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 pb-32">
        {lookups.error && <Problem message={lookups.error} retry={lookups.reload} />}
        {!lookups.data && !lookups.error && <Loading />}
        {lookups.data && (view === 'desk'
          ? <Desk gyms={lookups.data[0]} gymId={gymId} setGym={setGym} notify={notify} onLive={setLive} />
          : <Member gyms={lookups.data[0]} members={lookups.data[1]} gymId={gymId} setGym={setGym} notify={notify} onLive={setLive} />)}
      </main>

      <div aria-live="polite" className="fixed inset-x-4 bottom-4 flex flex-col items-end gap-2">
        {toasts.map((t) => (
          <p key={t.id} className={`w-full max-w-sm rounded-lg p-4 font-medium text-white ${t.bad ? 'bg-stop' : 'bg-ink'}`}>{t.text}</p>
        ))}
      </div>
    </>
  );
}
