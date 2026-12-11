import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { db, deleteSynced, type JournalRow, type Artist, type Features, type SavedPlaylist, type SavedVibe, type Track } from '../lib/db';
import { customFrom, describeVibe, FLOW_LABELS, LABELS, PRESETS, presetOf, SCALE, scoreTrack, type FeatureKey, type Flow, type Scored, type Vibe } from '../lib/vibes';
import { importMany } from '../lib/importer';
import { lastRange, loadPool, RANGE_LABELS, rememberRange, SOURCE_LABELS, type Pool, type PoolRange, type Source } from '../lib/listening';
import { createPlaylist } from '../lib/spotify';
import { type HolidayMode } from '../lib/filters';
import { build, closestAlbums, crateOfTrack, filterTracks, scoreTracks, MIN_SCORE, minOf, STRICT_MAX, STRICT_MIN, subsOfTrack as subsOfT, withHits, type AlbumPick, type Settings } from '../lib/generate';
import { parseVibeText, type Parsed } from '../lib/vibetext';
import { aiParseVibe } from '../lib/aivibe';
import { AI_VIBEBOX, hasAI } from '../lib/cfai';
import { withVisibleSubs } from '../lib/subvis';
import { byRecentListening, suggestNow, type Suggestion } from '../lib/suggest';
import SeedPicker from '../components/SeedPicker';
import AlbumPicker from '../components/AlbumPicker';
import PhotoPicker from '../components/PhotoPicker';
import { canPlay } from '../lib/auth';
import { addToQueue, getDevice, onState, playTracks } from '../lib/player';
import { useLive } from '../lib/useLive';
import LogBox, { Spinner } from '../components/LogBox';
import EnergyCurve from '../components/EnergyCurve';
import FirstRun from '../components/FirstRun';
import { KEYS, usePersisted } from '../lib/persist';
import { getWeather, type Weather } from '../lib/weather';
import { LANGUAGES } from '../lib/language';
import PresetCards from '../components/PresetCards';
import Skeleton from '../components/Skeleton';
import { toast } from '../components/Toast';
import { onPreview, togglePreview } from '../lib/preview';
import { uploadCover } from '../lib/cover';
import { updateSavedPlaylist } from '../lib/playlistmeta';
import { takeEditRequest } from '../lib/editsettings';
import { hasScope, login } from '../lib/auth';
import { unblock } from '../lib/blocks';
import { blockedFrom, blockTrack, isBlocked } from '../lib/blocks';
import type { Block } from '../lib/db';
import { useStyle } from '../lib/theme';
import { clearPendingShare, fromSettings, pendingShare, type SharedVibe } from '../lib/share';
import { me } from '../lib/spotify';
import { byRhythm, logVibeUse, RHYTHM_ON } from '../lib/rhythm';
import { Cassette } from '../components/Retro';
import { OnSpotify } from '../components/SpotifyMark';
import { camelot, mmss, PreviewHead, RangeControl, stepLabel, VibePrompt } from '../components/Styled';
// The vibe map only loads when you open it.
const VibeMap = lazy(() => import('../components/VibeMap'));
const SharePanel = lazy(() => import('../components/SharePanel'));
const CoverEditor = lazy(() => import('../cover/CoverEditor'));

type Lib = { artists: Artist[]; tracks: Track[]; features: Map<string, Features>; loaded?: boolean };

export default function VibeBuilder({ onGo }: { onGo?: (t: 'library' | 'diagnostics') => void }) {
  const style = useStyle();
  const lib = useLive<Lib>(async () => {
    const [artists, tracks, features] = await Promise.all([
      db.artists.toArray(), db.tracks.where('isMain').equals(1).toArray(), db.features.where('status').equals('ok').toArray(),
    ]);
    return { artists, tracks, features: new Map(features.map((f) => [f.id, f])), loaded: true };
  }, [], { artists: [], tracks: [], features: new Map() }, { tables: ['artists', 'tracks', 'features'], ms: 4000 });

  const savedVibes = useLive(() => db.vibes.toArray(), [], [] as SavedVibe[]);
  const savedLists = useLive(() => db.playlists.toArray(), [], [] as SavedPlaylist[]);
  const journal = useLive(() => db.journal.toArray(), [], [] as JournalRow[]);
  const [rhythm] = usePersisted<boolean>(RHYTHM_ON, true);
  const blockRows = useLive(() => db.blocks.toArray(), [], [] as Block[]);
  const blocked = useMemo(() => blockedFrom(blockRows), [blockRows]);
  const [blockMenu, setBlockMenu] = useState<string | null>(null);
  useEffect(() => { byRecentListening().then(setRecentSugs); }, []);
  const artistById = useMemo(() => new Map(withVisibleSubs(lib.artists).map((a) => [a.id, a])), [lib.artists]);
  // Every song belongs to a crate: its artist's crate, "No crate", or "Not in library" (top songs by artists you haven't imported).
  const crateOf = (t: Track) => crateOfTrack(t, artistById);
  const subsOfTrack = (t: Track) => subsOfT(t, artistById);
  const b = (k: string) => `listsmith.b.${k}`; // the builder's last-used settings
  const [selCrates, setSelCrates] = usePersisted<string[]>(b('crates'), []);
  const [offList, setOffList] = usePersisted<string[]>(b('offSubs'), []); // "Country::Outlaw Country" = switched off
  const offSubs = useMemo(() => new Set(offList), [offList]);
  const setOffSubs = (n: Set<string>) => setOffList([...n]);
  const [subMode, setSubMode] = usePersisted<'any' | 'strict'>(b('subMode'), 'any');
  const [source, setSource] = usePersisted<Source>(b('source'), 'crates');
  const [range, setRange_] = useState<PoolRange>(lastRange());
  const [pool, setPool] = useState<Pool | null>(null);
  const [poolMsg, setPoolMsg] = useState('');
  const [vibeName, setVibeName] = useState('');
  // The last playlist you made (and its vibe) stays put across tab switches and reloads.
  const last = (k: string) => `${KEYS.lastBuild}.${k}`;
  const [vibe, setVibe] = usePersisted<Vibe>(last('vibe'), structuredClone(PRESETS[0]));
  const [advanced, setAdvanced] = usePersisted<boolean>(KEYS.advanced, true);
  const [onboarded, setOnboarded] = usePersisted<boolean>(KEYS.onboarded, false);
  const [setup, setSetup] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const [incoming, setIncoming] = useState<SharedVibe | null>(() => pendingShare()); // a friend's shared vibe link
  const [myName, setMyName] = useState<string | undefined>();
  useEffect(() => { me().then((u) => setMyName(u.display_name)).catch(() => undefined); }, []);
  const [languages, setLanguages] = usePersisted<string[]>(KEYS.languages, []);
  const [open1, setOpen1] = usePersisted<boolean>('listsmith.open.step1', true);
  const [open2, setOpen2] = usePersisted<boolean>('listsmith.open.step2', true);
  const [open3, setOpen3] = usePersisted<boolean>('listsmith.open.step3', true);
  const [openFilters, setOpenFilters] = usePersisted<boolean>('listsmith.open.filters', false);
  const [withCover, setWithCover] = usePersisted<boolean>('listsmith.cover', true);
  const [preview, setPreview] = useState<{ id: string | null; state: string }>({ id: null, state: 'idle' });
  useEffect(() => onPreview((id, state) => { setPreview({ id, state }); if (state === 'error') toast('No preview found for that song.'); }), []);
  const [dragI, setDragI] = useState<number | null>(null);
  const dragFrom = useRef<{ list: Scored[]; i: number } | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [showCurve, setShowCurve] = usePersisted<boolean>(KEYS.showCurve, true);
  const [weather, setWeather] = useState<Weather | null>(null);
  useEffect(() => { getWeather().then(setWeather); }, []);
  const [length, setLength] = usePersisted<number>(b('length'), 50);
  const [minutes, setMinutes] = usePersisted<number>(b('minutes'), 90);
  const [byTime, setByTime] = usePersisted<boolean>(b('byTime'), false);
  const [perArtist, setPerArtist] = usePersisted<number>(b('perArtist'), 3);
  const [perArtistOn, setPerArtistOn] = usePersisted<boolean>(b('perArtistOn'), false);
  const [spacing, setSpacing] = usePersisted<number>(b('spacing'), 1);
  const [hits, setHits] = usePersisted<number>(b('hits'), 0);
  const [flowOn, setFlowOn] = usePersisted<boolean>(b('flowOn'), false);
  const [flow, setFlow] = usePersisted<Flow>(b('flow'), 'arc');
  const [pinned, setPinned] = usePersisted<string[]>(last('pinned'), []);
  const [minScore, setMinScore] = usePersisted<number>('listsmith.minScore', MIN_SCORE);
  const [strict, setStrict] = usePersisted<boolean>('listsmith.strict', false);
  const [onlyArtists, setOnlyArtists] = usePersisted<string[]>('listsmith.onlyArtists', []);
  const [artistPick, setArtistPick] = useState(false);
  const [artistFind, setArtistFind] = useState('');
  const [showSeeds, setShowSeeds] = useState(false);
  const [showAlbum, setShowAlbum] = useState(false);
  const [leaveOut, setLeaveOut] = useState<{ name: string; ids: Set<string> } | null>(null); // an album's songs, kept out of the playlist
  const [typed, setTyped] = useState('');
  const [understood, setUnderstood] = useState<string[] | null>(null);
  const [unknownWords, setUnknownWords] = useState<string[]>([]);
  const [recentSugs, setRecentSugs] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLElement>(null);
  const [skipLive, setSkipLive] = usePersisted<boolean>(b('skipLive'), true);
  const [fullLength, setFullLength] = usePersisted<boolean>(b('fullLength'), true);
  const [skipRemix, setSkipRemix] = usePersisted<boolean>(b('skipRemix'), true);
  const [holiday, setHoliday] = usePersisted<HolidayMode>(b('holiday'), 'skip');
  const [allowExplicit, setAllowExplicit] = usePersisted<boolean>(b('allowExplicit'), true);
  const [years, setYears] = usePersisted<[number, number] | null>(b('years'), null); // null = any year
  const [wantAlbum, setWantAlbum] = usePersisted<boolean>(b('wantAlbum'), false);
  const [albumPicks, setAlbumPicks] = usePersisted<AlbumPick[] | null>(last('albums'), null);
  const [list, setList] = usePersisted<Scored[]>(last('list'), []);
  const [name, setName] = usePersisted<string>(last('name'), '');
  const [isPublic, setIsPublic] = usePersisted<boolean>(last('public'), false);
  const [saved, setSaved] = usePersisted<{ id: string; url: string; ids: string } | null>(last('saved'), null);
  const [designing, setDesigning] = useState<SavedPlaylist | null>(null);
  // A saved playlist whose settings are open here (from History → Edit settings).
  const [editing, setEditing] = usePersisted<{ id: string; name: string } | null>(last('editing'), null);
  const editingList = editing ? savedLists.find((p) => p.id === editing.id) : undefined;
  // First-run setup: a brand-new library starts in Simple mode with the setup card. Anyone who already has artists skips it.
  useEffect(() => {
    if (!lib.loaded || onboarded || setup) return;
    if (lib.artists.length === 0) { setSetup(true); setAdvanced(false); } else setOnboarded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lib.loaded, lib.artists.length]);
  const listIds = useMemo(() => new Set(list.map((s) => s.track.id)), [list]);
  const [msg, setMsg] = useState('');
  const [playingId, setPlayingId] = useState<string | undefined>();
  useEffect(() => onState((s) => setPlayingId(s?.trackId)), []);
  const play = (i: number) => {
    const ids = list.map((s) => s.track.id);
    // Once saved (and unchanged since), play the real playlist.
    playTracks(ids, i, getDevice(), saved && saved.ids === ids.join(',') ? saved.id : undefined).catch((e) => setMsg(e.message));
  };

  const [queueing, setQueueing] = useState(false);
  async function queueAll() {
    const ids = list.map((s) => s.track.id);
    setQueueing(true); setMsg(`Adding to your queue: 0 of ${ids.length}…`);
    try {
      const n = await addToQueue(ids, (d) => setMsg(`Adding to your queue: ${d} of ${ids.length}…`));
      setMsg(''); toast(`Added ${n} songs to your Spotify queue.`);
    } catch (e: any) {
      setMsg(e.message);
    } finally { setQueueing(false); }
  }

  // Load the listening-based pool when that source or time range is picked.
  useEffect(() => {
    if (source === 'crates') { setPool(null); return; }
    let live = true;
    setPool(null); setPoolMsg('Loading…');
    loadPool(source, range, (m) => live && setPoolMsg(m))
      .then((p) => { if (live) { setPool(p); setPoolMsg(''); } })
      .catch((e) => live && setPoolMsg(e.message));
    return () => { live = false; };
  }, [source, range]);

  // All songs from the chosen source, before crate filters.
  const sourceTracks = useMemo(() => {
    if (source === 'crates') return lib.tracks;
    const seen = new Set<string>();
    return (pool?.tracks ?? []).filter((t) => !seen.has(t.id) && seen.add(t.id));
  }, [source, pool, lib.tracks]);

  // Crates and sub-crates present in this source, with song counts.
  const crateTree = useMemo(() => {
    const tree = new Map<string, Map<string, number>>();
    for (const t of sourceTracks) {
      const c = crateOf(t);
      const subs = tree.get(c) ?? new Map<string, number>();
      for (const sc of subsOfTrack(t)) subs.set(sc, (subs.get(sc) ?? 0) + 1);
      tree.set(c, subs);
    }
    return tree;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTracks, artistById]);
  const crates = [...crateTree.keys()].sort((a, b) => (a === 'Not in library' ? 1 : b === 'Not in library' ? -1 : a.localeCompare(b)));
  const subsOf = (c: string) => [...(crateTree.get(c)?.entries() ?? [])]
    .sort((a, b) => (a[0] === 'Other' ? 1 : b[0] === 'Other' ? -1 : b[1] - a[1])).map(([k]) => k);
  const subCount = (c: string, sc: string) => crateTree.get(c)?.get(sc) ?? 0;
  // Crates picked earlier that this source doesn't have are ignored, so switching sources never hides everything.
  const activeSel = selCrates.filter((c) => crateTree.has(c));
  const countOf = (c: string) => sourceTracks.filter((t) => crateOf(t) === c).length;

  // Release years in this source, for the year slider. A range wider than the source counts as "any".
  const yearBounds = useMemo((): [number, number] | null => {
    let lo = Infinity, hi = -Infinity;
    for (const t of sourceTracks) if (t.releaseYear > 0) { lo = Math.min(lo, t.releaseYear); hi = Math.max(hi, t.releaseYear); }
    return lo <= hi ? [lo, hi] : null;
  }, [sourceTracks]);
  const yr: [number, number] | null = years && yearBounds
    ? [Math.max(years[0], yearBounds[0]), Math.min(years[1], yearBounds[1])] : null;
  const yearFilter = yr && yearBounds && (yr[0] > yearBounds[0] || yr[1] < yearBounds[1]) ? yr : null;
  const setYear = (part: 0 | 1, v: number) => {
    if (!yearBounds) return;
    const next: [number, number] = [...(yr ?? yearBounds)] as [number, number];
    next[part] = v;
    if (next[0] > next[1]) return;
    setYears(next);
  };

  const settings: Settings = {
    source, range, crates: activeSel, offSubs: [...offSubs], subMode, skipLive, skipRemix, fullLength, holiday, allowExplicit, vibe,
    length: byTime ? minutes : length, byTime, perArtist: perArtistOn ? perArtist : 999, spacing, hits, flowOn, flow, years: yearFilter, languages,
    strict, minScore, artists: onlyArtists.filter((id) => artistById.has(id)),
  };
  // Filtering (crates, languages, years...) is the slow part, so it only re-runs when a filter changes.
  // Moving a vibe slider just re-scores the songs that passed, and React may hold that back a frame
  // (useDeferredValue) so the slider itself stays smooth.
  const filtered = useMemo(() => filterTracks(sourceTracks, artistById, settings, blocked),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sourceTracks, artistById, subMode, holiday, allowExplicit, activeSel.join('|'), offSubs, blocked, languages.join(','), skipLive, skipRemix, fullLength, yearFilter?.join('-'), onlyArtists.join(',')]);
  const slowVibe = useDeferredValue(vibe);
  const candidates = useMemo(() => scoreTracks(filtered, lib.features, { ...settings, vibe: slowVibe, strict }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, lib.features, slowVibe, strict]);
  const minEff = minOf(settings);
  const described = describeVibe(vibe);

  async function saveVibe() {
    const n = vibeName.trim() || described.name;
    await db.vibes.add({ id: crypto.randomUUID(), name: n, description: described.sentence, ranges: vibe.ranges as SavedVibe['ranges'] });
    setVibe({ ...structuredClone(vibe), name: n }); setVibeName('');
  }
  // A saved vibe you've changed with the sliders can be updated in place.
  const editedSaved = vibe.name.endsWith(' (custom)') ? savedVibes.find((v) => `${v.name} (custom)` === vibe.name) : undefined;
  async function updateVibe() {
    if (!editedSaved) return;
    await db.vibes.update(editedSaved.id, { description: described.sentence, ranges: vibe.ranges as SavedVibe['ranges'] });
    setVibe({ ...structuredClone(vibe), name: editedSaved.name });
  }

  // Typed description → sliders, crates and options.
  const [aiBox, setAiBox] = usePersisted<boolean>(AI_VIBEBOX, false);
  const useAI = aiBox && hasAI();
  const [reading, setReading] = useState(false);
  const [aiNote, setAiNote] = useState('');
  async function applyTyped() {
    if (!typed.trim() || reading) return;
    const crateSubs = Object.fromEntries(crates.map((c) => [c, subsOf(c)]));
    let p: Parsed;
    setAiNote('');
    if (useAI) {
      setReading(true);
      try { p = await aiParseVibe(typed, crateSubs); }
      catch (e: any) { p = parseVibeText(typed, crateSubs); setAiNote(`${e.message} Used word matching instead.`); }
      setReading(false);
    } else p = parseVibeText(typed, crateSubs);
    setUnderstood(p.understood); setUnknownWords(p.unknown);
    if (!p.understood.length) return;
    const onlyPreset = p.preset && p.understood.filter((u) => u.endsWith(' preset')).length === 1
      && JSON.stringify(p.ranges) === JSON.stringify(PRESETS.find((x) => x.name === p.preset)!.ranges);
    if (onlyPreset) setVibe(structuredClone(PRESETS.find((x) => x.name === p.preset)!));
    else if (Object.keys(p.ranges).length) setVibe({ name: p.preset ? `${p.preset} (custom)` : 'Custom', description: typed, ranges: p.ranges });
    if (p.crates.length) {
      setSelCrates(p.crates);
      const off = new Set<string>();
      for (const [c, keep] of Object.entries(p.subs)) subsOf(c).filter((sc) => !keep.includes(sc)).forEach((sc) => off.add(`${c}::${sc}`));
      setOffSubs(off);
    }
    if (p.explicit != null) setAllowExplicit(p.explicit);
    if (p.holiday) setHoliday(p.holiday);
    if (p.skipLive != null) setSkipLive(p.skipLive);
    if (p.hits != null) setHits(p.hits);
    if (p.flow) { setFlowOn(true); setFlow(p.flow); }
    if (p.length) { setByTime(p.length.byTime); p.length.byTime ? setMinutes(p.length.n) : setLength(p.length.n); }
    if (p.years) setYears(p.years);
    if (p.perArtist) { setPerArtistOn(true); setPerArtist(p.perArtist); setSpacing(Math.max(spacing, 3)); }
  }
  // Vibes you made on this day of the week around this time go first.
  const rhythmSugs = rhythm ? byRhythm(new Date(), journal) : [];
  const suggestions = suggestNow(new Date(), savedLists, savedVibes, recentSugs, weather, rhythmSugs);

  async function importMissing() {
    if (!pool?.missingArtists?.length) return;
    const list = pool.missingArtists;
    try {
      await importMany(list, setPoolMsg);
      setPoolMsg('Loading…');
      setPool(await loadPool('topArtists', range, setPoolMsg, true)); setPoolMsg('');
    } catch (e: any) { setPoolMsg(`Import stopped: ${e.message}`); }
  }
  const matching = candidates.filter((c) => c.score >= minEff).length;
  // Advanced settings that still apply while they're hidden in Simple mode.
  const hiddenInEffect = [
    offSubs.size > 0 && `${offSubs.size} sub-crate${offSubs.size === 1 ? '' : 's'} off`,
    !skipLive && 'live versions', !skipRemix && 'remixes', !fullLength && 'short songs', !allowExplicit && 'no explicit songs',
    holiday !== 'skip' && (holiday === 'only' ? 'only holiday songs' : 'holiday songs'),
    yearFilter && `${yearFilter[0]}–${yearFilter[1]}`, perArtistOn && `max ${perArtist} per artist`,
    spacing !== 1 && `spacing ${spacing}`, hits !== 0 && (hits < 0 ? 'deep cuts' : 'favorites'), flowOn && 'flow ordering', wantAlbum && 'closest album',
  ].filter(Boolean) as string[];
  const skipping = [skipLive && 'live', skipRemix && 'remixes', fullLength && 'short songs', !allowExplicit && 'explicit', holiday === 'skip' && 'holiday'].filter(Boolean);
  const filterSummary = [skipping.length && `Skipping ${skipping.join(', ')}`, holiday === 'only' && 'Only holiday', yearFilter && `${yearFilter[0]}–${yearFilter[1]}`].filter(Boolean).join(' · ') || 'All songs';
  const shapeSummary = [byTime ? `${minutes} min` : `${length} songs`, strict && 'strict', perArtistOn && `max ${perArtist} per artist`, flowOn && 'flow', wantAlbum && 'album'].filter(Boolean).join(' · ');
  function resetAdvanced() {
    setOffSubs(new Set()); setSkipLive(true); setSkipRemix(true); setFullLength(true); setAllowExplicit(true); setHoliday('skip'); setYears(null);
    setPerArtistOn(false); setSpacing(1); setHits(0); setFlowOn(false); setWantAlbum(false); setAlbumPicks(null);
  }
  // Puts a saved playlist's settings back into the builder. Languages stay as this device has them, like Refresh.
  function applySettings(s: Settings) {
    setSource(s.source); setRange_(s.range);
    setSelCrates(s.crates); setOffList(s.offSubs); setSubMode(s.subMode);
    setSkipLive(s.skipLive); setSkipRemix(s.skipRemix); setFullLength(s.fullLength !== false); setHoliday(s.holiday); setAllowExplicit(s.allowExplicit);
    setVibe(structuredClone(s.vibe));
    setByTime(s.byTime); if (s.byTime) setMinutes(s.length); else setLength(s.length);
    setPerArtistOn(s.perArtist < 999); if (s.perArtist < 999) setPerArtist(s.perArtist);
    setSpacing(s.spacing); setHits(s.hits); setFlowOn(s.flowOn); setFlow(s.flow); setYears(s.years ?? null);
    setStrict(!!s.strict); setMinScore(s.minScore ?? MIN_SCORE); setOnlyArtists(s.artists ?? []);
    setWantAlbum(false); setAlbumPicks(null); setLeaveOut(null);
  }
  useEffect(() => {
    const id = takeEditRequest();
    if (!id) return;
    (async () => {
      const p = await db.playlists.get(id);
      if (!p?.settings) return;
      applySettings(p.settings);
      // Show the songs it has now, so you can see what changes when you generate again.
      const [ts, fs] = await Promise.all([db.tracks.bulkGet(p.trackIds), db.features.bulkGet(p.trackIds)]);
      setList(p.trackIds.flatMap((_, i): Scored[] => {
        const t = ts[i], f = fs[i];
        return t && f?.status === 'ok' ? [{ track: t, f, score: scoreTrack(f, p.settings!.vibe) }] : [];
      }));
      setPinned(p.pinned ?? []); setName(p.name); setSaved(null); setMsg('');
      setEditing({ id: p.id, name: p.name });
      setAdvanced(true); setOpen1(true); setOpen2(true); setOpen3(true);
      window.scrollTo({ top: 0 });
    })().catch((e) => setMsg(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A friend's shared vibe: their sliders, plus the genres you also have and their length and filters.
  function useShared(sv: SharedVibe) {
    setVibe(structuredClone(sv.vibe));
    if (sv.crates) { setSource('crates'); setSelCrates(sv.crates.filter((c) => crates.includes(c))); setOffSubs(new Set()); }
    if (sv.length) { setByTime(!!sv.byTime); sv.byTime ? setMinutes(sv.length) : setLength(Math.min(100, sv.length)); }
    if (sv.flow !== undefined) { setFlowOn(!!sv.flow); if (sv.flow) setFlow(sv.flow); }
    if (sv.years !== undefined) setYears(sv.years);
    if (sv.explicit != null) setAllowExplicit(sv.explicit);
    if (sv.holiday) setHoliday(sv.holiday);
    if (sv.perArtist) { setPerArtistOn(true); setPerArtist(sv.perArtist); } else if (sv.length) setPerArtistOn(false);
    if (sv.hits != null || sv.length) setHits(sv.hits ?? 0);
    clearPendingShare(); setIncoming(null); setOpen2(true);
    toast(`Using ${sv.from ? `${sv.from}'s` : 'the shared'} vibe “${sv.vibe.name}”.`);
  }
  function fromMap(r: { energy: [number, number]; valence: [number, number]; count: number }) {
    // The range reaches half a box past each edge, so every song inside the box scores well and close neighbors still count.
    const rng = ([min, max]: [number, number]) => {
      const pad = (max - min) / 2, c = (x: number) => +Math.min(1, Math.max(0, x)).toFixed(2);
      return { min: c(min - pad), max: c(max + pad), ideal: c((min + max) / 2) };
    };
    setVibe({ name: 'From the map', description: `Songs like the ${r.count} you picked on the vibe map`, ranges: { energy: rng(r.energy), valence: rng(r.valence) } });
    setShowMap(false);
  }

  const setRange = (k: FeatureKey, part: 'min' | 'max', v: number) => {
    const r = vibe.ranges[k]!;
    const next = { ...r, [part]: v };
    if (next.min > next.max) return;
    next.ideal = Math.min(Math.max(r.ideal, next.min), next.max);
    const isPreset = PRESETS.some((p) => p.name === vibe.name) || savedVibes.some((v) => v.name === vibe.name);
    setVibe({ ...vibe, name: isPreset ? `${vibe.name} (custom)` : vibe.name, ranges: { ...vibe.ranges, [k]: next } });
  };
  const toggleFeature = (k: FeatureKey) => {
    const ranges = { ...vibe.ranges };
    if (ranges[k]) delete ranges[k];
    else { const [lo, hi] = SCALE[k]; ranges[k] = { min: lo, max: hi, ideal: (lo + hi) / 2 }; }
    setVibe({ ...vibe, ranges });
  };

  async function generate() {
    setSaved(null); setMsg(''); setBusy(true);
    try {
      const cands = await withHits(leaveOut && vibe.name.startsWith('Like ') ? candidates.filter((c) => !leaveOut.ids.has(c.track.id)) : candidates, hits, setMsg, minEff);
      const byId = new Map(cands.map((c) => [c.track.id, c]));
      // Pinned songs stay even if they don't match the sliders.
      const pins = pinned.flatMap((id): Scored[] => {
        if (byId.has(id)) return [byId.get(id)!];
        const t = list.find((s) => s.track.id === id)?.track ?? sourceTracks.find((x) => x.id === id) ?? lib.tracks.find((x) => x.id === id);
        const f = lib.features.get(id);
        return t && f ? [{ track: t, f, score: 1 }] : [];
      });
      const out = build(cands, settings, { pinned: pins });
      setList(out); setMsg('');
      setAlbumPicks(wantAlbum ? await closestAlbums(settings, 3, source === 'crates' ? undefined : new Set(sourceTracks.map((t) => t.artistId))) : null);
      // On a phone the preview is below everything, so bring it into view.
      if (window.matchMedia('(max-width: 860px)').matches) setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
      const base = vibe.name === 'Custom' || vibe.name.endsWith('(custom)') ? described.name : vibe.name;
      if (out.length) logVibeUse({ ...vibe, name: vibe.name === 'Custom' ? described.name : vibe.name }).catch(() => undefined); // remembered by day and time
      if (!editingList) setName(`${base} · ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
      const total = out.reduce((a, s) => a + (s.track.durationMs || 0), 0) / 60000;
      if (byTime ? total < minutes - 5 : out.length < length) {
        setMsg(`Only ${byTime ? `${Math.round(total)} minutes` : `${out.length} songs`} matched. Widen the sliders, raise or turn off “Max per artist”, or add more songs to pick from.`);
      }
    } catch (e: any) { setMsg(e.message); }
    setBusy(false);
  }
  const togglePin = (id: string) => setPinned(pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id]);
  function useAlbum(v: Vibe, ids: string[], leave: boolean, albumName: string) {
    setVibe(v); setShowAlbum(false);
    setLeaveOut(leave ? { name: albumName, ids: new Set(ids) } : null);
  }
  function useSeeds(v: Vibe, ids: string[], include: boolean) {
    setVibe(v); setShowSeeds(false);
    if (include) setPinned([...new Set([...pinned, ...ids])]);
  }
  async function neverPlay(t: Track, kind: Block['kind']) {
    await blockTrack(t, kind);
    setBlockMenu(null);
    const b = blockedFrom([...blockRows, { id: '', kind, spotifyId: kind === 'artist' ? t.artistId : kind === 'album' ? t.albumId : t.id, name: kind === 'artist' ? t.artistNames.split(', ')[0] : t.name, artistId: t.artistId, addedAt: 0 }]);
    const gone = list.filter((x) => isBlocked(x.track, b));
    setList(list.filter((x) => !isBlocked(x.track, b)));
    setPinned(pinned.filter((id) => !gone.some((x) => x.track.id === id)));
    const prevList = list, prevPinned = pinned;
    const blockId = `${kind}:${kind === 'artist' ? t.artistId : kind === 'album' ? t.albumId : t.id}`;
    toast(`Never playing ${kind === 'artist' ? t.artistNames.split(', ')[0] : kind === 'album' ? t.albumName : `“${t.name}”`} · removed ${gone.length} song${gone.length === 1 ? '' : 's'}.`,
      { undo: () => { unblock(blockId); setList(prevList); setPinned(prevPinned); } });
  }
  const totalMin = Math.round(list.reduce((a, s) => a + (s.track.durationMs || 0), 0) / 60000);

  function swap(i: number) {
    const used = new Set(list.map((s) => s.track.id));
    const next = candidates.filter((c) => !used.has(c.track.id) && c.score >= minOf(settings) - 0.1).sort((a, b) => b.score - a.score)[Math.floor(Math.random() * 3)];
    if (!next) { toast('No more matching songs to swap in.'); return; }
    const prev = list;
    setList(list.map((s, j) => (j === i ? next : s)));
    toast(`Swapped “${list[i].track.name}” for “${next.track.name}”.`, { undo: () => setList(prev) });
  }
  function remove(i: number) {
    const prevList = list, prevPinned = pinned, t = list[i].track;
    setList(list.filter((_, j) => j !== i)); setPinned(pinned.filter((x) => x !== t.id));
    toast(`Removed “${t.name}”.`, { undo: () => { setList(prevList); setPinned(prevPinned); } });
  }
  const move = (i: number, d: number) => {
    const j = i + d; if (j < 0 || j >= list.length) return;
    const l = [...list]; [l[i], l[j]] = [l[j], l[i]]; setList(l);
  };
  // Drag a row by its ⠿ handle (mouse or finger). The row follows the pointer; Undo puts it back.
  // Listens on the window, because moving the row in the page can drop the handle's pointer capture.
  const listNow = useRef(list); listNow.current = list;
  function dragDown(e: React.PointerEvent, i: number) {
    e.preventDefault();
    const start = list;
    let at = i;
    dragFrom.current = { list: start, i }; setDragI(i);
    const onMove = (ev: PointerEvent) => {
      if (!listRef.current) return;
      // Near an edge, scroll whatever holds the list (the preview panel on wide screens, the page on phones).
      const box = listRef.current.closest('.preview') as HTMLElement | null;
      const inner = !!box && box.scrollHeight > box.clientHeight + 4 && getComputedStyle(box).overflowY !== 'visible';
      const top = inner ? box!.getBoundingClientRect().top : 0, bottom = inner ? box!.getBoundingClientRect().bottom : window.innerHeight;
      const by = ev.clientY < top + 60 ? -12 : ev.clientY > bottom - (inner ? 60 : 170) ? 12 : 0;
      if (by) (inner ? box! : window).scrollBy(0, by);
      const rows = [...listRef.current.children] as HTMLElement[];
      let j = 0;
      rows.forEach((li, k) => { if (k !== at) { const r = li.getBoundingClientRect(); if (ev.clientY > r.top + r.height / 2) j++; } });
      if (j !== at) { const l = [...listNow.current]; const [x] = l.splice(at, 1); l.splice(j, 0, x); listNow.current = l; setList(l); at = j; setDragI(j); }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
      dragFrom.current = null; setDragI(null);
      if (at !== i) toast(`Moved “${start[i].track.name}” to #${at + 1}.`, { undo: () => setList(start) });
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  }

  async function save() {
    setMsg('Saving to Spotify…');
    try {
      const desc = `Made with ListSmith · ${described.sentence}`;
      const res = await createPlaylist(name, desc, isPublic, list.map((s) => `spotify:track:${s.track.id}`));
      await db.playlists.put({ id: res.id, spotifyId: res.id, url: res.url, name, vibe: vibe.name, trackIds: list.map((s) => s.track.id), createdAt: Date.now(),
        settings: structuredClone(settings), pinned: pinned.filter((id) => list.some((s) => s.track.id === id)) });
      setSaved({ ...res, ids: list.map((s) => s.track.id).join(',') }); setMsg(''); setEditing(null);
      toast(editingList ? 'Saved as a new playlist on Spotify.' : 'Saved to Spotify.');
      if (withCover && hasScope('ugc-image-upload')) uploadCover(res.id, list, name).catch((e) => toast(`Saved, but the cover art didn't upload: ${e.message}`));
    } catch (e: any) { setMsg(e.message); }
  }

  // Edit settings: put the new songs and settings into the playlist you opened, instead of making a new one.
  async function updateExisting() {
    const p = editingList;
    if (!p) return;
    setMsg(`Updating “${p.name}” on Spotify…`);
    try {
      const ids = list.map((s) => s.track.id);
      await updateSavedPlaylist(p, { name, vibe: vibe.name, trackIds: ids, settings: structuredClone(settings), pinned: pinned.filter((id) => ids.includes(id)), sentence: described.sentence });
      setSaved({ id: p.id, url: p.url, ids: ids.join(',') }); setMsg(''); setEditing(null);
      toast(`Updated “${name.trim() || p.name}” on Spotify.`);
    } catch (e: any) {
      setMsg(/401|403|scope/i.test(String(e.message)) ? `${e.message}. Reconnect Spotify in Settings and try again.` : e.message);
    }
  }

  // Classic keeps the vibe box at the top of the left column; the other styles put it across the top.
  const promptCard = (
      <section className="card stack prompt">
        <div className="stack tight">
          <VibePrompt style={style}>
          <label htmlFor="vibe-text" className={style === 'studio' || style === 'classic' ? 'small muted' : 'sr-only'}>Describe a vibe</label>
          <div className="row wrap promptrow">
            {style === 'desk' && <span className="caret" aria-hidden="true">&gt;</span>}
            <input id="vibe-text" className="grow" value={typed} placeholder="e.g. rainy Sunday coffee, mostly acoustic, 90 minutes"
              onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyTyped()} />
            <button className={style === 'liner' || style === 'classic' ? '' : 'primary'} onClick={applyTyped} disabled={!typed.trim() || reading}>{reading ? <><Spinner />Reading…</> : 'Set it'}</button>
          </div>
          </VibePrompt>
          {hasAI() && (
            <span className="seg small readmode" role="group" aria-label="Read the vibe with">
              <button className={!aiBox ? 'on' : ''} aria-pressed={!aiBox} onClick={() => setAiBox(false)}>Words</button>
              <button className={aiBox ? 'on' : ''} aria-pressed={aiBox} onClick={() => setAiBox(true)}>AI</button>
            </span>
          )}
          {aiNote && <p className="small muted">{aiNote}</p>}
          {understood && (understood.length
            ? <p className="small"><span className="muted">{useAI && !aiNote ? 'AI read:' : 'Understood:'}</span> {understood.join(' · ')}
                {unknownWords.length > 0 && <span className="muted"> · Skipped: {unknownWords.join(', ')}</span>}</p>
            : <p className="small muted">Didn't catch that. Try a mood, activity, time, decade or length, like “rainy Sunday” or “90s workout”.</p>)}
          {suggestions.length > 0 && (
            <div className="chips suggest">
              <span className="small muted">For right now:</span>
              {suggestions.map((sg) => (
                <button key={sg.vibe.name} className={vibe.name === sg.vibe.name ? 'chip on' : 'chip'} title={sg.vibe.description}
                  onClick={() => setVibe(structuredClone(sg.vibe))}>{sg.vibe.name} <span className="count">{sg.why}</span></button>
              ))}
            </div>
          )}
        </div>

      </section>
  );

  return (
    <div className="builder">
      {style !== 'classic' && promptCard}
      <div className="stack builder-left">
      {editingList && (
        <section className="card stack shared-in editing-in">
          <h2>Editing “{editingList.name}”</h2>
          <p className="small">Change any settings and press Generate. Then update this playlist, or save the result as a new one.</p>
          <div className="row wrap small">
            <button className="small" onClick={() => { setEditing(null); toast('Stopped editing. Saving now makes a new playlist.'); }}>Stop editing</button>
          </div>
        </section>
      )}
      {incoming && lib.loaded && (
        <section className="card stack shared-in">
          <h2>{incoming.from ? `${incoming.from} shared a vibe` : 'A vibe was shared with you'}</h2>
          <p><b>{incoming.vibe.name}</b> <span className="muted">· {describeVibe(incoming.vibe).sentence}</span></p>
          {!!incoming.crates?.length && (
            <p className="small muted">Genres: {incoming.crates.map((c) => crates.includes(c) ? c : `${c} (you don't have this one)`).join(', ')}</p>
          )}
          <div className="row wrap">
            <button className="primary" onClick={() => useShared(incoming)}>Use this vibe</button>
            <button className="ghost" onClick={() => { clearPendingShare(); setIncoming(null); }}>No thanks</button>
          </div>
        </section>
      )}
      <div className="modebar">
        <span className="small muted">{advanced ? 'All settings shown' : 'Just the essentials'}</span>
        <button className="switch" role="switch" aria-checked={advanced} onClick={() => setAdvanced(!advanced)}>
          <span className="small">Advanced</span><span className="swtrack" aria-hidden="true" />
        </button>
      </div>
      {setup && !onboarded && (
        <FirstRun languages={languages} onLanguages={setLanguages} vibe={vibe} onVibe={setVibe} onGenerate={generate} busy={busy}
          hasSongs={lib.tracks.length > 0 || (source !== 'crates' && !!pool?.tracks.length)}
          onTopSongs={() => setSource('topTracks')} onDone={() => { setOnboarded(true); setSetup(false); }} />
      )}
      {!setup && lib.loaded && lib.artists.length === 0 && source === 'crates' && (
        <section className="card stack empty">
          <h2>Start with a few artists</h2>
          <p className="muted">Add artists on the Library tab, or pick <b>My top songs</b> below.</p>
          <div className="row wrap">
            <button className="primary" onClick={() => onGo?.('library')}>Go to Library</button>
            <button onClick={() => setSource('topTracks')}>Use my top songs</button>
          </div>
        </section>
      )}

      {style === 'classic' && promptCard}
      <section className="card stack">
        <h2><button className="stephead" aria-expanded={open1} onClick={() => setOpen1(!open1)}>
          <span className="step">{stepLabel(style, 1)}</span><span className="steptitle">Pick songs from</span>
          {!open1 && <span className="stepsum small muted">{`${SOURCE_LABELS[source]} · ${settings.artists?.length ? `${settings.artists.length} artist${settings.artists.length === 1 ? '' : 's'}` : activeSel.length ? activeSel.join(', ') : 'All crates'} · ${matching} match`}</span>}<span className="chev" aria-hidden="true">{open1 ? '▾' : '▸'}</span></button></h2>
        {open1 && <>
        <div className="chips">
          {(Object.keys(SOURCE_LABELS) as Source[]).map((src) => (
            <button key={src} className={source === src ? 'chip on' : 'chip'} onClick={() => setSource(src)}>{SOURCE_LABELS[src]}</button>
          ))}
        </div>
        {source !== 'crates' && (
          <div className="stack tight">
            <label className="row small">Time range
              <select id="time-range" value={range} onChange={(e) => { setRange_(e.target.value as PoolRange); rememberRange(e.target.value as PoolRange); }}>
                {(Object.keys(RANGE_LABELS) as PoolRange[]).map((r) => <option key={r} value={r}>{RANGE_LABELS[r]}</option>)}
              </select>
            </label>
            {poolMsg && <LogBox text={poolMsg} />}
            {pool?.note && <p className="muted small">{pool.note}</p>}
            {source === 'topArtists' && !!pool?.missingArtists?.length && (
              <p className="small">{pool.missingArtists.length} of your top artists aren't imported yet ({pool.missingArtists.slice(0, 4).map((a) => a.name).join(', ')}{pool.missingArtists.length > 4 ? '…' : ''}).{' '}
                <button className="small" onClick={importMissing}>Import them</button></p>
            )}
          </div>
        )}
        {languages.length > 0 && <p className="muted small">Only songs in {languages.map((l) => LANGUAGES[l] ?? l).join(', ')}. <button className="ghost small" onClick={() => onGo?.('diagnostics')}>Change</button></p>}
        {source === 'crates' && crates.length === 0 && <p className="muted small">No crates yet. Import artists on the Library tab and give them a crate.</p>}
        {!lib.loaded && source === 'crates' ? <Skeleton chips={5} /> : <div className="chips">
          <button className={activeSel.length === 0 ? 'chip on' : 'chip'} onClick={() => setSelCrates([])}>All crates</button>
          {crates.map((c) => (
            <button key={c} className={activeSel.includes(c) ? 'chip on' : 'chip'}
              onClick={() => setSelCrates(selCrates.includes(c) ? selCrates.filter((x) => x !== c) : [...selCrates, c])}>{c} <span className="count">{countOf(c)}</span></button>
          ))}
        </div>}
        {lib.artists.length > 0 && (() => {
          const picked = (settings.artists ?? []).map((id) => artistById.get(id)!);
          const toggle = (id: string) => setOnlyArtists(onlyArtists.includes(id) ? onlyArtists.filter((x) => x !== id) : [...onlyArtists, id]);
          const q = artistFind.trim().toLowerCase();
          const shown = [...lib.artists].sort((a, b) => a.name.localeCompare(b.name)).filter((a) => !q || a.name.toLowerCase().includes(q));
          return (
            <div className="stack tight">
              <div className="chips">
                <span className="small muted">Artists:</span>
                {picked.length === 0 && <span className="chip on">All</span>}
                {picked.map((a) => (
                  <span key={a.id} className="chip saved on"><span className="bare small">{a.name}</span>
                    <button className="bare x" aria-label={`Remove ${a.name}`} onClick={() => toggle(a.id)}>×</button></span>
                ))}
                <button className="chip ghostchip" aria-expanded={artistPick} onClick={() => setArtistPick(!artistPick)}>{artistPick ? 'Done' : picked.length ? 'Edit…' : 'Only certain artists…'}</button>
                {picked.length > 0 && <button className="chip ghostchip" onClick={() => setOnlyArtists([])}>All artists</button>}
              </div>
              {picked.length > 0 && <p className="tiny muted">Crates are ignored while artists are picked.</p>}
              {artistPick && (
                <div className="stack tight artistpick">
                  <input id="artist-find" placeholder="Find an artist" value={artistFind} onChange={(e) => setArtistFind(e.target.value)} />
                  <div className="chips artistlist">
                    {shown.map((a) => {
                      const on = onlyArtists.includes(a.id);
                      return <button key={a.id} className={on ? 'chip on' : 'chip'} aria-pressed={on} onClick={() => toggle(a.id)}>{on ? '✓ ' : ''}{a.name}</button>;
                    })}
                    {shown.length === 0 && <span className="small muted">No match.</span>}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
        {advanced && (activeSel.length ? activeSel : crates).filter((c) => subsOf(c).some((sc) => sc !== 'Other')).map((c) => (
          <div key={c} className="subrow">
            <span className="small muted">{c}:</span>
            <div className="chips">
              {subsOf(c).map((sc) => {
                const k = `${c}::${sc}`; const on = !offSubs.has(k);
                return <button key={k} className={on ? 'chip sub on' : 'chip sub'} aria-pressed={on}
                  onClick={() => { const n = new Set(offSubs); on ? n.add(k) : n.delete(k); setOffSubs(n); }}>{on ? '✓ ' : ''}{sc} <span className="count">{subCount(c, sc)}</span></button>;
              })}
              <button className="chip sub ghostchip" onClick={() => { const n = new Set(offSubs); subsOf(c).forEach((sc) => n.delete(`${c}::${sc}`)); setOffSubs(n); }}>All</button>
              <button className="chip sub ghostchip" onClick={() => { const n = new Set(offSubs); subsOf(c).forEach((sc) => n.add(`${c}::${sc}`)); setOffSubs(n); }}>None</button>
            </div>
          </div>
        ))}
        {advanced && offSubs.size > 0 && (
          <label className="row small">Artists with several sub-crates:
            <select id="sub-mode" value={subMode} onChange={(e) => setSubMode(e.target.value as 'any' | 'strict')}>
              <option value="any">Keep if any of theirs is on</option>
              <option value="strict">Drop if any of theirs is off</option>
            </select>
          </label>
        )}
        {advanced && <button className="subtoggle" aria-expanded={openFilters} onClick={() => setOpenFilters(!openFilters)}>
          <span className="subhead">Song filters</span><span className="small muted grow">{filterSummary}</span><span className="chev" aria-hidden="true">{openFilters ? '▾' : '▸'}</span></button>}
        {advanced && openFilters && <div className="row small wrap">
          <label><input type="checkbox" id="skip-live" checked={skipLive} onChange={(e) => setSkipLive(e.target.checked)} /> Skip live versions</label>
          <label><input type="checkbox" id="skip-remix" checked={skipRemix} onChange={(e) => setSkipRemix(e.target.checked)} /> Skip remixes</label>
          <label><input type="checkbox" id="full-length" checked={fullLength} onChange={(e) => setFullLength(e.target.checked)} /> Full Length</label>
          <label><input type="checkbox" id="allow-explicit" checked={allowExplicit} onChange={(e) => setAllowExplicit(e.target.checked)} /> Explicit songs</label>
          <label>Holiday songs{' '}
            <select id="holiday" value={holiday} onChange={(e) => setHoliday(e.target.value as HolidayMode)}>
              <option value="skip">Skip</option><option value="include">Include</option><option value="only">Only holiday</option>
            </select>
          </label>
        </div>}
        {advanced && openFilters && yearBounds && yearBounds[0] < yearBounds[1] && (() => {
          const [lo, hi] = yearBounds; const [a, b] = yr ?? yearBounds;
          return (
            <div className="slider years">
              <div className="row small">
                <span>Release year</span>
                <span className="muted num grow right">{yearFilter ? (a === b ? `${a}` : `${a} – ${b}`) : `Any (${lo} – ${hi})`}</span>
                {yearFilter && <button className="ghost small" onClick={() => setYears(null)}>Any year</button>}
              </div>
              <RangeControl style={style === 'desk' ? 'studio' : style} lo={lo} hi={hi} step={1} min={a} max={b} onMin={(v) => setYear(0, v)} onMax={(v) => setYear(1, v)}
                idMin="year-min" idMax="year-max" labelMin="Earliest release year" labelMax="Latest release year" />
            </div>
          );
        })()}

        </>}
      </section>

      <section className="card stack">
        <h2><button className="stephead" aria-expanded={open2} onClick={() => setOpen2(!open2)}>
          <span className="step">{stepLabel(style, 2)}</span><span className="steptitle">Choose a vibe</span>
          {!open2 && <span className="stepsum small muted">{vibe.name}</span>}<span className="chev" aria-hidden="true">{open2 ? '▾' : '▸'}</span></button></h2>
        {open2 && <>
        <PresetCards current={vibe.name} onPick={setVibe} />
        {!presetOf(vibe.name) && <p className="small"><span className="muted">Using:</span> <b>{vibe.name}</b></p>}
        <div className="chips">
          {savedVibes.map((v) => (
            <span key={v.id} className={vibe.name === v.name ? 'chip on saved' : 'chip saved'}>
              <button className="bare" title={v.description} onClick={() => setVibe({ name: v.name, description: v.description, ranges: structuredClone(v.ranges) as Vibe['ranges'] })}>★ {v.name}</button>
              <button className="bare x" aria-label={`Delete ${v.name}`} onClick={() => deleteSynced('vibes', [v.id])}>×</button>
            </span>
          ))}
          {advanced && <button className={vibe.name === 'Custom' ? 'chip on' : 'chip'} onClick={() => setVibe(customFrom(vibe))}>Custom</button>}
        </div>
        <div className="chips">
          <span className="small muted">More ways:</span>
          <button className={showSeeds || vibe.name.startsWith('More like') ? 'chip on' : 'chip'} onClick={() => { setShowSeeds(!showSeeds); setShowAlbum(false); }}>From songs…</button>
          <button className={showAlbum || vibe.name.startsWith('Like ') ? 'chip on' : 'chip'} onClick={() => { setShowAlbum(!showAlbum); setShowSeeds(false); }}>From album…</button>
          <button className={showMap || vibe.name === 'From the map' ? 'chip on' : 'chip'} aria-expanded={showMap} onClick={() => { setShowMap(!showMap); setShowSeeds(false); setShowAlbum(false); }}>Vibe map…</button>
          <button className={showPhoto || vibe.name.startsWith('Photo: ') ? 'chip on' : 'chip'} aria-expanded={showPhoto} onClick={() => { setShowPhoto(!showPhoto); setShowSeeds(false); setShowAlbum(false); setShowMap(false); }}>From a photo…</button>
        </div>
        {showShare && (
          <Suspense fallback={<LogBox text="Loading…" busy />}>
            <SharePanel onClose={() => setShowShare(false)}
              make={(opts) => fromSettings(settings, vibe.name === 'Custom' || vibe.name.endsWith('(custom)') ? (vibeName.trim() || described.name) : vibe.name, described.sentence, myName, opts)} />
          </Suspense>
        )}
        {showMap && (
          <Suspense fallback={<LogBox text="Loading the vibe map…" busy />}>
            <VibeMap songs={candidates.map((c) => ({ t: c.track, f: c.f }))} crateOf={crateOf} highlight={listIds} onPick={fromMap} onClose={() => setShowMap(false)} />
          </Suspense>
        )}
        {showPhoto && <PhotoPicker onUse={(v) => { setVibe(v); setShowPhoto(false); }} onClose={() => setShowPhoto(false)} />}
        {showSeeds && <SeedPicker tracks={[...sourceTracks, ...lib.tracks]} features={lib.features} onUse={useSeeds} onClose={() => setShowSeeds(false)} />}
        {showAlbum && <AlbumPicker artists={lib.artists} features={lib.features} onUse={useAlbum} onClose={() => setShowAlbum(false)} />}
        {leaveOut && vibe.name.startsWith('Like ') && (
          <div className="chips"><span className="chip saved"><span className="bare small">Leaving out songs from {leaveOut.name}</span>
            <button className="bare x" aria-label="Allow this album's songs" onClick={() => setLeaveOut(null)}>×</button></span></div>
        )}
        <p className="describe"><span className="muted small">This vibe:</span> {described.sentence}{' '}
          <button className="ghost small" aria-expanded={showShare} onClick={() => setShowShare(!showShare)}>Share…</button></p>
        {advanced && <div className="sliders">
          {(Object.keys(SCALE) as FeatureKey[]).map((k) => {
            const r = vibe.ranges[k]; const [lo, hi] = SCALE[k]; const step = k === 'tempo' ? 1 : 0.01;
            return (
              <div key={k} className={r ? 'slider' : 'slider off'}>
                <label className="row small"><input type="checkbox" id={`use-${k}`} checked={!!r} onChange={() => toggleFeature(k)} /> {LABELS[k]}
                  {r && <span className="muted num grow right">{fmt(k, r.min)} – {fmt(k, r.max)}</span>}</label>
                {r ? (
                  <RangeControl style={style} lo={lo} hi={hi} step={step} min={r.min} max={r.max} onMin={(v) => setRange(k, 'min', v)} onMax={(v) => setRange(k, 'max', v)}
                    idMin={`${k}-min`} idMax={`${k}-max`} labelMin={`${LABELS[k]} minimum`} labelMax={`${LABELS[k]} maximum`} />
                ) : style === 'desk' && <div className="fader off" aria-hidden="true"><div className="dual"><div className="rail" /></div></div>}
              </div>
            );
          })}
        </div>}

        {advanced && (vibe.name === 'Custom' || vibe.name.endsWith('(custom)') || vibe.name.startsWith('More like') || vibe.name.startsWith('Photo: ') || vibe.name === 'My Recent Sound') && (
          <div className="row wrap small">
            {editedSaved && <button className="primary" onClick={updateVibe}>Update ★ {editedSaved.name}</button>}
            <input id="vibe-name" className="grow" value={vibeName} onChange={(e) => setVibeName(e.target.value)} placeholder={described.name} />
            <button onClick={saveVibe}>{editedSaved ? 'Save as new vibe' : 'Save as my vibe'}</button>
          </div>
        )}

        </>}
      </section>

      <section className="card stack">
        <h2><button className="stephead" aria-expanded={open3} onClick={() => setOpen3(!open3)}>
          <span className="step">{stepLabel(style, 3)}</span><span className="steptitle">Shape it</span>
          {!open3 && <span className="stepsum small muted">{shapeSummary}</span>}<span className="chev" aria-hidden="true">{open3 ? '▾' : '▸'}</span></button></h2>
        {open3 && <>
        <p className="subhead">Length</p>
        <div className="row small wrap">
          <span className="seg" role="group" aria-label="Length by">
            <button className={!byTime ? 'on' : ''} onClick={() => setByTime(false)}>Songs</button>
            <button className={byTime ? 'on' : ''} onClick={() => setByTime(true)}>Minutes</button>
          </span>
          {byTime
            ? <label><input type="number" id="minutes" min={10} max={600} step={5} value={minutes} onChange={(e) => setMinutes(+e.target.value)} style={{ width: '5rem' }} /> minutes</label>
            : <label><input type="number" id="len" min={5} max={100} value={length} onChange={(e) => setLength(+e.target.value)} style={{ width: '4.5rem' }} /> songs</label>}
        </div>
        <p className="subhead">Match</p>
        <div className="row small wrap">
          <label><input type="checkbox" id="strict" checked={strict} onChange={(e) => setStrict(e.target.checked)} /> Strict</label>
        </div>
        {strict && <div className="knobs">
          <label className="knob small">
            <input type="range" id="min-score" aria-label="How strict" min={STRICT_MIN} max={STRICT_MAX} step={0.05} value={minEff} onChange={(e) => setMinScore(Math.round(+e.target.value * 100) / 100)} />
            <span className="row muted tiny"><span className="grow">Loose</span><span>Strict</span></span>
          </label>
        </div>}
        {advanced && <><p className="subhead">Variety</p>
        <div className="row small wrap">
          <label><input type="checkbox" id="per-artist-on" checked={perArtistOn} onChange={(e) => setPerArtistOn(e.target.checked)} /> Max per artist</label>
          {perArtistOn
            ? <input type="number" id="per-artist" min={1} max={20} value={perArtist} onChange={(e) => setPerArtist(+e.target.value)} style={{ width: '4rem' }} aria-label="Max songs per artist" />
            : <span className="muted">No limit</span>}
        </div>
        <div className="knobs">
          <label className="knob small">
            <span className="row"><span className="grow">Artist spacing</span><span className="muted num">{spacing === 0 ? 'Off' : `${spacing} song${spacing === 1 ? '' : 's'} apart`}</span></span>
            <input type="range" id="spacing" min={0} max={10} step={1} value={spacing} onChange={(e) => setSpacing(+e.target.value)} />
          </label>
          <label className="knob small">
            <span className="row"><span className="grow">Deep cuts ↔ Your favorites</span><span className="muted num">{hits === 0 ? 'Either' : hits < 0 ? `Deep cuts ${Math.round(-hits * 100)}%` : `Favorites ${Math.round(hits * 100)}%`}</span></span>
            <input type="range" id="hits" min={-1} max={1} step={0.1} value={hits} onChange={(e) => setHits(Math.round(+e.target.value * 10) / 10)} />
            <span className="row muted tiny"><span className="grow">Songs you rarely play</span><span>Songs you play most</span></span>
          </label>
        </div>
        <p className="subhead">Order and extras</p>
        <div className="row small wrap">
          <label><input type="checkbox" id="flow-on" checked={flowOn} onChange={(e) => setFlowOn(e.target.checked)} /> Flow ordering</label>
          {flowOn
            ? <select id="flow" value={flow} onChange={(e) => setFlow(e.target.value as Flow)} aria-label="Energy shape">
                {(Object.keys(FLOW_LABELS) as Flow[]).map((f) => <option key={f} value={f}>{FLOW_LABELS[f]}</option>)}
              </select>
            : <span className="muted">Best matches first, lightly shuffled</span>}
        </div>
        <label className="small"><input type="checkbox" id="want-album" checked={wantAlbum} onChange={(e) => { setWantAlbum(e.target.checked); if (!e.target.checked) setAlbumPicks(null); }} /> Also recommend the closest full album</label></>}
        {!advanced && hiddenInEffect.length > 0 && (
          <p className="small muted">Also using your advanced settings: {hiddenInEffect.join(', ')}. <button className="ghost small" onClick={resetAdvanced}>Reset them</button></p>
        )}
        </>}
        {pinned.length > 0 && <p className="small">{pinned.length} pinned song{pinned.length === 1 ? '' : 's'} will stay in. <button className="ghost small" onClick={() => setPinned([])}>Unpin all</button></p>}
      </section>
      <div className="genbar">
        <button className="primary big" onClick={generate} disabled={busy}>{busy ? <><Spinner />Working…</> : `Generate · ${matching} songs match`}</button>
      </div>
      </div>

      <section className="card stack preview" ref={previewRef}>
        <PreviewHead style={style} list={list} name={name} vibeTitle={vibe.name === 'Custom' || vibe.name.endsWith('(custom)') ? described.name : vibe.name}
          sentence={described.sentence} volume={savedLists.length + 1}
          actions={list.length > 0 && style !== 'desk' ? <>
            <button className="primary" onClick={save} disabled={!name}>Save to Spotify</button>
            {canPlay() && <button onClick={() => play(0)}>▶ Play</button>}
          </> : list.length > 0 ? <button className="primary" onClick={save} disabled={!name}>SAVE TO SPOTIFY</button> : undefined} />
        {msg && <LogBox text={msg} busy={busy || queueing || undefined} />}
        {albumPicks && (albumPicks.length ? (
          <div className="albumpick stack tight">
            <span className="small muted">Closest album for this vibe</span>
            {albumPicks.map((a, i) => {
              const url = a.album.id.startsWith('rb:') ? undefined : `https://open.spotify.com/album/${a.album.id}`;
              return (
                <div key={a.album.id} className={i === 0 ? 'row best' : 'row runner'}>
                  {a.album.imageUrl && (url ? <a href={url} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true"><img src={a.album.imageUrl} alt="" className={i === 0 ? 'cover' : 'thumb'} /></a>
                    : <img src={a.album.imageUrl} alt="" className={i === 0 ? 'cover' : 'thumb'} />)}
                  <div className="grow minw0">
                    {url ? <a href={url} target="_blank" rel="noreferrer"><b>{a.album.name}</b></a> : <b>{a.album.name}</b>}
                    <div className="muted small">{a.artistName}{a.album.releaseDate ? ` · ${a.album.releaseDate.slice(0, 4)}` : ''} · {a.fit} of {a.total} songs fit</div>
                  </div>
                  <span className="num small" title="How well the whole album fits">{Math.round(a.match * 100)}%</span>
                  <OnSpotify kind="album" url={url} name={a.album.name} />
                </div>
              );
            })}
          </div>
        ) : <p className="muted small">No album fits these settings.</p>)}
        {list.length === 0 ? (
          <div className="emptyprev">
            <Cassette label={busy ? 'Recording…' : vibe.name || 'Blank tape'} rolling={busy} />
            <p><b>Your playlist shows up here.</b></p>
            <p className="muted small">Pick a vibe and press Generate.</p>
          </div>
        ) : (
          <>
            <p className="muted small">{list.length} songs · {totalMin >= 60 ? `${Math.floor(totalMin / 60)} h ${totalMin % 60} min` : `${totalMin} min`}.{' '}
              <button className="ghost small" aria-expanded={showCurve} onClick={() => setShowCurve(!showCurve)}>{showCurve ? 'Hide energy curve' : 'Show energy curve'}</button></p>
            {showCurve && <EnergyCurve list={list} />}
            {style === 'desk' && (
              <div className="tracks-head" aria-hidden="true"><span /><span>#</span><span>TRACK</span><span>BPM</span><span>KEY</span><span>NRG</span><span>VAL</span><span>TIME</span><span /></div>
            )}
            <ol className={`tracks tracks-${style}`} ref={listRef}>
              {list.map((s, i) => (
                <li key={s.track.id} className={`row${playingId === s.track.id ? ' playing' : ''}${dragI === i ? ' dragging' : ''}${style === 'liner' && list.length >= 8 && i === Math.ceil(list.length / 2) ? ' sideb' : ''}`}>
                  <button className="handle" aria-label={`Move ${s.track.name} (drag, or use arrow keys)`} title="Drag to reorder"
                    onPointerDown={(e) => dragDown(e, i)}
                    onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, e.key === 'ArrowUp' ? -1 : 1); } }}>⠿</button>
                  {style === 'classic' ? null : style !== 'studio' ? (
                    canPlay()
                      ? <button className="tno num" onClick={() => play(i)} aria-label={`Play ${s.track.name}`} title="Play from here"><span>{String(i + 1).padStart(2, '0')}</span><b aria-hidden="true">▶</b></button>
                      : <span className="tno num">{String(i + 1).padStart(2, '0')}</span>
                  ) : <span className="tno num">{i + 1}</span>}
                  {(style === 'studio' || style === 'classic') && (canPlay() ? (
                    <button className="thumbbtn" onClick={() => play(i)} aria-label={`Play ${s.track.name}`} title="Play from here">
                      {s.track.imageUrl && <img src={s.track.imageUrl} alt="" className="thumb" />}<span>▶</span>
                    </button>
                  ) : s.track.imageUrl && <img src={s.track.imageUrl} alt="" className="thumb" />)}
                  {style === 'studio' || style === 'classic' ? (
                    <div className="grow minw0 ttl">
                      <a href={`https://open.spotify.com/track/${s.track.id}`} target="_blank" rel="noreferrer">{s.track.name}</a>
                      <div className="muted small">{s.track.explicit && <span className="ebadge" title="Explicit">E</span>}{s.track.artistNames} · {s.track.releaseYear}</div>
                    </div>
                  ) : (
                    <div className="grow minw0 ttl">
                      <a href={`https://open.spotify.com/track/${s.track.id}`} target="_blank" rel="noreferrer">{s.track.name}</a>
                      <span className="muted"> · {s.track.explicit && <span className="ebadge" title="Explicit">E</span>}{s.track.artistNames}</span>
                    </div>
                  )}
                  {(style === 'studio' || style === 'classic') && (
                    <div className="stats small num" title={`score ${s.score.toFixed(2)}${s.f.estimated ? ' · estimated from its album' : s.f.clip ? ' · from a 30-second preview' : ''}`}>
                      {s.f.estimated && <span className="est" title="No measured data; estimated from its album">~</span>}
                      {s.f.clip && <span className="est" title="From a 30-second preview">◦</span>}
                      <Meter label="E" v={s.f.energy} /><Meter label="M" v={s.f.valence} /><span>{Math.round(s.f.tempo ?? 0)} bpm</span>
                    </div>
                  )}
                  {style === 'liner' && <span className="cell bpm small muted num" title={`score ${s.score.toFixed(2)}`}>{s.f.estimated ? '~' : ''}{Math.round(s.f.tempo ?? 0)} BPM</span>}
                  {style === 'desk' && <>
                    <span className="cell bpm num">{Math.round(s.f.tempo ?? 0)}</span>
                    <span className="cell key num muted">{camelot(s.f.key, s.f.mode)}</span>
                    <span className="cell nrg"><span className="bar" title={`Energy ${s.f.energy?.toFixed(2)}`}><i style={{ width: `${(s.f.energy ?? 0) * 100}%` }} /></span></span>
                    <span className="cell val"><span className="bar val" title={`Mood ${s.f.valence?.toFixed(2)}`}><i style={{ width: `${(s.f.valence ?? 0) * 100}%` }} /></span></span>
                  </>}
                  {style !== 'classic' && <span className="cell dur num">{mmss(s.track.durationMs || 0)}</span>}
                  <div className="row tight">
                    <OnSpotify kind="track" id={s.track.id} name={s.track.name} />
                    <button className={pinned.includes(s.track.id) ? 'ghost small icon pin on' : 'ghost small icon pin'} onClick={() => togglePin(s.track.id)}
                      aria-pressed={pinned.includes(s.track.id)} aria-label={`Pin ${s.track.name}`} title="Pin: keep this song">📌</button>
                    <button className={preview.id === s.track.id ? 'ghost small icon on' : 'ghost small icon'} onClick={() => togglePreview(s.track)}
                      aria-label={preview.id === s.track.id ? `Stop preview of ${s.track.name}` : `Preview ${s.track.name}`} title="30-second preview">
                      {preview.id === s.track.id ? (preview.state === 'loading' ? <Spinner /> : '■') : '▷'}</button>
                    <button className="ghost small icon" onClick={() => swap(i)} aria-label={`Swap ${s.track.name}`} title="Swap for another match">⇄</button>
                    <button className="ghost small icon" onClick={() => remove(i)} aria-label={`Remove ${s.track.name}`} title="Remove">✕</button>
                    <button className={blockMenu === s.track.id ? 'ghost small icon on' : 'ghost small icon'} aria-expanded={blockMenu === s.track.id}
                      onClick={() => setBlockMenu(blockMenu === s.track.id ? null : s.track.id)} aria-label={`Never play options for ${s.track.name}`} title="Never play…">🚫</button>
                  </div>
                  {blockMenu === s.track.id && (
                    <div className="row wrap small blockmenu">
                      <span className="muted">Never play:</span>
                      <button className="small" onClick={() => neverPlay(s.track, 'song')}>This song</button>
                      {s.track.albumId && <button className="small" onClick={() => neverPlay(s.track, 'album')}>The album {s.track.albumName}</button>}
                      <button className="small" onClick={() => neverPlay(s.track, 'artist')}>{s.track.artistNames.split(', ')[0]}</button>
                      <button className="ghost small" onClick={() => setBlockMenu(null)}>Cancel</button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            <div className="row wrap">
              <input id="pl-name" className="grow" value={name} onChange={(e) => setName(e.target.value)} />
              <label className="small"><input type="checkbox" id="pl-public" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} /> Public</label>
              <label className="small" title={hasScope('ugc-image-upload') ? 'Album-art grid with the vibe name' : 'Reconnect Spotify once (Settings) to allow cover art'}>
                <input type="checkbox" id="pl-cover" checked={withCover && hasScope('ugc-image-upload')} disabled={!hasScope('ugc-image-upload')} onChange={(e) => setWithCover(e.target.checked)} /> Cover art</label>
              {!hasScope('ugc-image-upload') && <button className="ghost small" onClick={login} title="Spotify needs to allow uploading cover images once">Allow cover art</button>}
              {canPlay() && <button onClick={() => play(0)}>▶ Play</button>}
              {canPlay() && <button onClick={queueAll} disabled={queueing} title="Add to your Spotify queue">＋ Add to queue</button>}
              {editingList ? <>
                <button className="primary" onClick={updateExisting} disabled={!list.length} title={`Replace the songs and settings of “${editingList.name}”`}>Update playlist</button>
                <button onClick={save} disabled={!name} title="Keep the original and save these songs as another playlist">Save as new</button>
              </> : <button className="primary" onClick={save} disabled={!name}>Save to Spotify</button>}
            </div>
            {saved && <p className="ok">Saved. <a href={saved.url} target="_blank" rel="noreferrer">Open in Spotify</a>{' · '}
              <button className="bare linkish" onClick={async () => { const p = await db.playlists.get(saved.id); if (p) setDesigning(p); }}>Design a cover</button></p>}
            {designing && <Suspense fallback={<div className="modal-back"><LogBox text="Loading the designer…" busy /></div>}>
              <CoverEditor playlist={designing} onClose={() => setDesigning(null)} />
            </Suspense>}
          </>
        )}
      </section>
    </div>
  );
}

const fmt = (k: FeatureKey, v: number) => (k === 'tempo' ? Math.round(v) : v.toFixed(2));
const Meter = ({ label, v }: { label: string; v?: number }) => (
  <span className="meter" title={`${label} ${v?.toFixed(2)}`}>{label}<b><i style={{ width: `${(v ?? 0) * 100}%` }} /></b></span>
);
