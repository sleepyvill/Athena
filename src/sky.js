// Offline sky / astronomy helpers for Nightwatch Vigil. ESM, zero dependencies.

const DAY_MS = 86400000;
const SYNODIC_MONTH = 29.530588853;
const NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14);
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const ELEMENT_EPOCH_MS = Date.UTC(1999, 11, 31);
const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

const PHASE_NAMES = [
  'New Moon',
  'Waxing Crescent',
  'First Quarter',
  'Waxing Gibbous',
  'Full Moon',
  'Waning Gibbous',
  'Last Quarter',
  'Waning Crescent'
];
const PHASE_EMOJI = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];

// Low-precision orbital elements, epoch 2000 Jan 0.0 UT (Paul Schlyter's tables).
const PLANETS = [
  {
    name: 'Mercury',
    rank: 3,
    N: [48.3313, 3.24587e-5],
    i: [7.0047, 5.0e-8],
    w: [29.1241, 1.01444e-5],
    a: 0.387098,
    e: [0.205635, 5.59e-10],
    M: [168.6562, 4.0923344368]
  },
  {
    name: 'Venus',
    rank: 0,
    N: [76.6799, 2.4659e-5],
    i: [3.3946, 2.75e-8],
    w: [54.891, 1.38374e-5],
    a: 0.72333,
    e: [0.006773, -1.302e-9],
    M: [48.0052, 1.6021302244]
  },
  {
    name: 'Mars',
    rank: 2,
    N: [49.5574, 2.11081e-5],
    i: [1.8497, -1.78e-8],
    w: [286.5016, 2.92961e-5],
    a: 1.523688,
    e: [0.093405, 2.516e-9],
    M: [18.6021, 0.5240207766]
  },
  {
    name: 'Jupiter',
    rank: 1,
    N: [100.4542, 2.76854e-5],
    i: [1.303, -1.557e-7],
    w: [273.8777, 1.64505e-5],
    a: 5.20256,
    e: [0.048498, 4.469e-9],
    M: [19.895, 0.0830853001]
  },
  {
    name: 'Saturn',
    rank: 4,
    N: [113.6634, 2.3898e-5],
    i: [2.4886, -1.081e-7],
    w: [339.3939, 2.97661e-5],
    a: 9.55475,
    e: [0.055546, -9.499e-9],
    M: [316.967, 0.0334442282]
  }
];

const EARTH_ORBIT = {
  N: [0, 0],
  i: [0, 0],
  w: [282.9404, 4.70935e-5],
  a: 1,
  e: [0.016709, -1.151e-9],
  M: [356.047, 0.9856002585]
};

const COMPASS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west'
];

// Right ascension (hours) of bright stars marking each constellation.
const CONSTELLATIONS = [
  ['Andromeda', 0.8],
  ['Cassiopeia', 1.0],
  ['Perseus', 3.4],
  ['Taurus', 4.5],
  ['Auriga', 5.5],
  ['Orion', 5.6],
  ['Canis Major', 6.8],
  ['Gemini', 7.1],
  ['Leo', 10.5],
  ['Ursa Major', 11.0],
  ['Boötes', 14.5],
  ['Scorpius', 16.5],
  ['Sagittarius', 19.0],
  ['Aquila', 19.7],
  ['Cygnus', 20.5],
  ['Pegasus', 22.5]
];

function toDate(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
  if (typeof value === 'number' || typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }
  return null;
}

function norm(value, period) {
  return ((value % period) + period) % period;
}

function norm360(deg) {
  return norm(deg, 360);
}

function parseCoords(lat, lon) {
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {
    lat: Math.max(-90, Math.min(90, lat)),
    lon: norm(lon + 180, 360) - 180
  };
}

function dayOfYearUTC(date) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.round((day - start) / DAY_MS) + 1;
}

// Evening reference instant: 20:00 local solar time on the UTC calendar day.
function eveningInstant(date, lon) {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return midnight + (20 - lon / 15) * 3600000;
}

function localSiderealHours(ms, lon) {
  const d = (ms - J2000_MS) / DAY_MS;
  const t = d / 36525;
  const gmst = norm360(
    280.46061837 + 360.98564736629 * d + 0.000387933 * t * t - (t * t * t) / 38710000
  );
  return norm(gmst + lon, 360) / 15;
}

function eccentricAnomaly(meanDeg, e) {
  const m = norm(meanDeg, 360) * DEG;
  let ecc = m + e * Math.sin(m) * (1 + e * Math.cos(m));
  for (let k = 0; k < 8; k++) {
    const delta = (ecc - e * Math.sin(ecc) - m) / (1 - e * Math.cos(ecc));
    ecc -= delta;
    if (Math.abs(delta) < 1e-9) break;
  }
  return ecc;
}

function heliocentric(elements, days) {
  const n = norm360(elements.N[0] + elements.N[1] * days) * DEG;
  const inc = norm360(elements.i[0] + elements.i[1] * days) * DEG;
  const w = norm360(elements.w[0] + elements.w[1] * days) * DEG;
  const e = elements.e[0] + elements.e[1] * days;
  const mean = elements.M[0] + elements.M[1] * days;
  const ecc = eccentricAnomaly(mean, e);
  const xv = elements.a * (Math.cos(ecc) - e);
  const yv = elements.a * Math.sqrt(1 - e * e) * Math.sin(ecc);
  const v = Math.atan2(yv, xv);
  const r = Math.hypot(xv, yv);
  const vw = v + w;
  return {
    x: r * (Math.cos(n) * Math.cos(vw) - Math.sin(n) * Math.sin(vw) * Math.cos(inc)),
    y: r * (Math.sin(n) * Math.cos(vw) + Math.cos(n) * Math.sin(vw) * Math.cos(inc)),
    z: r * Math.sin(vw) * Math.sin(inc)
  };
}

function compass(azimuth) {
  return COMPASS[Math.round(norm360(azimuth) / 45) % 8];
}

export function moonPhase(date) {
  const d = toDate(date);
  if (!d) return null;
  const ageDays = norm((d.getTime() - NEW_MOON_EPOCH) / DAY_MS, SYNODIC_MONTH);
  const phase = ageDays / SYNODIC_MONTH;
  const illumination = (1 - Math.cos(2 * Math.PI * phase)) / 2;
  const index = Math.round(phase * 8) % 8;
  return {
    phase,
    name: PHASE_NAMES[index],
    illumination,
    emoji: PHASE_EMOJI[index]
  };
}

export function sunTimes(date, lat, lon) {
  const d = toDate(date);
  const coords = parseCoords(lat, lon);
  if (!d || !coords) return null;
  const n = dayOfYearUTC(d);
  const gamma = ((2 * Math.PI) / 365) * (n - 1);
  const cosG = Math.cos(gamma);
  const sinG = Math.sin(gamma);
  const cos2 = Math.cos(2 * gamma);
  const sin2 = Math.sin(2 * gamma);
  const cos3 = Math.cos(3 * gamma);
  const sin3 = Math.sin(3 * gamma);
  const eqTime =
    229.18 * (0.000075 + 0.001868 * cosG - 0.032077 * sinG - 0.014615 * cos2 - 0.040849 * sin2);
  const decl =
    0.006918 -
    0.399912 * cosG +
    0.070257 * sinG -
    0.006758 * cos2 +
    0.000907 * sin2 -
    0.002697 * cos3 +
    0.00148 * sin3;
  const latRad = coords.lat * DEG;
  const cosOmega =
    Math.cos(90.833 * DEG) / (Math.cos(latRad) * Math.cos(decl)) - Math.tan(latRad) * Math.tan(decl);
  if (cosOmega < -1) return { sunrise: null, sunset: null, polar: 'day' };
  if (cosOmega > 1) return { sunrise: null, sunset: null, polar: 'night' };
  const omega = Math.acos(cosOmega) * RAD;
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const sunriseMin = 720 - 4 * (coords.lon + omega) - eqTime;
  const sunsetMin = 720 - 4 * (coords.lon - omega) - eqTime;
  return {
    sunrise: new Date(midnight + sunriseMin * 60000),
    sunset: new Date(midnight + sunsetMin * 60000),
    polar: null
  };
}

export function visiblePlanets(date, lat, lon) {
  const d = toDate(date);
  const coords = parseCoords(lat, lon);
  if (!d || !coords) return null;
  const ms = eveningInstant(d, coords.lon);
  const days = (ms - ELEMENT_EPOCH_MS) / DAY_MS;
  const earth = heliocentric(EARTH_ORBIT, days);
  const sunX = -earth.x;
  const sunY = -earth.y;
  const sunZ = -earth.z;
  const obliquity = (23.4393 - 3.563e-7 * days) * DEG;
  const cosEcl = Math.cos(obliquity);
  const sinEcl = Math.sin(obliquity);
  const lst = localSiderealHours(ms, coords.lon);
  const latRad = coords.lat * DEG;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const found = [];
  for (const planet of PLANETS) {
    const helio = heliocentric(planet, days);
    const xg = helio.x + sunX;
    const yg = helio.y + sunY;
    const zg = helio.z + sunZ;
    const xe = xg;
    const ye = yg * cosEcl - zg * sinEcl;
    const ze = yg * sinEcl + zg * cosEcl;
    const ra = norm360(Math.atan2(ye, xe) * RAD);
    const dec = Math.atan2(ze, Math.hypot(xe, ye));
    const hourAngle = (lst * 15 - ra) * DEG;
    const sinAlt = sinLat * Math.sin(dec) + cosLat * Math.cos(dec) * Math.cos(hourAngle);
    const altitude = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD;
    if (!(altitude > 5)) continue;
    const azimuth =
      Math.atan2(
        -Math.cos(hourAngle) * Math.cos(dec),
        Math.sin(dec) * cosLat - Math.cos(dec) * sinLat * Math.cos(hourAngle)
      ) * RAD;
    found.push({
      name: planet.name,
      altitude: Math.round(altitude * 10) / 10,
      direction: compass(azimuth),
      rank: planet.rank
    });
  }
  found.sort((a, b) => a.rank - b.rank || b.altitude - a.altitude);
  return found.map(({ name, altitude, direction }) => ({ name, altitude, direction }));
}

export function constellationsFor(date, lat, lon) {
  const d = toDate(date);
  const coords = parseCoords(lat, lon);
  if (!d || !coords) return null;
  const lst = localSiderealHours(eveningInstant(d, coords.lon), coords.lon);
  return CONSTELLATIONS.map(([name, ra]) => {
    const diff = Math.abs(ra - lst);
    return { name, distance: Math.min(diff, 24 - diff) };
  })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 3)
    .map((entry) => entry.name);
}

export function formatTime(date, timeZone = 'UTC') {
  const d = toDate(date);
  if (!d) return null;
  const requested = typeof timeZone === 'string' && timeZone ? timeZone : 'UTC';
  for (const zone of [requested, 'UTC']) {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: zone
      }).format(d);
    } catch {}
  }
  return null;
}

export function skyLine(date, options = {}) {
  const { lat, lon, timeZone = 'UTC' } = options || {};
  const d = toDate(date);
  const coords = parseCoords(lat, lon);
  if (!d || !coords) return null;
  const zone = typeof timeZone === 'string' && timeZone ? timeZone : 'UTC';
  const moon = moonPhase(d);
  const sun = sunTimes(d, coords.lat, coords.lon);
  let sunPart;
  if (sun.sunset) sunPart = `sunset ${formatTime(sun.sunset, zone)}`;
  else if (sun.polar === 'day') sunPart = 'sun up all day';
  else sunPart = 'polar night, no sunset';
  const planet = visiblePlanets(d, coords.lat, coords.lon)[0];
  let planetPart = 'no bright planet in the evening sky';
  if (planet) {
    const where =
      planet.altitude >= 50
        ? `high in the ${planet.direction}`
        : planet.altitude >= 20
          ? `rides the ${planet.direction}`
          : `low in the ${planet.direction}`;
    planetPart = `${planet.name} ${where}`;
  }
  const pct = Math.round(moon.illumination * 100);
  const line = `${moon.name}, ${pct}% lit; ${sunPart}; ${planetPart}.`;
  return line.length > 220 ? line.slice(0, 219).trimEnd() + '…' : line;
}

export function briefLine(date, options = {}) {
  return skyLine(date, options);
}
