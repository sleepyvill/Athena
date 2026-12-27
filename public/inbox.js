export function inboxPanel(s, tools) {
  const { html, escape: esc, request, notify, icon } = tools;
  html(`<section id="inboxView">
    <form id="capAdd">
      <label for="capText">Quick note</label>
      <textarea id="capText" rows="2" maxlength="20000" placeholder="Write a note, or paste a link to save it."></textarea>
      <button class="primary wide" type="submit">${icon('plus')} Save to Inbox</button>
    </form>
    <label for="capSearch">Search</label>
    <input id="capSearch" type="search" placeholder="Search notes and links" autocomplete="off">
    <input id="capTag" type="search" placeholder="#hashtag filter" autocomplete="off" aria-label="Filter by hashtag">
    <div class="row"><small id="capCount">${s.inbox ?? 0} saved</small><button type="button" id="capExportMd">Export Markdown</button><button type="button" id="capExportJson">Export JSON</button></div>
    <div id="capList"></div>
    <section id="capTools">
      <div class="row"><strong>Recent copies</strong><button type="button" id="clearClips">Clear</button></div>
      <input id="clipSearch" type="search" placeholder="Search recent copies" autocomplete="off" aria-label="Search clipboard history">
      <div id="clipList"></div>
      <div class="row"><strong>Screen timeline</strong><button type="button" id="clearTimeline">Clear</button></div>
      <div class="timelineControls">
        <input id="timelineSearch" type="search" placeholder="Search saved captions" autocomplete="off" aria-label="Search saved screen captions">
        <select id="timelineRange" aria-label="Timeline range">
          <option value="2">Last 2h</option>
          <option value="24">Last 24h</option>
          <option value="168">Last 7 days</option>
        </select>
      </div>
      <div id="timelineList"></div>
    </section>
  </section>`);

  const list = document.querySelector('#capList');
  let timer;

  function draw(items) {
    if (!items.length) {
      list.innerHTML = '<p class="empty">Nothing saved yet. Say “note that …” or paste a link.</p>';
      return;
    }
    list.innerHTML = items
      .map((item) => {
        const when = new Date(item.created).toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit'
        });
        const body = item.snippet || item.preview || '';
        const link = item.url
          ? `<a class="wide" href="${esc(item.url)}" target="_blank" rel="noopener">${icon('arrow-up-right')} Open link</a>`
          : '';
        return `<article class="entry cap" data-id="${esc(item.id)}">
          <div class="entryLine"><div><strong>${esc(item.title || 'Note')}</strong><small>${esc(item.kind)} · ${when}</small></div>
          <button type="button" data-del="${esc(item.id)}" aria-label="Delete capture">${icon('trash-2')}</button></div>
          ${body ? `<p>${esc(body)}</p>` : ''}
          ${link}
        </article>`;
      })
      .join('');
  }

  let clipItems = [];
  async function loadClips() {
    const box = document.querySelector('#clipList');
    const q = document.querySelector('#clipSearch')?.value?.trim() || '';
    try {
      const res = await request('clipboard', q ? { action: 'search', q } : { action: 'list' });
      clipItems = (res.items || []).slice(0, 6);
      box.innerHTML = !res.enabled
        ? '<p class="empty">Clipboard history is off in Settings.</p>'
        : clipItems
            .map(
              (i, index) =>
                `<article class="entry cap"><div class="entryLine"><div><strong>${esc(i.text.slice(0, 120))}</strong><small>${new Date(i.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></div><button type="button" data-clip="${index}" aria-label="Save copied text to Inbox">${icon('plus')} Save</button></div></article>`
            )
            .join('') || `<p class="empty">${q ? 'No recent copies match that.' : 'No recent copies.'}</p>`;
    } catch (e) {
      box.innerHTML = '';
    }
  }
  document.querySelector('#clipList').onclick = async (e) => {
    const button = e.target.closest('button[data-clip]');
    if (!button) return;
    const item = clipItems[Number(button.dataset.clip)];
    if (!item) return;
    const text = String(item.text || '').trim();
    if (!text) return;
    button.disabled = true;
    try {
      const isLink = /^https?:\/\/\S+$/i.test(text);
      await request(
        'capture',
        isLink ? { action: 'add', kind: 'link', url: text } : { action: 'add', kind: 'note', text }
      );
      notify('Saved to Inbox.');
      await load();
    } catch (err) {
      notify(err.message);
    } finally {
      button.disabled = false;
    }
  };

  async function loadTimeline() {
    const box = document.querySelector('#timelineList');
    const q = document.querySelector('#timelineSearch').value.trim();
    const hours = Number(document.querySelector('#timelineRange').value) || 2;
    try {
      const res = q
        ? await request('timeline', { action: 'search', q, limit: 20 })
        : await request('timeline', { action: 'recent', since: Date.now() - hours * 3600000, limit: 20 });
      box.innerHTML =
        (res.items || [])
          .map(
            (r) =>
              `<article class="entry cap"><div class="entryLine"><div><strong>${esc(r.text.slice(0, 160))}</strong><small>${new Date(r.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></div></div></article>`
          )
          .join('') ||
        (q
          ? '<p class="empty">No saved captions match that.</p>'
          : '<p class="empty">No saved captions in this range. Turn on Remember screen captions in Settings while sharing.</p>');
    } catch {
      box.innerHTML = '';
    }
  }

  async function load(q = '', tag = '') {
    try {
      const result = await request(
        'capture',
        q || tag ? { action: 'search', q, tag, limit: 50 } : { action: 'list', limit: 50 }
      );
      draw(result.items || []);
    } catch (e) {
      notify(e.message);
    }
  }
  const currentQuery = () => document.querySelector('#capSearch').value.trim();
  const currentTag = () => document.querySelector('#capTag').value.trim();
  function downloadText(filename, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function toMarkdown(items, q, tag) {
    const head =
      '# Athena Inbox\n\nExported ' +
      new Date().toISOString() +
      ' · ' +
      items.length +
      ' item' +
      (items.length === 1 ? '' : 's') +
      (q ? ' · search “' + q + '”' : '') +
      (tag ? ' · tag #' + tag.replace(/^#+/, '') : '') +
      '\n';
    const blocks = items.map((item) => {
      const meta = [];
      if (item.kind) meta.push('- kind: ' + item.kind);
      if (item.created) meta.push('- created: ' + new Date(item.created).toISOString());
      if (item.tags) {
        const tags = item.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => '#' + t)
          .join(' ');
        if (tags) meta.push('- tags: ' + tags);
      }
      if (item.url) meta.push('- url: ' + item.url);
      return '## ' + (item.title || 'Note') + '\n' + meta.join('\n') + (item.body ? '\n\n' + item.body : '');
    });
    return head + (blocks.length ? '\n' + blocks.join('\n\n') + '\n' : '');
  }
  async function exportInbox(format) {
    try {
      const q = currentQuery();
      const tag = currentTag();
      const result = await request('capture', { action: 'export', q, tag, limit: 500 });
      const items = (result.items || []).map(({ id, kind, title, body, url, tags, created, source }) => ({
        id,
        kind,
        title,
        body,
        url,
        tags,
        created,
        source
      }));
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'md') {
        downloadText('athena-inbox-' + stamp + '.md', toMarkdown(items, q, tag), 'text/markdown');
      } else {
        downloadText(
          'athena-inbox-' + stamp + '.json',
          JSON.stringify({ exportedAt: new Date().toISOString(), count: items.length, filter: { q, tag }, items }, null, 2),
          'application/json'
        );
      }
      notify('Exported ' + items.length + ' item' + (items.length === 1 ? '' : 's') + '.');
    } catch (err) {
      notify(err.message);
    }
  }
  document.querySelector('#capExportMd').onclick = () => exportInbox('md');
  document.querySelector('#capExportJson').onclick = () => exportInbox('json');
  let clipTimer;
  document.querySelector('#clipSearch').oninput = () => {
    clearTimeout(clipTimer);
    clipTimer = setTimeout(loadClips, 180);
  };
  document.querySelector('#clearClips').onclick = async () => {
    try {
      await request('clipboard', { action: 'clear' });
      await loadClips();
    } catch (err) {
      notify(err.message);
    }
  };
  document.querySelector('#clearTimeline').onclick = async () => {
    if (!confirm('Clear the local screen-caption timeline?')) return;
    try {
      await request('timeline', { action: 'clear' });
      await loadTimeline();
    } catch (err) {
      notify(err.message);
    }
  };

  document.querySelector('#capAdd').onsubmit = async (e) => {
    e.preventDefault();
    const field = document.querySelector('#capText');
    const text = field.value.trim();
    if (!text) return;
    const isLink = /^https?:\/\/\S+$/i.test(text);
    try {
      await request('capture', isLink ? { action: 'add', kind: 'link', url: text } : { action: 'add', kind: 'note', text });
      field.value = '';
      document.querySelector('#capSearch').value = '';
      document.querySelector('#capTag').value = '';
      await load();
      notify('Saved.');
    } catch (err) {
      notify(err.message);
    }
  };

  const reFilter = () => {
    clearTimeout(timer);
    timer = setTimeout(() => load(currentQuery(), currentTag()), 220);
  };
  document.querySelector('#capSearch').oninput = reFilter;
  document.querySelector('#capTag').oninput = reFilter;

  list.onclick = async (e) => {
    const button = e.target.closest('button[data-del]');
    if (!button) return;
    if (!confirm('Delete this saved item?')) return;
    try {
      await request('capture', { action: 'delete', id: button.dataset.del });
      await load(currentQuery(), currentTag());
    } catch (err) {
      notify(err.message);
    }
  };

  load();
  loadClips();
  loadTimeline();
  let tlTimer;
  document.querySelector('#timelineSearch').oninput = () => {
    clearTimeout(tlTimer);
    tlTimer = setTimeout(loadTimeline, 220);
  };
  document.querySelector('#timelineRange').onchange = () => loadTimeline();
}
