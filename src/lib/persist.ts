// Small helpers for remembering things on this device (localStorage). Everything here is a
// convenience: if storage is blocked or cleared, the app just starts from its defaults.
import { useEffect, useState } from 'react';

export function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v == null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
}
export function store(key: string, value: unknown) {
  try { value === undefined ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch { /* full or blocked */ }
}

/** useState that survives tab switches and reloads. */
export function usePersisted<T>(key: string, fallback: T): [T, (v: T | ((old: T) => T)) => void] {
  const [v, setV] = useState<T>(() => load(key, fallback));
  useEffect(() => store(key, v), [key, v]);
  return [v, setV];
}

export const KEYS = {
  advanced: 'listsmith.advanced', // Simple / Advanced switch in the Vibe Builder
  onboarded: 'listsmith.onboarded', // first-run setup finished or skipped
  lastBuild: 'listsmith.lastBuild', // the last generated playlist and the vibe behind it
  zip: 'listsmith.zip', // for weather-aware suggestions
  weather: 'listsmith.weather', // cached weather (30 minutes)
  showCurve: 'listsmith.showCurve', // energy curve under the preview
  languages: 'listsmith.languages', // languages you listen to (empty = any)
};
