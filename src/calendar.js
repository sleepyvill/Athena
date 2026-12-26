import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import ical from 'node-ical';

const DAY = 86400000;

const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
function writeJson(file, value) {
  writeFileSync(file + '.new', JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(file + '.new', file);
}
function clockText(ms) {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
function dayKey(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
}

export function createCalendar({ dir, fetchImpl = (...a) => fetch(...a), clock = () => new Date() } = {}) {
  const configFile = join(dir, 'calendar.json');
  const cacheFile = join(dir, 'calendar-cache.json');
  let config = readJson(configFile, { feeds: [] });
  config.feeds ??= [];
  let cache = readJson(cacheFile, { feeds: {} });
  cache.feeds ??= {};
  const saveConfig = () => {
    try {
      mkdirSync(dir, { recursive: true });
      writeJson(configFile, config);
    } catch {}
  };
  const saveCache = () => {
    try {
      mkdirSync(dir, { recursive: true });
      writeJson(cacheFile, cache);
    } catch {}
  };

  function normalizeUrl(raw) {
    let url;
    try {
      url = new URL(String(raw || '').trim().replace(/^webcal:\/\//i, 'https://'));
    } catch {
      throw new Error('Enter a valid calendar URL.');
    }
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Calendar URLs must be http or https.');
    if (url.href.length > 1500) throw new Error('Calendar URL is too long.');
    return url.href;
  }

  async function parseFeed(text) {
    const now = clock().getTime();
    const from = new Date(now - DAY);
    const to = new Date(now + 30 * DAY);
    const parsed = ical.sync.parseICS(text);
    const out = [];
    const seen = new Set();
    const push = (ev, start, end, allDay) => {
      const s = +start;
      if (!Number.isFinite(s) || s < now - DAY || s > now + 31 * DAY) return;
      const key = (ev.uid || ev.summary || '') + '@' + s;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        uid: String(ev.uid || key),
        title: String(ev.summary || 'Untitled event').slice(0, 180),
        start: s,
        end: Number.isFinite(+end) ? +end : s,
        allDay: !!allDay,
        location: String(ev.location || '').slice(0, 120)
      });
    };
    for (const ev of Object.values(parsed)) {
      if (!ev || ev.type !== 'VEVENT') continue;
      if (ev.rrule) {
        try {
          const instances = await ical.expandRecurringEvent(ev, { from, to, maxIterations: 200 });
          for (const inst of instances) {
            if (out.length >= 500) break;
            const duration = (ev.end || ev.start) - ev.start;
            push(ev, inst.start, inst.end || new Date(+inst.start + duration), inst.isFullDay);
          }
        } catch {}
      } else if (out.length < 500) {
        push(ev, ev.start, ev.end, ev.datetype === 'date');
      }
      if (out.length >= 500) break;
    }
    return out.sort((a, b) => a.start - b.start);
  }

  async function fetchFeed(feed, force = false) {
    const now = clock().getTime();
    if (!force && feed.lastFetch && now - feed.lastFetch < 15 * 60000 && cache.feeds[feed.id]) return;
    const headers = { 'User-Agent': 'Athena/1.0' };
    if (feed.etag) headers['If-None-Match'] = feed.etag;
    if (feed.lastModified) headers['If-Modified-Since'] = feed.lastModified;
    const r = await fetchImpl(feed.url, { headers, signal: AbortSignal.timeout(10000), redirect: 'follow' });
    if (r.status === 304) {
      feed.lastFetch = now;
      return;
    }
    if (!r.ok) throw new Error('Calendar feed responded ' + r.status + '.');
    const text = await r.text();
    if (text.length > 2 * 1024 * 1024) throw new Error('Calendar feed is too large.');
    const events = await parseFeed(text);
    cache.feeds[feed.id] = events;
    feed.etag = r.headers?.get?.('etag') || feed.etag || '';
    feed.lastModified = r.headers?.get?.('last-modified') || feed.lastModified || '';
    feed.lastFetch = now;
    feed.error = '';
    feed.count = events.length;
  }

  async function refresh({ force = false } = {}) {
    let changed = false;
    for (const feed of config.feeds) {
      if (feed.enabled === false) continue;
      try {
        await fetchFeed(feed, force);
        changed = true;
      } catch (e) {
        feed.error = e.message || 'Feed unavailable.';
      }
    }
    if (changed) {
      saveConfig();
      saveCache();
    }
    return config.feeds.map(({ id, name, error, count, lastFetch }) => ({ id, name, error, count, lastFetch }));
  }

  async function addFeed({ name, url }) {
    if (config.feeds.length >= 6) throw new Error('Up to 6 calendar feeds can be added.');
    const clean = String(name || '').trim().slice(0, 40) || 'Calendar';
    const href = normalizeUrl(url);
    if (config.feeds.some((f) => f.url === href)) throw new Error('That calendar is already added.');
    const feed = { id: randomUUID(), name: clean, url: href, enabled: true, etag: '', lastModified: '', lastFetch: 0 };
    await fetchFeed(feed, true).catch((e) => {
      throw new Error(e.message || 'Could not read that calendar.');
    });
    config.feeds.push(feed);
    saveConfig();
    saveCache();
    return { id: feed.id, name: feed.name, count: feed.count || 0 };
  }

  function removeFeed(id) {
    config.feeds = config.feeds.filter((f) => f.id !== id);
    delete cache.feeds[id];
    saveConfig();
    saveCache();
  }

  function upcoming(from, to) {
    const out = [];
    for (const feed of config.feeds) {
      if (feed.enabled === false) continue;
      for (const ev of cache.feeds[feed.id] || []) {
        if (ev.start >= from && ev.start <= to) out.push({ ...ev, feed: feed.name, feedId: feed.id });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  function todayAndTomorrow() {
    const now = clock();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * DAY);
    return upcoming(start.getTime(), end.getTime());
  }

  function formatEvent(ev) {
    if (ev.allDay) return ev.title + ' (all day)';
    const day = dayKey(ev.start) === dayKey(clock().getTime()) ? '' : new Date(ev.start).toLocaleDateString('en-US', { weekday: 'short' }) + ' ';
    return ev.title + ' ' + day + clockText(ev.start);
  }

  function briefLine() {
    const list = todayAndTomorrow();
    if (!list.length) return '';
    return 'Coming up: ' + list.slice(0, 3).map(formatEvent).join(', ') + '.';
  }

  async function answer(text) {
    const t = String(text || '').trim().toLowerCase();
    if (/^(?:what(?:'s| is) on my (?:schedule|calendar)(?: today)?|what(?:'s| is) my schedule(?: today)?|my schedule|what do i have (?:on )?today|what(?:'s| is) on today)[?.!]*$/.test(t)) {
      const list = todayAndTomorrow();
      if (!list.length) return 'Your calendar is clear for today and tomorrow.';
      const now = clock().getTime();
      const tomorrow = new Date(clock());
      tomorrow.setHours(0, 0, 0, 0);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const today = list.filter((e) => e.start < tomorrow.getTime() || e.allDay);
      const next = list.filter((e) => e.start >= tomorrow.getTime() && !e.allDay);
      const parts = [];
      if (today.length) parts.push('Today: ' + today.slice(0, 5).map(formatEvent).join(', ') + '.');
      if (next.length) parts.push('Tomorrow: ' + next.slice(0, 5).map(formatEvent).join(', ') + '.');
      if (!parts.length) parts.push('Not much: next is ' + formatEvent(list[0]) + '.');
      void now;
      return parts.join(' ');
    }
    if (/^(?:when(?:'s| is) my next (?:event|meeting|appointment)|what(?:'s| is) my next (?:event|meeting)|next event)[?.!]*$/.test(t)) {
      const next = upcoming(clock().getTime(), clock().getTime() + 30 * DAY)[0];
      return next ? 'Next up: ' + formatEvent(next) + '.' : 'Nothing on your calendar for the next 30 days.';
    }
    return null;
  }

  let timer;
  return {
    answer,
    briefLine,
    addFeed,
    removeFeed,
    refresh,
    upcoming,
    todayAndTomorrow,
    summary: () => config.feeds.map(({ id, name, error, count }) => ({ id, name, error, count })),
    start() {
      timer = setInterval(() => refresh().catch(() => {}), 15 * 60000);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
    }
  };
}
