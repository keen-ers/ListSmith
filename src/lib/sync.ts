// Keeps your ListSmith data in your own Google Drive (a hidden app folder), so signing in with
// Google is all a new device needs. That covers your library, crates, audio data, saved vibes and
// playlists, never-play list and settings (Spotify app, theme, languages, zip code…).
//
// Each device writes only its own files, and every device reads everyone's and merges them record
// by record (the newest change wins). Since no two devices ever write the same file, a change can't
// be lost to another device saving at the same moment.
//   ls1.<device>.s00 … s15   library, split in 16 parts by artist (sx: audio data for songs outside it)
//   ls1.<device>.meta        saved vibes, playlists, never-play list, vibe history by day and time, deletions
//   ls1.<device>.settings    settings
//   ls1.wiped                written by "Delete my data", so other devices clear themselves too
//   ls1.backup-…             a full copy, taken when the first device starts syncing
import { db, syncState, syncTable, SYNCED, type SyncedName, type Tombstone } from './db';
import { GoogleNeeded, isGoogleSignedIn } from './google';
import { deleteFile, listFiles, readFile, writeFile, type DriveFile } from './drive';

export type SyncStatus = {
  state: 'off' | 'idle' | 'syncing' | 'error' | 'signin' | 'tap';
  at?: number; message?: string; progress?: string;
};

let status: SyncStatus = { state: isGoogleSignedIn() ? 'idle' : 'signin' };
const listeners = new Set<(s: SyncStatus) => void>();
const emit = (s: SyncStatus) => { status = s; listeners.forEach((f) => f(s)); };
export const onSyncStatus = (fn: (s: SyncStatus) => void) => { listeners.add(fn); fn(status); return () => { listeners.delete(fn); }; };

// ---------- this device's own bookkeeping (never synced) ----------
const LS = {
  device: 'listsmith.deviceId',
  pushed: 'listsmith.drive.pushedAt', // newest local change already uploaded
  seen: 'listsmith.drive.seen', // other devices' files already merged: id -> modifiedTime
  dirty: 'listsmith.drive.dirty', // parts that still need uploading
  snap: 'listsmith.drive.settings', // settings as last merged: key -> { v, u }
  wipedAt: 'listsmith.drive.wipedAt', // the last "Delete my data" note this device has acted on
};
const getJ = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const setJ = (k: string, v: unknown) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } };

function deviceId(): string {
  let id = getJ<string>(LS.device, '');
  if (!id) { id = crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), ''); setJ(LS.device, id); }
  return id;
}

/** Forget what was synced, so the next sync downloads everything again (after "Clear this device"). */
export function resetSyncCursor() {
  for (const k of [LS.pushed, LS.seen, LS.dirty, LS.snap]) setJ(k, undefined);
}

// Leftovers from the old Cloudflare database sync, which Drive replaced.
try { for (const k of Object.keys(localStorage)) if (k.startsWith('listsmith.sync.') || k === 'listsmith.drive.migrated') localStorage.removeItem(k); } catch { /* blocked */ }

// ---------- settings ----------
// Every "listsmith.*" setting syncs, except these, which belong to this device or are just caches.
const LOCAL_ONLY = ['listsmith.auth', 'listsmith.google', 'listsmith.deviceId', 'listsmith.drive.', 'listsmith.sync.', 'listsmith.weather',
  'listsmith.device', 'listsmith.nowPlaying', 'listsmith.open.', 'listsmith.tab', 'listsmith.verifier', 'listsmith.gverifier', 'listsmith.gstate', 'listsmith.greturn', 'listsmith.googleSkip', 'listsmith.pendingShare'];
const syncsSetting = (k: string) => k.startsWith('listsmith.') && !LOCAL_ONLY.some((p) => k === p || (p.endsWith('.') && k.startsWith(p)) || k.startsWith(`${p}.`));
type Setting = { v: string | null; u: number };

function localSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (syncsSetting(k)) out[k] = localStorage.getItem(k)!; } } catch { /* blocked */ }
  return out;
}

/** Notes settings changed on this device since the last sync. Returns true if any did. */
function settingsChangedHere(snap: Record<string, Setting>, first: boolean): boolean {
  // The first time, settings already on this device count as old, so ones from your other devices win.
  const now = first ? 1 : Date.now(), cur = localSettings();
  let changed = false;
  for (const [k, v] of Object.entries(cur)) if (snap[k]?.v !== v) { snap[k] = { v, u: now }; changed = true; }
  for (const k of Object.keys(snap)) if (!(k in cur) && snap[k].v !== null) { snap[k] = { v: null, u: now }; changed = true; }
  return changed;
}

let settingsArrived = false; // a setting from another device was applied: some screens need a reload to show it
export const settingsChangedRemotely = () => settingsArrived;

function mergeSettings(snap: Record<string, Setting>, remote: Record<string, Setting>) {
  for (const [k, r] of Object.entries(remote ?? {})) {
    if (!syncsSetting(k) || (snap[k]?.u ?? 0) >= r.u) continue;
    snap[k] = r;
    try { r.v === null ? localStorage.removeItem(k) : localStorage.setItem(k, r.v); } catch { /* blocked */ }
    settingsArrived = true;
  }
}

// ---------- library parts ----------
// An artist, their albums, songs and audio data always sit in the same part (one of 16, by artist).
// Audio data for songs outside your library (top songs by other artists) goes in one extra part.
const PARTS = 16, EXTRA = 16;
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h % PARTS; };
const LIB = ['artists', 'albums', 'tracks', 'features'] as const;
type LibName = typeof LIB[number];
const META = ['playlists', 'vibes', 'blocks', 'journal'] as const;
const partName = (dev: string, n: number) => `ls1.${dev}.${n === EXTRA ? 'sx' : `s${String(n).padStart(2, '0')}`}`;
const partNum = (name: string) => { const m = name.match(/\.s(\d\d|x)$/); return m ? (m[1] === 'x' ? EXTRA : Number(m[1])) : -1; };

/** Which parts these changed rows belong to. */
async function partsFor(t: LibName, rows: any[], into: Set<number>) {
  if (t === 'artists') rows.forEach((r) => into.add(hash(r.id)));
  else if (t !== 'features') rows.forEach((r) => into.add(hash(r.artistId ?? r.id)));
  else {
    const owners = await db.tracks.bulkGet(rows.map((r) => r.id));
    rows.forEach((_r, i) => into.add(owners[i] ? hash(owners[i]!.artistId) : EXTRA));
  }
}

async function buildParts(nums: Set<number>) {
  const out = new Map<number, Record<LibName, any[]>>();
  for (const n of nums) out.set(n, { artists: [], albums: [], tracks: [], features: [] });
  const ids = ((await db.artists.toCollection().primaryKeys()) as string[]).filter((id) => out.has(hash(id)));
  const put = (t: LibName, artistId: string, rows: any[]) => out.get(hash(artistId))![t].push(...rows);
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const [artists, albums, tracks] = await Promise.all([db.artists.bulkGet(chunk), db.albums.where('artistId').anyOf(chunk).toArray(), db.tracks.where('artistId').anyOf(chunk).toArray()]);
    artists.forEach((a) => a && put('artists', a.id, [a]));
    albums.forEach((a) => put('albums', a.artistId, [a]));
    tracks.forEach((t) => put('tracks', t.artistId, [t]));
    const feats = await db.features.bulkGet(tracks.map((t) => t.id));
    feats.forEach((f, k) => f && put('features', tracks[k].artistId, [f]));
  }
  if (out.has(EXTRA)) {
    const lib = new Set((await db.tracks.toCollection().primaryKeys()) as string[]);
    out.get(EXTRA)!.features = await db.features.filter((f) => !lib.has(f.id)).toArray();
  }
  return out;
}

async function buildMeta() {
  const m: Record<string, any[]> = {};
  for (const t of META) m[t] = await syncTable(t).toArray();
  m.tombstones = await db.tombstones.toArray();
  return m;
}

// ---------- merging what other devices wrote ----------
type Incoming = { lib: Record<LibName, any[]>; meta: Record<string, any[]>; tombs: Tombstone[] };

/** Newest change wins, per record. A deletion beats any older copy, from any device. */
async function applyIncoming(inc: Incoming, applied: Map<string, number>) {
  syncState.applyingRemote = true;
  try {
    // 1. Deletions first, so an old copy in some device's file can't bring a deleted item back.
    const tombs = new Map<string, Tombstone>();
    for (const t of inc.tombs) if ((tombs.get(t.key)?.u ?? 0) < t.u) tombs.set(t.key, t);
    const localTombs = new Map((await db.tombstones.bulkGet([...tombs.keys()])).filter(Boolean).map((t) => [t!.key, t!]));
    for (const t of tombs.values()) {
      if ((localTombs.get(t.key)?.u ?? 0) >= t.u || !(t.tbl in SYNCED)) continue;
      await db.tombstones.put(t);
      const row: any = await syncTable(t.tbl as SyncedName).get(t.id);
      if (!row || (row._u ?? 0) > t.u) continue; // changed here after the deletion: keep it
      if (t.tbl === 'artists') {
        const tracks = (await db.tracks.where('artistId').equals(t.id).primaryKeys()) as string[];
        const albums = (await db.albums.where('artistId').equals(t.id).primaryKeys()) as string[];
        await db.transaction('rw', db.artists, db.albums, db.tracks, db.features, async () => {
          await db.features.bulkDelete(tracks); await db.tracks.bulkDelete(tracks); await db.albums.bulkDelete(albums); await db.artists.delete(t.id);
        });
      } else await syncTable(t.tbl as SyncedName).delete(t.id);
    }
    // 2. Records. Albums and songs only come in when their artist is in the library.
    const byTable: [SyncedName, any[]][] = [...LIB.map((t) => [t, inc.lib[t]] as [SyncedName, any[]]), ...META.map((t) => [t, inc.meta[t] ?? []] as [SyncedName, any[]])];
    for (const [name, rows] of byTable) {
      if (!rows.length) continue;
      const best = new Map<string, any>();
      for (const r of rows) { const id = String(r.id); if ((best.get(id)?._u ?? -1) < (r._u ?? 0)) best.set(id, r); }
      const ids = [...best.keys()];
      const local = await syncTable(name).bulkGet(ids);
      const dead = await db.tombstones.bulkGet(ids.map((id) => `${name}:${id}`));
      let artists: Set<string> | null = null;
      if (name === 'albums' || name === 'tracks') artists = new Set((await db.artists.toCollection().primaryKeys()) as string[]);
      const puts: any[] = [];
      ids.forEach((id, i) => {
        const r = best.get(id), u = r._u ?? 0;
        if ((local[i]?._u ?? 0) >= u || (dead[i]?.u ?? 0) >= u) return;
        if (artists && r.artistId && !artists.has(r.artistId)) return;
        puts.push(r); applied.set(`${name}:${id}`, u);
      });
      for (let i = 0; i < puts.length; i += 2000) await syncTable(name).bulkPut(puts.slice(i, i + 2000));
    }
  } finally { syncState.applyingRemote = false; }
}

// ---------- the sync itself ----------
let running: Promise<void> | null = null;
export function syncNow(): Promise<void> {
  if (!isGoogleSignedIn()) {
    emit({ state: 'signin', message: 'Sign in with Google to sync' });
    return Promise.resolve();
  }
  running ??= doSync().finally(() => { running = null; });
  return running;
}

const progress = (p: string) => emit({ ...status, state: 'syncing', progress: p });

async function doSync() {
  emit({ ...status, state: 'syncing', progress: undefined });
  try {
    const dev = deviceId();
    let files = await listFiles();

    // Someone used "Delete my data" on another device: clear this one too.
    const wiped = files.find((f) => f.name === 'ls1.wiped');
    if (wiped && wiped.modifiedTime !== getJ<string>(LS.wipedAt, '')) {
      setJ(LS.wipedAt, wiped.modifiedTime);
      if (getJ<number>(LS.pushed, 0) > 0) { // this device synced before the deletion
        await wipeThisDevice();
        setJ(LS.wipedAt, wiped.modifiedTime);
        location.reload();
        return;
      }
    }

    // Does your Drive already hold a copy from another device?
    const hasCopy = files.some((f) => !f.name.startsWith(`ls1.${dev}.`) && /^ls1\..+\.(s\d\d|sx|meta|settings)$/.test(f.name));

    // The first device to sync: keep a full copy in Drive before anything else happens.
    if (!hasCopy && !getJ<number>(LS.pushed, 0) && await db.artists.count()) {
      progress('Saving a backup copy to Drive…');
      const all: Record<string, any[]> = {};
      for (const t of [...LIB, ...META]) all[t] = await syncTable(t).toArray();
      await writeFile(`ls1.backup-${new Date().toISOString().slice(0, 10)}-${dev}`, all);
      files = await listFiles();
    }

    // 1. Bring in what other devices changed.
    const seen = getJ<Record<string, string>>(LS.seen, {});
    const others = files.filter((f) => f.name.startsWith('ls1.') && !f.name.startsWith(`ls1.${dev}.`) && /\.(s\d\d|sx|meta|settings)$/.test(f.name) && seen[f.id] !== f.modifiedTime);
    const snap = getJ<Record<string, Setting>>(LS.snap, {});
    const localSettingChange = settingsChangedHere(snap, !getJ<number>(LS.pushed, 0) && !Object.keys(snap).length); // before merging, so local edits get their own time
    const inc: Incoming = { lib: { artists: [], albums: [], tracks: [], features: [] }, meta: {}, tombs: [] };
    let done = 0;
    for (const f of others) {
      if (others.length > 3) progress(`Downloading ${++done} of ${others.length}`);
      const data = await readFile(f.id);
      if (!data) continue;
      if (f.name.endsWith('.settings')) mergeSettings(snap, data.settings);
      else if (f.name.endsWith('.meta')) { for (const t of META) inc.meta[t] = [...(inc.meta[t] ?? []), ...(data[t] ?? [])]; inc.tombs.push(...(data.tombstones ?? [])); }
      else for (const t of LIB) inc.lib[t].push(...(data[t] ?? []));
    }
    // What Drive already has, so a device's first sync only uploads what's missing or newer.
    const inDrive = new Map<string, number>();
    const note = (t: string, rows: any[]) => rows.forEach((r) => { const k = `${t}:${r.id}`; if ((inDrive.get(k) ?? -1) < (r._u ?? 0)) inDrive.set(k, r._u ?? 0); });
    for (const t of LIB) note(t, inc.lib[t]);
    for (const t of META) note(t, inc.meta[t] ?? []);
    inc.tombs.forEach((t) => inDrive.set(`tomb:${t.key}`, Math.max(inDrive.get(`tomb:${t.key}`) ?? -1, t.u)));
    const applied = new Map<string, number>();
    if (others.length) { progress('Merging…'); await applyIncoming(inc, applied); }
    setJ(LS.snap, snap);

    // 2. Upload this device's changes: only the parts that changed (all of them the first time).
    const startedAt = Date.now();
    const pushed = getJ<number>(LS.pushed, 0);
    const mine = new Map(files.filter((f) => f.name.startsWith(`ls1.${dev}.`)).map((f) => [f.name, f]));
    const dirty = new Set<number>(getJ<number[]>(LS.dirty, []));
    let metaDirty = false;
    if (!pushed && !hasCopy) { for (let n = 0; n <= EXTRA; n++) dirty.add(n); metaDirty = true; } // the first device: everything
    else if (!pushed) {
      // Joining an existing Drive copy: only what this device has that Drive doesn't (or has older).
      const newer = (t: string, r: any) => (r._u ?? 0) > (inDrive.get(`${t}:${r.id}`) ?? -1);
      for (const t of LIB) {
        const rows = (await syncTable(t).toArray()).filter((r: any) => newer(t, r));
        if (rows.length) await partsFor(t, rows, dirty);
      }
      for (const t of META) if ((await syncTable(t).toArray()).some((r: any) => newer(t, r))) metaDirty = true;
      for (const t of await db.tombstones.toArray()) if (t.u > (inDrive.get(`tomb:${t.key}`) ?? -1)) { metaDirty = true; if (t.tbl === 'artists') dirty.add(hash(t.id)); }
    } else {
      for (const t of LIB) {
        const rows = (await syncTable(t).where('_u').above(pushed).toArray()).filter((r: any) => applied.get(`${t}:${r.id}`) !== r._u);
        if (rows.length) await partsFor(t, rows, dirty);
      }
      for (const t of META) if (await syncTable(t).where('_u').above(pushed).filter((r: any) => applied.get(`${t}:${r.id}`) !== r._u).count()) metaDirty = true;
      const tombs = await db.tombstones.where('u').above(pushed).toArray();
      if (tombs.length) metaDirty = true;
      for (const t of tombs) if (t.tbl === 'artists') dirty.add(hash(t.id));
    }
    setJ(LS.dirty, [...dirty]);

    const uploads: { name: string; data: () => Promise<unknown> }[] = [];
    if (dirty.size) {
      const parts = await buildParts(dirty);
      for (const [n, p] of parts) uploads.push({ name: partName(dev, n), data: async () => p });
    }
    if (metaDirty) uploads.push({ name: `ls1.${dev}.meta`, data: buildMeta });
    // On a device's first sync, its settings only go up if it has some your Drive copy doesn't.
    const settingsDirty = localSettingChange && (pushed || !hasCopy || Object.values(snap).some((x) => x.u === 1));
    if (settingsDirty) uploads.push({ name: `ls1.${dev}.settings`, data: async () => ({ settings: snap }) });
    let up = 0;
    for (const u of uploads) {
      if (uploads.length > 3) progress(`Uploading ${++up} of ${uploads.length}`);
      const f = await writeFile(u.name, await u.data(), mine.get(u.name)?.id);
      mine.set(u.name, f);
      const n = partNum(u.name);
      if (n >= 0) { dirty.delete(n); setJ(LS.dirty, [...dirty]); }
    }
    // Only now count the downloads as merged, so an interrupted sync simply repeats them.
    for (const f of others) seen[f.id] = f.modifiedTime;
    setJ(LS.seen, seen);
    setJ(LS.pushed, startedAt);
    emit({ state: 'idle', at: Date.now() });
  } catch (e: any) {
    if (e instanceof GoogleNeeded) emit({ state: e.need, at: status.at, message: e.message });
    else emit({ state: 'error', at: status.at, message: e?.message ?? String(e) });
  }
}

/** Syncs at start, every minute while the app is open, when you come back to it, and a few seconds after a change. */
let started = false;
export function startAutoSync() {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const active = () => status.state !== 'off' && status.state !== 'signin' && status.state !== 'tap';
  syncState.onLocalChange = () => { if (!active()) return; clearTimeout(timer); timer = setTimeout(syncNow, 5000); };
  syncNow();
  setInterval(() => { if (document.visibilityState === 'visible' && active()) syncNow(); }, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && active()) syncNow(); });
}

async function wipeThisDevice() {
  await db.delete();
  for (const k of Object.keys(localStorage)) if (k.startsWith('listsmith.') && k !== LS.device && k !== 'listsmith.google') localStorage.removeItem(k);
}

/**
 * Deletes everything ListSmith keeps in your Drive, and leaves a note so your
 * other devices clear themselves too. Returns false when there was no cloud copy to delete.
 */
export async function deleteCloudData(): Promise<boolean> {
  if (!isGoogleSignedIn()) return false;
  const files: DriveFile[] = await listFiles();
  for (const f of files) await deleteFile(f.id);
  const w = await writeFile('ls1.wiped', { at: Date.now() });
  setJ(LS.wipedAt, w.modifiedTime);
  return true;
}
