import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const WMO = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast',
  45: 'fog', 48: 'rime fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain',
  66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow',
  77: 'snow grains', 80: 'light showers', 81: 'showers', 82: 'heavy showers',
  85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail',
  99: 'thunderstorm with hail'
};

export const describeCode = (code) => WMO[code] || 'unsettled weather';

function clock12(hhmm) {
  const m = String(hhmm || '').match(/(\d{2}):(\d{2})/);
  if (!m) return '';
  let h = +m[1];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + ':' + m[2] + ' ' + suffix;
}

export function createWeather({ dir, fetchImpl = (...a) => fetch(...a), clock = () => new Date() } = {}) {
  const file = join(dir, 'weather.json');
  const load = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
  const persist = (cfg) => {
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file + '.new', JSON.stringify(cfg, null, 2), { mode: 0o600 });
      renameSync(file + '.new', file);
    } catch {}
  };
  let config = load();
  let cache;
  let fetched = 0;

  async function geocode(place) {
    const url = 'https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(place);
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('Weather location lookup failed.');
    const data = await r.json();
    const hit = data.results?.[0];
    if (!hit) throw new Error('I could not find that place.');
    return { place: hit.name + (hit.country_code ? ', ' + hit.country_code : ''), lat: Math.round(hit.latitude * 100) / 100, lon: Math.round(hit.longitude * 100) / 100 };
  }

  function summarize(data) {
    const cur = data.current || {};
    const hourly = data.hourly || {};
    const daily = data.daily || {};
    const d = clock();
    const pad = (n) => String(n).padStart(2, '0');
    const nowKey = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    const times = hourly.time || [];
    let idx = times.findIndex((t) => String(t).slice(0, 16) >= nowKey);
    if (idx < 0) idx = Math.max(0, times.length - 1);
    const probs = (hourly.precipitation_probability || []).slice(idx, idx + 3).filter((n) => Number.isFinite(n));
    return {
      place: config.place,
      temp: Math.round(cur.temperature_2m),
      apparent: Math.round(cur.apparent_temperature ?? cur.temperature_2m),
      code: cur.weather_code,
      description: describeCode(cur.weather_code),
      isDay: cur.is_day !== 0,
      rainNextHour: probs.length ? Math.max(...probs) : 0,
      uv: daily.uv_index_max?.[0] ?? null,
      sunrise: clock12(String(daily.sunrise?.[0] || '').slice(11, 16)),
      sunset: clock12(String(daily.sunset?.[0] || '').slice(11, 16)),
      updated: Date.now()
    };
  }

  async function current(force = false) {
    if (!config.lat && config.lat !== 0) throw new Error('Set a weather location first.');
    if (!force && cache && Date.now() - fetched < 20 * 60000) return cache;
    const params = new URLSearchParams({
      latitude: String(config.lat),
      longitude: String(config.lon),
      current: 'temperature_2m,apparent_temperature,weather_code,is_day',
      hourly: 'precipitation_probability,weather_code,temperature_2m',
      daily: 'sunrise,sunset,uv_index_max,precipitation_probability_max,temperature_2m_max,temperature_2m_min',
      timezone: 'auto',
      forecast_days: '2'
    });
    const r = await fetchImpl('https://api.open-meteo.com/v1/forecast?' + params, {
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) throw new Error('Weather lookup failed.');
    const data = await r.json();
    cache = summarize(data);
    fetched = Date.now();
    return cache;
  }

  async function setPlace(place) {
    const name = String(place || '').trim();
    if (name.length < 2 || name.length > 80) throw new Error('Enter a place name.');
    const geo = await geocode(name);
    config = { ...geo, updated: Date.now() };
    persist(config);
    cache = undefined;
    fetched = 0;
    return config;
  }

  function briefLine() {
    if (!cache) return '';
    const rain = cache.rainNextHour >= 50 ? ' Rain likely next hour.' : '';
    const uv = cache.uv >= 6 ? ' UV ' + cache.uv + '.' : '';
    return 'Weather: ' + cache.temp + '°C, ' + cache.description + '.' + rain + uv;
  }

  async function answer(text) {
    const t = String(text || '').trim().toLowerCase();
    if (!/^(?:what(?:'s| is) the weather|weather(?: today| now| report)?|how(?:'s| is) the weather|will it rain|is it going to rain|rain|uv|what(?:'s| is) the uv|sunset|sunrise|when (?:is|does) (?:the )?(?:sunset|sunrise))[?.!]*$/.test(t))
      return null;
    if (!config.lat && config.lat !== 0) return "I don't know your weather location yet. Set it in Settings → Weather.";
    let w;
    try {
      w = await current();
    } catch {
      return 'I could not reach the weather service. Check the connection and try again.';
    }
    if (/rain/.test(t)) {
      return w.rainNextHour >= 40
        ? 'Rain is likely in the next hour — about ' + w.rainNextHour + '% chance.'
        : 'Rain looks unlikely in the next hour. Chance is about ' + w.rainNextHour + '%.';
    }
    if (/\buv\b/.test(t)) return w.uv === null ? 'No UV data right now.' : 'Today\'s peak UV is ' + w.uv + '.';
    if (/sunset/.test(t)) return 'Sunset is at ' + (w.sunset || 'unknown') + '.';
    if (/sunrise/.test(t)) return 'Sunrise was at ' + (w.sunrise || 'unknown') + '.';
    return (
      'In ' + w.place + ' it is ' + w.temp + '°C, ' + w.description + ', feels like ' + w.apparent + '°C. Rain chance next hour: ' + w.rainNextHour + '%.'
    );
  }

  return {
    answer,
    briefLine,
    current,
    setPlace,
    summary: () => cache,
    config: () => ({ place: config.place || '', lat: config.lat, lon: config.lon })
  };
}
