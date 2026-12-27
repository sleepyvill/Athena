const $ = (q) => document.querySelector(q);
const minute = 60000;
const titles = { task: 'Task', reminder: 'Reminder', focus: 'Focus', break: 'Break', timer: 'Timer' };
const countdown = (ms) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [
    seconds >= 3600 ? Math.floor(seconds / 3600) : null,
    Math.floor((seconds % 3600) / 60),
    seconds % 60
  ]
    .filter((n) => n !== null)
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
};
const isSession = (t) => t.kind === 'focus' || t.kind === 'break';

export function createToday({ icon, notify, refresh, request, open, listenHere, chime, prepareChime }) {
  let data,
    offset = 0,
    tick,
    shownKey = '',
    drawing,
    previousDue,
    seed,
    busy = false;
  const now = () => Date.now() + offset;
  const entries = () => data?.agenda || [];
  const active = () => entries().filter((t) => !t.done);
  const format = (value, options) =>
    new Date(value).toLocaleString('en-US', { ...options, timeZone: data.zone });
  const day = (value) => format(value, { year: 'numeric', month: 'short', day: 'numeric' });
  const time = (value) => format(value, { hour: 'numeric', minute: '2-digit' });
  const label = (t) =>
    t.remaining
      ? 'Paused'
      : t.due <= now()
        ? 'Due now'
        : (day(t.due) === day(now()) ? 'Today' : format(t.due, { month: 'short', day: 'numeric' })) +
          ' · ' +
          time(t.due);
  function dateInput(value) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: data.zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      })
        .formatToParts(value)
        .map((p) => [p.type, p.value])
    );
    return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute;
  }
  async function change(body, after) {
    if (busy || !data) return;
    if (
      (body.action === 'add' && body.kind !== 'task') ||
      ['resume', 'nextSession', 'snooze', 'extend'].includes(body.action)
    )
      prepareChime();
    busy = true;
    try {
      await request('agenda', { ...body, solo: data.solo });
      after?.();
      await refresh(true);
    } catch (e) {
      notify(e.message);
      refresh(true).catch(() => {});
    } finally {
      busy = false;
    }
  }
  const action = (t, action, extra = {}) => change({ id: t.id, version: t.version, action, ...extra });
  function pulse(force = false) {
    clearTimeout(tick);
    tick = undefined;
    const dock = $('#today'),
      alert = $('#dueCard');
    if (!data) {
      previousDue = seed = undefined;
      dock.setAttribute('aria-label', 'Today');
      dock.title = $('#dueName').textContent = $('#dueKind').textContent = '';
      $('#dueDone').onclick = $('#dueLater').onclick = null;
      alert.hidden = true;
      dock.hidden = true;
      shownKey = '';
      return;
    }
    dock.hidden = false;
    const list = active(),
      n = now();
    const due = list.filter((t) => t.due <= n).sort((a, b) => a.due - b.due);
    if (!document.hidden && previousDue && due.some((t) => !previousDue.has(t.id + ':' + t.due)))
      chime();
    previousDue = new Set(due.map((t) => t.id + ':' + t.due));
    const next =
      list.filter((t) => t.duration && t.due > n).sort((a, b) => a.due - b.due)[0] ||
      list.find((t) => t.remaining);
    const key = [...due.map((t) => t.version), drawing ? day(n) : ''].join('|');
    if (force || shownKey !== key) {
      shownKey = key;
      alert.hidden = !due.length;
      dock.classList.toggle('due', !!due.length);
      dock.classList.toggle('running', !!next && !due.length);
      if (due.length) {
        const first = due[0];
        $('#dueName').textContent = first.title;
        $('#dueKind').textContent =
          (first.kind === 'reminder' ? 'Due now' : titles[first.kind] + ' finished') +
          (due.length > 1 ? ' · +' + (due.length - 1) + ' more' : '');
        $('#dueDone').onclick = () => action(first, 'done');
        const later = $('#dueLater');
        later.textContent =
          first.kind === 'focus' ? '5m break' : first.kind === 'break' ? 'Focus again' : '+10m';
        later.setAttribute('aria-label', isSession(first) ? later.textContent : 'Snooze for 10 minutes');
        later.onclick = () =>
          isSession(first) ? action(first, 'nextSession') : action(first, 'snooze', { minutes: 10 });
      } else {
        $('#dueName').textContent = $('#dueKind').textContent = '';
        $('#dueDone').onclick = $('#dueLater').onclick = null;
      }
      drawing?.();
    }
    const caption = due.length
      ? due.length + ' due'
      : next
        ? countdown(next.remaining || next.due - n)
        : 'Today';
    if ($('#today span').textContent !== caption) $('#today span').textContent = caption;
    const captionTitle = due.length
      ? 'Today · ' + caption
      : next
        ? next.title + (next.remaining ? ' · Paused' : '') + ' · ' + caption
        : 'Today · Tasks, reminders and timers';
    if (dock.title !== captionTitle) {
      dock.title = captionTitle;
      dock.setAttribute(
        'aria-label',
        captionTitle.startsWith('Today') ? captionTitle : 'Today · ' + captionTitle
      );
      $('#today use').setAttribute(
        'href',
        '/icons.svg#' +
          (due.length ? 'bell' : next?.remaining ? 'pause' : next ? 'timer' : 'calendar-days')
      );
    }
    if (drawing) {
      for (const t of list.filter((t) => t.duration)) {
        const el = $('#time-' + t.id);
        if (!el) continue;
        const left = t.remaining ?? t.due - n;
        el.textContent = countdown(left);
        if (isSession(t))
          $('#focusDial').style.setProperty(
            '--elapsed',
            Math.max(0, Math.min(1, 1 - left / t.duration)) + 'turn'
          );
      }
    }
    if (document.hidden) return;
    const delay = next && !next.remaining ? 1000 : 60000;
    const deadline = Math.min(...list.filter((t) => t.due > n).map((t) => t.due - n), delay);
    if (drawing || deadline < 60000 || list.some((t) => t.due > n))
      tick = setTimeout(() => pulse(), Math.max(40, deadline));
  }
  function sync(state, hostTime) {
    if (hostTime) offset = hostTime - Date.now();
    if (data && state === data) return;
    const changed =
      !data ||
      data.solo !== state?.solo ||
      JSON.stringify(data.agenda) !== JSON.stringify(state?.agenda) ||
      JSON.stringify(data.calendar) !== JSON.stringify(state?.calendar) ||
      JSON.stringify(data.loops) !== JSON.stringify(state?.loops) ||
      JSON.stringify(data.weather) !== JSON.stringify(state?.weather) ||
      JSON.stringify(data.journal) !== JSON.stringify(state?.journal) ||
      JSON.stringify(data.dream) !== JSON.stringify(state?.dream) ||
      JSON.stringify(data.letter) !== JSON.stringify(state?.letter) ||
      JSON.stringify(data.focusReceipt) !== JSON.stringify(state?.focusReceipt);
    if (data?.solo !== state?.solo) previousDue = undefined;
    data = state;
    if (changed || !tick) pulse(changed);
  }
  document.addEventListener('visibilitychange', () => pulse());
  $('#dueOpen').onclick = () => open('today');

  function panel({ html, escape: esc, panelSignal }) {
    const button = (action, glyph, label, compact = false) =>
      `<button type="button" data-do="${action}" title="${label}" aria-label="${label}">${icon(glyph)}${compact ? '' : label}</button>`;
    const heading = (text, count) => `<h3>${text} <small>${count}</small></h3>`;
    const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    html(`<section id="dayView">
     <div class="dayHead"><div><strong id="dayDate"></strong><small>${data.solo ? 'Independent · This device' : 'Shared with paired devices'}</small></div>
       <button id="readDay">${icon('volume-2')}Brief me</button>
       <button id="copyBrief">${icon(canShare ? 'arrow-up-right' : 'copy')}${canShare ? 'Share brief' : 'Copy brief'}</button></div>
     <p id="briefing" hidden></p>
     <div id="selfCheckBanner" class="selfCheckBanner" role="status" hidden></div>
     <div id="dayExtras"></div>
     <div id="session"></div>
     <div id="focusReceiptCard"></div>
     <form id="addPlan">
      <div id="planKinds">${['task', 'reminder', 'timer'].map((k) => `<button type="button" data-kind="${k}">${titles[k]}</button>`).join('')}</div>
      <div id="editHeading" hidden><strong>Edit item</strong><button type="button" id="editCancel">Cancel</button></div>
      <div class="planEntry"><input maxlength="180" id="planName" aria-label="Item title" autocomplete="off"><button id="planSave" class="primary"></button></div>
      <div id="whenPlan" hidden>
       <div id="dayPresets"><button type="button" data-soon="10">In 10 min</button><button type="button" data-soon="60">In 1 hour</button><button type="button" data-soon="tomorrow">Tomorrow 9 AM</button></div>
       <label for="planTime">PC time · ${esc(data.zone)}</label>
       <input type="datetime-local" id="planTime"><select aria-label="Repeat" id="planRepeat"><option value="once">Once</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option></select>
      </div>
      <div id="timerPlan" hidden><label>Minutes<input type="number" min="0" max="1440" value="5" id="timerMinutes"></label><label>Seconds<input type="number" min="0" max="59" value="0" id="timerSeconds"></label></div>
     </form>
     <div id="dayItems"></div>
     <div id="loopList"></div>
     <div id="journalCard"></div>
     <div id="acornList"></div>
     <div id="dayTips"><strong>${icon('mic')}Try saying</strong>
       <p>“Remind me in ten minutes to stretch.”<br>“Add reading to my list.”<br>“Start a timer for five minutes.”</p>
       <small>Keep Athena running on your PC. Open this chat on your phone to see alerts.</small></div>
   </section>`);
    let kind = 'task',
      editing,
      focusMinutes = 25;
    const controls = $('#addPlan');
    function choose(k, item) {
      kind = k;
      editing = item;
      $('#editHeading').hidden = !editing;
      $('#planKinds').hidden = !!editing;
      if (item) $('#planName').value = item.title;
      for (const b of controls.querySelectorAll('[data-kind]'))
        b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
      $('#whenPlan').hidden = kind !== 'reminder';
      $('#timerPlan').hidden = kind !== 'timer' || !!editing;
      $('#planTime').disabled = kind !== 'reminder';
      $('#planTime').required = kind === 'reminder';
      for (const el of controls.querySelectorAll('#timerPlan input'))
        el.disabled = $('#timerPlan').hidden;
      if (kind === 'reminder') {
        $('#planTime').value = dateInput(item?.due || now() + 3600000);
        $('#planRepeat').value = item?.repeat || 'once';
      }
      $('#planName').placeholder = editing
        ? 'Title'
        : { task: 'What needs doing?', reminder: 'Remind me to…', timer: 'Timer name (optional)' }[kind];
      $('#planName').required = kind !== 'timer' || !!editing;
      const save = $('#planSave');
      save.innerHTML = icon(editing ? 'check' : kind === 'timer' ? 'play' : 'plus');
      save.title = editing ? 'Save changes' : kind === 'timer' ? 'Start timer' : 'Add ' + kind;
      save.setAttribute('aria-label', save.title);
    }
    for (const b of controls.querySelectorAll('[data-kind]')) b.onclick = () => choose(b.dataset.kind);
    for (const b of controls.querySelectorAll('[data-soon]'))
      b.onclick = () => {
        const delay = b.dataset.soon;
        $('#planTime').value =
          delay === 'tomorrow'
            ? dateInput(now() + 86400000).slice(0, 10) + 'T09:00'
            : dateInput(now() + Number(delay) * minute);
      };
    function reset() {
      $('#planName').value = '';
      choose('task');
    }
    $('#editCancel').onclick = reset;
    controls.onsubmit = (e) => {
      e.preventDefault();
      const title = $('#planName').value.trim() || (!editing && kind === 'timer' ? 'Timer' : '');
      const b = editing
        ? { action: 'edit', id: editing.id, version: editing.version, title }
        : { action: 'add', kind, title };
      if (kind === 'timer' && !editing)
        b.duration = Number($('#timerMinutes').value) * minute + Number($('#timerSeconds').value) * 1000;
      if (kind === 'reminder') {
        b.date = $('#planTime').value;
        b.repeat = $('#planRepeat').value;
        if (editing && dateInput(editing.due) === b.date && editing.repeat === b.repeat) delete b.date;
      }
      change(b, () => {
        if (controls.isConnected) {
          reset();
          if (matchMedia('(pointer:fine)').matches) $('#planName').focus();
        }
      });
    };
    choose(kind);
    if (seed) {
      choose(seed.kind);
      $('#planName').value = seed.text;
      seed = undefined;
    }
    $('#readDay').onclick = async () => {
      try {
        const { reply } = await request('agenda', { action: 'brief', solo: data.solo }, panelSignal);
        if (panelSignal.aborted) return;
        $('#briefing').textContent = reply;
        $('#briefing').hidden = false;
        listenHere(reply);
      } catch (e) {
        if (!panelSignal.aborted) notify(e.message);
      }
    };
    $('#copyBrief').onclick = async () => {
      try {
        let reply = $('#briefing').hidden ? '' : $('#briefing').textContent.trim();
        if (!reply) {
          const result = await request('agenda', { action: 'brief', solo: data.solo }, panelSignal);
          if (panelSignal.aborted) return;
          reply = String(result?.reply || '').trim();
          if (reply) {
            $('#briefing').textContent = reply;
            $('#briefing').hidden = false;
          }
        }
        if (!reply) {
          notify('Nothing to copy yet.');
          return;
        }
        if (canShare) {
          try {
            await navigator.share({ title: 'Athena brief', text: reply });
            return;
          } catch (e) {
            if (e && e.name === 'AbortError') return;
          }
        }
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is not available here.');
        await navigator.clipboard.writeText(reply);
        notify('Brief copied.');
      } catch (e) {
        if (!panelSignal.aborted) notify(e.message || 'Could not copy the brief.');
      }
    };
    function drawSession(t, counts) {
      const left = t ? countdown(t.remaining ?? t.due - now()) : focusMinutes + ':00';
      const nextStep = t?.kind === 'focus' ? '5m break' : 'Focus again';
      const actions = !t
        ? ''
        : t.due <= now()
          ? button('nextSession', t.kind === 'focus' ? 'coffee' : 'play', nextStep) +
            button('done', 'check', 'Finish')
          : (t.remaining ? button('resume', 'play', 'Resume') : button('pause', 'pause', 'Pause')) +
            button('extend', 'plus', '5 min') +
            button('remove', 'x', 'End session', true);
      return `<div class="dayHero" ${t ? 'data-id="' + t.id + '"' : ''}>
       <div id="focusDial"><div><b ${t ? 'id="time-' + t.id + '"' : ''}>${left}</b><small>${t?.remaining ? 'Paused' : t?.due <= now() ? 'Finished' : t?.kind === 'break' ? 'Break' : 'Focus'}</small></div></div>
       <div class="focusInfo"><strong>${t ? esc(t.title) : 'Focus session'}</strong><small>${counts}</small>
       ${
         t
           ? `<div class="planActions">${actions}</div>`
           : `<div id="focusChoices">${[15, 25, 45].map((m) => `<button data-period="${m}" aria-pressed="${focusMinutes === m}">${m}m</button>`).join('')}</div>
        <div class="planActions">${button('focus', 'play', 'Start')}${button('break', 'coffee', '5m break')}</div>`
       }
       </div></div>`;
    }
    function row(t) {
      const late = t.due <= now() && !t.done;
      const timer = !!t.duration;
      const sub = t.done
        ? 'Completed · ' + day(t.done)
        : timer
          ? t.remaining
            ? 'Paused'
            : 'Timer'
          : t.kind === 'reminder'
            ? label(t) + (t.repeat !== 'once' ? ' · ' + t.repeat : '')
            : '';
      return `<div class="entry ${late ? 'late' : ''} ${t.done ? 'finished' : ''}" data-id="${t.id}">
       <div class="entryLine">${button(t.done ? 'reopen' : 'done', t.done ? 'circle-check' : t.kind === 'task' ? 'circle' : 'check', t.done ? 'Reopen task' : 'Mark done', true)}
       <div><strong>${esc(t.title)}</strong>${sub ? '<small>' + esc(sub) + '</small>' : ''}</div>
       ${timer && !t.done ? '<b id="time-' + t.id + '"></b>' : ''}
       ${t.kind === 'task' && !t.done ? `<button data-do="star" aria-label="Prioritize" aria-pressed="${!!t.star}">${icon('sparkles')}</button>` : ''}
       ${button('more', 'ellipsis', 'Item options', true)}</div>
       ${!t.done && (timer || late) ? `<div class="planActions">${late ? button('snooze', 'clock-3', 'Snooze 10m') : t.remaining ? button('resume', 'play', 'Resume') : button('pause', 'pause', 'Pause')}${timer ? button('extend', 'plus', '5 min') : ''}</div>` : ''}
       <div class="planActions options" hidden>${!t.done ? button('edit', 'pencil-line', 'Edit') : ''}${!t.done && t.kind === 'task' ? button('focus', 'focus', 'Focus') : ''}${button('remove', 'trash-2', 'Remove')}</div>
     </div>`;
    }
    function draw() {
      const tasks = active(),
        all = entries(),
        today = day(now());
      const completed = all.filter((t) => t.kind === 'task' && t.done);
      const done = completed.filter((t) => day(t.done) === today).length;
      const focus = tasks.find(isSession);
      const other = tasks
        .filter((t) => !isSession(t) && t.kind !== 'task')
        .sort((a, b) => (a.due || Infinity) - (b.due || Infinity));
      const todo = tasks
        .filter((t) => t.kind === 'task')
        .sort((a, b) => Number(!!b.star) - Number(!!a.star));
      $('#dayDate').textContent = format(now(), { weekday: 'long', month: 'short', day: 'numeric' });
      $('#session').innerHTML = drawSession(
        focus,
        done
          ? done + ' completed today'
          : todo.length
            ? todo.length + ' open ' + (todo.length === 1 ? 'task' : 'tasks')
            : 'One thing at a time'
      );
      const list = $('#dayItems');
      const expanded = list.querySelector('[data-id] .options:not([hidden])')?.closest('[data-id]')
        .dataset.id;
      const past = list.querySelector('details')?.open;
      list.innerHTML =
        (other.length ? heading('Timers & reminders', other.length) + other.map(row).join('') : '') +
        (todo.length ? heading('Tasks', todo.length) + todo.map(row).join('') : '') +
        (completed.length
          ? `<details ${past ? 'open' : ''}><summary>Completed · ${completed.length}</summary>${completed.map(row).join('')}</details>`
          : '');
      const extras = $('#dayExtras');
      if (extras) {
        const w = data.weather;
        const cal = (data.calendar || []).slice(0, 4);
        extras.innerHTML =
          (w
            ? `<div class="dayExtra weather"><strong>${w.temp}°C</strong><span>${esc(w.description)}${w.rainNextHour >= 50 ? ' · rain likely' : ''}</span></div>`
            : '') +
          (cal.length
            ? `<div class="dayExtra cal"><strong>${icon('calendar-days')}Calendar</strong><div>${cal
                .map(
                  (e) =>
                    `<span class="calRow"><b>${esc(e.title)}</b><small>${e.allDay ? 'All day' : time(e.start)}</small></span>`
                )
                .join('')}</div></div>`
            : '');
      }
      const loopsBox = $('#loopList');
      if (loopsBox) {
        const items = data.loops?.items || [];
        loopsBox.innerHTML = items.length
          ? heading('Hanging', items.filter((i) => i.state === 'open').length) +
            items
              .map((i) => {
                const pending = i.state === 'candidate';
                return `<div class="entry loop ${pending ? 'pending' : ''}" data-loop-id="${i.id}">
                  <div class="entryLine"><div><strong>${esc(i.text)}</strong><small>${pending ? 'Keep this loop?' : 'Open · ' + i.age + 'd'}</small></div>
                  <button type="button" data-loop="${pending ? 'keep' : 'close'}" data-id="${i.id}" data-version="${i.version}" aria-label="${pending ? 'Keep loop' : 'Close loop'}">${icon('check')}</button>
                  <button type="button" data-looped="${esc(i.id)}" data-id="${esc(i.id)}" data-version="${i.version}" aria-label="Edit loop">${icon('pencil-line')}</button>
                  <button type="button" data-loop="drop" data-id="${i.id}" data-version="${i.version}" aria-label="Drop loop">${icon('x')}</button></div>
                </div>`;
              })
              .join('')
          : '';
      }
      const focusReceiptBox = $('#focusReceiptCard');
      if (focusReceiptBox) {
        const receipt = data.focusReceipt;
        const fresh = receipt && now() - receipt.at < 24 * 3600000;
        focusReceiptBox.innerHTML = fresh
          ? `<div class="dreamPage"><strong>Focus receipt · ${esc(receipt.title)}</strong><p>${esc(receipt.text)}</p></div>`
          : '';
      }
      const journalBox = $('#journalCard');
      if (journalBox) {
        const j = data.journal;
        if (j) {
          const dream = data.dream;
          journalBox.innerHTML =
            heading(
              'Journal',
              (j.mood ? 'mood ' + j.mood + '/5' : 'not checked in') + (j.energy ? ' · energy ' + j.energy + '/5' : '')
            ) +
            `<div class="moodRow" role="group" aria-label="Mood today">${[1, 2, 3, 4, 5]
              .map(
                (n) =>
                  `<button type="button" data-jmood="${n}" aria-pressed="${j.mood === n}" aria-label="Mood ${n} of 5">${['😞', '😕', '😐', '🙂', '😄'][n - 1]}</button>`
              )
              .join('')}</div>` +
            `<div class="energyRow"><small>Energy</small><div class="moodRow" role="group" aria-label="Energy today">${[1, 2, 3, 4, 5]
              .map(
                (n) =>
                  `<button type="button" data-jenergy="${n}" aria-pressed="${j.energy === n}" aria-label="Energy ${n} of 5">${n}</button>`
              )
              .join('')}</div></div>` +
            `<div class="jNote"><input id="jNote" maxlength="4000" placeholder="One line about today" value="${esc(j.note || '')}"><button type="button" data-jnote="1">${icon('check')}</button></div>` +
            (j.habits || [])
              .map((h) => {
                const cells = (j.heatmaps?.[h.id] || [])
                  .slice(-84)
                  .map((c) => `<i class="${c.value > 0 ? 'on' : ''}" title="${esc(c.day)}"></i>`)
                  .join('');
                return `<div class="entry habitRow"><div class="entryLine"><div><strong>${esc(h.name)}</strong>${h.kind === 'count' ? `<small>${h.value ?? 0}/${h.target}${h.unit ? ' ' + esc(h.unit) : ''}</small>` : ''}${h.question ? '<small>' + esc(h.question) + '</small>' : ''}</div>${h.kind === 'count' && !h.done ? `<button type="button" data-habitinc="${esc(h.id)}" data-next="${Math.min(h.target, (h.value || 0) + 1)}" aria-label="Add one to ${esc(h.name)}">+1</button>` : ''}<button type="button" data-habit="${h.id}" data-value="${h.done ? '0' : h.kind === 'count' ? h.target : 1}" aria-pressed="${!!h.done}" aria-label="Toggle ${esc(h.name)}">${icon(h.done ? 'circle-check' : 'circle')}</button><button type="button" data-habitremove="${esc(h.id)}" aria-label="Remove habit ${esc(h.name)}">${icon('trash-2')}</button></div><div class="heatRow" aria-hidden="true">${cells}</div></div>`;
              })
              .join('') +
            `<button type="button" class="wide" data-habitadd="1">${icon('plus')} Add habit</button>` +
            (j.review?.body
              ? `<div class="dreamPage"><strong>Weekly review</strong><p>${esc(j.review.body.slice(0, 400))}</p></div>`
              : '') +
            (dream
              ? `<div class="dreamPage"><strong>Pallas's notebook · ${esc(dream.date)}</strong><p>${esc(dream.text)}</p></div>`
              : '') +
            (data.letter
              ? `<div class="dreamPage"><strong>Pallas's letter · week of ${esc(data.letter.week)}</strong><p>${esc(data.letter.text)}</p></div>`
              : '');
        }
      }
      const acornBox = $('#acornList');
      if (acornBox) {
        const acorns = (data.acorns || []).filter((a) => a.state !== 'opened');
        const describeAcorn = (c = {}) => {
          if (c.type === 'date') return 'until ' + new Date(c.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
          if (c.type === 'phrase') return 'when you say “' + c.phrase + '”';
          if (c.type === 'loop') return 'when “' + c.keyword + '” closes';
          return 'sealed';
        };
        acornBox.innerHTML = acorns.length
          ? heading('Acorns', acorns.length) +
            acorns
              .map(
                (a) =>
                  `<div class="entry acorn ${a.state}"><div class="entryLine"><div><strong>${a.state === 'released' ? esc(a.preview || 'Ready to dig') : '🔒 Sealed acorn'}</strong><small>${esc(describeAcorn(a.condition))}</small></div>${a.state === 'released' ? `<button type="button" data-acorn="${esc(a.id)}">Dig</button>` : ''}</div></div>`
              )
              .join('')
          : '';
      }
      if (expanded) {
        const el = list.querySelector('[data-id="' + expanded + '"] .options');
        if (el) el.hidden = false;
      }
      $('#dayTips').hidden = tasks.length > 3;
    }
    $('#dayView').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.jmood) {
        request('journal', { action: 'mood', score: Number(b.dataset.jmood) }).then(() => refresh(true)).catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.jenergy) {
        request('journal', { action: 'energy', score: Number(b.dataset.jenergy) }).then(() => refresh(true)).catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.jnote) {
        const text = $('#jNote')?.value || '';
        request('journal', { action: 'note', text }).then(() => { notify('Saved.'); return refresh(true); }).catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.acorn) {
        request('acorns', { action: 'dig', id: b.dataset.acorn })
          .then((res) => { if (res?.text) notify(res.text); return refresh(true); })
          .catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.habitremove) {
        const habit = (data.journal?.habits || []).find((h) => h.id === b.dataset.habitremove);
        if (!confirm('Remove habit “' + (habit?.name || 'this habit') + '”? Past check-ins stay in the journal export.')) return;
        request('journal', { action: 'habitArchive', id: b.dataset.habitremove })
          .then(() => {
            notify('Habit removed.');
            return refresh(true);
          })
          .catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.habitinc) {
        request('journal', { action: 'habitToggle', habitId: b.dataset.habitinc, value: Number(b.dataset.next) })
          .then(() => refresh(true))
          .catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.habit) {
        request('journal', { action: 'habitToggle', habitId: b.dataset.habit, value: b.dataset.value === '1' ? 1 : b.dataset.value === '0' ? 0 : Number(b.dataset.value) }).then(() => refresh(true)).catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.habitadd) {
        const name = prompt('Habit name');
        if (!name) return;
        request('journal', { action: 'habitAdd', name }).then(() => refresh(true)).catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.looped) {
        const loop = (data.loops?.items || []).find((i) => i.id === b.dataset.looped);
        const input = prompt('Edit loop', loop?.text || '');
        if (input === null) return;
        const next = input.trim();
        if (!next) {
          notify('Write at least a few words.');
          return;
        }
        request('loops', {
          action: 'edit',
          id: b.dataset.looped,
          version: Number(b.dataset.version),
          text: next
        })
          .then(() => refresh(true))
          .catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.loop) {
        request('loops', {
          action: b.dataset.loop,
          id: b.dataset.id,
          version: Number(b.dataset.version)
        })
          .then(() => refresh(true))
          .catch((err) => notify(err.message));
        return;
      }
      if (b.dataset.period) {
        focusMinutes = Number(b.dataset.period);
        draw();
        return;
      }
      const a = b.dataset.do;
      if (!a) return;
      const box = b.closest('[data-id]');
      const t = entries().find((item) => item.id === box?.dataset.id);
      if (a === 'focus' || a === 'break')
        return change({
          action: 'add',
          kind: a,
          title: t?.title || titles[a],
          duration: (a === 'focus' ? focusMinutes : 5) * minute
        });
      if (!t) return;
      if (a === 'more') {
        const el = box.querySelector('.options');
        el.hidden = !el.hidden;
        b.setAttribute('aria-expanded', String(!el.hidden));
        return;
      }
      if (a === 'edit') {
        choose(t.kind, t);
        controls.scrollIntoView({ block: 'center' });
        $('#planName').focus({ preventScroll: true });
        return;
      }
      if (
        a === 'remove' &&
        !confirm('Remove “' + t.title + '” from ' + (data.solo ? 'this list' : 'the shared list') + '?')
      )
        return;
      action(t, a, a === 'snooze' ? { minutes: 10 } : {});
    };
    drawing = draw;
    panelSignal.addEventListener(
      'abort',
      () => {
        drawing = null;
      },
      { once: true }
    );
    pulse(true);
    const selfCheckBanner = $('#selfCheckBanner');
    let selfCheckDismissed = false;
    try {
      selfCheckDismissed = sessionStorage.getItem('athenaSelfCheckDismissed') === '1';
    } catch {}
    if (data.owner && selfCheckBanner && !selfCheckDismissed) {
      request('selfcheck', { action: 'run' })
        .then((result) => {
          if (panelSignal.aborted || !selfCheckBanner.isConnected) return;
          const report = result?.report;
          if (!report || report.ok !== false || !Array.isArray(report.warnings) || !report.warnings.length)
            return;
          selfCheckBanner.hidden = false;
          selfCheckBanner.innerHTML =
            '<strong>' +
            icon('shield-check') +
            'Athena needs attention</strong><p>' +
            esc(report.warnings.slice(0, 2).join(' ')) +
            '</p><div class="row"><button type="button" id="selfCheckOpen">Open self-check</button><button type="button" id="selfCheckDismiss">Dismiss</button></div>';
          const openBtn = $('#selfCheckOpen');
          const dismissBtn = $('#selfCheckDismiss');
          if (openBtn)
            openBtn.onclick = () => {
              open('settings');
              const filter = $('#settingsFilter');
              if (filter) {
                filter.value = 'self-check';
                filter.dispatchEvent(new Event('input', { bubbles: true }));
              }
              const runBtn = $('#runSelfCheck');
              if (runBtn) runBtn.click();
            };
          if (dismissBtn)
            dismissBtn.onclick = () => {
              selfCheckBanner.hidden = true;
              try {
                sessionStorage.setItem('athenaSelfCheckDismissed', '1');
              } catch {}
            };
        })
        .catch(() => {});
    }
  }
  return {
    panel,
    sync,
    fromReply(text, kind = 'task') {
      seed = { text: text.replace(/\s+/g, ' ').trim().slice(0, 180), kind };
      open('today');
    }
  };
}
