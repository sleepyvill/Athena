// Keep quick actions local. Search never sends its query or starts a device action.
export function shortcuts(s, ui) {
  const { $, icon, html, open, escape } = ui;
  const available = s.engines.hearing && s.engines.wake;
  const rows = [
    [
      'today',
      'calendar-days',
      'Today',
      'Tasks and timers',
      'reminders focus study list agenda planner to do routines daily briefing pomodoro'
    ],
    [
      'connect',
      'paperclip',
      'Connect',
      s.solo ? 'Independent chat' : 'Media and live sessions',
      'send files transfer screenshot speaker phone photo video audio note independent shared'
    ],
    s.owner && [
      'sync',
      'smartphone',
      'Phone sync',
      s.phones.length ? s.phones.length + ' paired' : 'Pair a phone',
      'qr code wifi ios iphone android'
    ],
    [
      'screen',
      'eye',
      'Screen & camera',
      $('#monitor').hidden ? 'Manage sharing' : 'Sharing on',
      'vision webcam privacy'
    ],
    [
      'model',
      s.config.cloud ? 'cloud' : 'cpu',
      'Model',
      s.config.model,
      'provider api qwen claude openai gpt opencode openrouter local'
    ],
    [
      'history',
      'history',
      'History',
      s.solo ? 'Independent' : 'Shared',
      'search conversation questions answers chat'
    ],
    ['memory', 'brain', 'Memory', s.memories.length + ' saved', 'notes facts remember forget'],
    s.owner && [
      'insights',
      'sparkles',
      'Insights',
      'Activity and suggestions',
      'patterns statistics prediction'
    ],
    [
      'devices',
      'tablet-smartphone',
      'Devices',
      'Access and permissions',
      'hardware lights control home'
    ],
    [
      'settings',
      'settings',
      'Settings',
      'Voice and display',
      'microphone wake sound speed animation fps graphics follow audio output name'
    ],
    s.engines.hearing && [
      'calibration',
      'audio-lines',
      'Voice calibration',
      ui.calibrated() ? 'Manage' : 'Set up',
      'microphone noise accent'
    ],
    s.owner && [
      'breaks',
      'timer',
      'Break reminders',
      s.profile.breaks === false ? 'Off' : s.profile.minutes + ' min',
      'games timer activity'
    ],
    s.owner && [
      'learning',
      'shield-check',
      'Learning',
      s.learning.enabled ? 'On' : 'Paused',
      'privacy automatic memory preferences'
    ]
  ].filter(Boolean);
  const tile = (id, glyph, title) =>
    '<button id="' +
    id +
    '" aria-pressed="false">' +
    icon(glyph) +
    '<strong>' +
    title +
    '</strong><small></small></button>';
  html(`<div class="searchField">${icon('search')}<input type="search" autocomplete="off" id="findControl" placeholder="Find a control" aria-label="Find a control"></div>
    <div id="quickTiles">
      ${tile('quickVoice', 'volume-2', 'Voice')}
      ${tile('quickFollow', 'messages-square', 'Follow-ups')}
      ${available ? tile('quickWake', 'audio-lines', 'Wake word') : ''}
    </div>
    <div id="quickRows">${rows
      .map(
        ([id, glyph, title, detail]) => `<button data-jump="${id}">
    <span>${icon(glyph)}</span><strong>${title}</strong><small>${escape(detail)}</small>${icon('chevron-right')}</button>`
      )
      .join('')}</div>
    <p id="noControl" class="nothing" hidden>No matching controls. Try “voice” or “phone”.</p>
    <p class="shortcutTip">Press <kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'}</kbd> <kbd>K</kbd> to open quick controls.</p>`);
  const tileState = (id, on, detail) => {
    const el = $(id);
    el.setAttribute('aria-pressed', String(on));
    el.querySelector('small').textContent = detail;
  };
  function update() {
    const voice = !ui.muted(),
      follow = localStorage.handsfree !== 'no';
    tileState('#quickVoice', voice, voice ? 'On' : 'Muted');
    $('#quickVoice svg use').setAttribute('href', '/icons.svg#' + (voice ? 'volume-2' : 'volume-x'));
    tileState('#quickFollow', follow, follow ? ui.followSeconds() + ' sec' : 'Off');
    if (available) {
      const status = ui.wakeStatus();
      tileState(
        '#quickWake',
        ['on', 'starting', 'elsewhere'].includes(status),
        { on: 'On', starting: 'Starting…', elsewhere: 'Other tab', paused: 'Paused', off: 'Off' }[status]
      );
    }
  }
  $('#quickVoice').onclick = () => {
    $('#sound').click();
    update();
  };
  $('#quickFollow').onclick = () => {
    localStorage.handsfree = localStorage.handsfree === 'no' ? 'yes' : 'no';
    update();
  };
  if (available) $('#quickWake').onclick = ui.toggleWake;
  const field = $('#findControl');
  const buttons = Array.from($('#quickRows').children);
  buttons.forEach((button, i) => {
    button.onclick = () => {
      const dest = rows[i][0];
      if (dest === 'breaks') return $('#breakStatus').click();
      open(dest);
    };
  });
  field.oninput = () => {
    const terms = field.value.trim().toLowerCase().split(/\s+/);
    $('#quickTiles').hidden = !!terms[0];
    buttons.forEach((button, i) => {
      const content = rows[i].join(' ').toLowerCase();
      button.hidden = !terms.every((term) => content.includes(term));
    });
    $('#noControl').hidden = buttons.some((b) => !b.hidden);
  };
  $('#panel').onkeydown = (e) => {
    if (e.isComposing) return;
    const options = buttons.filter((b) => !b.hidden);
    if (e.key === 'Enter' && e.target === field) {
      e.preventDefault();
      options[0]?.click();
    }
    if (e.target !== field && !buttons.includes(e.target)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const index = options.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
      (options[index] || field).focus();
    }
  };
  ui.panelSignal.addEventListener(
    'abort',
    () => {
      $('#panel').onkeydown = null;
    },
    { once: true }
  );
  update();
  return update;
}
