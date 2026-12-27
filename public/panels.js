import { shortcuts } from './shortcuts.js';
import { conversation, reader } from './conversation.js';
import { personalPanel } from './insights.js';
import { setMotion } from './stage.js';
import { inboxPanel } from './inbox.js';
import { pushStatus, enablePush, disablePush, enrollSpeaker } from './settings-extra.js';
import { nativeSpeechAvailable } from './onspeech.js';
const escape = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const option = (value, label, current) =>
  '<option value="' +
  escape(value) +
  '" ' +
  (current === value ? 'selected' : '') +
  '>' +
  escape(label) +
  '</option>';
const field = (label, name, value = '', type = 'text', attrs = 'required') =>
  '<label for="f-' +
  name +
  '">' +
  label +
  '</label><input id="f-' +
  name +
  '" name="' +
  name +
  '" type="' +
  type +
  '" value="' +
  escape(value) +
  '" ' +
  attrs +
  '>';
const check = (label, id, on) =>
  '<label><input type="checkbox" id="' + id + '" ' + (on ? 'checked' : '') + '>' + label + '</label>';
const titles = {
  today: 'Today',
  inbox: 'Inbox',
  quick: 'Quick controls',
  reader: 'Reply',
  settings: 'Settings',
  calibration: 'Voice calibration',
  history: 'Conversation',
  memory: 'Memory',
  insights: 'Insights',
  learning: 'Learning',
  devices: 'Devices',
  add: 'Connect a device',
  model: 'Choose a model',
  pair: 'Pair with Athena',
  unlock: 'Open Athena',
  camera: 'Screen & camera',
  screen: 'Screen & camera',
  connect: 'Connect',
  sync: 'Phone sync'
};
export function renderPanel(name, s, ui) {
  const { $, icon, request, open, close, notify, refresh, login, awareness, preview, submit } = ui;
  $('#title').textContent = titles[name];
  const target = $('#panel');
  const changePC = /AthenaCompanion\//.test(navigator.userAgent)
    ? '<a class="wide changePC" href="athena-setup://change">Change PC</a>'
    : '';
  const html = (content) => (target.innerHTML = content);
  const run = (fn) => async (e) => {
    e.preventDefault();
    const button = e.submitter || e.currentTarget;
    button.disabled = true;
    try {
      await fn(e);
    } catch (error) {
      notify(error.message);
    } finally {
      button.disabled = false;
    }
  };
  const form = (selector, fn) =>
    ($(selector).onsubmit = run((e) => fn(Object.fromEntries(new FormData(e.target)))));
  const click = (selector, fn) => ($(selector).onclick = run(fn));
  const wide = (id, label, primary = true) =>
    `<button id="${id}" class="wide ${primary ? 'primary' : ''}">${label}</button>`;
  const save = async (op, body, back) => {
    await request(op, body);
    await refresh(true);
    if (back) open(back);
    else close();
  };
  if (name === 'unlock' || name === 'pair') {
    const phone = name === 'pair';
    html(`<p>${phone ? 'On your PC, open Devices → Phone sync and create a pairing code. This phone will see shared memories and chat history.' : 'Open the Athena launcher on this PC to connect automatically. You can also enter the private key from .local/owner.key.'}</p>
      <form id="login">${phone ? field('Device name', 'label', 'My phone') : ''}
      ${field(phone ? 'Pairing code' : 'Desktop key', 'code', '', 'password', phone ? 'required inputmode="numeric" maxlength="8"' : 'required autocomplete="off"')}
      ${wide('connect', 'Connect')}</form>${phone ? changePC : ''}`);
    form('#login', async (body) => login(phone ? (await request('pair', body)).key : body.code.trim()));
    return;
  }
  const tools = { ...ui, html, escape, click, save };
  if (name === 'today') return ui.today.panel(tools);
  if (name === 'inbox') {
    if (s.owner) return inboxPanel(s, tools);
    html('<p>Inbox lives on the host PC.</p>');
    return;
  }
  if (name === 'quick') return shortcuts(s, tools);
  if (name === 'reader') return reader(ui.turn, tools);
  if (name === 'history') return conversation(s, tools);
  const p = s.profile;
  const personal = () => personalPanel(name, s, { ...ui, html, save, click, form, escape });
  if (name === 'learning' || name === 'insights') {
    if (s.owner) personal();
    return;
  }
  if (name === 'calibration') {
    html(`<p>Keep your usual background sounds on. Pause while Athena learns the room noise, then say “Hey Athena” once at each of the three prompts.</p>
      <section id="voiceTrainer">
        <div id="calProgress" aria-label="Calibration progress"><i></i><i></i><i></i></div>
        <h3 id="calPrompt" role="status">Ready to calibrate</h3>
        <meter id="calVolume" min="0" max="1" value="0" aria-label="Microphone level"></meter>
        <p id="calCount">0 of 3 samples</p>
      </section>
      ${wide('recordVoice', icon('mic') + ' Start calibration')}
      ${wide('calBack', 'Back to settings', false)}
      <p>Only a sound pattern for “Hey Athena” is saved in this browser. Recordings are discarded. It helps with pronunciation and volume. It cannot verify identity or prevent someone else from waking Athena.</p>
      ${ui.calibrated() ? wide('forgetVoice', 'Delete calibration', false) : ''}`);
    click('#calBack', () => open('settings'));
    if ($('#forgetVoice'))
      click('#forgetVoice', () => {
        ui.forgetVoice();
        open('settings');
        notify('Voice pattern deleted.');
      });
    click('#recordVoice', async () => {
      const signal = ui.panelSignal;
      const prompt = $('#calPrompt'),
        count = $('#calCount'),
        meter = $('#calVolume'),
        button = $('#recordVoice');
      const steps = [...$('#calProgress').children];
      function show(message, n, volume) {
        if (prompt.textContent !== message) prompt.textContent = message;
        const label = n + ' of 3 samples';
        if (count.textContent !== label) count.textContent = label;
        steps.forEach((el, i) => el.classList.toggle('done', i < n));
        meter.value = Math.min(1, volume * 8);
      }
      show('Opening microphone…', 0, 0);
      button.hidden = true;
      if ($('#forgetVoice')) $('#forgetVoice').hidden = true;
      $('#calBack').textContent = 'Cancel calibration';
      try {
        if (!(await ui.calibrate(signal, show)) || signal.aborted) return;
        show('Voice calibrated', 3, 0);
        $('#calBack').textContent = 'Back to settings';
        button.hidden = false;
        const enable = !['on', 'elsewhere', 'starting'].includes(ui.wakeStatus());
        button.textContent = enable ? 'Enable “Hey Athena”' : 'Done';
        button.onclick = () => {
          if (enable) ui.toggleWake();
          close();
        };
      } catch (e) {
        if (signal.aborted) return;
        show('Couldn’t finish calibration', 0, 0);
        button.hidden = false;
        button.textContent = 'Try again';
        if ($('#forgetVoice')) $('#forgetVoice').hidden = false;
        $('#calBack').textContent = 'Back to settings';
        notify(e.message);
      }
    });
    return;
  }
  if (name === 'settings') {
    html(`<button class="wide" id="modelPage">${icon('cpu')}${escape(s.config.model)}${icon('chevron-right')}</button>
      ${wide('sharingPage', icon('eye') + ' Screen & camera' + icon('chevron-right'), false)}
      ${s.owner ? wide('learningPage', icon('brain') + ' Learning preferences' + icon('chevron-right'), false) : ''}
      <label for="settingsFilter">Filter settings</label>
      <input id="settingsFilter" type="search" placeholder="Type to filter sections (e.g. vault, feeds, timeline)" autocomplete="off">
      <small id="settingsFilterStatus" role="status" aria-live="polite"></small>
      <h3>Voice & conversation</h3>
      ${
        s.engines.wake && s.engines.hearing
          ? check(
              'Listen for “Athena” or “Hey Athena”',
              'wakeSetting',
              ['on', 'elsewhere', 'starting'].includes(ui.wakeStatus())
            ) +
            '<p>Uses this microphone while Athena is open, including in the background. Short speech samples go to your PC for wake detection. Anyone nearby can wake Athena. Tap the green button on Home to stop.</p>'
          : '<p>Run npm run setup on the PC to add wake detection.</p>'
      }
      ${s.engines.hearing ? wide('calibrateVoice', icon('audio-lines') + (ui.calibrated() ? ' Voice calibrated · Manage' : ' Calibrate my voice'), false) : ''}
      ${check('Keep listening after each reply', 'handsfree', localStorage.handsfree !== 'no')}
      ${check('Interrupt Athena by speaking', 'bargeIn', localStorage.bargeIn !== 'no')}
      ${nativeSpeechAvailable() ? check('On-device speech recognition on this iPhone (Apple model)', 'onDeviceSpeech', localStorage.onDeviceSpeech !== 'no') : ''}
      <div id="followSettings" ${localStorage.handsfree === 'no' ? 'hidden' : ''}>
        <label for="followSeconds">Wait for your next question</label>
        <select id="followSeconds">${[8, 20, 60, 120].map((seconds) => option(seconds, seconds < 60 ? seconds + ' seconds' : seconds === 60 ? '1 minute' : '2 minutes', ui.followSeconds())).join('')}</select>
        <p>After a voice reply, speak without saying Athena again. Nearby voices can also count as questions. Say “That’s all” to return to standby or “Stop listening” to turn off the microphone. Leaving the tab ends follow-ups.</p>
      </div>
      <button id="audioDevices" class="wide">${icon('headphones')} Choose audio devices</button>
      <div id="audioMenus"></div>
      <form id="preferences">
        <label for="voice">Feminine voice</label>
        <select id="voice" name="voice">${[
          [3, 'Heart · Warm'],
          [1, 'Aoede · Composed'],
          [2, 'Bella · Gentle'],
          [20, 'Alice · British']
        ]
          .map(([v, l]) => option(v, l, p.voice))
          .join('')}</select>
        <label for="speed">Speaking speed</label>
        <select id="speed" name="speed">${[0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.2].map((v) => option(v, v + '×', p.speed)).join('')}</select>
        <button type="button" id="preview" class="wide">${icon('play')} Preview voice</button>
        ${
          s.owner
            ? field('Your name', 'name', p.name, 'text', 'maxlength="36" placeholder="Optional"') +
              '<section id="breakOptions"><h3>Break reminders</h3>' +
              check('Automatic breaks on this PC', 'autoBreaks', p.breaks !== false) +
              '<small id="focusNow"></small><p>Counts time in the focused app and uses shared views when available. No list of games needed. Five minutes away resets the timer.</p>' +
              field(
                'Minutes between reminders',
                'minutes',
                p.minutes,
                'number',
                'required min="1" max="480"'
              ) +
              check('Only count gaming', 'gamesOnly', p.gamesOnly) +
              check('Silent reactions while sharing screen', 'pallasReactions', p.pallasReactions === true) +
              check('Remember clipboard history on this PC', 'clipboardHistory', p.clipboardHistory === true) +
              check('Remember screen captions while sharing (local timeline)', 'screenTimeline', p.screenTimeline === true) +
              check('Ambient capture: keyframe + OCR while desktop sharing is on', 'ambientCapture', p.ambientCapture === true) +
              field('Keep screen timeline for days (0 = keep up to 5000 rows)', 'timelineDays', p.timelineDays ?? 0, 'number', 'min="0" max="90"') +
              check('House Almanac (Home Assistant state notes every 2 minutes)', 'almanac', p.almanac === true) +
              field('Morning brief time (HH:MM, empty = off)', 'briefAt', p.briefAt || '', 'text', 'maxlength="5" placeholder="07:30"') +
              '<details><summary>Recognize additional games</summary>' +
              field(
                'Game or process names, separated by commas',
                'games',
                p.games,
                'text',
                'maxlength="499"'
              ) +
              '</details></section>' +
              wide('save', 'Save settings')
            : ''
        }
      </form>
      ${s.owner ? '' : '<p>Save shared voice preferences on your PC.</p>'}
      <h3>Notifications</h3>
      <div class="row"><span id="pushState">Checking…</span><button type="button" id="pushToggle">Enable</button></div>
      ${s.owner ? '<button type="button" id="testPush" class="wide">Send test notification</button><small id="pushTestStatus" role="status"></small>' : ''}
      <p>Web Push for this browser or installed app; ntfy is used when <code>NTFY_URL</code> and <code>NTFY_TOPIC</code> are set in <code>.local/.env</code>.</p>
      ${
        s.owner
          ? `<h3>Weather</h3>
        <label for="weatherPlace">Place</label>
        <input id="weatherPlace" type="text" maxlength="80" placeholder="City" value="${escape(s.weatherPlace?.place || '')}">
        <button type="button" id="saveWeather" class="wide">${icon('cloud')} Save weather location</button>
        <p>${s.weather ? escape(`${s.weather.temp}°C, ${s.weather.description}`) : 'Uses Open-Meteo (CC BY 4.0). Coordinates are rounded before leaving the PC.'}</p>
        <h3>Calendar feeds</h3>
        <div id="calFeeds">${
          (s.calendarFeeds || [])
            .map(
              (f) =>
                `<div class="row">${escape(f.name)}<small>${f.count ?? 0} events${f.error ? ' · ' + escape(f.error) : ''}</small><button type="button" data-removefeed="${escape(f.id)}" aria-label="Remove ${escape(f.name)}">${icon('x')}</button></div>`
            )
            .join('') || '<p>No calendars yet.</p>'
        }</div>
        <label for="feedName">Calendar name</label><input id="feedName" placeholder="Work">
        <label for="feedUrl">ICS URL</label><input id="feedUrl" placeholder="https://…/calendar.ics">
        <button type="button" id="addFeed" class="wide">${icon('calendar-plus')} Add calendar feed</button>
        <h3>Dictation</h3>
        <p>${
          s.dictation?.canDictate
            ? 'Bind a desktop key to <code>node scripts/dictate.js</code>. ' +
              (s.dictation.canInsert
                ? 'Typing method: ' + escape(s.dictation.injection) + '.'
                : 'No typing backend — text will be copied. Press Ctrl+V.')
            : 'Install parecord and wl-copy to enable dictation.'
        }</p>
        <h3>Skills</h3>
        <div id="skillList">${
          (s.skills || [])
            .map(
              (sk) =>
                `<div class="row"><div><strong>${escape(sk.name)}</strong><small>${escape((sk.phrases || []).join(' · '))}${sk.schedule ? ' · daily ' + escape(sk.schedule) : ''}${sk.errors?.length ? ' · ' + escape(sk.errors.join(' ')) : ''}</small></div><select data-skillmode="${escape(sk.slug)}" aria-label="Mode for ${escape(sk.name)}"><option value="inherit"${sk.mode === 'inherit' ? ' selected' : ''}>Use scopes</option><option value="ask"${sk.mode === 'ask' ? ' selected' : ''}>Ask first</option><option value="off"${sk.mode === 'off' ? ' selected' : ''}>Off</option></select></div>`
            )
            .join('') || '<p>Add a folder with skill.json under .local/skills.</p>'
        }</div>
        <button type="button" id="reloadSkills" class="wide">${icon('refresh-cw')} Reload skills</button>
        <h3>MCP server</h3>
        <p>Local endpoint <code>http://127.0.0.1:47831/mcp</code> (loopback only). Clients authenticate with the bearer key in <code>.local/mcp.key</code>. Exposes Today, memory, Inbox, loops, weather, calendar, device list, skill list and diagnostics tools.</p>
        <button type="button" id="rotateMcpKey" class="wide">${icon('refresh-cw')} Rotate MCP key</button>
        <small id="mcpKeyStatus" role="status"></small>
        <h3>Watchtower</h3>
        <div class="row"><label><input type="checkbox" id="proactiveOn" ${s.proactive?.enabled !== false ? 'checked' : ''}> Proactive pushes</label></div>
        <label for="quietStart">Quiet from</label><input id="quietStart" type="time" value="${escape(s.proactive?.quietStart || '22:00')}">
        <label for="quietEnd">Quiet until</label><input id="quietEnd" type="time" value="${escape(s.proactive?.quietEnd || '07:00')}">
        <button type="button" id="saveProactive" class="wide">${icon('shield-check')} Save watchtower</button>
        <p>Non-urgent pushes obey quiet hours, a ${s.proactive?.minGapMin ?? 10}-minute gap and daily budgets. Three ignored items mute that category for 24h.</p>
        <p>${s.dnd?.active ? 'Quiet mode on until ' + escape(new Date(s.dnd.until).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })) : 'Quiet mode off'}</p>
        <label for="dndMinutes">Quiet mode minutes</label>
        <input id="dndMinutes" type="number" min="1" max="1440" value="60">
        <button type="button" id="saveDnd" class="wide">${icon('bell')} Quiet mode on</button>
        <button type="button" id="clearDnd" class="wide">Quiet mode off</button>
        <h3>Action receipts</h3>
        <p>${escape(`${s.receiptsSummary?.total ?? 0} recorded · ${s.receiptsSummary?.ok ?? 0} ok · ${s.receiptsSummary?.failed ?? 0} failed`)}</p>
        <button type="button" id="downloadReceipts" class="wide">${icon('shield-check')} Download receipts (NDJSON)</button>
        <h3>Settings snapshot</h3>
        <p>Preferences, aliases, groups, watchwords, skill modes and routine names as JSON. Never includes keys, tokens, URLs or content. Import restores profile preferences, aliases, watchwords and skill overrides after a preview; devices, groups, routines and model are not imported.</p>
        <button type="button" id="downloadSnapshot" class="wide">${icon('save')} Download settings snapshot (JSON)</button>
        <label for="snapshotFile">Import settings snapshot (preview first)</label>
        <input id="snapshotFile" type="file" accept=".json,application/json">
        <button type="button" id="importSnapshot" class="wide">${icon('save')} Preview &amp; import snapshot</button>
        <small id="snapshotStatus" role="status"></small>
        <h3>MCP client</h3>
        <div id="mcpServerList">${
          (s.mcpServers || [])
            .map(
              (srv) =>
                `<div class="row">${escape(srv.name)}<small>${escape(srv.url)}</small><button type="button" data-removemcp="${escape(srv.id)}" aria-label="Remove ${escape(srv.name)}">${icon('x')}</button></div>`
            )
            .join('') || '<p>No MCP servers configured.</p>'
        }</div>
        <label for="mcpName">Server name</label><input id="mcpName" maxlength="40" placeholder="Local tools">
        <label for="mcpUrl">Server URL</label><input id="mcpUrl" placeholder="http://127.0.0.1:3000/mcp">
        <label for="mcpToken">Bearer token (optional)</label><input id="mcpToken" type="password" autocomplete="off">
        <button type="button" id="addMcpServer" class="wide">${icon('plus')} Add MCP server</button>
        <button type="button" id="testMcpServer" class="wide">Test connection (not saved)</button>
        <small id="mcpTestStatus" role="status"></small>
        <h3>Voiceprints</h3>
        <p>Record 3 seconds of speech to identify a household member on voice turns. Audio is discarded after the embedding is computed.</p>
        <div id="speakerList">${
          (s.speakers || [])
            .map(
              (sp) =>
                `<div class="row">${escape(sp.name)}<small>${sp.samples} sample${sp.samples === 1 ? '' : 's'}</small><button type="button" data-removespeaker="${escape(sp.id)}" aria-label="Remove ${escape(sp.name)}">${icon('x')}</button></div>`
            )
            .join('') || '<p>No voiceprints enrolled.</p>'
        }</div>
        <label for="speakerName">Speaker name</label><input id="speakerName" maxlength="40" placeholder="Your name">
        <button type="button" id="recordSpeaker" class="wide">${icon('mic')} Record voiceprint (3 s)</button>
        <small id="speakerStatus"></small>
        <h3>Feeds</h3>
        <div id="feedList">${
          (s.feedList || [])
            .map((f) => {
              const when = f.lastFetch
                ? new Date(f.lastFetch).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit'
                  })
                : 'never refreshed';
              return `<div class="row"><div><strong>${escape(f.name)}</strong><small>${f.count ?? 0} items · ${escape(when)}${
                f.error ? ' · ' + escape(String(f.error).slice(0, 120)) : ''
              }</small></div><button type="button" data-removefeed="${escape(f.id)}" aria-label="Remove ${escape(f.name)}">${icon('x')}</button></div>`;
            })
            .join('') || '<p>No feeds yet.</p>'
        }</div>
        <label for="feedUrl">RSS or Atom URL</label><input id="feedUrl" placeholder="https://example.com/feed.xml">
        <button type="button" id="addFeedRss" class="wide">${icon('plus')} Add feed</button>
        <button type="button" id="refreshFeeds" class="wide">${icon('refresh-cw')} Refresh feeds now</button>
        <div class="row"><strong>Latest items</strong></div>
        <div id="feedLatest">${
          (s.feeds || [])
            .map((f, i) => {
              const when = f.published
                ? new Date(f.published).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                : '';
              return `<div class="row"><div><strong>${escape(f.title || '(untitled)')}</strong><small>${escape(f.feed || '')}${when ? ' · ' + escape(when) : ''}</small></div><button type="button" data-savefeed="${i}" aria-label="Save ${escape(f.title || 'item')} to Inbox">${icon('plus')} Save</button></div>`;
            })
            .join('') || '<p>No feed items yet.</p>'
        }</div>
        <p>Ambient capture: ${s.ambient?.running ? escape(s.ambient.count + ' keyframes saved, running') : 'off or waiting for desktop sharing'}.</p>
        <h3>Import notes</h3>
        <label for="docPath">Folder of Markdown or text notes</label>
        <input id="docPath" placeholder="~/Documents/notes" maxlength="300">
        <button type="button" id="importDocs" class="wide">${icon('folder')} Import notes to Inbox</button>
        <p>Imports up to 200 files (≤512 KB each, 6 folders deep), skipping hidden files, duplicates and binaries. Imported text becomes searchable in Inbox and “Search notes for …”.</p>
        <h3>Watchwords</h3>
        <div id="watchwordList">${
          (s.watchwords || [])
            .map(
              (w) =>
                `<div class="row">“${escape(w.keyword)}”<button type="button" data-removewatch="${escape(w.id)}" aria-label="Stop watching for ${escape(w.keyword)}">${icon('x')}</button></div>`
            )
            .join('') || '<p>No active watchwords.</p>'
        }</div>
        <p>${(s.watchHits || []).length ? 'Recent hits: ' + escape((s.watchHits || []).map((h) => h.keyword).join(', ')) : 'No watchword hits yet.'}</p>
        <label for="watchInput">Watch screen for</label><input id="watchInput" maxlength="60" placeholder="deploy failed">
        <button type="button" id="addWatch" class="wide">${icon('eye')} Add watchword</button>
        <h3>Acorns</h3>
        <div id="acornSettingsList">${
          (s.acorns || [])
            .filter((a) => a.state !== 'opened')
            .map(
              (a) =>
                `<div class="row"><div><strong>${a.state === 'released' ? escape((a.preview || 'Ready to dig').slice(0, 80)) : 'Sealed acorn'}</strong><small>${escape(
                  a.condition?.type === 'date'
                    ? 'until ' + new Date(a.condition.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                    : a.condition?.type === 'phrase'
                      ? 'when you say “' + a.condition.phrase + '”'
                      : a.condition?.type === 'loop'
                        ? 'when “' + a.condition.keyword + '” closes'
                        : 'sealed'
                )}</small></div>${a.state === 'released' ? `<button type="button" data-digacorn="${escape(a.id)}">Dig</button>` : ''}<button type="button" data-removeacorn="${escape(a.id)}" aria-label="Remove acorn">${icon('x')}</button></div>`
            )
            .join('') || '<p>Nothing buried.</p>'
        }</div>
        <label for="acornText">Acorn note</label><input id="acornText" maxlength="1000" placeholder="A note for later">
        <label for="acornDays">Days until it surfaces</label><input id="acornDays" type="number" min="1" max="365" value="3">
        <button type="button" id="addAcorn" class="wide">${icon('plus')} Bury acorn</button>
        <h3>Obsidian / Markdown vault</h3>
        <p>Mirror memories, Inbox notes, journal, notebook, letters and skill notes into <code>&lt;vault&gt;/Athena/</code>. Athena only writes there and never deletes existing files.</p>
        <label for="vaultPath">Vault folder</label><input id="vaultPath" maxlength="300" placeholder="~/Documents/Obsidian" value="${escape(s.vault?.path || '')}">
        ${check('Auto-export once a day while the host runs', 'vaultAuto', s.vault?.auto === true)}
        <button type="button" id="saveVault" class="wide">${icon('folder')} Save vault path</button>
        <button type="button" id="exportVault" class="wide">${icon('arrow-up-right')} Export to vault now</button>
        <p id="vaultLast">${s.vault?.lastExport ? 'Last export: ' + escape(new Date(s.vault.lastExport).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + ' · ' + escape(String(s.vault.lastCount ?? 0)) + ' files' : 'No export yet.'}</p>
        <h3>Speech dictionary</h3>
        <p>Whole-phrase aliases applied to recognized or typed text before commands and chat. “alias new york to New York City”.</p>
        <div id="aliasList">${
          (s.aliases || [])
            .map(
              (a) =>
                `<div class="row">“${escape(a.from)}” → “${escape(a.to)}”<button type="button" data-removealias="${escape(a.id)}" aria-label="Remove alias">${icon('x')}</button></div>`
            )
            .join('') || '<p>No aliases yet.</p>'
        }</div>
        <label for="aliasFrom">When speech sounds like</label><input id="aliasFrom" maxlength="80" placeholder="new york">
        <label for="aliasTo">Replace with</label><input id="aliasTo" maxlength="80" placeholder="New York City">
        <button type="button" id="addAlias" class="wide">${icon('plus')} Add alias</button>
        <h3>Device groups</h3>
        <p>One command for several devices: “turn off office”, “dim desk lights to 40 percent”. Group names cannot match a device name.</p>
        <div id="groupList">${
          (s.groups || [])
            .map((g) => {
              const memberIds = g.deviceIds || [];
              const names = memberIds
                .map((did) => (s.devices || []).find((d) => d.id === did)?.name)
                .filter(Boolean)
                .join(', ');
              const chips = memberIds
                .map((did) => {
                  const dev = (s.devices || []).find((d) => d.id === did);
                  return dev
                    ? `<button type="button" data-rmgroupdev="${escape(g.id)}|${escape(did)}" aria-label="Remove ${escape(dev.name)} from ${escape(g.name)}">${escape(dev.name)} ${icon('x')}</button>`
                    : '';
                })
                .filter(Boolean)
                .join(' ');
              const options = (s.devices || []).filter((d) => !memberIds.includes(d.id));
              return `<div class="row"><div><strong>${escape(g.name)}</strong><small>${escape(names || 'no available devices')}</small><div class="groupChips">${chips || ''}</div></div>${
                options.length
                  ? `<select data-addgroup="${escape(g.id)}" aria-label="Add device to ${escape(g.name)}"><option value="">Add device…</option>${options
                      .map((d) => `<option value="${escape(d.id)}">${escape(d.name)}</option>`)
                      .join('')}</select>`
                  : ''
              }<button type="button" data-removegroup="${escape(g.id)}" aria-label="Remove group">${icon('x')}</button></div>`;
            })
            .join('') || '<p>No device groups yet.</p>'
        }</div>
        <label for="groupName">Group name</label><input id="groupName" maxlength="40" placeholder="Office">
        <label for="groupDevices">Device names (comma separated)</label><input id="groupDevices" maxlength="300" placeholder="Desk lamp, Floor lamp">
        <button type="button" id="addGroup" class="wide">${icon('plus')} Add group</button>
        <h3>Home Assistant discovery</h3>
        <p>Reads entity names once from <code>/api/states</code> with your token. Nothing is saved until you choose Add.</p>
        <label for="haUrl">Home Assistant URL</label><input id="haUrl" maxlength="300" placeholder="http://192.168.1.20:8123">
        <label for="haToken">Long-lived token</label><input id="haToken" type="password" autocomplete="off">
        <button type="button" id="discoverHa" class="wide">${icon('search')} Discover lights &amp; switches</button>
        <div id="haResults"></div>`
          : ''
      }
      <h3>Animation</h3>
      <button type="button" id="overlayBtn" class="wide">${icon('monitor')} Floating overlay</button>
      <p>Pins a small Athena companion above other windows in Chromium-based browsers. Shows the live face, voice mouth movement and the current status line.</p>
      <label for="fps">Frame rate on this device</label>
      <select id="fps">${[
        [60, 'Smooth · 60 fps'],
        [90, 'High refresh · 90 fps'],
        [30, 'Battery saver · 30 fps']
      ]
        .map(([value, label]) => option(value, label, Number(localStorage.athenaFps) || 60))
        .join('')}</select>
      <p>Uses your display’s refresh rate up to this limit. Reduced motion follows the system setting.</p>
      <h3>Self-check</h3>
      <button type="button" id="runSelfCheck" class="wide">${icon('shield-check')} Run self-check</button>
      <div id="selfCheckResult" role="status"></div>
      <h3>Local engines</h3>
      ${Object.entries({
        chat: 'Qwen3 · conversation',
        hearing: s.engines.parakeet
          ? 'Parakeet · English microphone'
          : s.engines.parakeet === false
            ? 'Whisper · English microphone'
            : 'Local English microphone',
        speech: 'Kokoro · speech',
        vision: 'SmolVLM · vision'
      })
        .map(
          ([k, v]) =>
            '<div class="row">' +
            v +
            '<small>' +
            (s.engines[k] ? 'Installed' : 'Missing') +
            '</small></div>'
        )
        .join('')}
      <p>Audio and image processing runs on the host PC. The system sound output controls where you hear Athena.</p>
      ${wide('logout', icon('lock') + ' Lock this browser', false)}${changePC}
      ${s.owner ? wide('quit', icon('power') + ' Quit Athena on this PC', false) : ''}`);
    const profile = () => {
      const values = Object.fromEntries(new FormData($('#preferences')));
      return {
        ...values,
        breaks: $('#autoBreaks')?.checked,
        gamesOnly: $('#gamesOnly')?.checked,
        pallasReactions: $('#pallasReactions')?.checked,
        clipboardHistory: $('#clipboardHistory')?.checked,
        screenTimeline: $('#screenTimeline')?.checked,
        ambientCapture: $('#ambientCapture')?.checked,
        almanac: $('#almanac')?.checked,
        timelineDays: Number($('#f-timelineDays')?.value || 0),
        briefAt: $('#f-briefAt')?.value?.trim() || '',
        voice: +values.voice,
        speed: +values.speed,
        minutes: +values.minutes
      };
    };
    $('#fps').onchange = (e) => setMotion(e.target.value);
    click('#overlayBtn', () => ui.overlay());
    let pushOn = false;
    const pushLabel = async () => {
      const el = $('#pushState');
      const button = $('#pushToggle');
      if (!el || !button) return;
      const status = await pushStatus();
      pushOn = status === 'on';
      el.textContent =
        status === 'on'
          ? 'Push notifications on for this device'
          : status === 'unsupported'
            ? 'Push not supported in this browser'
            : status === 'denied'
              ? 'Notifications blocked in browser settings'
              : 'Push notifications off';
      button.textContent = pushOn ? 'Disable' : 'Enable';
      button.disabled = status === 'unsupported' || status === 'denied';
    };
    pushLabel();
    if ($('#pushToggle'))
      click('#pushToggle', async () => {
        if (pushOn) await disablePush(request);
        else await enablePush(request, s.pushKey);
        await pushLabel();
      });
    if ($('#testPush'))
      click('#testPush', async () => {
        const result = await request('push', { action: 'test' });
        const sent = Number(result?.sent) || 0;
        const pruned = Number(result?.pruned) || 0;
        const parts = [];
        if (result?.ntfy) parts.push('ntfy');
        if (sent) parts.push(sent + ' push subscription' + (sent === 1 ? '' : 's'));
        if (pruned) parts.push(pruned + ' pruned');
        const statusEl = $('#pushTestStatus');
        if (statusEl) {
          statusEl.textContent = parts.length
            ? 'Sent to ' + parts.join(' + ') + '.'
            : 'No push subscriptions or ntfy configured — nothing was sent.';
        }
        notify(parts.length ? 'Test notification sent.' : 'No push channel configured.');
      });
    if ($('#calibrateVoice')) click('#calibrateVoice', () => open('calibration'));
    if ($('#wakeSetting')) $('#wakeSetting').onchange = ui.toggleWake;
    if ($('#focusNow'))
      $('#focusNow').textContent = $('#breakStatus').hidden ? 'Paused' : $('#breakStatus').title;
    $('#handsfree').onchange = (e) => {
      localStorage.handsfree = e.target.checked ? 'yes' : 'no';
      $('#followSettings').hidden = !e.target.checked;
    };
    $('#bargeIn').onchange = (e) => (localStorage.bargeIn = e.target.checked ? 'yes' : 'no');
    if ($('#onDeviceSpeech'))
      $('#onDeviceSpeech').onchange = (e) => (localStorage.onDeviceSpeech = e.target.checked ? 'yes' : 'no');
    $('#followSeconds').onchange = (e) => (localStorage.followSeconds = e.target.value);
    click('#preview', () => preview(profile()));
    click('#modelPage', () => open('model'));
    if (s.owner) click('#learningPage', () => open('learning'));
    click('#sharingPage', () => open('screen'));
    click('#logout', () => {
      localStorage.removeItem('athenaKey');
      location.reload();
    });
    click('#audioDevices', async () => {
      if (!navigator.mediaDevices?.enumerateDevices)
        throw new Error('Audio device selection is not available in this browser.');
      const devices = await navigator.mediaDevices.enumerateDevices();
      const menu = (kind, title, key) =>
        '<label for="' +
        key +
        '">' +
        title +
        '</label><select id="' +
        key +
        '"><option value="">System default</option>' +
        devices
          .filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default')
          .map((d, i) => option(d.deviceId, d.label || title + ' ' + (i + 1), localStorage[key]))
          .join('') +
        '</select>';
      if (!$('#audioMenus')) return;
      $('#audioMenus').innerHTML =
        menu('audioinput', 'Microphone', 'micId') +
        ('setSinkId' in AudioContext.prototype
          ? menu('audiooutput', 'Speaker or earphones', 'sinkId')
          : '') +
        '<p>Use the mic once to let the browser list devices. Your choices apply to this browser.</p>';
      for (const el of target.querySelectorAll('#audioMenus select'))
        el.onchange = () => {
          localStorage[el.id] = el.value;
          if (el.id === 'micId') ui.changeMic();
        };
    });
    if (s.owner) {
      click('#saveWeather', async () => {
        const place = $('#weatherPlace').value.trim();
        if (!place) throw new Error('Enter a place name.');
        await request('weather', { action: 'setPlace', place });
        await refresh(true);
        open('settings');
        notify('Weather location saved.');
      });
      click('#addFeed', async () => {
        const url = $('#feedUrl').value.trim();
        const name = $('#feedName').value.trim();
        if (!url) throw new Error('Enter a calendar ICS URL.');
        await request('calendar', { action: 'addFeed', name, url });
        await refresh(true);
        open('settings');
        notify('Calendar added.');
      });
      for (const b of target.querySelectorAll('#calFeeds [data-removefeed]'))
        b.onclick = run(async () => {
          await request('calendar', { action: 'removeFeed', id: b.dataset.removefeed });
          await refresh(true);
          open('settings');
        });
      for (const sel of target.querySelectorAll('[data-skillmode]'))
        sel.onchange = async () => {
          try {
            await request('skillMode', {
              slug: sel.dataset.skillmode,
              mode: sel.value === 'inherit' ? null : sel.value
            });
            await refresh(true);
          } catch (err) {
            notify(err.message);
          }
        };
      click('#reloadSkills', async () => {
        await request('skillReload', {});
        await refresh(true);
        open('settings');
        notify('Skills reloaded.');
      });
      click('#saveProactive', async () => {
        await request('proactive', {
          action: 'configure',
          enabled: $('#proactiveOn').checked,
          quietStart: $('#quietStart').value,
          quietEnd: $('#quietEnd').value
        });
        await refresh(true);
        notify('Watchtower saved.');
      });
      click('#saveDnd', async () => {
        await request('dnd', { action: 'on', minutes: Number($('#dndMinutes').value) });
        await refresh(true);
        open('settings');
        notify('Quiet mode on.');
      });
      click('#clearDnd', async () => {
        await request('dnd', { action: 'off' });
        await refresh(true);
        open('settings');
        notify('Quiet mode off.');
      });
      click('#addWatch', async () => {
        const keyword = $('#watchInput').value.trim();
        if (!keyword) throw new Error('Enter a watchword.');
        await request('watchwords', { action: 'add', keyword });
        await refresh(true);
        open('settings');
        notify('Watchword added.');
      });
      for (const b of target.querySelectorAll('[data-removewatch]'))
        b.onclick = run(async () => {
          await request('watchwords', { action: 'remove', id: b.dataset.removewatch });
          await refresh(true);
          open('settings');
        });
      click('#addAcorn', async () => {
        const text = $('#acornText').value.trim();
        if (!text) throw new Error('Write the acorn note first.');
        await request('acorns', { action: 'bury', text, days: Number($('#acornDays').value) || 1 });
        await refresh(true);
        open('settings');
        notify('Acorn buried.');
      });
      for (const b of target.querySelectorAll('[data-digacorn]'))
        b.onclick = run(async () => {
          const result = await request('acorns', { action: 'dig', id: b.dataset.digacorn });
          await refresh(true);
          open('settings');
          notify(result?.text || 'Opened.');
        });
      for (const b of target.querySelectorAll('[data-removeacorn]'))
        b.onclick = run(async () => {
          await request('acorns', { action: 'remove', id: b.dataset.removeacorn });
          await refresh(true);
          open('settings');
        });
      click('#downloadReceipts', async () => {
        const result = await request('receipts', { action: 'export', format: 'ndjson' });
        const url = URL.createObjectURL(new Blob([result.data], { type: 'application/x-ndjson' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = result.filename;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        notify('Exported ' + result.count + ' receipts · sha256 ' + result.sha256.slice(0, 12) + '…');
      });
      click('#downloadSnapshot', async () => {
        const result = await request('snapshot', { action: 'export' });
        const body = JSON.stringify(result.snapshot, null, 2);
        const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'athena-settings-snapshot.json';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        notify('Settings snapshot downloaded.');
      });
      click('#importSnapshot', async () => {
        const file = $('#snapshotFile')?.files?.[0];
        if (!file) throw new Error('Choose a settings snapshot JSON file first.');
        if (file.size > 200000) throw new Error('That snapshot file is too large.');
        let snapshot;
        try {
          snapshot = JSON.parse(await file.text());
        } catch {
          throw new Error('That file is not valid JSON.');
        }
        const preview = await request('snapshot', { action: 'import', snapshot, dryRun: true });
        const c = preview.preview.counts;
        const ok = confirm(
          'Import settings snapshot?\n\nProfile preferences will be replaced.\nAliases: ' +
            c.aliases +
            '\nWatchwords: ' +
            c.watchwords +
            '\nSkill overrides: ' +
            c.skillPermissions +
            '\n\nDevices, groups, routines, model and secrets are never imported.'
        );
        if (!ok) {
          notify('Import cancelled.');
          return;
        }
        const result = await request('snapshot', { action: 'import', snapshot });
        await refresh(true);
        open('settings');
        notify('Imported snapshot · ' + result.counts.aliases + ' aliases, ' + result.counts.watchwords + ' watchwords.');
      });
      if ($('#rotateMcpKey'))
        click('#rotateMcpKey', async () => {
          if (
            !confirm(
              'Rotate the MCP bearer key? Connected MCP clients will stop working until you give them the new key.'
            )
          ) {
            notify('MCP key unchanged.');
            return;
          }
          const result = await request('mcpKey', { action: 'rotate' });
          const statusEl = $('#mcpKeyStatus');
          if (statusEl) statusEl.textContent = 'New MCP key: ' + result.key + ' — copy now; also saved to .local/mcp.key';
          notify('MCP key rotated.');
        });
      if ($('#runSelfCheck'))
        click('#runSelfCheck', async () => {
          const result = await request('selfcheck', { action: 'run' });
          const r = result.report;
          const box = $('#selfCheckResult');
          if (!r) {
            box.textContent = 'Self-check is unavailable.';
            return;
          }
          const engines = Object.entries(r.engines || {})
            .map(([k, v]) => k + ' ' + (v ? 'ready' : 'missing'))
            .join(' · ');
          const counts = Object.entries(r.counts || {})
            .map(([k, v]) => k + ': ' + v)
            .join(' · ');
          const features = Object.entries(r.features || {})
            .map(([k, v]) => k + ': ' + (typeof v === 'boolean' ? (v ? 'on' : 'off') : v))
            .join(' · ');
          const warnings = Array.isArray(r.warnings) ? r.warnings : [];
          box.innerHTML =
            '<p><strong>' +
            escape(r.ok ? 'All checks normal.' : warnings.length + ' warning' + (warnings.length === 1 ? '' : 's')) +
            '</strong></p>' +
            (warnings.length ? '<ul>' + warnings.map((w) => '<li>' + escape(w) + '</li>').join('') + '</ul>' : '') +
            '<p>' +
            escape(engines) +
            '</p><p>' +
            escape(counts) +
            '</p><p>' +
            escape(features) +
            '</p>';
          notify(r.ok ? 'Self-check passed.' : 'Self-check found ' + warnings.length + ' warning(s).');
        });
      click('#addGroup', async () => {
        const name = $('#groupName').value.trim();
        const deviceNames = $('#groupDevices')
          .value.split(',')
          .map((x) => x.trim())
          .filter(Boolean);
        if (!name || !deviceNames.length) throw new Error('Enter a group name and at least one device name.');
        await request('groups', { action: 'add', name, deviceNames });
        await refresh(true);
        open('settings');
        notify('Group added.');
      });
      for (const b of target.querySelectorAll('[data-removegroup]'))
        b.onclick = run(async () => {
          await request('groups', { action: 'remove', id: b.dataset.removegroup });
          await refresh(true);
          open('settings');
        });
      for (const b of target.querySelectorAll('[data-rmgroupdev]'))
        b.onclick = run(async () => {
          const [gid, did] = String(b.dataset.rmgroupdev || '').split('|');
          const group = (s.groups || []).find((g) => g.id === gid);
          if (!group) throw new Error('Group not found.');
          const deviceIds = (group.deviceIds || []).filter((id) => id !== did);
          if (!deviceIds.length) throw new Error('A group needs at least one device. Remove the whole group instead.');
          await request('groups', { action: 'update', id: gid, deviceIds });
          await refresh(true);
          open('settings');
          notify('Group updated.');
        });
      for (const sel of target.querySelectorAll('[data-addgroup]'))
        sel.onchange = run(async () => {
          const did = sel.value;
          if (!did) return;
          const group = (s.groups || []).find((g) => g.id === sel.dataset.addgroup);
          if (!group) throw new Error('Group not found.');
          if ((group.deviceIds || []).includes(did)) return;
          await request('groups', {
            action: 'update',
            id: group.id,
            deviceIds: [...(group.deviceIds || []), did]
          });
          await refresh(true);
          open('settings');
          notify('Group updated.');
        });
      let haCache = { url: '', token: '', entities: [] };
      click('#discoverHa', async () => {
        const url = $('#haUrl').value.trim();
        const token = $('#haToken').value.trim();
        if (!url || !token) throw new Error('Enter the Home Assistant URL and token.');
        const res = await request('ha', { action: 'discover', url, token });
        haCache = { url, token, entities: res.entities || [] };
        const box = $('#haResults');
        box.innerHTML = haCache.entities.length
          ? haCache.entities
              .slice(0, 30)
              .map(
                (e, i) =>
                  `<div class="row"><div><strong>${escape(e.name)}</strong><small>${escape(e.entity_id)} · ${escape(e.state)}</small></div><button type="button" data-addha="${i}">Add</button></div>`
              )
              .join('')
          : '<p>No lights, switches or input booleans found.</p>';
        for (const b of box.querySelectorAll('[data-addha]'))
          b.onclick = run(async () => {
            const e = haCache.entities[Number(b.dataset.addha)];
            await request('add', { name: e.name, type: 'home', url: haCache.url, token: haCache.token, entity: e.entity_id });
            await refresh(true);
            notify('Added ' + e.name + '.');
          });
      });
      click('#addAlias', async () => {
        const from = $('#aliasFrom').value.trim();
        const to = $('#aliasTo').value.trim();
        if (!from || !to) throw new Error('Enter both the phrase and its replacement.');
        await request('aliases', { action: 'add', from, to });
        await refresh(true);
        open('settings');
        notify('Alias added.');
      });
      for (const b of target.querySelectorAll('[data-removealias]'))
        b.onclick = run(async () => {
          await request('aliases', { action: 'remove', id: b.dataset.removealias });
          await refresh(true);
          open('settings');
        });
      click('#saveVault', async () => {
        const path = $('#vaultPath').value.trim();
        if (!path) throw new Error('Enter a vault folder path.');
        await request('vault', { action: 'setPath', path });
        await request('vault', { action: 'setAuto', enabled: $('#vaultAuto').checked });
        await refresh(true);
        open('settings');
        notify('Vault settings saved.');
      });
      click('#exportVault', async () => {
        const result = await request('vault', { action: 'export' });
        await refresh(true);
        const last = $('#vaultLast');
        if (last)
          last.textContent =
            'Last export: ' +
            new Date(result.exportedAt || Date.now()).toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit'
            }) +
            ' · ' +
            result.count +
            ' files';
        notify('Exported ' + result.count + ' Markdown files to ' + result.dir + '.');
      });
      click('#importDocs', async () => {
        const path = $('#docPath').value.trim();
        if (!path) throw new Error('Enter a folder path.');
        const report = await request('docs', { action: 'import', path });
        await refresh(true);
        notify('Imported ' + report.imported + ' files' + (report.duplicates ? ', skipped ' + report.duplicates + ' duplicates' : '') + '.');
      });
      click('#addMcpServer', async () => {
        const name = $('#mcpName').value.trim();
        const url = $('#mcpUrl').value.trim();
        const token = $('#mcpToken').value.trim();
        if (!name || !url) throw new Error('Enter an MCP server name and URL.');
        await request('mcpClient', { action: 'add', name, url, token: token || undefined });
        await refresh(true);
        open('settings');
        notify('MCP server added.');
      });
      if ($('#testMcpServer'))
        click('#testMcpServer', async () => {
          const url = $('#mcpUrl').value.trim();
          const token = $('#mcpToken').value.trim();
          if (!url) throw new Error('Enter an MCP server URL first.');
          const statusEl = $('#mcpTestStatus');
          if (statusEl) statusEl.textContent = 'Testing…';
          try {
            const result = await request('mcpClient', { action: 'test', url, token: token || undefined });
            if (statusEl)
              statusEl.textContent =
                'Connected · ' +
                result.toolCount +
                ' tool' +
                (result.toolCount === 1 ? '' : 's') +
                (result.tools?.length ? ' · ' + result.tools.join(', ') : '');
            notify('MCP connection OK.');
          } catch (e) {
            if (statusEl) statusEl.textContent = 'Failed: ' + String(e.message || 'connection failed').slice(0, 160);
            throw e;
          }
        });
      for (const b of target.querySelectorAll('[data-removemcp]'))
        b.onclick = run(async () => {
          await request('mcpClient', { action: 'remove', id: b.dataset.removemcp });
          await refresh(true);
          open('settings');
        });
      click('#addFeedRss', async () => {
        const url = $('#feedUrl').value.trim();
        if (!url) throw new Error('Enter an RSS or Atom URL.');
        await request('feeds', { action: 'add', url });
        await refresh(true);
        open('settings');
        notify('Feed added.');
      });
      click('#refreshFeeds', async () => {
        await request('feeds', { action: 'refresh' });
        await refresh(true);
        notify('Feeds refreshed.');
      });
      for (const b of target.querySelectorAll('#feedLatest [data-savefeed]')) {
        b.onclick = run(async () => {
          const item = (s.feeds || [])[Number(b.dataset.savefeed)];
          if (!item) throw new Error('That feed item is no longer available.');
          const link = typeof item.link === 'string' ? item.link : '';
          const summary = String(item.summary || '').trim().slice(0, 4000);
          const text = summary ? summary + (link ? '\n' + link : '') : link || String(item.title || '');
          if (!text) throw new Error('That feed item has no content to save.');
          await request('capture', {
            action: 'add',
            kind: 'note',
            title: String(item.title || 'Feed item').slice(0, 200),
            text: text.slice(0, 8000),
            url: link
          });
          await refresh(true);
          notify('Saved to Inbox.');
        });
      }
      for (const b of target.querySelectorAll('#feedList [data-removefeed]'))
        b.onclick = run(async () => {
          await request('feeds', { action: 'remove', id: b.dataset.removefeed });
          await refresh(true);
          open('settings');
        });
      for (const b of target.querySelectorAll('[data-removespeaker]'))
        b.onclick = run(async () => {
          await request('speakers', { action: 'remove', id: b.dataset.removespeaker });
          await refresh(true);
          open('settings');
        });
      click('#recordSpeaker', async () => {
        const name = $('#speakerName').value.trim();
        const statusEl = $('#speakerStatus');
        if (!name) throw new Error('Enter a speaker name first.');
        if (statusEl) statusEl.textContent = 'Recording 3 seconds…';
        await enrollSpeaker(name);
        await refresh(true);
        open('settings');
        notify('Voiceprint saved.');
      });
      click('#quit', () => {
        if (confirm('Stop Athena on this PC and disconnect all paired devices until you reopen it?'))
          return ui.quit();
      });
      form('#preferences', async () => {
        await save('profile', profile());
        notify('Settings saved.');
      });
      const filterInput = $('#settingsFilter');
      const filterStatus = $('#settingsFilterStatus');
      const groups = [];
      let group = null;
      for (const child of target.children) {
        if (child === filterInput || child === filterStatus) continue;
        if (child.tagName === 'H3') {
          group = { nodes: [child] };
          groups.push(group);
        } else if (group) {
          group.nodes.push(child);
        }
      }
      filterInput.oninput = () => {
        const raw = filterInput.value.trim();
        const q = raw.toLowerCase();
        if (!q) {
          for (const g of groups) for (const n of g.nodes) n.hidden = false;
          filterStatus.textContent = '';
          return;
        }
        let matched = 0;
        for (const g of groups) {
          const ok = g.nodes.some((n) => (n.textContent || '').toLowerCase().includes(q));
          if (ok) matched++;
          for (const n of g.nodes) n.hidden = !ok;
        }
        filterStatus.textContent = matched
          ? matched + ' of ' + groups.length + ' settings sections match “' + raw + '”.'
          : 'No settings sections match “' + raw + '”.';
      };
    }
  } else if (name === 'camera' || name === 'screen') {
    const desktop = awareness.desktop();
    const running = desktop?.running;
    const both = navigator.mediaDevices?.getDisplayMedia && navigator.mediaDevices?.getUserMedia;
    const active = awareness.active(name);
    const other = name === 'screen' ? 'camera' : 'screen';
    html(`<p>Athena checks each view on your PC about every 15 seconds. Text-only models can use detailed descriptions of visible actions, objects and surroundings. Ask “Describe my camera in detail.”</p>
      ${
        desktop
          ? `<h3>Always on this PC</h3>
        <p>Keep both views active while Athena is running, even after closing this tab. Once both are approved, Athena will try to reconnect on launch. Linux may ask again.</p>
        <p>Use Stop sharing here or in the desktop window to turn off automatic sharing.</p>
        ${wide('alwaysWatch', icon(running ? 'circle-stop' : 'eye') + (running ? ' Stop sharing' : ' Keep screen & camera on'))}`
          : ''
      }
      ${
        running
          ? ''
          : `
        <h3>Just this tab</h3>
        <p>Sharing ends when you stop it or close this tab.</p>
        ${both && !active && !awareness.active(other) ? wide('bothWatch', icon('eye') + ' Share both', !desktop) : ''}
        ${wide('startWatch', icon(name === 'camera' ? 'camera' : 'screen-share') + (active ? ' Stop ' : ' Share ') + name, !desktop && !both)}
        ${wide('otherWatch', icon(other === 'camera' ? 'camera' : 'screen-share') + (awareness.active(other) ? ' Stop ' : ' Share ') + other, false)}
      `
      }
      ${
        s.owner && s.config.cloud
          ? '<h3>Descriptions for text models</h3>' +
            check(
              'Include live descriptions with ' +
                escape(s.providers[s.config.provider].label) +
                ' messages',
              'shareScene',
              s.shareScene
            ) +
            '<p>For questions that appear to involve your surroundings, this sends current captions and the activity estimate from this PC. Images stay here. Changing models resets this choice. “What do you see?” works locally with this off.</p>'
          : ''
      }
      <p>Only share content you have permission to show. Descriptions may be inaccurate.</p>`);
    if ($('#shareScene')) {
      const share = $('#shareScene');
      share.onchange = async () => {
        share.disabled = true;
        try {
          await request('shareScene', {
            enabled: share.checked,
            provider: s.config.provider,
            model: s.config.model,
            rev: s.rev
          });
          await refresh(true);
          open(name);
        } catch (e) {
          share.checked = !share.checked;
          notify(e.message);
        } finally {
          share.disabled = false;
        }
      };
    }
    if (desktop)
      click('#alwaysWatch', async () => {
        await awareness.always(!running);
        close();
      });
    const toggle = (kind) => async () => {
      if (awareness.active(kind)) awareness.stop(kind);
      else {
        if (!s.engines.vision) throw new Error('Run npm run setup on the host to add vision.');
        await awareness.start(kind, p);
      }
      close();
    };
    if (!running) {
      if ($('#bothWatch')) click('#bothWatch', toggle('both'));
      click('#startWatch', toggle(name));
      click('#otherWatch', toggle(other));
    }
  } else if (name === 'model') {
    if (!s.owner) {
      html('<p>Change models on the PC. Currently using ' + escape(s.config.model) + '.</p>');
      return;
    }
    html(`<form id="selectModel"><label for="provider">Provider</label>
      <select name="provider" id="provider">${Object.entries(s.providers)
        .map(([key, v]) => option(key, v.label, s.config.provider))
        .join('')}</select>
      <div id="modelExtras"></div>
      <p>Changing providers clears shared and independent chat histories. Saved memories stay available.</p>${wide('apply', 'Use model')}</form>`);
    const extras = () => {
      const id = $('#provider').value,
        sr = s.providers[id],
        same = s.config.provider === id;
      if (id === 'opencode-go') {
        const selected = same ? s.config.model : sr.model;
        $('#modelExtras').innerHTML = `
          <div class="row goRow"><label for="goModel">Go model</label>
            <button id="goRefresh" type="button">${icon('refresh-cw')} Refresh list</button></div>
          <select id="goModel" name="model"></select>
          <div id="manualModel" hidden>${field('Model ID', 'model', '', 'text', 'disabled required placeholder="opencode-go/kimi-k3"')}</div>
          ${field('Workspace API key', 'key', '', 'password', 'autocomplete="off" spellcheck="false" placeholder="' + (same && s.hasKey ? 'Saved · leave blank to keep' : 'Or set ' + sr.env) + '"')}
          <div class="row goRow"><button type="button" id="goCheck">Check access</button><small id="goStatus" role="status">Checks your Go plan without sending a message.</small></div>
          ${s.engines.chat ? check('Use local Qwen if Go reaches a rate limit', 'goFallback', same && s.localFallback) : ''}
          <p>Go receives your messages, recent chat and saved memories. Audio and camera frames stay on this PC. Usage counts toward your Go plan.</p>`;
        const menu = $('#goModel'),
          manual = $('#manualModel'),
          input = $('#manualModel input'),
          key = $('#f-key'),
          status = $('#goStatus');
        const update = () => {
          const other = menu.value === '';
          manual.hidden = !other;
          input.disabled = !other;
          if (other) menu.removeAttribute('name');
          else menu.name = 'model';
        };
        const populate = (models, value) => {
          const entries = [...models];
          if (value && !entries.some((m) => m.id === value))
            entries.unshift({ id: value, name: value + ' (current)' });
          menu.innerHTML =
            entries.map((m) => option(m.id, m.name, value)).join('') +
            option('', 'Enter a model ID…', value);
          update();
        };
        populate(sr.models, selected);
        menu.onchange = update;
        click('#goRefresh', async () => {
          const { models } = await request('go-models');
          if (!menu.isConnected) return;
          populate(models, menu.value);
          notify(models.length + ' Go chat models available.');
        });
        key.oninput = () => {
          status.textContent = '';
        };
        click('#goCheck', async () => {
          const value = key.value;
          status.textContent = 'Checking…';
          try {
            const { limited } = await request('go-access', { key: value.trim() });
            if (key.value === value)
              status.textContent = limited
                ? 'Go connected. Usage limit reached.'
                : 'Go subscription verified.';
          } catch (e) {
            if (key.value === value) status.textContent = e.message;
          }
        });
        return;
      }
      $('#modelExtras').innerHTML =
        id === 'local'
          ? '<article><strong>Qwen3 4B Instruct</strong><p>Private conversation on this PC. No API key needed.</p></article>'
          : field('Model ID', 'model', same ? s.config.model : sr.model) +
            (id === 'custom' ? field('Local chat completions URL', 'url', same ? s.url : sr.url) : '') +
            (sr.env || id === 'custom'
              ? field(
                  'API key',
                  'key',
                  '',
                  'password',
                  'autocomplete="off" placeholder="' +
                    (same && s.hasKey
                      ? 'Saved · leave blank to keep'
                      : sr.env
                        ? 'Or set ' + sr.env
                        : 'Optional') +
                    '"'
                )
              : '') +
            (sr.env
              ? '<p>Messages, recent chat and saved memories go to ' +
                escape(sr.label) +
                '. Usage may cost money. API keys are stored on the host PC. Camera frames and microphone audio stay local.</p>'
              : '<p>Start the local model server on your PC first.</p>');
    };
    $('#provider').onchange = extras;
    extras();
    form('#selectModel', async (body) => {
      if (body.provider === 'opencode-go') {
        body.key = body.key.trim();
        body.localFallback = !!$('#goFallback')?.checked;
      }
      await save('model', body);
      notify('Model selected.');
    });
  } else if (name === 'connect') {
    ui.connect.panel(ui.panelSignal);
  } else if (name === 'memory') {
    html(`<p>Say “Remember that I prefer short answers” or save a note here. ${s.solo ? 'These notes stay in this device’s conversation.' : 'These notes sync with your paired devices.'} Keep passwords and secrets out.</p>
      <form id="note">${field('New memory', 'text', '', 'text', 'required maxlength="250" placeholder="Something to remember…"')}${wide('addNote', 'Save memory')}</form>
      <h3>Saved memories · ${s.memories.length}</h3>
      ${s.memories
        .slice()
        .reverse()
        .map(
          (m) =>
            '<article class="row"><strong>' +
            escape(m.text) +
            '</strong>' +
            (s.owner || s.solo
              ? '<button aria-label="Forget" data-forget="' + m.id + '">' + icon('trash-2') + '</button>'
              : '') +
            '</article>'
        )
        .join('')}`);
    if (s.owner) personal();
    form('#note', (b) => save('remember', b, 'memory'));
    for (const button of target.querySelectorAll('[data-forget]'))
      button.onclick = run(() => save('forget', { id: button.dataset.forget }, 'memory'));
  } else if (name === 'devices') {
    const modes = (id, v) =>
      '<select aria-label="Access" data-access="' +
      id +
      '">' +
      [
        ['ask', 'Ask first'],
        ['allow', 'Allow'],
        ['off', 'Block']
      ]
        .map(([k, l]) => option(k, l, v || 'ask'))
        .join('') +
      '</select>';
    html(`${wide('openConnect', icon('radio') + ' Connect & send media', false)}${
      s.owner
        ? '<button class="wide" id="sync">' +
          icon('smartphone') +
          ' Phone sync ' +
          icon('chevron-right') +
          '</button><h3>This PC</h3>' +
          Object.entries(s.scopes)
            .map(([k, v]) => '<div class="row">' + v + modes(k, s.permissions[k]) + '</div>')
            .join('') +
          '<p>Try “open calculator”, “list downloads”, “volume down”, “move mouse right” or “new tab”. Shortcuts wait three seconds for you to focus the target app.</p>' +
          (s.routines.length ? '<p>Routines · ' + s.routines.map(escape).join(', ') + '</p>' : '')
        : ''
    }
      <h3>Connected devices</h3>
      ${s.devices.length ? '' : '<p>No connected devices yet.</p>'}
      ${s.devices
        .map(
          (
            d
          ) => `<article><div class="row"><strong>${escape(d.name)}</strong>${s.owner ? modes(d.id, d.mode) : ''}</div>
        <div class="row"><small>${{ home: 'Home Assistant', mqtt: 'MQTT', serial: 'Serial' }[d.type]}</small>
        <button data-on="${d.id}">On</button><button data-off="${d.id}">Off</button></div>
        ${s.owner ? '<div class="row">' + check('Share with phones', 'share-' + d.id, d.shared) + '<button aria-label="Remove device" data-remove="' + d.id + '">' + icon('trash-2') + '</button></div>' : ''}</article>`
        )
        .join('')}
      ${s.owner ? wide('add', icon('plus') + ' Add device') : ''}`);
    click('#openConnect', () => open('connect'));
    if (s.owner) {
      click('#sync', () => open('sync'));
      click('#add', () => open('add'));
      for (const el of target.querySelectorAll('[data-access]')) {
        const id = el.dataset.access,
          share = $('#share-' + id);
        const update = async () => {
          try {
            await request('permission', { id, mode: el.value, shared: share?.checked });
            await refresh();
          } catch (e) {
            notify(e.message);
            open('devices');
          }
        };
        el.onchange = update;
        if (share) share.onchange = update;
      }
      for (const button of target.querySelectorAll('[data-remove]'))
        button.onclick = run(() => {
          if (confirm('Remove this device and its credentials?'))
            return save('remove', { id: button.dataset.remove }, 'devices');
        });
    }
    for (const b of target.querySelectorAll('[data-on],[data-off]'))
      b.onclick = run(() => {
        close();
        return submit('control', {
          id: b.dataset.on || b.dataset.off,
          state: b.dataset.on ? 'on' : 'off'
        });
      });
  } else if (name === 'sync') {
    const networks = s.networks || [];
    const lanSetup = networks.length
      ? `<article><strong>Pair over home Wi-Fi</strong>
      <p>Connect your phone to the same home network as this PC. Ethernet works too. Use Athena 1.2 or newer on your phone.</p>
      <label for="network">PC network</label><select id="network">${networks.map((n) => option(n.ip, n.name + ' · ' + n.ip, networks[0].ip)).join('')}</select>
      <p>Use a trusted network. This enables encrypted phone access on this subnet until you turn it off. Paired phones can read shared memories and chat history.</p>
      ${wide('enableLan', 'Enable phone sync & show QR')}</article>`
      : '<article><strong>Phone sync unavailable</strong><p>Connect the PC to a private network and restart Athena, or configure private HTTPS as described in README.md.</p></article>';
    html(`${
      s.phoneUrl
        ? `<p>${s.lanActive ? 'On the same network, open Athena 1.2 or newer on your phone and tap Scan QR code. Use the app’s scanner, not the system camera.' : 'Scan in Athena or use your phone’s camera to pair in a browser.'} Keep this PC running.</p>
        <article>${escape(s.phoneUrl)}</article>
        ${wide('pairCode', 'Create pairing QR code')}
        <div id="pairing" hidden><img id="qr" alt="Scan to pair this phone"><div id="code" class="code"></div><p id="expires"></p></div>
        ${
          s.lanActive
            ? `<article><strong>Firewall</strong><p id="firewallStatus" role="status">Checking firewall…</p>
          <button class="wide" id="firewallSettings" disabled>Firewall settings</button></article>
          <dialog id="firewallPrompt" aria-labelledby="firewallTitle"></dialog>
          ${wide('disableLan', 'Turn off network access', false)}`
            : ''
        }`
        : lanSetup
    }
      <h3>Paired devices</h3>${s.phones.map((phone) => '<div class="row">' + escape(phone.name) + '<button data-revoke="' + phone.id + '">Revoke</button></div>').join('') || '<p>No devices paired.</p>'}`);
    const firewallStatus = $('#firewallStatus');
    let beforePair;
    if (firewallStatus) {
      let checked,
        prompted = false;
      const button = $('#firewallSettings');
      const prompt = $('#firewallPrompt');
      const inspect = async () => {
        const info = await request('firewall', { action: 'check' });
        firewallStatus.textContent = info.managed
          ? 'Phone sync rule found · ' + info.kind
          : info.sources.length
            ? 'Existing firewall access for ' + info.sources.join(', ')
            : info.kind === 'UFW off'
              ? 'UFW is disabled.'
              : 'If pairing fails, check inbound TCP port 47832.';
        return info;
      };
      const load = () =>
        inspect().catch((error) => {
          firewallStatus.textContent = error.message;
          button.disabled = false;
          return null;
        });
      checked = load().finally(() => {
        button.disabled = false;
      });
      const show = (info) => {
        if (!info || !prompt.isConnected || !prompt.closest('#drawer[open]')) return;
        prompted = true;
        const remove = info.action === 'remove';
        const title = remove
          ? 'Remove phone access?'
          : info.action
            ? 'Allow phone connections?'
            : 'Check your firewall';
        prompt.innerHTML = `<h2 id="firewallTitle">${title}</h2>
          <p>${info.sources.length && info.action === 'allow' ? 'A rule already allows ' + escape(info.sources.join(', ')) + '. Only add a wider rule if other phones need access. ' : ''}
          ${remove ? 'Remove the firewall rule for this network. Phones may stop connecting.' : info.kind === 'UFW off' ? 'UFW is disabled. Check your Wi-Fi and local network permissions.' : 'Allow inbound connections from this subnet only on a trusted home network. Pairing still requires a code.'}</p>
          <article><strong>${escape(info.kind === 'manual' ? 'Local network' : info.kind)} · TCP 47832</strong>
          <p>${escape(info.name)} · ${escape(info.ip)}<br>From ${escape(info.subnet)}${info.kind === 'Windows Firewall' ? ' · Private profile only' : ''}</p></article>
          <p>${info.kind === 'firewalld' ? 'This rule lasts until firewalld reloads or the PC restarts.' : info.action && !remove ? 'The rule stays in place until removed, even when phone sync is off.' : ''}</p>
          ${info.action && info.canApply ? '<p>Your PC will ask for administrator approval.</p>' : info.action ? '<p>Automatic approval is unavailable in this session.</p>' : ''}
          <div id="firewallResult" role="status"></div>
          ${info.manual ? `<div id="manualRule" ${info.canApply ? 'hidden' : ''}><p>Run in ${info.kind === 'Windows Firewall' ? 'an administrator terminal' : 'your PC terminal'} if needed.</p><code></code>${wide('copyRule', 'Copy command', false)}</div>` : ''}
          ${info.canApply ? wide('approveRule', remove ? 'Remove rule' : 'Allow through firewall') : ''}
          ${wide('skipRule', info.canApply ? 'Cancel' : 'Close', false)}`;
        const cancel = $('#skipRule');
        cancel.onclick = () => prompt.close();
        if (info.manual) {
          $('#manualRule code').textContent = info.manual;
          click('#copyRule', async () => {
            await navigator.clipboard.writeText(info.manual);
            $('#copyRule').textContent = 'Copied';
          });
        }
        if (info.canApply)
          click('#approveRule', async (event) => {
            const approve = event.currentTarget;
            const result = $('#firewallResult');
            const fallback = $('#manualRule');
            cancel.disabled = true;
            prompt.oncancel = (e) => e.preventDefault();
            result.textContent = 'Waiting for administrator approval…';
            try {
              const { action, ip, name, subnet, kind } = info;
              const reply = await request('firewall', { action, ip, name, subnet, kind });
              if (reply.failed) {
                result.textContent = 'Approval was cancelled or the rule could not be changed.';
                fallback.hidden = false;
                return;
              }
              approve.hidden = true;
              result.textContent = remove
                ? 'Rule removed.'
                : 'Rule added. You can now scan the QR code.';
              cancel.textContent = 'Done';
              checked = load();
            } catch (error) {
              result.textContent = error.message;
            } finally {
              cancel.disabled = false;
              prompt.oncancel = null;
            }
          });
        prompt.showModal();
        cancel.focus();
        return new Promise((resolve) => prompt.addEventListener('close', resolve, { once: true }));
      };
      click('#firewallSettings', async () => {
        checked = load();
        await show(await checked);
      });
      beforePair = async () => {
        const info = await checked;
        if (info && !prompted && !info.managed && !info.sources.length && info.kind !== 'UFW off')
          await show(info);
      };
    }
    if ($('#enableLan'))
      click('#enableLan', async (event) => {
        const button = event.currentTarget;
        await request('lan', { enabled: true, ip: $('#network').value });
        await refresh(true);
        if (!button.isConnected || !button.closest('dialog[open]')) return;
        open('sync');
        $('#pairCode')?.click();
      });
    if ($('#disableLan')) click('#disableLan', () => save('lan', { enabled: false }, 'sync'));
    if ($('#pairCode'))
      click('#pairCode', async () => {
        const box = $('#pairing');
        await beforePair?.();
        if (!box.isConnected || !box.closest('dialog[open]')) return;
        const result = await request('code');
        if (!box.isConnected) return;
        box.hidden = false;
        $('#code').textContent = result.code;
        $('#qr').hidden = !result.qr;
        if (result.qr) $('#qr').src = result.qr;
        $('#pairCode').textContent = 'Create new code';
        const end = result.expires ?? Date.now() + 120000;
        const tick = () => {
          if (!box.isConnected || $('#code').textContent !== result.code) return;
          const left = Math.ceil((end - Date.now()) / 1000);
          if (left <= 0) {
            box.hidden = true;
            $('#qr').removeAttribute('src');
            $('#code').textContent = '';
            return;
          }
          $('#expires').textContent = 'Single use · ' + left + 's left · Keep this code private';
          setTimeout(tick, 1000);
        };
        tick();
      });
    for (const b of target.querySelectorAll('[data-revoke]'))
      b.onclick = run(() => save('revoke', { id: b.dataset.revoke }, 'sync'));
  } else if (name === 'add') {
    html(`<form id="deviceForm"><label for="type">Connection</label><select id="type" name="type">
      <option value="home">Home Assistant</option><option value="mqtt">MQTT · Raspberry Pi / Orange Pi</option><option value="serial">USB serial · Arduino</option></select>
      ${field('Spoken name', 'name', '', 'text', 'required placeholder="Desk lamp" maxlength="48"')}
      <div id="fields"></div><p>Use a trusted device on your private network. Choose encrypted connections for credentials. Only connect low-risk devices such as lighting.</p>
      ${wide('saveDevice', 'Save device')}</form>`);
    const fields = async () => {
      const type = $('#type').value;
      const payload = field('On command', 'on', 'ON') + field('Off command', 'off', 'OFF');
      if (type === 'home')
        $('#fields').innerHTML =
          field('Home Assistant server', 'url', 'https://home.example.com', 'url') +
          field('Entity ID', 'entity', 'light.desk') +
          field('Long-lived access token', 'token', '', 'password');
      if (type === 'mqtt')
        $('#fields').innerHTML =
          field('Broker URL', 'url', 'mqtts://broker.example.com:8883') +
          field('Publish topic', 'topic', 'athena/lamp/set') +
          field('Username', 'username', '', 'text', '') +
          field('Password', 'password', '', 'password', '') +
          payload;
      if (type === 'serial') {
        $('#fields').innerHTML = '<p>Looking for USB boards…</p>';
        const { ports } = await request('ports');
        if ($('#type')?.value === 'serial')
          $('#fields').innerHTML =
            '<label for="port">Serial port</label><select required id="port" name="port">' +
            (ports.map((v) => option(v, v, '')).join('') ||
              '<option value="">No boards found</option>') +
            '</select>' +
            field('Baud rate', 'baudRate', '9600', 'number') +
            payload;
      }
    };
    $('#type').onchange = () => fields().catch((e) => notify(e.message));
    fields();
    form('#deviceForm', (b) => save('add', b, 'devices'));
  }
}
