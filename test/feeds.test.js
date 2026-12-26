import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFeeds, parseFeedXml } from '../src/feeds.js';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const MIN = 60 * 1000;

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-feeds-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const rssResponse = (xml, extra = {}) =>
  new Response(xml, {
    status: 200,
    headers: { 'content-type': 'application/rss+xml', ...extra }
  });

const atomResponse = (xml, extra = {}) =>
  new Response(xml, {
    status: 200,
    headers: { 'content-type': 'application/atom+xml', ...extra }
  });

function rssItem({ title, link, description = '', pubDate, guid }) {
  return `<item>
    <title>${title}</title>
    ${link ? `<link>${link}</link>` : ''}
    ${description ? `<description>${description}</description>` : ''}
    ${pubDate ? `<pubDate>${pubDate}</pubDate>` : ''}
    ${guid ? `<guid>${guid}</guid>` : ''}
  </item>`;
}

function rssFeed(items) {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Test</title>${items.join('')}</channel></rss>`;
}

const RSS_FIXTURE = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
  <channel>
    <title>Example Blog</title>
    <link>https://example.com</link>
    <item>
      <title>Tom &amp; Jerry&#39;s &quot;Big&quot; Day</title>
      <link>https://example.com/a</link>
      <description><![CDATA[<p>Lots of <b>tags</b> &amp; words</p>]]></description>
      <pubDate>Mon, 21 Dec 2026 08:00:00 GMT</pubDate>
      <guid isPermaLink="false">post-a</guid>
    </item>
    <item>
      <title><![CDATA[Second &lt;em&gt;one&lt;/em&gt;]]></title>
      <link>https://example.com/b</link>
      <description>plain &nbsp; text &lt;b&gt;bold&lt;/b&gt;</description>
      <pubDate>Sun, 20 Dec 2026 08:00:00 GMT</pubDate>
      <guid>https://example.com/b</guid>
    </item>
    <item>
      <title>No date</title>
      <link>https://example.com/c</link>
      <description>   spaced   out  </description>
    </item>
  </channel>
</rss>`;

const ATOM_FIXTURE = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example Atom</title>
  <entry>
    <title>First &amp; Best</title>
    <link rel="self" href="https://example.com/self/1"/>
    <link rel="alternate" href="https://example.com/atom/1"/>
    <updated>2026-12-20T10:00:00Z</updated>
    <summary type="html">&lt;p&gt;Short &lt;b&gt;summary&lt;/b&gt;&lt;/p&gt;</summary>
    <id>tag:example.com,2026:1</id>
  </entry>
  <entry>
    <title><![CDATA[Second <em>Entry</em>]]></title>
    <link href="https://example.com/atom/2"/>
    <published>2026-12-21T10:00:00Z</published>
    <updated>2026-12-22T10:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Body &amp; more</p></div></content>
    <id>tag:example.com,2026:2</id>
  </entry>
</feed>`;

test('parseFeedXml parses RSS 2.0, decodes entities, strips HTML/CDATA and sorts newest first', () => {
  const items = parseFeedXml(RSS_FIXTURE, 'Blog', NOW);
  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((i) => i.title),
    ['No date', 'Tom & Jerry\'s "Big" Day', 'Second one']
  );
  const undated = items[0];
  assert.equal(undated.published, NOW);
  assert.equal(undated.summary, 'spaced out');
  assert.equal(undated.link, 'https://example.com/c');
  assert.equal(undated.feed, 'Blog');
  assert.match(undated.id, /^[0-9a-f]{20}$/);

  const first = items[1];
  assert.equal(first.summary, 'Lots of tags & words');
  assert.equal(first.published, Date.parse('2026-12-21T08:00:00Z'));
  assert.equal(first.link, 'https://example.com/a');
  assert.equal(first.feed, 'Blog');

  const second = items[2];
  assert.equal(second.summary, 'plain text bold');
  assert.equal(second.published, Date.parse('2026-12-20T08:00:00Z'));

  // Stable ids for identical guid/link input.
  const again = parseFeedXml(RSS_FIXTURE, 'Blog', NOW);
  assert.deepEqual(
    again.map((i) => i.id),
    items.map((i) => i.id)
  );
});

test('parseFeedXml parses Atom entries with alternate link, updated/published dates and summary/content', () => {
  const items = parseFeedXml(ATOM_FIXTURE, 'Atom Feed', NOW);
  assert.equal(items.length, 2);
  assert.deepEqual(
    items.map((i) => i.title),
    ['Second Entry', 'First & Best']
  );
  const [newer, older] = items;
  assert.equal(newer.link, 'https://example.com/atom/2');
  assert.equal(newer.summary, 'Body & more');
  assert.equal(newer.published, Date.parse('2026-12-21T10:00:00Z'));
  assert.equal(newer.feed, 'Atom Feed');
  assert.equal(older.link, 'https://example.com/atom/1');
  assert.equal(older.summary, 'Short summary');
  assert.equal(older.published, Date.parse('2026-12-20T10:00:00Z'));
  // Same Atom id -> same item id across parses.
  assert.deepEqual(
    parseFeedXml(ATOM_FIXTURE, 'Other Name', NOW).map((i) => i.id),
    items.map((i) => i.id)
  );
  // Tolerant against empty or junk input.
  assert.deepEqual(parseFeedXml('', 'x', NOW), []);
  assert.deepEqual(parseFeedXml('<html><body>not a feed</body></html>', 'x', NOW), []);
  assert.deepEqual(parseFeedXml(null, 'x', NOW), []);
});

test('parseFeedXml caps title, summary and per-feed item count', () => {
  const longTitle = 'T'.repeat(300);
  const longSummary = 'S'.repeat(900);
  const items = [];
  for (let i = 0; i < 70; i++) {
    const date = new Date(NOW - i * MIN).toUTCString();
    items.push(
      rssItem({
        title: i === 0 ? longTitle : `Item ${i}`,
        link: `https://example.com/${i}`,
        description: i === 0 ? longSummary : `Summary ${i}`,
        pubDate: date,
        guid: `guid-${i}`
      })
    );
  }
  const parsed = parseFeedXml(rssFeed(items), 'Big Feed', NOW);
  assert.equal(parsed.length, 60);
  assert.equal(parsed[0].title.length, 200);
  assert.equal(parsed[0].summary.length, 400);
  // Newest kept: Item 0 is newest, and the oldest five (65..69) are dropped.
  assert.ok(parsed.some((i) => i.link === 'https://example.com/59'));
  assert.ok(!parsed.some((i) => i.link === 'https://example.com/60'));
  assert.ok(!parsed.some((i) => i.link === 'https://example.com/69'));
});

test('addFeed fetches with Athena headers, parses, saves mode 0600 and returns summary', async (t) => {
  const dir = tempDir(t);
  const calls = [];
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return rssResponse(RSS_FIXTURE);
    }
  });
  const added = await feeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Alpha' });
  assert.equal(added.name, 'Alpha');
  assert.equal(added.count, 3);
  assert.ok(added.id);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.com/feed.xml');
  assert.equal(calls[0].opts.headers['User-Agent'], 'Athena/1.0');
  assert.match(calls[0].opts.headers.Accept, /application\/rss\+xml/);
  assert.match(calls[0].opts.headers.Accept, /application\/atom\+xml/);
  assert.ok(calls[0].opts.signal instanceof AbortSignal);

  const config = JSON.parse(readFileSync(join(dir, 'feeds.json'), 'utf8'));
  assert.equal(config.feeds.length, 1);
  assert.equal(config.feeds[0].id, added.id);
  assert.equal(config.feeds[0].url, 'https://example.com/feed.xml');
  assert.equal(config.feeds[0].enabled, true);
  assert.equal(config.feeds[0].lastFetch, NOW);
  assert.equal(config.feeds[0].error, undefined);
  const cache = JSON.parse(readFileSync(join(dir, 'feeds-cache.json'), 'utf8'));
  assert.equal(cache.feeds[added.id].items.length, 3);
  if (process.platform !== 'win32') {
    assert.equal(statSync(join(dir, 'feeds.json')).mode & 0o777, 0o600);
    assert.equal(statSync(join(dir, 'feeds-cache.json')).mode & 0o777, 0o600);
  }
  assert.equal(existsSync(join(dir, 'feeds.json.new')), false);
  assert.equal(existsSync(join(dir, 'feeds-cache.json.new')), false);

  // Existing state is loaded by a fresh instance.
  const reopened = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(RSS_FIXTURE)
  });
  assert.equal(reopened.items().length, 3);
  assert.equal(reopened.items()[0].feed, 'Alpha');
});

test('addFeed rejects non-http(s) URLs, duplicates, failed responses, oversize bodies and non-feeds', async (t) => {
  const dir = tempDir(t);
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async (url) => {
      if (url.includes('bad')) return new Response('nope', { status: 500, statusText: 'Server Error' });
      if (url.includes('huge')) return new Response('x'.repeat(1024 * 1024 + 1), { status: 200 });
      if (url.includes('html'))
        return new Response('<html><body>Not a feed</body></html>', { status: 200 });
      return rssResponse(RSS_FIXTURE);
    }
  });

  for (const bad of [
    '',
    'not a url',
    'ftp://example.com/feed',
    'javascript:alert(1)',
    'file:///etc/passwd'
  ]) {
    await assert.rejects(() => feeds.addFeed({ url: bad, name: 'Bad' }), /URL/i);
  }
  await assert.rejects(() => feeds.addFeed({ url: 'https://example.com/bad', name: 'Bad' }), /500/);
  await assert.rejects(
    () => feeds.addFeed({ url: 'https://example.com/huge', name: 'Huge' }),
    /too large/i
  );
  await assert.rejects(
    () => feeds.addFeed({ url: 'https://example.com/html', name: 'Html' }),
    /No RSS or Atom/i
  );
  // Nothing was saved after failures.
  assert.equal(existsSync(join(dir, 'feeds.json')), false);

  const ok = await feeds.addFeed({ url: 'https://example.com/feed.xml' });
  assert.equal(ok.name, 'example.com');
  await assert.rejects(
    () => feeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Dup' }),
    /already/i
  );
  // fetchImpl throwing is wrapped in a useful Error.
  const throwing = createFeeds({
    dir: tempDir(t),
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    }
  });
  await assert.rejects(
    () => throwing.addFeed({ url: 'https://down.example/feed', name: 'Down' }),
    /Could not fetch feed "Down".*ECONNREFUSED/
  );
});

test('addFeed caps the number of feeds at six', async (t) => {
  const dir = tempDir(t);
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(RSS_FIXTURE)
  });
  for (let i = 0; i < 6; i++) {
    await feeds.addFeed({ url: `https://example.com/feed-${i}.xml`, name: `Feed ${i}` });
  }
  await assert.rejects(
    () => feeds.addFeed({ url: 'https://example.com/feed-6.xml', name: 'Feed 6' }),
    /limit/i
  );
});

test('refresh skips feeds fetched under 30 minutes ago unless forced', async (t) => {
  const dir = tempDir(t);
  let now = NOW;
  let fetches = 0;
  const feeds = createFeeds({
    dir,
    clock: () => new Date(now),
    fetchImpl: async () => {
      fetches++;
      return rssResponse(RSS_FIXTURE);
    }
  });
  const added = await feeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Alpha' });
  assert.equal(fetches, 1);

  now += 10 * MIN;
  let summary = await feeds.refresh();
  assert.equal(fetches, 1, 'stale-skip: no fetch within 30 minutes');
  assert.equal(summary.length, 1);
  assert.deepEqual(summary[0], { id: added.id, name: 'Alpha', count: 3, error: null, lastFetch: NOW });

  now += 21 * MIN; // 31 minutes after initial fetch
  summary = await feeds.refresh();
  assert.equal(fetches, 2, 'refetches once older than 30 minutes');
  assert.equal(summary[0].lastFetch, now);

  now += 5 * MIN;
  summary = await feeds.refresh({ force: true });
  assert.equal(fetches, 3, 'force ignores the 30 minute window');
  assert.equal(summary[0].lastFetch, now);
});

test('refresh merges and dedupes items across refreshes, keeping the newest 60', async (t) => {
  const dir = tempDir(t);
  let now = NOW;
  const initial = rssFeed([
    rssItem({
      title: 'One',
      link: 'https://example.com/1',
      description: 'first',
      pubDate: new Date(NOW - 3 * MIN).toUTCString(),
      guid: 'g1'
    }),
    rssItem({
      title: 'Two',
      link: 'https://example.com/2',
      description: 'second',
      pubDate: new Date(NOW - 2 * MIN).toUTCString(),
      guid: 'g2'
    })
  ]);
  const second = rssFeed([
    rssItem({
      title: 'One',
      link: 'https://example.com/1',
      description: 'first',
      pubDate: new Date(NOW - 3 * MIN).toUTCString(),
      guid: 'g1'
    }),
    rssItem({
      title: 'Two',
      link: 'https://example.com/2',
      description: 'second',
      pubDate: new Date(NOW - 2 * MIN).toUTCString(),
      guid: 'g2'
    }),
    rssItem({
      title: 'Three',
      link: 'https://example.com/3',
      description: 'third',
      pubDate: new Date(NOW - MIN).toUTCString(),
      guid: 'g3'
    })
  ]);
  let current = initial;
  const feeds = createFeeds({
    dir,
    clock: () => new Date(now),
    fetchImpl: async () => rssResponse(current)
  });
  const added = await feeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Alpha' });
  assert.equal(added.count, 2);

  now += 40 * MIN;
  current = second;
  let summary = await feeds.refresh({ force: true });
  assert.equal(summary[0].count, 3);

  // Refreshing identical content again must not duplicate entries.
  now += 40 * MIN;
  summary = await feeds.refresh({ force: true });
  assert.equal(summary[0].count, 3);
  const list = feeds.items();
  assert.equal(list.length, 3);
  assert.deepEqual(new Set(list.map((i) => i.id)).size, 3);
  assert.deepEqual(
    list.map((i) => i.title),
    ['Three', 'Two', 'One']
  );
  assert.ok(list.every((i) => i.feed === 'Alpha' && i.feedId === added.id));
});

test('refresh error keeps old cached items, records feed.error, and clears it on recovery', async (t) => {
  const dir = tempDir(t);
  let now = NOW;
  let fail = false;
  const feeds = createFeeds({
    dir,
    clock: () => new Date(now),
    fetchImpl: async () => {
      if (fail) throw new Error('network down');
      return rssResponse(RSS_FIXTURE);
    }
  });
  const added = await feeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Alpha' });
  assert.equal(feeds.items().length, 3);

  now += 40 * MIN;
  fail = true;
  let summary = await feeds.refresh();
  assert.equal(summary[0].error, 'network down');
  assert.equal(summary[0].count, 3);
  assert.equal(summary[0].lastFetch, NOW, 'failed refresh leaves lastFetch at the last success');
  assert.equal(feeds.items().length, 3, 'old cached items survive a failed refresh');
  assert.equal(feeds.items()[0].title, 'No date');

  const persisted = JSON.parse(readFileSync(join(dir, 'feeds.json'), 'utf8'));
  assert.equal(persisted.feeds[0].error, 'network down');
  assert.equal(
    JSON.parse(readFileSync(join(dir, 'feeds-cache.json'), 'utf8')).feeds[added.id].items.length,
    3
  );

  // Recovery after the error clears it.
  now += 40 * MIN;
  fail = false;
  summary = await feeds.refresh();
  assert.equal(summary[0].error, null);
  assert.equal(summary[0].count, 3);
  assert.equal(summary[0].lastFetch, now);
  assert.equal(JSON.parse(readFileSync(join(dir, 'feeds.json'), 'utf8')).feeds[0].error, undefined);

  // An HTTP error on refresh behaves the same way: items kept, error recorded.
  const errDir = tempDir(t);
  let failHttp = false;
  const httpFeeds = createFeeds({
    dir: errDir,
    clock: () => new Date(now),
    fetchImpl: async () =>
      failHttp
        ? new Response('err', { status: 503, statusText: 'Unavailable' })
        : rssResponse(RSS_FIXTURE)
  });
  await httpFeeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Alpha' });
  now += 40 * MIN;
  failHttp = true;
  const httpSummary = await httpFeeds.refresh();
  assert.match(httpSummary[0].error, /503/);
  assert.equal(httpSummary[0].count, 3);
  assert.equal(httpFeeds.items().length, 3);
});

test('refresh handles ETag / 304 without dropping items', async (t) => {
  const dir = tempDir(t);
  let now = NOW;
  const seen = [];
  const feeds = createFeeds({
    dir,
    clock: () => new Date(now),
    fetchImpl: async (url, opts) => {
      seen.push(opts.headers);
      if (opts.headers['If-None-Match'] === '"v1"') return new Response(null, { status: 304 });
      return rssResponse(RSS_FIXTURE, { etag: '"v1"' });
    }
  });
  const added = await feeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Alpha' });
  const config = JSON.parse(readFileSync(join(dir, 'feeds.json'), 'utf8'));
  assert.equal(config.feeds[0].etag, '"v1"');

  now += 40 * MIN;
  const summary = await feeds.refresh();
  assert.equal(seen[1]['If-None-Match'], '"v1"');
  assert.deepEqual(summary[0], { id: added.id, name: 'Alpha', count: 3, error: null, lastFetch: now });
  assert.equal(feeds.items().length, 3);
});

test('Atom feed can be added and merged alongside RSS', async (t) => {
  const dir = tempDir(t);
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async (url) =>
      url.includes('atom') ? atomResponse(ATOM_FIXTURE) : rssResponse(RSS_FIXTURE)
  });
  await feeds.addFeed({ url: 'https://example.com/rss.xml', name: 'Blog' });
  await feeds.addFeed({ url: 'https://example.com/atom.xml', name: 'Atom' });
  const list = feeds.items();
  assert.equal(list.length, 5);
  // Newest is RSS "No date" (fallback NOW), then Atom Dec 21, RSS Dec 21 08:00, Atom Dec 20, RSS Dec 20 08:00.
  assert.equal(list[0].feed, 'Blog');
  assert.equal(list[1].title, 'Second Entry');
  assert.equal(list[1].feed, 'Atom');
  assert.ok(list.every((it, i) => i === 0 || list[i - 1].published >= it.published));
});

test('items filters by since and limit, and skips disabled feeds', async (t) => {
  const dir = tempDir(t);
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(RSS_FIXTURE)
  });
  await feeds.addFeed({ url: 'https://example.com/a.xml', name: 'A' });
  await feeds.addFeed({ url: 'https://example.com/b.xml', name: 'B' });
  assert.equal(feeds.items().length, 6);
  assert.equal(feeds.items({ limit: 2 }).length, 2);

  const cutoff = Date.parse('2026-12-21T00:00:00Z');
  const recent = feeds.items({ since: cutoff });
  // "No date" falls back to NOW per feed, plus one item dated Dec 21 08:00 per feed.
  assert.equal(recent.length, 4);
  assert.ok(recent.every((i) => i.published >= cutoff));
  assert.equal(feeds.items({ since: Date.parse('2027-01-01T00:00:00Z') }).length, 0);

  // Disable feed B in config and reload.
  const configPath = join(dir, 'feeds.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  config.feeds.find((f) => f.name === 'B').enabled = false;
  writeFileSync(configPath, JSON.stringify(config));
  const reloaded = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(RSS_FIXTURE)
  });
  const onlyA = reloaded.items({ limit: 50 });
  assert.equal(onlyA.length, 3);
  assert.ok(onlyA.every((i) => i.feed === 'A'));
});

test('search matches terms case-insensitively in title and summary with a limit', async (t) => {
  const dir = tempDir(t);
  const xml = rssFeed([
    rssItem({
      title: 'Node 26 Released',
      link: 'https://example.com/1',
      description: 'Faster streams &amp; new APIs',
      pubDate: 'Mon, 21 Dec 2026 08:00:00 GMT',
      guid: 's1'
    }),
    rssItem({
      title: 'Coffee Brewing Guide',
      link: 'https://example.com/2',
      description: 'Pour over in four minutes',
      pubDate: 'Sun, 20 Dec 2026 08:00:00 GMT',
      guid: 's2'
    }),
    rssItem({
      title: 'Streaming updates',
      link: 'https://example.com/3',
      description: 'Video streams everywhere',
      pubDate: 'Sat, 19 Dec 2026 08:00:00 GMT',
      guid: 's3'
    })
  ]);
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(xml)
  });
  await feeds.addFeed({ url: 'https://example.com/feed.xml', name: 'Mix' });

  assert.deepEqual(
    feeds.search('STREAMS').map((i) => i.title),
    ['Node 26 Released', 'Streaming updates']
  );
  assert.deepEqual(
    feeds.search('streams', { limit: 1 }).map((i) => i.title),
    ['Node 26 Released']
  );
  assert.deepEqual(
    feeds.search('streams faster').map((i) => i.title),
    ['Node 26 Released']
  );
  assert.deepEqual(
    feeds.search('coffee pour').map((i) => i.title),
    ['Coffee Brewing Guide']
  );
  assert.deepEqual(feeds.search('unrelated'), []);
  assert.deepEqual(feeds.search('   '), []);
  assert.deepEqual(feeds.search('streams', { limit: 0 }), []);
});

test('digestLine lists up to three newest items across feeds and stays within 300 chars', async (t) => {
  const dir = tempDir(t);
  const empty = createFeeds({ dir: tempDir(t), fetchImpl: async () => rssResponse(RSS_FIXTURE) });
  assert.equal(empty.digestLine(), '');

  const alpha = rssFeed([
    rssItem({
      title: 'Newest "Alpha" Story',
      link: 'https://example.com/a1',
      pubDate: 'Mon, 21 Dec 2026 08:00:00 GMT',
      guid: 'a1'
    }),
    rssItem({
      title: 'Third Story',
      link: 'https://example.com/a3',
      pubDate: 'Sat, 19 Dec 2026 08:00:00 GMT',
      guid: 'a3'
    })
  ]);
  const beta = rssFeed([
    rssItem({
      title: 'Second Story',
      link: 'https://example.com/b2',
      pubDate: 'Sun, 20 Dec 2026 08:00:00 GMT',
      guid: 'b2'
    }),
    rssItem({
      title: 'Fourth Story',
      link: 'https://example.com/b4',
      pubDate: 'Fri, 18 Dec 2026 08:00:00 GMT',
      guid: 'b4'
    })
  ]);
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async (url) => rssResponse(url.includes('alpha') ? alpha : beta)
  });
  await feeds.addFeed({ url: 'https://example.com/alpha.xml', name: 'Alpha' });
  await feeds.addFeed({ url: 'https://example.com/beta.xml', name: 'Beta' });
  assert.equal(
    feeds.digestLine(),
    'Feeds: "Newest \'Alpha\' Story" (Alpha), "Second Story" (Beta), "Third Story" (Alpha).'
  );

  // Long names/titles still fit the ~300 char cap.
  const longDir = tempDir(t);
  const longName = 'Very Long Feed Name '.repeat(5).trim();
  const longFeed = rssFeed([
    rssItem({
      title: 'A'.repeat(190),
      link: 'https://example.com/l1',
      pubDate: 'Mon, 21 Dec 2026 08:00:00 GMT',
      guid: 'l1'
    }),
    rssItem({
      title: 'B'.repeat(190),
      link: 'https://example.com/l2',
      pubDate: 'Sun, 20 Dec 2026 08:00:00 GMT',
      guid: 'l2'
    }),
    rssItem({
      title: 'C'.repeat(190),
      link: 'https://example.com/l3',
      pubDate: 'Sat, 19 Dec 2026 08:00:00 GMT',
      guid: 'l3'
    })
  ]);
  const longFeeds = createFeeds({
    dir: longDir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(longFeed)
  });
  await longFeeds.addFeed({ url: 'https://example.com/long.xml', name: longName });
  const line = longFeeds.digestLine();
  assert.ok(line.startsWith('Feeds: "'));
  assert.ok(line.endsWith('.'));
  assert.ok(line.length <= 300, `digest too long: ${line.length}`);
});

test('removeFeed deletes config entry and cached items and persists', async (t) => {
  const dir = tempDir(t);
  const feeds = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(RSS_FIXTURE)
  });
  const a = await feeds.addFeed({ url: 'https://example.com/a.xml', name: 'A' });
  const b = await feeds.addFeed({ url: 'https://example.com/b.xml', name: 'B' });
  assert.equal(feeds.removeFeed('missing'), false);
  assert.equal(feeds.removeFeed(a.id), true);
  assert.equal(feeds.removeFeed(a.id), false);
  assert.equal(feeds.items().length, 3);
  assert.ok(feeds.items().every((i) => i.feed === 'B'));

  const config = JSON.parse(readFileSync(join(dir, 'feeds.json'), 'utf8'));
  assert.deepEqual(
    config.feeds.map((f) => f.id),
    [b.id]
  );
  const cache = JSON.parse(readFileSync(join(dir, 'feeds-cache.json'), 'utf8'));
  assert.deepEqual(Object.keys(cache.feeds), [b.id]);
  assert.equal(feeds.search('No date').length, 1);

  const reloaded = createFeeds({
    dir,
    clock: () => new Date(NOW),
    fetchImpl: async () => rssResponse(RSS_FIXTURE)
  });
  assert.equal(reloaded.items().length, 3);
  assert.equal(reloaded.removeFeed(a.id), false);
});
