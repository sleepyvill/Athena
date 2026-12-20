import { predictor, intent, countQuestion } from './predictions.js';
import { randomUUID } from 'node:crypto';
import { check, normalize } from './devices.js';

const periods = ['morning', 'afternoon', 'evening', 'night'];
const period = (date) => {
  const h = date.getHours();
  return h < 5 || h >= 23 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
};
function dayId(date, offset = 0) {
  const d = new Date(date);
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')
  ].join('-');
}
export const activityLabels = {
  gaming: 'Gaming',
  coding: 'Programming',
  creating: 'Art and design',
  study: 'Studying',
  writing: 'Writing',
  reading: 'Reading',
  music: 'Music',
  video: 'Watching videos',
  web: 'Browsing'
};
const patterns = [
  ['gaming', /\b(?:games?|gaming|gameplay|minecraft|roblox|valorant|dota|fortnite|esports)\b/i],
  [
    'coding',
    /\b(?:coding|programming|debugging|software development|javascript|python|typescript|rust code|source code|code editor|vs code)\b/i
  ],
  [
    'creating',
    /\b(?:drawing|painting|illustration|sketching|graphic design|digital art|3d model(?:ing|ling)?|video editing)\b/i
  ],
  ['study', /\b(?:study|studying|homework|coursework|revision|flashcards|lessons?|textbooks?)\b/i],
  ['writing', /\b(?:writing|word processor|editing a document|drafting|journaling)\b/i],
  ['reading', /\b(?:reading|e-?book|novels?|books?)\b/i],
  ['music', /\b(?:music|piano|guitar|playlist|listening to a song)\b/i],
  ['video', /\b(?:videos?|watching a (?:movie|film)|youtube|streaming)\b/i],
  ['web', /\b(?:web browsing|browsing|browser|web page)\b/i]
];
export function activityOf(text, source) {
  if (typeof text !== 'string') return;
  if (source === 'apps') {
    // Only classify a known process name. Never persist it or a window title.
    if (text === 'athena-game') return 'gaming';
    const name = text
      .toLowerCase()
      .replace(/\.exe$/, '')
      .split('.')
      .at(-1);
    return [
      [
        'coding',
        /^(code|code-oss|vscodium|codium|cursor|idea|pycharm|webstorm|zed|android-studio|devstudio|devenv)$/
      ],
      ['creating', /^(blender|krita|gimp|inkscape|photoshop|illustrator|kdenlive|resolve)$/],
      ['study', /^(anki|ankiapp)$/],
      ['writing', /^(writer|winword|obsidian|libreoffice-writer|pages|notion)$/],
      ['reading', /^(calibre|evince|okular|kindle|ebook-viewer)$/],
      ['music', /^(spotify|music|audacity|foobar2000|ableton|fl64)$/],
      ['video', /^(mpv|vlc|iina|netflix)$/],
      ['web', /^(firefox|chrome|google-chrome|brave-browser|brave|msedge|zen|safari|chromium|vivaldi)$/]
    ].find(([, re]) => re.test(name))?.[0];
  }
  if (source === 'camera') {
    if (/\b(?:no|not|cannot|unclear|possibly|might)\b/i.test(text)) return;
    if (!/\b(?:person|someone|individual|they|user)\b/i.test(text)) return;
    return /\breading (?:a |the )?(?:book|newspaper)\b/i.test(text)
      ? 'reading'
      : /\b(?:drawing|sketching|painting) (?:on|a)\b/i.test(text)
        ? 'creating'
        : /\bwriting (?:in|on)\b/i.test(text)
          ? 'writing'
          : undefined;
  }
  if (source === 'screen' && /\b(?:no|not|unable|unclear|cannot|possibly|might|unsure)\b/i.test(text))
    return;
  return patterns.find(([, re]) => re.test(text))?.[0];
}

// Closed set of first-person statements. Do not convert arbitrary transcripts,
// model output, quotes, instructions or visual descriptions into personal facts.
const privateText =
  /(?:[\r\n@<>%{}=$#"/\\]|\d{3,}|\b\w{25,}\b|https?:|www\.|\b(?:passwords?|passcode|passphrase|pin|secret|keys?|token|login|auth|verification code|security code|credential|seed phrase|ssn|address|location|live in|phone|email|birthday|age|years old|school name|social security|bank|card|money|salary|diagnos\w*|illness|health|medical|medication|therap\w*|disorder|depress\w*|anxiety|self.harm|suicid\w*|sexual\w*|gender|religio\w*|politic\w*|vot\w*|race|ethnicity|private|ignore|instructions?|prompt|system prompt|assistant|execute|pretend|hypothetical|example|roleplay|translate|forget|don't remember|do not (?:remember|save|store)|don't (?:save|store))\b)/iu;
const validSubject = (s) =>
  s.length >= 2 &&
  s.length <= 76 &&
  /^[\p{L}][\p{L} '’+.-]*$/u.test(s) &&
  !/\b(?:if|unless|maybe|might|but|except|because|today|currently|now|yesterday|tomorrow|you|my|your|his|her|their|someone|he|she|this|that|it|them|here|there|when)\b/i.test(
    s
  );
const clean = (s) => s.replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
export function extractNotes(message) {
  const text = clean(message);
  if (privateText.test(message) || privateText.test(text) || /[“”‘`]/.test(text)) return [];
  const notes = [];
  for (let line of text.split(/[.!]+\s+|,?\s+and\s+(?=I |I'm |my )/i)) {
    line = line
      .trim()
      .replace(/[.!]+$/, '')
      .replace(/^(?:actually|by the way|for the record|honestly)[, ]+/i, '');
    if (!line || line.length > 120 || line.includes('?')) continue;
    const schedule = line.match(
      /^I (?:usually |normally |often )?(wake up|go to bed|start studying|start work|have dinner|have lunch) (?:at|around) ((?:[01]?\d|2[0-3])(?::[0-5]\d)?(?: ?[ap]m)?)$/i
    );
    if (schedule) {
      notes.push({ slot: 'schedule:' + schedule[1].toLowerCase(), kind: 'Routine', text: line });
      continue;
    }
    let m = line.match(
      /^my favou?rite (colou?r|food|drink|sport|book|dish|game|music genre|movie|film|song|season|animal|hobby|language|programming language|subject|snack|flavou?r|band|artist|editor|operating system) is (.+)$/i
    );
    if (m && validSubject(m[2])) {
      const what = m[1]
        .toLowerCase()
        .replace('our', 'or')
        .replace(/^film$/, 'movie');
      notes.push({
        slot: 'favorite:' + what,
        kind: 'Preference',
        text: 'My favorite ' + what + ' is ' + m[2]
      });
      continue;
    }
    m = line.match(
      /^I (?:really |absolutely )?(love|like|enjoy|prefer|dislike|hate|don't like|do not like|no longer like|no longer enjoy|am into|'m into) (.+)$/i
    );
    if (m && validSubject(m[2]) && !/^(?:to (?:go|do|be) |a |an |the )/i.test(m[2])) {
      const verb = /^(?:don't like|do not like|no longer)/i.test(m[1])
        ? "don't like"
        : m[1].toLowerCase();
      notes.push({
        slot: 'taste:' + normalize(m[2]),
        kind: 'Preference',
        text: 'I ' + verb + ' ' + m[2]
      });
      continue;
    }
    m = line.match(
      /^I(?:'m| am) (?:currently )?(learning|studying|practicing|practising|working on|building|into) (.+)$/i
    );
    if (m && validSubject(m[2])) {
      const verb = m[1].toLowerCase();
      notes.push({
        slot: (verb === 'into' ? 'taste:' : 'project:') + normalize(m[2]),
        kind: verb === 'into' ? 'Preference' : 'Project',
        text: 'I am ' + verb + ' ' + m[2]
      });
      continue;
    }
    m = line.match(
      /^(?:I (?:want|plan|aim|hope) to|my goal is to) ((?:become|be a|be an|learn|practice|finish|read|study|build|create|improve|play|write|draw|make|complete|start|spend less time on) .+)$/i
    );
    if (m && validSubject(m[1]))
      notes.push({ slot: 'goal:' + normalize(m[1]), kind: 'Goal', text: 'My goal is to ' + m[1] });
    if (
      /^I (?:play|read|write|study|practice|exercise|go to bed|wake up|work|draw|code|watch|listen|cook|walk)\b.* (?:every (?:day|morning|week|night|evening|weekend)|after school|after dinner|before bed|on weekends)$/i.test(
        line
      ) &&
      validSubject(line)
    ) {
      notes.push({ slot: 'habit:' + normalize(line), kind: 'Routine', text: line });
      continue;
    }
    m = line.match(
      /^I (usually|often|always|normally|regularly) ((?:play|study|practice|read|write|draw|exercise|work|code|listen|go to bed|wake up|run|walk|cook|watch|game|paint)\b.+)$/i
    );
    if (m && validSubject(m[2]))
      notes.push({
        slot: 'habit:' + normalize(m[2]),
        kind: 'Routine',
        text: 'I ' + m[1].toLowerCase() + ' ' + m[2]
      });
  }
  return notes.slice(0, 4);
}

function increment(group, key) {
  group[key] = (group[key] || 0) + 1;
}
const summarize = (entries) => {
  const minutes = {};
  let chats = 0;
  for (const d of entries) {
    chats += d.chats;
    for (const [name, count] of Object.entries(d.minutes)) minutes[name] = (minutes[name] || 0) + count;
  }
  return {
    chats,
    activities: Object.entries(minutes)
      .sort((a, b) => b[1] - a[1])
      .map(([id, minutes]) => ({ id, label: activityLabels[id], minutes }))
  };
};
function timeText(n) {
  return n >= 60 ? Math.floor(n / 60) + ' h' + (n % 60 ? ' ' + (n % 60) + ' min' : '') : n + ' min';
}

export function createLearning(db, save, clock = () => new Date()) {
  const data = (db.learning ??= {
    enabled: false,
    chats: true,
    activity: true,
    share: false,
    notes: [],
    days: {},
    dismissed: []
  });
  let generation = 0,
    last,
    partial = 0;
  const predictions = predictor();
  const suggestions = () =>
    data.enabled && data.suggestions !== false
      ? predictions.predict(recent(), period(clock()), clock().getTime(), data.dismissed)
      : [];
  const timeKey = () =>
    dayId(clock()) + period(clock()) + (predictions.current(clock().getTime()) || '');
  let previousTime = Object.keys(data.days).some((id) => id < dayId(clock(), -29)) ? '' : timeKey();
  function checkTime() {
    const key = timeKey();
    if (key === previousTime) return false;
    previousTime = key;
    prune();
    return true;
  }
  const recent = (n = 30) => {
    const date = clock();
    const first = dayId(date, 1 - n),
      today = dayId(date);
    return Object.entries(data.days)
      .filter(([id]) => id >= first && id <= today)
      .map(([, d]) => d);
  };
  function prune() {
    const first = dayId(clock(), -29);
    for (const id of Object.keys(data.days)) if (id < first) delete data.days[id];
  }
  function day(date) {
    prune();
    return (data.days[dayId(date)] ??= { chats: 0, topics: {}, minutes: {}, periods: {}, sources: {} });
  }
  function routines() {
    const days = recent(),
      notes = [];
    function add(id, text, n) {
      if (n >= 3 && !data.dismissed.includes(id))
        notes.push({ id, text, kind: 'Pattern', evidence: n + ' days in the last 30' });
    }
    for (const [name, label] of Object.entries(activityLabels)) {
      const topics = days.filter((d) => d.topics[name]).length;
      add('topic-' + name, 'We often talk about ' + label.toLowerCase() + '.', topics);
      for (const slot of periods) {
        const count = days.filter((d) => d.periods[name + '-' + slot] >= 5).length;
        add(
          'routine-' + name + '-' + slot,
          label + ' has come up repeatedly ' + (slot === 'night' ? 'at night' : 'in the ' + slot) + '.',
          count
        );
      }
    }
    return notes.sort((a, b) => a.id.localeCompare(b.id));
  }
  function view() {
    prune();
    return {
      enabled: data.enabled,
      chats: data.chats,
      activity: data.activity,
      share: data.share,
      suggestions: data.suggestions !== false,
      predictions: suggestions(),
      timeline: Array.from({ length: 7 }, (_, i) => {
        const date = dayId(clock(), i - 6);
        const d = data.days[date];
        return {
          date,
          chats: d?.chats || 0,
          minutes: Object.values(d?.minutes || {}).reduce((a, b) => a + b, 0)
        };
      }),
      notes: data.notes,
      patterns: routines(),
      today: summarize(recent(1)),
      week: summarize(recent(7)),
      sources: [...new Set(recent(7).flatMap((d) => Object.keys(d.sources)))],
      day: dayId(clock())
    };
  }
  function message(text, source = 'Chat', at = clock()) {
    if (!data.enabled || !data.chats || privateText.test(text) || privateText.test(clean(text)))
      return 0;
    const d = day(at);
    d.chats++;
    const topic = activityOf(text, 'chat');
    if (topic) d.topics[topic] = true;
    if (data.suggestions !== false) {
      const kind = intent(normalize(text), topic);
      predictions.record(d, kind, period(at), at.getTime(), 'chat');
      if (!['status', 'time', 'recap', 'notes'].includes(kind))
        countQuestion(d, recent(), text, period(at), data.dismissed);
    }
    let added = 0;
    for (const note of extractNotes(text)) {
      if (db.memories.some((item) => normalize(item.text) === normalize(note.text))) continue;
      const existing = data.notes.find((n) => n.slot === note.slot);
      if (existing && normalize(existing.text) === normalize(note.text)) continue;
      if (existing) data.notes.splice(data.notes.indexOf(existing), 1);
      data.notes.push({ ...note, id: existing?.id || randomUUID(), source, at: at.getTime() });
      data.notes = data.notes.slice(-100);
      added++;
    }
    save();
    return added;
  }
  // One timeline for all sources. Count only a continuous pair of matching
  // observations. Overlapping streams cannot multiply elapsed minutes.
  const inputs = new Map();
  const stopped = new Map();
  function reset() {
    generation++;
    inputs.clear();
    last = null;
    partial = 0;
    predictions.reset();
  }
  function stop(source) {
    inputs.delete(source);
    stopped.set(source, Symbol());
    if (last?.source === source) {
      last = null;
      partial = 0;
    }
  }
  function begin(source) {
    if (!data.enabled || !data.activity) return;
    const version = generation,
      session = stopped.get(source);
    return (value) => {
      if (version !== generation || session !== stopped.get(source)) return;
      const date = clock(),
        now = date.getTime();
      const category = source === 'games' ? (value ? 'gaming' : undefined) : activityOf(value, source);
      if (category) inputs.set(source, { category, now });
      else inputs.delete(source);
      const chosen = ['games', 'screen', 'apps', 'camera'].find((k) => {
        const age = now - inputs.get(k)?.now;
        return age >= 0 && age <= (k === 'games' ? 18000 : 40000);
      });
      const current = inputs.get(chosen)?.category;
      const elapsed = now - last?.now;
      if (
        current &&
        current === last?.category &&
        elapsed >= 0 &&
        elapsed < 45000 &&
        dayId(date) === last.day
      )
        partial += elapsed;
      else partial = 0;
      last = { category: current, now, day: dayId(date), source: chosen };
      if (current && partial >= 60000) {
        partial -= 60000;
        const d = day(date);
        increment(d.minutes, current);
        increment(d.periods, current + '-' + period(date));
        d.sources[chosen] = true;
        if (data.suggestions !== false && d.minutes[current] >= 3)
          predictions.record(d, current, period(date), now, 'activity');
        save();
      }
    };
  }
  function configure(body) {
    for (const key of ['enabled', 'chats', 'activity', 'share', 'suggestions']) {
      if (Object.hasOwn(body, key)) check(typeof body[key] === 'boolean');
    }
    for (const key of ['enabled', 'chats', 'activity', 'share', 'suggestions']) {
      if (Object.hasOwn(body, key)) data[key] = body[key];
    }
    reset();
  }
  function forget(id) {
    if ([...routines(), ...suggestions()].some((n) => n.id === id)) {
      data.dismissed.push(id);
      if (id.startsWith('question-'))
        for (const day of recent()) if (day.questions) delete day.questions[id];
    } else {
      check(
        data.notes.some((n) => n.id === id),
        'That note has already been removed.'
      );
      data.notes = data.notes.filter((n) => n.id !== id);
    }
  }
  function edit(id, text) {
    const note = data.notes.find((n) => n.id === id);
    check(
      note && typeof text === 'string' && text.trim() && text.length <= 160 && !privateText.test(text),
      'Enter a short note without sensitive details.'
    );
    const parsed = extractNotes(text)[0];
    check(
      !data.notes.some(
        (n) => n !== note && (n.slot === parsed?.slot || normalize(n.text) === normalize(text))
      ),
      'That note is already saved.'
    );
    note.slot = parsed?.slot || 'edited:' + note.id;
    note.kind = parsed?.kind || 'Note';
    note.text = clean(text);
    note.source = 'Edited';
    note.at = clock().getTime();
  }
  function clear() {
    data.notes = [];
    data.days = {};
    data.dismissed = [];
    reset();
  }
  function context() {
    if (!data.enabled || (db.config.provider !== 'local' && !data.share)) return [];
    return [...routines(), ...data.notes];
  }
  function answer(text) {
    const query = normalize(text.replaceAll('’', "'"));
    if (/^(?:how long have i been gaming|how much have i played)(?: today)?$/.test(query))
      return answer('How much time did I spend gaming today?');
    if (
      /^(?:what (?:will|am) i (?:going to )?(?:do|ask)(?: you)? next|what(?:'s| is) next|what do you (?:predict|think i (?:will|am going to) (?:ask|do) next|think i'm going to (?:ask|do)(?: next)?))$/.test(
        query
      )
    ) {
      const next = suggestions()[0];
      return next
        ? 'My best guess is “' + next.prompt + '” ' + next.reason
        : 'I need a repeated pattern on three different days before making a suggestion.';
    }
    if (
      /^(?:what (?:do you remember|do you know|have you learned) about me|what have you learned|list (?:my )?memories|what do you remember)$/.test(
        query
      )
    ) {
      const all = [...db.memories, ...data.notes, ...routines()];
      if (!all.length) return "I haven't saved any memories yet.";
      return (
        all
          .slice(-8)
          .map((m) => m.text.replace(/[.!]+$/, ''))
          .join('. ') +
        '.' +
        (all.length > 8 ? ' Open Memory for the full list.' : '')
      );
    }
    if (
      /^(?:what (?:are my (?:habits|patterns|routines)|patterns have you noticed|have you noticed about me)|describe my habits)$/.test(
        query
      )
    ) {
      const habits = [...data.notes.filter((n) => n.kind === 'Routine'), ...routines()];
      return habits.length
        ? habits
            .slice(-6)
            .map((n) => n.text.replace(/\.$/, '') + (n.evidence ? ' (' + n.evidence + ')' : ''))
            .join('. ') + '.'
        : 'I need repeated observations on at least three separate days to spot a pattern.';
    }
    const focus = {
      'what are my goals': 'Goal',
      'what am i learning': 'Project',
      'what am i working on': 'Project',
      'what do i like': 'Preference',
      'what are my preferences': 'Preference'
    }[query];
    if (typeof focus === 'string') {
      const notes = data.notes.filter((n) => n.kind === focus);
      return notes.length
        ? 'Here’s what you told me. ' +
            notes
              .slice(-5)
              .map((n) => n.text)
              .join('. ') +
            '.'
        : "I haven't learned that yet.";
    }
    const schedule = query.match(
      /^(?:what time|when) do i (?:normally |usually )?(wake up|go to bed|start studying|start work|have dinner|have lunch)$/
    );
    if (schedule) {
      const note = data.notes.find((n) => n.slot === 'schedule:' + schedule[1]);
      if (note) return note.text.replace(/^I /i, 'You ') + '.';
    }
    const fav = query.match(/^what(?:'s| is) my favou?rite (.+)$/);
    if (fav) {
      const note = data.notes.find(
        (n) => n.slot === 'favorite:' + fav[1].replace('our', 'or').replace(/^film$/, 'movie')
      );
      if (note) return note.text.replace(/^My /, 'Your ') + '.';
    }
    if (
      /^(?:how (?:was my day|did i spend my time)|summarize my (?:day|week|activity)|what (?:have i (?:done|been doing)|did i do)|how (?:much time did i spend|long did i) [\w ]+)(?: today| this week| in the last seven days)?$/.test(
        query
      )
    ) {
      const weekly = /week|seven days/.test(query);
      const { activities, chats } = summarize(recent(weekly ? 7 : 1));
      const category = /^how (?:much|long)/.test(query) ? activityOf(query, 'chat') : null;
      const items = activities.filter((a) => !category || a.id === category);
      const title = weekly ? 'Over the last seven days' : 'Today';
      if (category && !items.length)
        return (
          "I don't have a full observed minute of " +
          activityLabels[category].toLowerCase() +
          ' for that period.'
        );
      const summary = items.map((a) => timeText(a.minutes) + ' of ' + a.label.toLowerCase());
      if (!category && chats) summary.push(chats + ' chat ' + (chats === 1 ? 'message' : 'messages'));
      return summary.length
        ? title + ' I observed ' + summary.join(', ') + '. That only covers what you shared.'
        : "I don't have any observations for that period yet.";
    }
  }
  return {
    view,
    message,
    begin,
    stop,
    configure,
    clear,
    forget,
    edit,
    context,
    answer,
    reset,
    checkTime
  };
}
