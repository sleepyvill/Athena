import { randomUUID } from 'node:crypto';
import { check } from './devices.js';

export const maxMedia = 32 * 1024 * 1024;
export function mediaType(data, hint) {
  const sig = data.subarray(0, 16).toString('latin1');
  if (sig.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (sig.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (/^GIF8[79]a/.test(sig)) return 'image/gif';
  if (sig.startsWith('RIFF')) {
    if (sig.slice(8, 12) === 'WEBP') return 'image/webp';
    if (sig.slice(8, 12) === 'WAVE') return 'audio/wav';
  }
  if (sig.startsWith('OggS')) return hint === 'video/ogg' ? 'video/ogg' : 'audio/ogg';
  if (sig.startsWith('fLaC')) return 'audio/flac';
  if (sig.startsWith('ID3') || (data[0] === 255 && (data[1] & 224) === 224))
    return hint === 'audio/aac' ? 'audio/aac' : 'audio/mpeg';
  if (sig.startsWith('\x1a\x45\xdf\xa3')) return hint === 'audio/webm' ? 'audio/webm' : 'video/webm';
  if (sig.slice(4, 8) === 'ftyp') {
    const brand = sig.slice(8, 12);
    if (['avif', 'avis'].includes(brand)) return 'image/avif';
    if (['heic', 'heix', 'mif1'].includes(brand)) return 'image/heic';
    if (brand === 'qt  ') return 'video/quicktime';
    return hint?.startsWith('audio/') || brand === 'M4A ' ? 'audio/mp4' : 'video/mp4';
  }
  check(false, 'Choose a supported photo, audio file or video.');
}

export function createRelay(phones, solo) {
  const inbox = new Map(),
    waiters = new Map(),
    files = new Map(),
    shots = new Map(),
    online = new Map();
  let link,
    invite,
    total = 0;
  const valid = (id) => id === 'owner' || phones().some((p) => p.id === id);
  const name = (id) => (id === 'owner' ? 'PC' : phones().find((p) => p.id === id)?.name);
  function target(id, to) {
    if (id !== 'owner') return 'owner';
    check(to && to !== 'owner' && valid(to), 'Select a paired phone.');
    return to;
  }
  function emit(id, event) {
    const q = inbox.get(id) || [];
    // Drop stale level samples before they displace requests or actual replies.
    if (event.mode === 'meter') {
      if (!waiters.get(id)?.size) return;
      if (q.at(-1)?.mode === 'meter') q.pop();
    }
    q.push({ ...event, at: Date.now() });
    inbox.set(id, q.slice(-36));
    for (const finish of waiters.get(id) || []) finish();
  }
  function peer(id) {
    return link && (id === 'owner' ? link.phone : id === link.phone ? 'owner' : undefined);
  }
  function status(id) {
    const other = peer(id);
    return other
      ? { peer: other, name: name(other), speaker: link.speaker, me: id, key: link.key }
      : null;
  }
  function leave(id) {
    if (invite && [invite.to, invite.from].includes(id)) {
      emit(invite.from, { type: 'notice', text: 'Live request closed.' });
      emit(invite.to, { type: 'dismiss', key: invite.key });
      invite = null;
    }
    const other = peer(id);
    if (!other) return;
    link = null;
    for (const who of [id, other]) emit(who, { type: 'link' });
  }
  function stream(id, event) {
    const other = peer(id);
    if (other) emit(other, { ...event, key: link.key });
  }
  function remove(key) {
    const f = files.get(key);
    if (!f) return;
    files.delete(key);
    total -= f.data.length;
    clearTimeout(f.timer);
    for (const id of [f.meta.from, f.meta.to]) emit(id, { type: 'removed', key });
  }
  function file(id, key) {
    const f = files.get(key);
    check(f && [f.meta.from, f.meta.to].includes(id), 'This file expired or is unavailable.');
    return f;
  }
  function upload(id, to, data, hint, title, shot) {
    check(
      valid(id) && Buffer.isBuffer(data) && data.length > 0 && data.length <= maxMedia,
      'Files can be up to 32 MB.'
    );
    const type = mediaType(data, hint);
    const dest = target(id, to);
    if (shot) {
      const s = shots.get(shot);
      check(
        id === 'owner' && s?.phone === dest && Date.now() < s.until && type === 'image/jpeg',
        'Screenshot request expired.'
      );
      shots.delete(shot);
      emit(id, { type: 'dismiss', key: shot });
    }
    const key = randomUUID();
    const meta = {
      key,
      type,
      from: id,
      to: dest,
      sender: name(id),
      recipient: name(dest),
      size: data.length,
      title: shot
        ? 'PC screenshot.jpg'
        : String(title || 'Media')
            .replace(/[\x00-\x1f\\/]/g, ' ')
            .slice(0, 96),
      shot: !!shot,
      at: Date.now()
    };
    while (total + data.length > maxMedia * 4 || files.size >= 32) remove(files.keys().next().value);
    total += data.length;
    files.set(key, { meta, data, timer: setTimeout(() => remove(key), 600000).unref() });
    emit(dest, { type: 'media', item: meta });
    return meta;
  }
  function screenshot(id) {
    check(id !== 'owner', 'Use Send screen in Connect on the PC.');
    check(
      ![...shots.values()].some((s) => s.phone === id),
      'A screenshot request is already waiting on your PC.'
    );
    const key = randomUUID(),
      until = Date.now() + 90000;
    shots.set(key, { phone: id, until });
    emit('owner', { type: 'shot', name: name(id), phone: id, key, until });
    setTimeout(() => {
      if (shots.delete(key)) {
        emit(id, {
          type: 'notice',
          text: 'Screenshot request expired. Open Athena on your PC and try again.'
        });
        emit('owner', { type: 'dismiss', key });
      }
    }, 90000).unref();
    return {
      reply:
        'I’ve requested a screenshot. Approve it in Athena on the PC unless sharing is already allowed.'
    };
  }
  async function poll(id, signal) {
    check(valid(id));
    if (link && [link.phone, 'owner'].some((who) => Date.now() - (online.get(who) || 0) > 55000))
      leave('owner');
    online.set(id, Date.now());
    if (!inbox.get(id)?.length && !signal?.aborted) {
      await new Promise((resolve) => {
        const group = waiters.get(id) || new Set();
        check(group.size < 8, 'Too many tabs.');
        waiters.set(id, group);
        const finish = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', finish);
          group.delete(finish);
          resolve();
        };
        const timer = setTimeout(finish, 18000);
        group.add(finish);
        signal?.addEventListener('abort', finish, { once: true });
      });
    }
    check(valid(id));
    if (signal?.aborted) return {};
    online.set(id, Date.now());
    const events = inbox.get(id) || [];
    inbox.delete(id);
    const now = Date.now();
    return {
      link: status(id),
      events: events.filter((e) =>
        e.type === 'shot'
          ? shots.has(e.key) && e.until > now
          : e.type === 'invite'
            ? invite?.key === e.key && e.until > now
            : e.until
              ? e.until > now
              : e.type === 'media'
                ? files.has(e.item.key)
                : e.type === 'stage'
                  ? e.key === link?.key && now - e.at < 30000
                  : now - e.at < 90000
      )
    };
  }
  function command(id, b) {
    check(valid(id));
    switch (b.action) {
      case 'list':
        return {
          link: status(id),
          files: [...files.values()]
            .map((f) => f.meta)
            .filter((m) => [m.from, m.to].includes(id))
            .reverse()
        };
      case 'delete':
        file(id, b.key);
        remove(b.key);
        break;
      case 'declineShot': {
        const s = shots.get(b.key);
        check(id === 'owner' && s);
        shots.delete(b.key);
        emit(s.phone, { type: 'notice', text: 'The PC declined the screenshot.' });
        break;
      }
      case 'invite': {
        const to = target(id, b.to);
        check(!solo(id) && !link, 'Leave independent mode or end your current live session first.');
        check(!invite || invite.until < Date.now(), 'A live request is already pending.');
        const key = randomUUID(),
          until = Date.now() + 60000;
        invite = { from: id, to, key, until };
        emit(to, { type: 'invite', name: name(id), key, until });
        setTimeout(() => {
          if (invite?.key === key) leave(id);
        }, 60000).unref();
        break;
      }
      case 'accept':
      case 'decline': {
        check(
          invite && invite.to === id && invite.key === b.key && invite.until > Date.now(),
          'Request expired.'
        );
        const from = invite.from;
        if (b.action === 'decline') {
          leave(id);
          break;
        }
        check(!solo(id) && !solo(from), 'Switch to shared conversation first.');
        const phone = id === 'owner' ? from : id;
        link = { phone, key: randomUUID(), speaker: from === 'owner' ? phone : 'owner' };
        invite = null;
        online.set(id, Date.now());
        online.set(from, Date.now());
        emit(id, { type: 'link' });
        emit(from, { type: 'link' });
        break;
      }
      case 'speaker':
        check(peer(id) && [id, peer(id)].includes(b.speaker));
        link.speaker = b.speaker;
        emit(id, { type: 'link' });
        emit(peer(id), { type: 'link' });
        break;
      case 'leave':
        leave(id);
        break;
      case 'stage':
        if (
          peer(id) &&
          link.key === b.key &&
          b.mode === 'meter' &&
          Number.isInteger(b.value) &&
          b.value >= 0 &&
          b.value <= 100
        ) {
          stream(id, { type: 'stage', mode: 'meter', value: b.value, voice: b.voice === true });
          break;
        }
        if (peer(id) && link.key === b.key && ['listen', 'wait', 'speak', 'idle'].includes(b.mode))
          stream(id, { type: 'stage', mode: b.mode });
        break;
      default:
        check(false);
    }
    return { link: status(id) };
  }
  function revoke(id) {
    leave(id);
    for (const f of files.values()) if ([f.meta.from, f.meta.to].includes(id)) remove(f.meta.key);
    for (const [key, s] of shots)
      if (s.phone === id) {
        shots.delete(key);
        emit('owner', { type: 'dismiss', key });
      }
    inbox.delete(id);
    for (const finish of waiters.get(id) || []) finish();
    online.delete(id);
  }
  async function turn(id, body, ask) {
    const text = body.text?.trim();
    check(text && text.length <= 1500, 'Enter a message of up to 1,500 characters.');
    if (
      text.length <= 320 &&
      /^(?:(?:hey[, ]+)?athena[, ]+)?(?:please )?(?:(?:can|could|would|will) you )?(?:(?:take|grab|send|show|capture|get|give)(?: me)? (?:a |the |my )?(?:(?:pc|desktop|computer) )?)?screen[ -]?shot\b/i.test(
        text
      )
    )
      return id === 'owner'
        ? { screenPicker: true, reply: 'Choose the phone and tap Send screen.' }
        : screenshot(id);
    const session = link,
      other = peer(id);
    if (!other) return ask();
    stream(id, { type: 'stage', mode: 'wait', question: text });
    try {
      const result = await ask(true);
      if (
        link !== session ||
        result.approval ||
        result.localFallback ||
        result.localVision ||
        result.privateReply ||
        solo(id)
      )
        return result;
      const remoteVoice = link.speaker === other && Date.now() - (online.get(other) || 0) < 25000;
      stream(id, {
        type: 'stage',
        mode: 'reply',
        reply: result.reply,
        question: text,
        voice: remoteVoice
      });
      return { ...result, remoteVoice };
    } finally {
      if (link === session) stream(id, { type: 'stage', mode: 'idle' });
    }
  }
  return { command, turn, poll, leave, revoke, upload, file };
}
