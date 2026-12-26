import test from 'node:test';
import assert from 'node:assert/strict';
import {
  moonPhase,
  sunTimes,
  visiblePlanets,
  constellationsFor,
  formatTime,
  skyLine,
  briefLine
} from '../src/sky.js';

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
const PLANET_NAMES = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];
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
const CONSTELLATIONS = [
  'Andromeda',
  'Cassiopeia',
  'Perseus',
  'Taurus',
  'Auriga',
  'Orion',
  'Canis Major',
  'Gemini',
  'Leo',
  'Ursa Major',
  'Boötes',
  'Scorpius',
  'Sagittarius',
  'Aquila',
  'Cygnus',
  'Pegasus'
];
const LAGOS = { lat: 6.45, lon: 3.39, timeZone: 'Africa/Lagos' };

function utcHours(date) {
  return date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
}

test('moonPhase matches the 2000-01-06 reference new moon', () => {
  const moon = moonPhase(new Date('2000-01-06T18:14:00Z'));
  assert.equal(moon.name, 'New Moon');
  assert.ok(moon.phase >= 0 && moon.phase < 1e-6);
  assert.ok(moon.illumination >= 0 && moon.illumination < 0.001);
  assert.equal(moon.emoji, '🌑');
});

test('moonPhase identifies the 2024-04-08 eclipse new moon and 2024-01-25 full moon', () => {
  const eclipse = moonPhase(new Date('2024-04-08T18:21:00Z'));
  assert.equal(eclipse.name, 'New Moon');
  assert.ok(eclipse.illumination < 0.01);
  assert.ok(eclipse.phase < 0.01 || eclipse.phase > 0.99);

  const full = moonPhase(new Date('2024-01-25T17:54:00Z'));
  assert.equal(full.name, 'Full Moon');
  assert.ok(full.illumination > 0.99);
  assert.ok(full.phase > 0.45 && full.phase < 0.55);
  assert.equal(full.emoji, '🌕');

  const mid = moonPhase(new Date('2000-01-21T12:36:00Z'));
  assert.equal(mid.name, 'Full Moon');
  assert.ok(mid.illumination > 0.99);
});

test('moonPhase for 2026-12-27 lands in a waning gibbous range', () => {
  const moon = moonPhase(new Date('2026-12-27T19:00:00Z'));
  assert.ok(PHASE_NAMES.includes(moon.name));
  assert.equal(moon.name, 'Waning Gibbous');
  assert.ok(moon.phase > 0.55 && moon.phase < 0.7);
  assert.ok(moon.illumination > 0.8 && moon.illumination < 0.95);
  const expected = (1 - Math.cos(2 * Math.PI * moon.phase)) / 2;
  assert.ok(Math.abs(moon.illumination - expected) < 1e-9);
});

test('moonPhase covers all eight phase names across a synodic month', () => {
  const seen = new Set();
  const start = Date.UTC(2026, 0, 1);
  for (let step = 0; step <= 60; step++) {
    const moon = moonPhase(new Date(start + step * 12 * 3600000));
    assert.ok(moon.phase >= 0 && moon.phase < 1);
    assert.ok(moon.illumination >= 0 && moon.illumination <= 1);
    assert.ok(moon.phase >= 0 && moon.phase <= 1);
    seen.add(moon.name);
  }
  assert.deepEqual([...seen].sort(), [...PHASE_NAMES].sort());
});

test('sunTimes on the equinox at lat 0 lon 0 gives roughly 06:00 and 18:00 UTC', () => {
  const times = sunTimes(new Date('2024-03-20T12:00:00Z'), 0, 0);
  assert.ok(times.sunrise instanceof Date);
  assert.ok(times.sunset instanceof Date);
  assert.equal(times.polar, null);
  const rise = utcHours(times.sunrise);
  const set = utcHours(times.sunset);
  assert.ok(rise > 5.75 && rise < 6.5, 'sunrise hour ' + rise);
  assert.ok(set > 17.75 && set < 18.5, 'sunset hour ' + set);
  assert.ok(times.sunset.getTime() - times.sunrise.getTime() > 11.5 * 3600000);
  assert.ok(times.sunset.getTime() - times.sunrise.getTime() < 12.6 * 3600000);
});

test('sunTimes summer solstice at London is roughly 03:42 and 20:21 UTC', () => {
  const times = sunTimes(new Date('2024-06-21T12:00:00Z'), 51.5, 0);
  const rise = utcHours(times.sunrise);
  const set = utcHours(times.sunset);
  assert.ok(rise > 3.5 && rise < 4.0, 'sunrise hour ' + rise);
  assert.ok(set > 20.0 && set < 20.75, 'sunset hour ' + set);
  assert.ok(times.sunrise < times.sunset);
});

test('sunTimes southern hemisphere December solstice at Cape Town is a long day', () => {
  const times = sunTimes(new Date('2024-12-21T12:00:00Z'), -33.9, 18.4);
  const rise = utcHours(times.sunrise);
  const set = utcHours(times.sunset);
  assert.ok(rise > 2.5 && rise < 5.0, 'sunrise hour ' + rise);
  assert.ok(set > 16.5 && set < 19.5, 'sunset hour ' + set);
  assert.ok(times.sunset.getTime() - times.sunrise.getTime() > 13.5 * 3600000);
});

test('sunTimes shifts one hour earlier UTC for every 15 degrees east', () => {
  const date = new Date('2024-03-20T12:00:00Z');
  const base = sunTimes(date, 0, 0);
  const shifted = sunTimes(date, 0, 15);
  assert.equal(base.sunrise.getTime() - shifted.sunrise.getTime(), 3600000);
  assert.equal(base.sunset.getTime() - shifted.sunset.getTime(), 3600000);
});

test('sunTimes handles polar day and polar night as nulls', () => {
  const northJune = sunTimes(new Date('2026-06-21T12:00:00Z'), 80, 0);
  assert.equal(northJune.sunrise, null);
  assert.equal(northJune.sunset, null);
  assert.equal(northJune.polar, 'day');

  const northDec = sunTimes(new Date('2026-12-21T12:00:00Z'), 80, 0);
  assert.equal(northDec.sunrise, null);
  assert.equal(northDec.sunset, null);
  assert.equal(northDec.polar, 'night');

  const southJune = sunTimes(new Date('2026-06-21T12:00:00Z'), -80, 0);
  assert.equal(southJune.polar, 'night');
  const southDec = sunTimes(new Date('2026-12-21T12:00:00Z'), -80, 0);
  assert.equal(southDec.polar, 'day');
});

test('sunTimes clamps latitude and wraps longitude', () => {
  const date = new Date('2024-06-21T12:00:00Z');
  assert.deepEqual(sunTimes(date, 95, 0), sunTimes(date, 90, 0));
  assert.deepEqual(sunTimes(date, -95, 0), sunTimes(date, -90, 0));
  assert.deepEqual(sunTimes(date, 0, 370), sunTimes(date, 0, 10));
  assert.deepEqual(sunTimes(date, 0, -350), sunTimes(date, 0, 10));
});

test('visiblePlanets returns valid shapes and finds Jupiter on 2024-01-25 evening', () => {
  const planets = visiblePlanets(new Date('2024-01-25T19:00:00Z'), 6.45, 3.39);
  assert.ok(Array.isArray(planets));
  assert.ok(planets.length > 0);
  assert.ok(planets.some((p) => p.name === 'Jupiter'));
  for (const planet of planets) {
    assert.ok(PLANET_NAMES.includes(planet.name));
    assert.ok(Number.isFinite(planet.altitude));
    assert.ok(planet.altitude > 5 && planet.altitude <= 90);
    assert.ok(COMPASS.includes(planet.direction));
  }
  const rank = { Venus: 0, Jupiter: 1, Mars: 2, Mercury: 3, Saturn: 4 };
  for (let i = 1; i < planets.length; i++) {
    const prev = rank[planets[i - 1].name];
    const cur = rank[planets[i].name];
    assert.ok(cur > prev || (cur === prev && planets[i].altitude <= planets[i - 1].altitude));
  }
});

test('visiblePlanets never yields NaN altitudes across dates and latitudes', () => {
  for (const year of [2024, 2026]) {
    for (const month of [0, 3, 6, 9]) {
      for (const lat of [-80, -60, -30, 0, 30, 60, 80]) {
        for (const lon of [-120, 0, 100]) {
          const planets = visiblePlanets(new Date(Date.UTC(year, month, 15, 12)), lat, lon);
          assert.ok(Array.isArray(planets));
          for (const planet of planets) {
            assert.ok(Number.isFinite(planet.altitude), 'altitude for ' + planet.name);
            assert.ok(planet.altitude > 5);
            assert.ok(COMPASS.includes(planet.direction));
          }
        }
      }
    }
  }
});

test('constellationsFor returns three seasonal constellations', () => {
  const names = constellationsFor(new Date('2026-12-27T19:00:00Z'), 6.45, 3.39);
  assert.ok(Array.isArray(names));
  assert.equal(names.length, 3);
  assert.equal(new Set(names).size, 3);
  for (const name of names) assert.ok(CONSTELLATIONS.includes(name));
  assert.ok(names.includes('Perseus') || names.includes('Cassiopeia'));
});

test('formatTime formats in UTC by default and honours time zones', () => {
  const at = new Date('2026-12-27T17:12:00Z');
  assert.equal(formatTime(at), '17:12');
  assert.equal(formatTime(at, 'UTC'), '17:12');
  assert.equal(formatTime(at, 'Africa/Lagos'), '18:12');
  assert.equal(formatTime(at, 'Asia/Tokyo'), '02:12');
  assert.equal(formatTime(at, 'Not/AZone'), '17:12');
  assert.equal(formatTime(new Date('nope')), null);
});

test('skyLine snapshots the Lagos evening of 2026-12-27 deterministically', () => {
  const date = new Date('2026-12-27T19:00:00Z');
  const line = skyLine(date, LAGOS);
  assert.equal(line, 'Waning Gibbous, 86% lit; sunset 18:39; Venus low in the north-west.');
  assert.equal(skyLine(date, LAGOS), line);
  assert.ok(line.length <= 220);
  assert.ok(line.endsWith('.'));
  for (const bad of ['NaN', 'undefined', 'null']) assert.equal(line.includes(bad), false);
});

test('skyLine combines the computed moon name, sunset time and a visible planet', () => {
  const date = new Date('2026-12-27T19:00:00Z');
  const moon = moonPhase(date);
  const sun = sunTimes(date, LAGOS.lat, LAGOS.lon);
  const planets = visiblePlanets(date, LAGOS.lat, LAGOS.lon);
  const line = skyLine(date, LAGOS);
  assert.ok(line.includes(moon.name));
  assert.ok(line.includes(String(Math.round(moon.illumination * 100)) + '% lit'));
  assert.ok(line.includes('sunset ' + formatTime(sun.sunset, LAGOS.timeZone)));
  assert.ok(line.includes(planets[0].name));

  const utcLine = skyLine(date, { lat: LAGOS.lat, lon: LAGOS.lon });
  assert.ok(utcLine.includes('sunset 17:39'));
  assert.notEqual(utcLine, line);
});

test('skyLine still produces a line for polar day, polar night and new moon', () => {
  const polarDay = skyLine(new Date('2026-06-21T12:00:00Z'), { lat: 80, lon: 0, timeZone: 'UTC' });
  assert.ok(polarDay.includes('sun up all day'));
  assert.ok(polarDay.includes(moonPhase(new Date('2026-06-21T12:00:00Z')).name));
  assert.ok(polarDay.length <= 220);

  const polarNight = skyLine(new Date('2026-12-21T12:00:00Z'), { lat: 80, lon: 0, timeZone: 'UTC' });
  assert.ok(polarNight.includes('polar night, no sunset'));
  assert.ok(polarNight.length <= 220);

  const newMoon = skyLine(new Date('2000-01-06T18:14:00Z'), LAGOS);
  assert.ok(newMoon.includes('New Moon'));
  assert.ok(newMoon.includes('0% lit'));
  assert.ok(newMoon.length <= 220);
});

test('skyLine falls back cleanly when no planet is above the evening horizon', () => {
  const date = new Date('2024-02-15T12:00:00Z');
  const opts = { lat: -70, lon: -120, timeZone: 'UTC' };
  assert.deepEqual(visiblePlanets(date, opts.lat, opts.lon), []);
  const line = skyLine(date, opts);
  assert.ok(line.includes('no bright planet in the evening sky'));
  assert.ok(line.includes('sunset '));
  assert.ok(line.endsWith('.'));
  assert.ok(line.length <= 220);
});

test('skyLine stays bounded and free of NaN across a sweep', () => {
  for (const lat of [-35, 0, 6.45, 51.5, 70]) {
    for (const lon of [-74, 0, 3.39, 139]) {
      for (const month of [0, 3, 6, 9]) {
        const line = skyLine(new Date(Date.UTC(2026, month, 15, 20)), {
          lat,
          lon,
          timeZone: 'UTC'
        });
        assert.equal(typeof line, 'string');
        assert.ok(line.length > 0 && line.length <= 220);
        assert.ok(line.endsWith('.'));
        for (const bad of ['NaN', 'undefined', 'null']) assert.equal(line.includes(bad), false);
      }
    }
  }
});

test('briefLine matches skyLine and invalid inputs return null', () => {
  const date = new Date('2026-12-27T19:00:00Z');
  assert.equal(briefLine(date, LAGOS), skyLine(date, LAGOS));

  assert.equal(moonPhase('not a date'), null);
  assert.equal(moonPhase(new Date('invalid')), null);
  assert.equal(moonPhase(null), null);
  assert.equal(moonPhase(undefined), null);

  assert.equal(sunTimes('nope', 0, 0), null);
  assert.equal(sunTimes(new Date(), '0', 0), null);
  assert.equal(sunTimes(new Date(), 0, '0'), null);
  assert.equal(sunTimes(new Date(), NaN, 0), null);
  assert.equal(sunTimes(new Date(), 0, Infinity), null);
  assert.equal(sunTimes(new Date(), null, 0), null);

  assert.equal(visiblePlanets(new Date(), 'x', 0), null);
  assert.equal(visiblePlanets(new Date(), 0, NaN), null);
  assert.equal(visiblePlanets('bad', 0, 0), null);

  assert.equal(constellationsFor(new Date(), 0, NaN), null);
  assert.equal(constellationsFor('bad', 0, 0), null);

  assert.equal(skyLine('bad', LAGOS), null);
  assert.equal(skyLine(date), null);
  assert.equal(skyLine(date, { lat: NaN, lon: 0 }), null);
  assert.equal(skyLine(date, { lat: 6.45, lon: 'x' }), null);
  assert.equal(briefLine(date, null), null);
});
