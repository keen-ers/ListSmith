// Weather-aware suggestions. Your zip code (Settings) becomes a rough location through zippopotam.us,
// then open-meteo.com gives the current weather and today's sunrise and sunset. Both are free with no key.
// Only the zip code and its rough coordinates leave the browser. Cached for 30 minutes.
import { KEYS, load, store } from './persist';

export type Phase = 'sunrise' | 'day' | 'sunset' | 'night';
export type Sky = 'clear' | 'cloudy' | 'fog' | 'rain' | 'storm' | 'snow';
export type Weather = { zip: string; place: string; tempF: number; sky: Sky; phase: Phase; at: number };

const HALF_HOUR = 30 * 60 * 1000;
const WINDOW = 45 * 60 * 1000; // sunrise and sunset count for 45 minutes either side

export function skyOf(code: number): Sky {
  if (code >= 95) return 'storm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 2) return 'cloudy';
  return 'clear';
}

export function phaseOf(now: number, sunrise: number, sunset: number): Phase {
  if (Math.abs(now - sunrise) <= WINDOW) return 'sunrise';
  if (Math.abs(now - sunset) <= WINDOW) return 'sunset';
  return now > sunrise && now < sunset ? 'day' : 'night';
}

export const getZip = () => load<string>(KEYS.zip, '');
export function setZip(zip: string) { store(KEYS.zip, zip.trim() || undefined); store(KEYS.weather, undefined); }

type Raw = { place: string; tempF: number; code: number; sunrise: number; sunset: number };
async function fetchRaw(zip: string): Promise<Raw> {
  const z = await fetch(`https://api.zippopotam.us/us/${zip}`);
  if (z.status === 404) throw new Error('That zip code wasn’t found.');
  const p = (await z.json()).places?.[0];
  if (!p) throw new Error('That zip code wasn’t found.');
  const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${(+p.latitude).toFixed(2)}&longitude=${(+p.longitude).toFixed(2)}&current=temperature_2m,weather_code,is_day&daily=sunrise,sunset&timezone=auto&forecast_days=1&temperature_unit=fahrenheit&timeformat=unixtime`)).json();
  return { place: `${p['place name']}, ${p['state abbreviation']}`, tempF: Math.round(w.current.temperature_2m), code: w.current.weather_code, sunrise: w.daily.sunrise[0] * 1000, sunset: w.daily.sunset[0] * 1000 };
}

export let lastWeatherError = '';
let inflight: Promise<Weather | null> | null = null;
/** Current weather for the saved zip code, or null when none is set or the lookup fails (see lastWeatherError). */
export function getWeather(force = false): Promise<Weather | null> {
  const zip = getZip();
  if (!/^\d{5}$/.test(zip)) return Promise.resolve(null);
  const cached = load<Weather | null>(KEYS.weather, null);
  if (!force && cached && cached.zip === zip && Date.now() - cached.at < HALF_HOUR) return Promise.resolve(cached);
  inflight ??= (async () => {
    const r = await fetchRaw(zip);
    const now = Date.now();
    const out: Weather = { zip, place: r.place, tempF: r.tempF, sky: skyOf(r.code), phase: phaseOf(now, r.sunrise, r.sunset), at: now };
    store(KEYS.weather, out);
    lastWeatherError = '';
    return out;
  })().catch((e) => { lastWeatherError = e?.message || String(e); console.warn('Weather:', e); return null; }).finally(() => { inflight = null; });
  return inflight;
}

/** Which presets fit this weather, with the reason shown on the chip. */
export function weatherPresets(w: Weather): { why: string; names: string[] } {
  const hot = w.tempF >= 82, cold = w.tempF <= 40;
  const t = `${w.tempF}°`;
  switch (w.sky) {
    case 'storm': return { why: `Stormy, ${t}`, names: ['Rainy Day', 'In My Feelings'] };
    case 'rain': return { why: `Rainy ${w.phase === 'night' ? 'night' : 'day'}, ${t}`, names: w.phase === 'night' ? ['Rainy Day', 'Wind Down'] : ['Rainy Day', 'Coffee Shop'] };
    case 'snow': return { why: `Snowing, ${t}`, names: ['Wind Down', 'Coffee Shop'] };
    case 'fog': return { why: `Foggy, ${t}`, names: ['Coffee Shop', 'Chill'] };
  }
  if (w.phase === 'sunrise') return { why: `Sunrise, ${t}`, names: ['Morning Boost', 'Sunday Morning'] };
  if (w.phase === 'sunset') return { why: w.sky === 'clear' ? `Sunset, ${t}` : `Dusk, ${t}`, names: ['Golden Hour', 'Front Porch'] };
  if (w.phase === 'night') return { why: w.sky === 'clear' ? `Clear night, ${t}` : `Night, ${t}`, names: cold ? ['Wind Down', 'Night Drive'] : ['Night Drive', 'Chill'] };
  if (w.sky === 'clear') return hot ? { why: `Hot and sunny, ${t}`, names: ['Summer Days', 'Cookout', 'Sunny Backroads'] }
    : cold ? { why: `Sunny and cold, ${t}`, names: ['Coffee Shop', 'Feel Good'] } : { why: `Sunny, ${t}`, names: ['Sunny Backroads', 'Feel Good'] };
  return cold ? { why: `Gray and cold, ${t}`, names: ['Coffee Shop', 'Rainy Day'] } : { why: `Cloudy, ${t}`, names: ['Chill', 'Coffee Shop'] };
}
