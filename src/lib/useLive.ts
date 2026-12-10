import Dexie, { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';

type Throttle = { tables: string[]; ms: number };

/**
 * Re-renders whenever the database rows behind `query` change.
 * With `throttle`, big queries re-run at most once every `ms` while those tables keep changing
 * (for example while previews are analyzed in the background), instead of after every single write.
 */
export function useLive<T>(query: () => Promise<T>, deps: unknown[], initial: T, throttle?: Throttle): T {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    if (!throttle) {
      const sub = liveQuery(query).subscribe({ next: setValue, error: console.error });
      return () => sub.unsubscribe();
    }
    let alive = true, running = false, again = false, last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      if (running) { again = true; return; }
      running = true;
      try { const v = await query(); if (alive) setValue(v); } catch (e) { console.error(e); }
      finally {
        running = false; last = Date.now();
        if (again && alive) { again = false; schedule(); }
      }
    };
    const schedule = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; run(); }, Math.max(0, throttle.ms - (Date.now() - last)));
    };
    // Parts look like "idb://<db>/<table>/<index>"; this also hears changes made in other tabs.
    const marks = throttle.tables.map((t) => `/${t}/`);
    const onChange = (parts: Record<string, unknown>) => {
      if (Object.keys(parts).some((k) => marks.some((m) => k.includes(m)))) schedule();
    };
    Dexie.on('storagemutated', onChange);
    run();
    return () => { alive = false; if (timer) clearTimeout(timer); Dexie.on('storagemutated').unsubscribe(onChange); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}
