import { randomUUID } from 'node:crypto';
import { check, normalize } from './devices.js';

const minute = 60000;
const words =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' '
  );
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function number(text) {
  if (/^\d+$/.test(text)) return Number(text);
  if (/^(a|an)$/.test(text)) return 1;
  if (words.includes(text)) return words.indexOf(text);
  const [a, b, ...rest] = text.split(' ');
  if (tens.indexOf(a) < 2 || rest.length || (b && !(words.indexOf(b) > 0 && words.indexOf(b) < 10)))
    return NaN;
  return tens.indexOf(a) * 10 + (b ? words.indexOf(b) : 0);
}
function duration(input) {
  const text = input
    .toLowerCase()
    .replace(/(?<=[a-z0-9])-(?=[a-z])/g, ' ')
    .replace(/,? and /g, ' ')
    .replace(/^half (?:an? )?hour$/, '30 minutes');
  let seconds = 0,
    tail = text.trim();
  while (tail) {
    const part = tail.match(/^([\da-z ]+?)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?|[hms])\b\s*/);
    if (!part) return NaN;
    seconds += number(part[1].trim()) * { h: 3600, m: 60, s: 1 }[part[2][0]];
    tail = tail.slice(part[0].length);
  }
  return seconds * 1000;
}
function length(ms) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  const unit = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
  return [
    seconds >= 3600 && unit(Math.floor(seconds / 3600), 'hour'),
    seconds % 3600 >= 60 && unit(Math.floor((seconds % 3600) / 60), 'minute'),
    seconds % 60 && unit(seconds % 60, 'second')
  ]
    .filter(Boolean)
    .join(' ');
}
function when(ms) {
  return new Date(ms).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}
const weekdays = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ');
const dateWord =
  '(?:today|tomorrow|every day|daily|every weekday|(?:on |every )?(?:' + weekdays.join('|') + '))';
const clockPattern = new RegExp(
  '^(' + dateWord + ' )?(?:at )?([0-9]{1,2})(?::([0-9]{2}))? *(am|pm)?( ' + dateWord + ')?$'
);
function parseClock(spec, now) {
  const text = spec
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\bnoon\b/, '12 pm')
    .replace(/\bmidnight\b/, '12 am')
    .trim();
  const m = clockPattern.exec(
    text.replace(/\b([a-z]+)(?= [ap]m\b)/, (word) =>
      words.includes(word) ? String(number(word)) : word
    )
  );
  if (!m || (m[1] && m[5])) return;
  const day = (m[1] || m[5] || '').trim();
  const weekday = weekdays.indexOf(day.replace(/^(on |every )/, ''));
  let h = +m[2],
    min = +(m[3] || 0);
  if (min > 59 || h > 23 || (m[4] && (h > 12 || !h))) return;
  if (!m[4] && !m[3] && h >= 1 && h <= 12) return;
  if (m[4]) h = (h % 12) + (m[4] === 'pm' ? 12 : 0);
  const date = new Date(now);
  if (day === 'tomorrow') date.setDate(date.getDate() + 1);
  if (weekday >= 0) date.setDate(date.getDate() + ((weekday + 7 - date.getDay()) % 7));
  date.setHours(h, min, 0, 0);
  if (+date <= now && day !== 'today') date.setDate(date.getDate() + (weekday >= 0 ? 7 : 1));
  const repeat =
    weekday >= 0 && day.startsWith('every ')
      ? 'weekly'
      : day === 'every weekday'
        ? 'weekdays'
        : day === 'daily' || day === 'every day'
          ? 'daily'
          : 'once';
  while (repeat === 'weekdays' && [0, 6].includes(date.getDay())) date.setDate(date.getDate() + 1);
  if (date.getHours() !== h) return;
  return { due: +date, repeat };
}
function reminder(input, now) {
  const before = input.match(/^(.+?) (?:to|about) (.+)$/i);
  const after = input.match(/^(?:to |about )?(.+)\s+in (.+)$/i);
  if (before) {
    const spec = before[1];
    if (/^in /i.test(spec)) return { title: before[2], due: now + duration(spec.slice(3)) };
    const time = parseClock(spec, now);
    if (time) return { title: before[2], ...time };
  }
  if (after && Number.isFinite(duration(after[2])))
    return { title: after[1], due: now + duration(after[2]) };
  const parts = input.replace(/^(?:to |about )/i, '').split(' ');
  for (let i = 1; i < parts.length; i++) {
    const tail = parts.slice(i).join(' ');
    if (!/^(at |tomorrow |today |every |daily |on |[a-z]+day )/i.test(tail)) continue;
    // A time at the end must not silently override a date we couldn't parse.
    const title = parts.slice(0, i).join(' ');
    if (
      /\b(?:next|this) (?:week|month|year|[a-z]+day)\b|\bon (?:[a-z]+day|[a-z]+ \d+|\d)|\bin \w+ (?:days?|weeks?)\b/i.test(
        title
      )
    )
      return;
    const time = parseClock(tail, now);
    if (time) return { title, ...time };
  }
}
function localDate(value) {
  check(
    typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value),
    'Choose a date and time.'
  );
  const date = new Date(value);
  const [year, month, day, hour, minute] = value.split(/[-T:]/).map(Number);
  check(
    date.getFullYear() === year &&
      date.getMonth() + 1 === month &&
      date.getDate() === day &&
      date.getHours() === hour &&
      date.getMinutes() === minute,
    'Choose a valid time in the PC time zone.'
  );
  return +date;
}
function nextOccurrence(item, now) {
  const date = new Date(item.anchor);
  const step = item.repeat === 'weekly' ? 7 : 1;
  do {
    date.setDate(date.getDate() + step);
  } while (+date <= now || (item.repeat === 'weekdays' && [0, 6].includes(date.getDay())));
  return +date;
}

function validateTitle(value) {
  check(
    typeof value === 'string' && value.trim().length > 0 && value.length <= 180,
    'Use a title of up to 180 characters.'
  );
  return value.trim().replace(/\s+/g, ' ');
}
function validateDate(due, now, repeat) {
  check(
    Number.isSafeInteger(due) && due > now && due <= now + 366 * 86400000,
    'Choose a future time within one year.'
  );
  check(['once', 'daily', 'weekdays', 'weekly'].includes(repeat), 'Choose a repeat schedule.');
  if (repeat === 'weekdays')
    check(![0, 6].includes(new Date(due).getDay()), 'Choose a weekday to start.');
}
function validateTimer(ms) {
  check(
    Number.isSafeInteger(ms) && ms >= 1000 && ms <= 86400000,
    'Choose a duration from one second to 24 hours.'
  );
}
const order = (a, b) =>
  (a.due || Infinity) - (b.due || Infinity) ||
  Number(!!b.star) - Number(!!a.star) ||
  a.created - b.created;
export function createAgenda(db, space, save, clock = () => new Date()) {
  const now = () => +clock();
  const entries = (id) => space(id).agenda || [];
  const active = (id) =>
    entries(id)
      .filter((t) => !t.done)
      .sort(order);
  const day = () => new Date(now()).toDateString();
  function briefing(id) {
    const tasks = active(id),
      time = now();
    const late = tasks.filter((t) => t.due && t.due <= time);
    const upcoming = tasks.filter((t) => t.due > time && new Date(t.due).toDateString() === day());
    const next = tasks.find((t) => t.kind === 'task' && t.star) || tasks.find((t) => t.kind === 'task');
    const lines = [];
    if (late.length)
      lines.push(
        'Due now: ' +
          late
            .slice(0, 3)
            .map((t) => t.title)
            .join(', ') +
          '.'
      );
    if (upcoming.length)
      lines.push(
        'Coming up: ' +
          upcoming
            .slice(0, 3)
            .map(
              (t) =>
                t.title +
                ' at ' +
                new Date(t.due).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
            )
            .join(', ') +
          '.'
      );
    if (next) lines.push((next.star ? 'Your priority is ' : 'Next on your list: ') + next.title + '.');
    const paused = tasks.find((t) => t.remaining);
    if (paused) lines.push(paused.title + ' is paused with ' + length(paused.remaining) + ' left.');
    if (!lines.length) {
      const future = tasks.find((t) => t.due);
      lines.push(
        future
          ? 'Nothing else today. Next up: ' + future.title + ' on ' + when(future.due) + '.'
          : 'Your list is clear for today.'
      );
    }
    const count = entries(id).filter(
      (t) => t.done && new Date(t.done).toDateString() === day() && t.kind === 'task'
    ).length;
    if (count) lines.push('You’ve finished ' + count + (count === 1 ? ' task.' : ' tasks.'));
    return lines.join(' ');
  }
  function change(id, b) {
    const time = now(),
      list = entries(id);
    let item = list.find((t) => t.id === b.id);
    if (b.action === 'add') {
      check(
        list.filter((t) => !t.done).length < 80,
        'Finish or remove an item first. Your list has 80 open items.'
      );
      const { kind } = b;
      check(['task', 'timer', 'focus', 'reminder', 'break'].includes(kind));
      const title = validateTitle(b.title);
      item = { id: randomUUID(), kind, title, created: time };
      if (kind === 'reminder') {
        const due = b.date !== undefined ? localDate(b.date) : b.due;
        const repeat = b.repeat ?? 'once';
        validateDate(due, time, repeat);
        Object.assign(item, { due, anchor: due, repeat });
      } else if (kind !== 'task') {
        validateTimer(b.duration);
        if (kind === 'focus' || kind === 'break')
          check(
            !list.some((t) => !t.done && ['focus', 'break'].includes(t.kind)),
            'Finish your current focus session or break first.'
          );
        Object.assign(item, { duration: b.duration, due: time + b.duration });
      }
      list.push(item);
    } else {
      check(item && item.version === b.version, 'This item changed. Reopen Today and try again.');
      const timer = ['focus', 'timer', 'break'].includes(item.kind);
      const open = !item.done;
      switch (b.action) {
        case 'done':
          check(open);
          if (item.kind === 'reminder' && item.repeat !== 'once') {
            item.anchor = item.due = nextOccurrence(item, time);
          } else if (item.kind === 'task') item.done = time;
          else list.splice(list.indexOf(item), 1);
          break;
        case 'reopen':
          check(!open && item.kind === 'task' && active(id).length < 80);
          delete item.done;
          break;
        case 'remove':
          list.splice(list.indexOf(item), 1);
          break;
        case 'star':
          check(open && item.kind === 'task');
          item.star = !item.star;
          break;
        case 'edit': {
          check(open);
          const title = validateTitle(b.title);
          if (item.kind === 'reminder' && b.date !== undefined) {
            const due = localDate(b.date);
            validateDate(due, time, b.repeat);
            Object.assign(item, { due, anchor: due, repeat: b.repeat });
          }
          item.title = title;
          break;
        }
        case 'pause':
          check(open && timer && item.due > time, 'This timer is no longer running.');
          item.remaining = item.due - time;
          delete item.due;
          break;
        case 'resume':
          check(open && timer && item.remaining > 0, 'This timer is not paused.');
          item.due = time + item.remaining;
          delete item.remaining;
          break;
        case 'nextSession': {
          check(
            open && ['focus', 'break'].includes(item.kind) && item.due <= time,
            'Finish the current session first.'
          );
          // Swap in place so a second device can't start another session between steps.
          const rest = item.kind === 'focus';
          const next = rest
            ? {
                kind: 'break',
                title: 'Break',
                duration: 5 * minute,
                previous: { title: item.title, duration: item.duration }
              }
            : {
                kind: 'focus',
                title: item.previous?.title || 'Focus',
                duration: item.previous?.duration || 25 * minute
              };
          const index = list.indexOf(item);
          item = { ...next, id: randomUUID(), created: time, due: time + next.duration };
          list[index] = item;
          break;
        }
        case 'snooze':
          check(
            open &&
              item.due &&
              item.due <= time &&
              Number.isInteger(b.minutes) &&
              b.minutes >= 1 &&
              b.minutes <= 2880
          );
          item.due = time + b.minutes * minute;
          break;
        case 'extend':
          check(open && timer);
          validateTimer(item.duration + 5 * minute);
          if (item.remaining) item.remaining += 5 * minute;
          else item.due = Math.max(time, item.due) + 5 * minute;
          item.duration += 5 * minute;
          break;
        default:
          check(false, 'Unknown Today action.');
      }
    }
    item.version = randomUUID();
    space(id).agenda = [
      ...list.filter((t) => !t.done),
      ...list
        .filter((t) => t.done)
        .sort((a, b) => b.done - a.done)
        .slice(0, 60)
    ];
    save();
    schedule();
    return item;
  }

  function ask(id, raw, pending) {
    const text = raw
      .trim()
      .replace(/[?.!]+$/, '')
      .replace(/\s+/g, ' ')
      .replace(/^(?:(?:can|could|would) you )?(?:please )?/i, '')
      .replace(/,? please$/i, '');
    const reply = (reply) => ({ reply, agenda: true });
    const add = (b) => change(id, { action: 'add', ...b });
    const time = now();
    let m;
    const scheduleReminder = (result) => {
      const t = add({ ...result, kind: 'reminder' });
      return reply(
        'I’ll remind you to ' +
          t.title +
          ' on ' +
          when(t.due) +
          (t.repeat === 'once' ? '' : ', repeating ' + t.repeat) +
          '.'
      );
    };
    if (pending) {
      if (/^(?:cancel|never ?mind|forget it)$/i.test(text)) return reply('Okay, no reminder set.');
      const ms = duration(text.replace(/^in /i, ''));
      const timing = Number.isFinite(ms) ? { due: time + ms } : parseClock(text, time);
      if (timing) return scheduleReminder({ title: pending, ...timing });
    }
    const snoozeCommand = text.match(
      /^(snooze|dismiss)(?:\s+(?:the |my )?(?:reminder|timer|alarm|it))?(?:\s+(.*))?$/i
    );
    if (snoozeCommand) {
      const snooze = snoozeCommand[1].toLowerCase() === 'snooze';
      const tail = (snoozeCommand[2] || '').trim();
      let snoozeMinutes = 10;
      if (snooze && tail) {
        if (/^until\s+/i.test(tail)) {
          const clock = parseClock(tail.replace(/^until\s+/i, ''), time);
          if (!clock || clock.due <= time)
            return reply('Try “snooze for 20 minutes” or “snooze until tomorrow 9 am”.');
          snoozeMinutes = Math.ceil((clock.due - time) / minute);
          if (snoozeMinutes < 1 || snoozeMinutes > 2880)
            return reply('Snooze can be up to 48 hours ahead.');
        } else {
          const spec = tail.replace(/^for\s+/i, '');
          const ms = duration(spec);
          if (!Number.isFinite(ms))
            return reply('Try “snooze for 20 minutes” or “snooze until tomorrow 9 am”.');
          snoozeMinutes = Math.round(ms / minute);
          if (snoozeMinutes < 1 || snoozeMinutes > 2880)
            return reply('Snooze can be between 1 minute and 48 hours.');
        }
      }
      const due = active(id).filter(
        (t) =>
          t.due <= time &&
          (!/\btimer\b/i.test(text) || t.kind === 'timer') &&
          (!/\breminder\b/i.test(text) || t.kind === 'reminder')
      );
      if (due.length !== 1)
        return reply(
          due.length
            ? 'Several items are due. Choose one in Today.'
            : 'Nothing matching is due right now.'
        );
      const item = due[0];
      change(id, { ...item, action: snooze ? 'snooze' : 'done', minutes: snoozeMinutes });
      return reply(
        item.title + (snooze ? ' snoozed for ' + length(snoozeMinutes * minute) + '.' : ' dismissed.')
      );
    }
    if (
      /^(?:my day|today['’]s briefing|(?:read|give me|show me) (?:my |today['’]s )?(?:day|daily briefing|briefing|agenda|schedule)|what(?:['’]s| is) (?:on )?(?:my (?:agenda|schedule)|the plan)(?: (?:for )?today)?|what do i (?:have|need to do) today)$/i.test(
        text
      )
    )
      return reply(briefing(id));
    if (
      (m = text.match(
        /^(?:show|list|read|what are) (?:me )?(?:my )?(tasks|to-?dos|reminders|timers)(?: for today)?$/i
      ))
    ) {
      const kind = /remind/i.test(m[1]) ? 'reminder' : /timer/i.test(m[1]) ? 'timer' : 'task';
      const rows = active(id)
        .filter((t) => !/for today$/i.test(text) || !t.due || new Date(t.due).toDateString() === day())
        .filter((t) =>
          kind === 'timer' ? ['timer', 'focus', 'break'].includes(t.kind) : t.kind === kind
        );
      if (!rows.length) return reply('No open ' + m[1].toLowerCase() + '.');
      return reply(
        rows
          .slice(0, 5)
          .map((t) => t.title + (t.remaining ? ' (paused)' : t.due ? ' · ' + when(t.due) : ''))
          .join('. ') +
          '.' +
          (rows.length > 5 ? ' See the rest in Today.' : '')
      );
    }
    if (
      (m = text.match(/^remind me(?: (.+))?$/i)) &&
      !/^(?:who|what|when|why|where|how|which)\b/i.test(m[1])
    ) {
      const result = reminder(m[1] || '', time);
      if (result && Number.isFinite(result.due)) return scheduleReminder(result);
      const title = m[1]?.match(/^(?:to|about) (.+)$/i)?.[1];
      if (
        title &&
        !/\b(?:tomorrow|today|every|daily|[a-z]+day|at \d|in \S+ (?:minutes?|hours?|seconds?))\b/i.test(
          title
        )
      ) {
        return {
          ...reply('When should I remind you to ' + validateTitle(title) + '?'),
          reminderDraft: title
        };
      }
      return reply(
        'What time should I use? Try “Remind me to stretch in 20 minutes” or “Remind me tomorrow at 9 AM to pack.”'
      );
    }
    if (
      (m = text.match(
        /^(?:add (.+) to (?:my |the )?(?:task list|list|to[- ]?do list|tasks)|(?:add|create|new) (?:a )?(?:task|to-do)(?: called| to)?[ :]+(.+))$/i
      ))
    ) {
      const t = add({ kind: 'task', title: m[1] || m[2] });
      return reply('Added “' + t.title + '” to your list.');
    }
    if ((m = text.match(/^(?:mark (.+?) (?:as )?(?:done|complete)|complete (?:the )?task (.+))$/i))) {
      const found = active(id).filter(
        (t) => t.kind === 'task' && normalize(t.title) === normalize(m[1] || m[2])
      );
      if (found.length !== 1) return reply('I need one matching task. Open Today to choose it.');
      change(id, { ...found[0], action: 'done' });
      return reply('Done. I checked off ' + found[0].title + '.');
    }
    if (
      /^(?:(?:start|take) (?:a )?(?:(?:5|five)[ -]minute )?break|back to focus|focus again)$/i.test(text)
    ) {
      const rest = /break$/i.test(text);
      const current = active(id).find((t) => ['focus', 'break'].includes(t.kind));
      if (current && (current.kind === 'focus') !== rest)
        return reply('You already have a ' + current.kind + ' session in Today.');
      const t = current
        ? change(id, { ...current, action: 'nextSession' })
        : add(
            rest
              ? { kind: 'break', title: 'Break', duration: 5 * minute }
              : { kind: 'focus', title: 'Focus', duration: 25 * minute }
          );
      return reply(
        rest
          ? 'Take five minutes. I’ll remind you when the break is over.'
          : 'Starting ' +
              length(t.duration) +
              ' of focus' +
              (t.title === 'Focus' ? '' : ' on ' + t.title) +
              '.'
      );
    }
    if (/^how (?:much time|long) (?:is )?left$/i.test(text)) {
      const timers = active(id).filter((t) => t.duration);
      if (!timers.length) return reply('No active timers.');
      return reply(
        timers
          .slice(0, 4)
          .map(
            (t) =>
              t.title +
              (t.due <= time
                ? ' has finished.'
                : ' has ' +
                  length(t.remaining || t.due - time) +
                  ' left' +
                  (t.remaining ? ' (paused).' : '.'))
          )
          .join(' ')
      );
    }
    if (
      (m = text.match(
        /^(pause|resume|stop|cancel|add (?:five|5) minutes to|how much time is left on|how long (?:is )?left on) (?:the |my )?(?:(.+?) )?(timer|focus(?: session)?|break)$/i
      ))
    ) {
      const kind = m[3].toLowerCase().split(' ')[0];
      const matches = active(id).filter(
        (t) => t.kind === kind && (!m[2] || normalize(t.title) === normalize(m[2]))
      );
      if (matches.length !== 1)
        return reply(
          matches.length
            ? 'Which one? Choose a timer in Today.'
            : 'I couldn’t find a matching timer in Today.'
        );
      const t = matches[0],
        action = m[1].toLowerCase();
      if (action.startsWith('add')) {
        change(id, { ...t, action: 'extend' });
        return reply('Added five minutes to ' + t.title + '.');
      }
      if (action.startsWith('how'))
        return reply(
          t.title +
            (t.due <= time ? ' has finished.' : ' has ' + length(t.remaining || t.due - time) + ' left.')
        );
      const stop = ['stop', 'cancel'].includes(action);
      change(id, { ...t, action: stop ? 'remove' : action });
      return reply(t.title + (stop ? ' cancelled.' : action === 'pause' ? ' paused.' : ' resumed.'));
    }
    if (
      (m = text.match(
        /^(?:start |set |create )?(?:a |an )?(?:(.+?) (?:timer|countdown)|(?:timer|countdown)(?: for)? (.+?))(?: (?:called|named) (.+))?$/i
      ))
    ) {
      const ms = duration(m[1] || m[2]);
      if (!Number.isFinite(ms))
        return /^(?:start|set|create|timer|countdown)\b/i.test(text)
          ? reply('Try “Set a timer for five minutes.”')
          : undefined;
      const t = add({ kind: 'timer', title: m[3] || 'Timer', duration: ms });
      return reply(t.title + ' set for ' + length(ms) + '.');
    }
    if (
      (m = text.match(
        /^(?:start (?:a )?)?(?:focus(?: mode| session)?|study session)(?: on (.+?))?(?: for (.+))?$/i
      ))
    ) {
      if (m[1] && !m[2] && !/^start /i.test(text)) return;
      const ms = m[2] ? duration(m[2]) : 25 * minute;
      if (!Number.isFinite(ms)) return reply('Try “Start focus for 25 minutes.”');
      const t = add({ kind: 'focus', title: m[1] || 'Focus', duration: ms });
      return reply('Starting ' + length(ms) + ' of focus' + (m[1] ? ' on ' + t.title : '') + '.');
    }
  }

  // Schedule a single host notification for a due batch. Never put task text on the lock screen.
  let alarm, notify;
  const desktopEntries = () =>
    [...(db.agenda || []), ...(db.spaces.owner?.agenda || [])].filter(
      (t) => !t.done && t.due && t.notified !== t.due
    );
  function schedule() {
    clearTimeout(alarm);
    if (!notify) return;
    const due = Math.min(...desktopEntries().map((t) => t.due));
    if (!Number.isFinite(due)) return;
    alarm = setTimeout(tick, Math.max(0, Math.min(60000, due - now()))).unref();
  }
  function tick() {
    const time = now();
    const due = desktopEntries().filter((t) => t.due <= time);
    if (due.length) {
      for (const t of due) t.notified = t.due;
      save();
      Promise.resolve()
        .then(notify)
        .catch(() => {});
    }
    schedule();
  }
  return {
    ask,
    change,
    now,
    entries,
    briefing,
    start(callback) {
      notify = callback;
      schedule();
    },
    stop() {
      notify = null;
      clearTimeout(alarm);
    }
  };
}
