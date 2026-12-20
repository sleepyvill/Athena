const duration = (n) => (n >= 60 ? Math.floor(n / 60) + 'h ' + (n % 60) + 'm' : n + ' min');
const sum = (summary) => summary.activities.reduce((n, a) => n + a.minutes, 0);
const sourceNames = { games: 'Game timer', apps: 'Active app', screen: 'Screen', camera: 'Camera' };
export function personalPanel(name, s, ui) {
  const { $, html, icon, escape: esc, save, click, close, open, notify, form } = ui;
  const l = s.learning;
  const button = (id, symbol, label) =>
    `<button id="${id}" class="wide">${icon(symbol)}${label}${icon('chevron-right')}</button>`;
  const summary = `<div class="learnHead">
     <div><strong>${icon('brain')} Automatic learning</strong><small>${l.enabled ? 'On · ' + (l.share ? 'Model sharing enabled' : 'Saved on this PC') : 'Paused'}</small></div>
     <button id="toggleLearn">${icon(l.enabled ? 'pause' : 'play')}${l.enabled ? 'Pause' : 'Enable'}</button>
    </div>`;
  const remove = (item, label = 'Forget') =>
    `<button data-remove-note="${esc(item.id)}" aria-label="${label}" title="${label}">${icon('x')}</button>`;
  const patternRows = l.patterns
    .map(
      (n) =>
        `<article class="learnNote"><div><strong>${esc(n.text)}</strong><small>${esc(n.evidence)}</small></div>${remove(n, 'Dismiss pattern')}</article>`
    )
    .join('');
  function bind() {
    if ($('#toggleLearn'))
      click('#toggleLearn', async () => {
        await save('learning', { enabled: !l.enabled }, name);
      });
    for (const page of ['learning', 'memory', 'insights'])
      if ($('#show-' + page)) click('#show-' + page, () => open(page));
    for (const el of document.querySelectorAll('[data-remove-note]')) {
      click('[data-remove-note="' + el.dataset.removeNote + '"]', () =>
        save('forgetLearned', { id: el.dataset.removeNote }, name)
      );
    }
  }
  if (name === 'learning') {
    const toggle = (id, label, description) =>
      `<label class="learnToggle"><input id="learn-${id}" type="checkbox" ${l[id] ? 'checked' : ''}><span><strong>${esc(label)}</strong><small>${esc(description)}</small></span></label>`;
    html(`<form id="learnOptions">
      ${toggle('enabled', 'Automatic learning', 'Pause to stop collecting observations and using learned context.')}
      ${toggle('chats', 'Conversations', 'Learn from new messages and transcribed speech on this PC. English statements about preferences, goals and routines work best.')}
      ${toggle('activity', 'Shared activities', 'Count categories from automatic breaks and active screen or camera sharing. This switch starts no sensors.')}
      ${toggle('suggestions', 'Predict what comes next', 'Look for recurring topics, sequences and times of day. Short questions repeated on three days may appear as drafts. Nothing is sent automatically.')}
      ${s.config.provider !== 'local' ? toggle('share', 'Use learned notes with ' + s.providers[s.config.provider].label, 'Include selected notes and patterns in chat requests. Resets when you change the provider or model.') : '<p>Local Qwen can use learned notes when learning is on.</p>'}
      <p>Automatic notes stay separate from shared notes. Regular chat still uses your selected provider. Up to 100 learned notes and 30 days of activity totals are kept on this PC.</p>
      <button class="wide primary" id="applyLearning">Save preferences</button>
      </form>
      ${button('show-memory', 'brain', 'Review memories')}
      <button id="eraseLearning" class="wide danger">${icon('trash-2')} Erase learned data</button>
      <p>Chat history and manually saved notes have separate controls.</p>`);
    form('#learnOptions', async () => {
      const values = Object.fromEntries(
        ['enabled', 'chats', 'activity', 'suggestions', 'share'].map((k) => [
          k,
          !!$('#learn-' + k)?.checked
        ])
      );
      await save('learning', values, 'memory');
      notify(values.enabled ? 'Automatic learning enabled.' : 'Automatic learning paused.');
    });
    click('#eraseLearning', async () => {
      if (
        !confirm(
          'Erase all automatic notes, patterns and activity totals and pause learning? Manual notes and chat history will remain.'
        )
      )
        return;
      await save('clearLearned', {}, 'memory');
    });
    bind();
    return;
  }
  if (name === 'insights') {
    const cards = l.predictions.map(
      (n, i) => `<article class="forecast">
      <div class="learnNote"><div><small>${icon('sparkles')} A possible next step</small><strong>${esc(n.title)}</strong></div>${remove(n, 'Dismiss suggestion')}</div>
      <p>${esc(n.reason)} Tap to draft.</p>
      <button title="Draft this question" data-suggest="${i}">${esc(n.prompt)}${icon('pencil-line')}</button></article>`
    );
    const selected = $('#week')?.getAttribute('aria-pressed') === 'true' ? 'week' : 'today';
    const bars = l.timeline;
    const max = Math.max(1, ...bars.map((d) => d.chats));
    html(`${cards[0] || ''}<section class="week">
      <div class="sectionHeading"><strong>Past seven days</strong><small>On this PC</small></div>
      <div class="totals"><div><strong>${l.week.chats}</strong><small>Messages analyzed</small></div>
      <div><strong>${duration(sum(l.week))}</strong><small>Activity observed</small></div></div>
      <div class="bars" aria-label="Daily messages analyzed">${bars
        .map(
          (d) => `<div title="${d.date} · ${d.chats} messages">
        <b>${d.chats}</b><i style="height:${Math.max(2, Math.round((d.chats / max) * 66))}px"></i><small>${new Date(d.date + 'T12:00:00').toLocaleDateString('en', { weekday: 'short' })}</small></div>`
        )
        .join('')}</div>
    </section>
    <div class="sectionHeading"><h3>Activities</h3><div class="ranges"><button id="today" aria-pressed="true">Today</button><button id="week" aria-pressed="false">7 days</button></div></div>
    <div id="breakdown"></div>
    ${
      l.enabled && l.activity
        ? `<button class="wide" id="appsWatch">${icon('timer')} ${s.profile.breaks ? 'Automatic breaks' : 'Set up automatic breaks'}${icon('chevron-right')}</button>
     <p>When automatic breaks are on, recognized apps count toward your activity totals. Only categories are saved. A focused app can be idle.</p>`
        : ''
    }
    ${cards.length ? (cards.length > 1 ? '<h3>More suggestions</h3>' + cards.slice(1).join('') : '') : `<h3>What might be next</h3><p>${!l.enabled || !l.suggestions ? 'Enable learning and predictions to get suggestions.' : 'Suggestions appear after a pattern repeats on three different days. Try asking “What will I ask next?”'}</p>`}

    <h3>Patterns · ${l.patterns.length}</h3>${patternRows || '<p>Look for trends in repeated chat topics and activities. Five minutes in the same part of the day on three days makes an activity pattern.</p>'}
    ${button('show-memory', 'brain', 'Review memories')}
    ${button('show-learning', 'settings', 'Learning preferences')}`);
    const show = (range) => {
      const report = l[range];
      const total = sum(report);
      for (const k of ['today', 'week']) $('#' + k).setAttribute('aria-pressed', String(range === k));
      $('#breakdown').innerHTML =
        report.activities
          .map(
            (
              a
            ) => `<div class="activityLine"><div class="sectionHeading"><span>${esc(a.label)}</span><strong>${duration(a.minutes)}</strong></div>
         <div><i style="width:${(100 * a.minutes) / total}%"></i></div></div>`
          )
          .join('') +
        (total
          ? '<p>Estimated during sharing. This week’s sources include ' +
            l.sources.map((k) => sourceNames[k]).join(', ') +
            '.</p>'
          : '<p>No full minutes recorded for this period. Share a view or enable automatic breaks to see activity here.</p>');
    };
    show(selected);
    for (const k of ['today', 'week']) click('#' + k, () => show(k));
    for (const [index, item] of l.predictions.entries()) {
      click('[data-suggest="' + index + '"]', () => {
        if ($('#message').value.trim()) {
          notify('Finish your current draft first.');
          return;
        }
        close();
        $('#message').value = item.prompt;
        $('#message').dispatchEvent(new Event('input'));
        $('#message').focus();
      });
    }
    if ($('#appsWatch'))
      click('#appsWatch', () => {
        open('settings');
        $('#breakOptions')?.scrollIntoView({ block: 'center' });
      });
    bind();
    return;
  }
  const notes = l.notes.slice().reverse();
  const row = (n) => `<article class="learnNote" data-note="${esc(n.id)}">
    <div><small>${esc(n.kind)} · ${esc(n.source)} · ${new Date(n.at).toLocaleDateString('en', { month: 'short', day: 'numeric' })}</small><strong>${esc(n.text)}</strong></div>
    <button data-edit="${esc(n.id)}" aria-label="Edit learned memory">${icon('pencil-line')}</button>${remove(n)}</article>`;
  $('#panel').insertAdjacentHTML(
    'afterbegin',
    summary +
      `<div class="learnLinks"><button id="show-insights">${icon('sparkles')} Insights</button>
     <button id="show-learning">${icon('settings')} Preferences</button></div>
     <h3>Learned on this PC · ${notes.length}</h3>
     ${notes.length ? notes.slice(0, 4).map(row).join('') : '<p>Try “I prefer short answers” or “I’m learning Japanese.” Review and correct what Athena learns here.</p>'}
     ${notes.length > 4 ? '<details><summary>Show ' + (notes.length - 4) + ' more</summary>' + notes.slice(4).map(row).join('') + '</details>' : ''}
     <h3>Shared notes</h3>`
  );
  for (const note of notes) {
    click('[data-edit="' + note.id + '"]', () => {
      const el = $('[data-note="' + note.id + '"]');
      el.innerHTML = `<form id="update-${note.id}"><input aria-label="Edit note" name="text" maxlength="160" required value="${esc(note.text)}">
        <div class="learnLinks"><button type="submit" class="primary">Save edit</button><button type="button" id="cancel-${note.id}">Cancel</button></div></form>`;
      form('#update-' + note.id, (b) => save('editLearned', { id: note.id, text: b.text }, 'memory'));
      click('#cancel-' + note.id, () => open('memory'));
      el.querySelector('input').focus();
    });
  }
  bind();
}
