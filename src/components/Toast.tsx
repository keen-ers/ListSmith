// Small pop-up messages ("Saved", "Added to queue"), with an optional Undo. Long jobs keep using the status box.
import { useEffect, useState } from 'react';

type T = { id: number; text: string; undo?: () => void; ms: number };
let items: T[] = [];
let next = 1;
const subs = new Set<(t: T[]) => void>();
const emit = () => subs.forEach((f) => f(items));

export function toast(text: string, opts: { undo?: () => void; ms?: number } = {}) {
  const t: T = { id: next++, text, undo: opts.undo, ms: opts.ms ?? (opts.undo ? 6000 : 3500) };
  items = [...items.slice(-2), t];
  emit();
  setTimeout(() => dismiss(t.id), t.ms);
}
const dismiss = (id: number) => { items = items.filter((x) => x.id !== id); emit(); };

export default function Toaster() {
  const [list, setList] = useState<T[]>(items);
  useEffect(() => { subs.add(setList); return () => { subs.delete(setList); }; }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast">
          <span className="grow">{t.text}</span>
          {t.undo && <button className="small" onClick={() => { t.undo!(); dismiss(t.id); }}>Undo</button>}
          <button className="bare x" aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
        </div>
      ))}
    </div>
  );
}
