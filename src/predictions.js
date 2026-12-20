import { createHash } from 'node:crypto';

// A short, ordinary question can become a draft after three distinct days.
// Until then keep only a daily fingerprint, never a second copy of the chat.
export function countQuestion(day, days, text, slot, hidden) {
  const prompt = text.trim().replace(/\s+/g, ' ');
  if (
    prompt.length > 90 ||
    !/^(?:how (?:do i|can i|does|to)|what (?:is|are|can i|should i)|why (?:is|do|does)|can you explain) [\p{L} '-]+\??$/iu.test(
      prompt
    ) ||
    /\b(?:name|where|home|family|parents?|contact|account|who|my|phone|email|someone|that|this|them|they|previous|he|she|him|her|access|delete|buy|remove|install|run|open|send|do it|what time|status|remember|doing|yesterday|tomorrow|address|school|medical|pain|body)\b/i.test(
      prompt
    )
  )
    return;
  const normalized = prompt.toLowerCase().replace(/\?$/, '');
  const id = 'question-' + createHash('sha256').update(normalized).digest('hex').slice(0, 24);
  const questions = (day.questions ??= {});
  if (hidden.includes(id) || Object.keys(questions).length >= 40) return;
  questions[id] = { slot };
  if (days.filter((d) => d.questions?.[id]).length >= 3)
    questions[id].prompt = prompt.replace(/\?$/, '') + '?';
}

function repeated(days, slot, hidden) {
  const results = [];
  const ids = new Set(days.flatMap((d) => Object.keys(d.questions || {})));
  for (const id of ids) {
    if (hidden.includes(id)) continue;
    const matches = days.map((d) => d.questions?.[id]).filter(Boolean);
    if (matches.length < 3) continue;
    const question = matches.find((q) => q.prompt);
    if (!question) continue;
    const timed = matches.filter((q) => q.slot === slot).length;
    const n = timed >= 3 ? timed : matches.length;
    results.push({
      id,
      title: 'A familiar question',
      prompt: question.prompt,
      days: n,
      reason:
        'You asked this ' + (timed >= 3 ? 'around this time ' : '') + 'on ' + n + ' different days.',
      score: matches.length + timed * 2 + 6
    });
  }
  return results;
}

// All other suggestions use fixed prompts and broad topics.
const suggestions = {
  time: ['Check the time', 'What time is it?'],
  status: ['Check your PC', 'System status'],
  recap: ['Review your day', 'How was my day?'],
  notes: ['Review your goals', 'What have you learned about me?'],
  plan: ['Plan your next hour', 'Help me plan my next hour.'],
  coding: ['Work on code', 'Help me plan my next coding session.'],
  gaming: ['Review gaming time', 'How much time did I spend gaming today?'],
  study: ['Start a study session', 'Help me plan a 25-minute study session.'],
  music: ['Pick some music', 'Suggest music to help me focus.'],
  writing: ['Draft something', 'Help me outline my next writing project.'],
  reading: ['Choose a book', 'Help me pick a book to read.'],
  creating: ['Make something', 'Suggest a short creative exercise.'],
  video: ['Plan a screen break', 'Give me a short screen break idea.']
};
export function intent(text, topic) {
  if (/^(?:time|what time is it|what's the time)$/i.test(text)) return 'time';
  if (/^(?:check )?(?:my )?(?:pc|system|computer) status$/i.test(text)) return 'status';
  if (/^(?:how was my day|summarize my day|what did i do today)$/i.test(text)) return 'recap';
  if (/^what (?:do you remember|have you learned) about me$/i.test(text)) return 'notes';
  if (/\b(?:plan my|make a plan|to.do list|schedule my|prioritize)\b/i.test(text)) return 'plan';
  if (topic && suggestions[topic]) return topic;
}
export function predictor() {
  let previous;
  const recent = (now) =>
    previous && now >= previous.at && now - previous.at < 20 * 60 * 1000 ? previous.id : null;
  function record(day, id, slot, now, source) {
    if (!id || !Object.hasOwn(suggestions, id)) return;
    const from = recent(now);
    if (source === 'activity' && from === id) {
      previous.at = now;
      return;
    }
    const counts = (day.requests ??= {});
    counts[slot + '/' + id] = true;
    if (from && from !== id) counts['after/' + from + '/' + id] = true;
    previous = { id, at: now };
  }
  function predict(days, slot, now, hidden) {
    const from = recent(now);
    const choices = repeated(days, slot, hidden);
    for (const [id, [title, prompt]] of Object.entries(suggestions)) {
      if (hidden.includes('suggest-' + id) || from === id) continue;
      const after = from ? days.filter((d) => d.requests?.['after/' + from + '/' + id]).length : 0;
      const timed = days.filter((d) => d.requests?.[slot + '/' + id]).length;
      const total = days.filter((d) =>
        Object.keys(d.requests || {}).some((k) => k.endsWith('/' + id))
      ).length;
      const source = after >= 3 ? 'after' : timed >= 3 ? 'time' : total >= 3 ? 'often' : null;
      if (!source) continue;
      const n = source === 'after' ? after : source === 'time' ? timed : total;
      const reason =
        source === 'after'
          ? 'This followed “' + suggestions[from][0] + '” within 20 minutes on ' + n + ' days.'
          : source === 'time'
            ? 'This came up in the ' + slot + ' on ' + n + ' days.'
            : 'This came up on ' + n + ' different days in the last 30.';
      choices.push({
        id: 'suggest-' + id,
        title,
        prompt,
        reason,
        days: n,
        score: total + timed * 2 + after * 4
      });
    }
    return choices.sort((a, b) => b.score - a.score).slice(0, 3);
  }
  return {
    record,
    predict,
    reset() {
      previous = null;
    },
    current: recent
  };
}
