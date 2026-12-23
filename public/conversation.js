export function conversation(s, ui) {
  const { $, html, icon, escape, save, click } = ui;
  const turns = s.history.slice().sort((a, b) => b.at - a.at);
  html(`<div class="historyHead">
      <div class="searchField">${icon('search')}<input type="search" id="findTurn" placeholder="Search questions and replies" aria-label="Search questions and replies" autocomplete="off"></div>
      <div><span role="status" id="resultCount"></span>${turns.length && (s.solo || s.owner) ? '<button id="clear">Clear history</button>' : ''}</div>
    </div>
    <div id="turns"></div>
    <div class="nothing" id="noTurns" hidden>${icon('messages-square')}<strong></strong><p></p></div>`);
  const field = $('#findTurn');
  const when = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const today = when.format(new Date());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  function draw() {
    const words = field.value.toLowerCase().trim().split(/\s+/);
    let date = '',
      count = 0;
    const cards = [];
    turns.forEach(({ user, reply, at }, i) => {
      const text = (user + ' ' + reply).toLowerCase();
      if (!words.every((w) => text.includes(w))) return;
      count++;
      const group = when.format(at);
      if (group !== date) {
        date = group;
        cards.push(
          '<h3>' +
            (date === today ? 'Today' : date === when.format(yesterday) ? 'Yesterday' : date) +
            '</h3>'
        );
      }
      cards.push(`<article>
        <button class="readTurn" data-read="${i}" aria-label="Read reply to ${escape(user)}">
          <small>${escape(clock.format(at))}${icon('arrow-up-right')}</small>
          <strong>${escape(user)}</strong><span>${escape(reply)}</span>
        </button>
        <div class="turnActions"><button data-copy="${i}">${icon('copy')}Copy reply</button>
        <button data-edit-question="${i}">${icon('pencil-line')}Edit question</button></div>
      </article>`);
    });
    $('#turns').innerHTML = cards.join('');
    $('#resultCount').textContent =
      (s.solo ? 'Independent' : 'Shared') +
      ' · ' +
      count +
      (words[0] ? (count === 1 ? ' match' : ' matches') : count === 1 ? ' turn' : ' turns');
    $('#noTurns').hidden = count > 0;
    $('#noTurns strong').textContent = turns.length ? 'No matches' : 'No conversations yet';
    $('#noTurns p').textContent = turns.length
      ? 'Try fewer words or a different spelling.'
      : 'Your last 50 chat exchanges will appear here. Device commands stay out of history.';
    if ($('#clear')) $('#clear').hidden = !!words[0];
  }
  field.oninput = draw;
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) $('#turns [data-read]')?.click();
  };
  $('#turns').onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const { read, copy, editQuestion } = button.dataset;
    if (read !== undefined) ui.readTurn(turns[read]);
    if (copy !== undefined) ui.copy(turns[copy].reply);
    if (editQuestion !== undefined) ui.edit(turns[editQuestion].user);
  };
  if ($('#clear'))
    click('#clear', () => {
      if (
        confirm(
          s.solo
            ? 'Clear this independent conversation?'
            : 'Clear the conversation on all paired devices?'
        )
      )
        return save('clear', {}, 'history');
    });
  draw();
}

export function reader(turn, ui) {
  const { $, html, escape, icon } = ui;
  html(`<div class="reading">
    ${turn.user ? '<small>You</small><p>' + escape(turn.user) + '</p>' : ''}
    <div class="readerByline"><strong><img src="/mark.svg" alt="">Athena</strong>
    <button id="readerListen" title="Read aloud on this device">${icon('play')}Listen here</button></div>
    <div id="fullReply" tabindex="0" dir="auto">${escape(turn.reply)}</div>
    <button id="planReply" class="wide">${icon('calendar-plus')}Make a task</button>
    <div class="turnActions"><button id="readerCopy">${icon('copy')}Copy reply</button>
    ${turn.user ? '<button id="readerEdit">' + icon('pencil-line') + 'Edit question</button>' : ''}</div>
    </div>`);
  $('#planReply').onclick = () => {
    ui.close();
    ui.today.fromReply(turn.reply);
  };
  $('#readerListen').onclick = () => ui.listenHere(turn.reply);
  $('#readerCopy').onclick = () => ui.copy(turn.reply);
  if ($('#readerEdit')) $('#readerEdit').onclick = () => ui.edit(turn.user);
}
